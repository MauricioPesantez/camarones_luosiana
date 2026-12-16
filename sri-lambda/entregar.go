package main

import (
	"bytes"
	"crypto/tls"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"strings"
	"time"

	"github.com/OsirisRoman/sri-ecuador-go/clave"
	"github.com/OsirisRoman/sri-ecuador-go/comprobante"
	"github.com/OsirisRoman/sri-ecuador-go/ride"
)

type Enviador interface {
	Enviar(para, asunto, cuerpo string, adjuntos []Adjunto) error
}

type Adjunto struct {
	Nombre string
	Tipo   string
	Datos  []byte
}

func entregar(s Solicitud, envio Enviador, amb comprobante.Ambiente, permitidos []string) Respuesta {
	correo := strings.TrimSpace(s.Correo)
	switch amb {
	case comprobante.Produccion:
	case comprobante.Pruebas:
		configurada, permitido := false, false
		for _, direccion := range permitidos {
			direccion = strings.TrimSpace(direccion)
			if direccion != "" {
				configurada = true
				permitido = permitido || strings.EqualFold(correo, direccion)
			}
		}
		if !configurada {
			return fallo("configuracion", "CORREOS_PERMITIDOS debe contener al menos un correo en el ambiente de pruebas")
		}
		if !permitido {
			return fallo("validacion", "El correo no está permitido en el ambiente de pruebas")
		}
	default:
		return fallo("configuracion", "El ambiente del SRI no es válido")
	}
	if !direccionValida(correo) {
		return fallo("validacion", "El correo del destinatario no es válido")
	}

	documento := []byte(s.XMLAutorizado)
	pdf, resumen, err := generarRide(documento, amb)
	if err != nil {
		return fallo("validacion", err.Error())
	}

	asunto := "Factura electrónica " + resumen.Numero
	cuerpo := "Adjuntamos el XML autorizado por el SRI y el RIDE de su factura " + resumen.Numero + "."
	adjuntos := []Adjunto{
		{Nombre: resumen.ClaveAcceso + ".xml", Tipo: "application/xml", Datos: documento},
		{Nombre: resumen.ClaveAcceso + ".pdf", Tipo: "application/pdf", Datos: pdf},
	}
	if err := envio.Enviar(correo, asunto, cuerpo, adjuntos); err != nil {
		tipo := "transitorio"
		var smtpErr *textproto.Error
		if errors.As(err, &smtpErr) {
			switch {
			case smtpErr.Code == 535:
				tipo = "configuracion"
			case smtpErr.Code >= 500 && smtpErr.Code < 600:
				tipo = "validacion"
			}
		}
		return fallo(tipo, fmt.Sprintf("No se pudo enviar el correo: %v", err))
	}
	return Respuesta{Enviado: true}
}

func generarRide(documento []byte, amb comprobante.Ambiente) ([]byte, ride.Resumen, error) {
	var autorizacion struct {
		XMLName xml.Name `xml:"autorizacion"`
		Estado  string   `xml:"estado"`
		Numero  string   `xml:"numeroAutorizacion"`
	}
	if err := xml.Unmarshal(documento, &autorizacion); err != nil || strings.TrimSpace(autorizacion.Estado) != "AUTORIZADO" {
		return nil, ride.Resumen{}, errors.New("Se requiere el XML autorizado por el SRI")
	}
	resumen, err := ride.Resumir(documento)
	componentes, errClave := clave.Analizar(resumen.ClaveAcceso)
	if err != nil || resumen.Tipo != "Factura" || errClave != nil ||
		resumen.ClaveAcceso != strings.TrimSpace(autorizacion.Numero) {
		return nil, ride.Resumen{}, errors.New("El XML no corresponde a una factura autorizada válida")
	}
	if componentes.Ambiente != string(amb) {
		return nil, ride.Resumen{}, errors.New("El ambiente de la factura no coincide con el de la Lambda")
	}
	pdf, err := ride.Generar(documento, nil)
	if err != nil {
		return nil, ride.Resumen{}, fmt.Errorf("No se pudo generar el RIDE: %w", err)
	}
	return pdf, resumen, nil
}

func direccionValida(correo string) bool {
	direccion, err := mail.ParseAddress(correo)
	return err == nil && direccion.Address == correo
}

type gmailEnviador struct {
	usuario, contrasena string
}

func (g gmailEnviador) Enviar(para, asunto, cuerpo string, adjuntos []Adjunto) error {
	mensaje, err := mensajeSMTP(g.usuario, para, asunto, cuerpo, adjuntos)
	if err != nil {
		return err
	}
	const host = "smtp.gmail.com"
	limite := time.Now().Add(10 * time.Second)
	conexion, err := net.DialTimeout("tcp", host+":587", time.Until(limite))
	if err != nil {
		return err
	}
	defer conexion.Close()
	if err := conexion.SetDeadline(limite); err != nil {
		return err
	}
	cliente, err := smtp.NewClient(conexion, host)
	if err != nil {
		return err
	}
	if err := cliente.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}); err != nil {
		return err
	}
	if err := cliente.Auth(smtp.PlainAuth("", g.usuario, g.contrasena, host)); err != nil {
		return err
	}
	if err := cliente.Mail(g.usuario); err != nil {
		return err
	}
	if err := cliente.Rcpt(para); err != nil {
		return err
	}
	datos, err := cliente.Data()
	if err != nil {
		return err
	}
	if _, err := datos.Write(mensaje); err != nil {
		return err
	}
	// DATA confirma la aceptación; un fallo al cerrar la sesión no debe causar otro envío.
	return datos.Close()
}

func mensajeSMTP(de, para, asunto, cuerpo string, adjuntos []Adjunto) ([]byte, error) {
	var mensaje bytes.Buffer
	partes := multipart.NewWriter(&mensaje)
	tipo := mime.FormatMediaType("multipart/mixed", map[string]string{"boundary": partes.Boundary()})
	fmt.Fprintf(&mensaje, "Date: %s\r\nFrom: %s\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: %s\r\n\r\n",
		time.Now().UTC().Format(time.RFC1123Z), (&mail.Address{Address: de}).String(), (&mail.Address{Address: para}).String(),
		mime.QEncoding.Encode("UTF-8", asunto), tipo)
	if err := escribirParte(partes, "", "text/plain; charset=UTF-8", []byte(cuerpo)); err != nil {
		return nil, err
	}
	for _, adjunto := range adjuntos {
		if err := escribirParte(partes, adjunto.Nombre, adjunto.Tipo, adjunto.Datos); err != nil {
			return nil, err
		}
	}
	if err := partes.Close(); err != nil {
		return nil, err
	}
	return mensaje.Bytes(), nil
}

func escribirParte(partes *multipart.Writer, nombre, tipo string, datos []byte) error {
	cabecera := make(textproto.MIMEHeader)
	cabecera.Set("Content-Type", tipo)
	cabecera.Set("Content-Transfer-Encoding", "base64")
	if nombre != "" {
		cabecera.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": nombre}))
	}
	parte, err := partes.CreatePart(cabecera)
	if err != nil {
		return err
	}
	codificado := base64.StdEncoding.EncodeToString(datos)
	for len(codificado) > 76 {
		if _, err := io.WriteString(parte, codificado[:76]+"\r\n"); err != nil {
			return err
		}
		codificado = codificado[76:]
	}
	_, err = io.WriteString(parte, codificado)
	return err
}
