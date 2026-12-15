package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"net/textproto"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/OsirisRoman/sri-ecuador-go/comprobante"
)

type envioDePrueba struct {
	para, asunto string
	adjuntos     []Adjunto
	llamadas     int
	err          error
}

func (e *envioDePrueba) Enviar(para, asunto, _ string, adjuntos []Adjunto) error {
	e.para, e.asunto, e.adjuntos = para, asunto, adjuntos
	e.llamadas++
	return e.err
}

func solicitudDeEntrega(t *testing.T, correo string, ambiente comprobante.Ambiente) (Solicitud, string) {
	t.Helper()
	cfg, cliente, _ := clienteDePruebaEnAmbiente(t, ambiente)
	r := emitir(t.Context(), cfg, cliente, solicitudDePrueba())
	exigirAutorizada(t, r, "10.75")
	return Solicitud{Accion: "entregar", XMLAutorizado: r.XMLAutorizado, Correo: correo}, r.ClaveAcceso
}

func TestEntregarAdjuntaXmlYPdf(t *testing.T) {
	s, clave := solicitudDeEntrega(t, "yo@example.com", comprobante.Pruebas)
	envio := &envioDePrueba{}
	r := entregar(s, envio, comprobante.Pruebas, []string{s.Correo})
	if !r.Enviado || r.Error != nil || envio.llamadas != 1 || envio.para != s.Correo || !strings.Contains(envio.asunto, "001-002-000000001") {
		t.Fatalf("No se entregó al destinatario con el número de factura: %+v", r)
	}
	if len(envio.adjuntos) != 2 {
		t.Fatalf("Se esperaban dos adjuntos, llegaron %d", len(envio.adjuntos))
	}
	xml, pdf := envio.adjuntos[0], envio.adjuntos[1]
	if xml.Nombre != clave+".xml" || xml.Tipo != "application/xml" || string(xml.Datos) != s.XMLAutorizado {
		t.Fatal("El adjunto debe conservar el XML autorizado original")
	}
	if pdf.Nombre != clave+".pdf" || pdf.Tipo != "application/pdf" || !bytes.HasPrefix(pdf.Datos, []byte("%PDF")) {
		t.Fatal("El segundo adjunto debe ser un PDF con el nombre fiscal")
	}
}

func TestEntregarPruebasFueraDeLista(t *testing.T) {
	envio := &envioDePrueba{}
	r := entregar(Solicitud{Correo: "otro@example.com"}, envio, comprobante.Pruebas, []string{"yo@example.com"})
	exigirError(t, r, "validacion")
	if envio.llamadas != 0 {
		t.Fatal("Se llamó al enviador con un correo fuera de la lista")
	}
}

func TestRideDevuelvePdf(t *testing.T) {
	s, _ := solicitudDeEntrega(t, "yo@example.com", comprobante.Pruebas)
	s.Accion = "ride"
	s.Correo = ""
	t.Setenv("SRI_AMBIENTE", "pruebas")
	t.Setenv("SRI_SECRETO", "")
	runtime := runtimeLambda{}
	r := runtime.despachar(t.Context(), s)
	pdf, err := base64.StdEncoding.DecodeString(r.RideBase64)
	if r.Error != nil || r.Enviado || err != nil || !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatalf("Se esperaba un RIDE válido sin enviar correo: error Lambda=%v, error base64=%v", r.Error, err)
	}

	t.Setenv("SRI_AMBIENTE", "produccion")
	exigirError(t, runtime.despachar(t.Context(), s), "validacion")
}

func TestEntregarPruebasDentroDeLista(t *testing.T) {
	s, _ := solicitudDeEntrega(t, "YO@example.com", comprobante.Pruebas)
	envio := &envioDePrueba{}
	if r := entregar(s, envio, comprobante.Pruebas, []string{"yo@example.com"}); !r.Enviado || envio.llamadas != 1 {
		t.Fatalf("La lista debe admitir variaciones de mayúsculas: %+v", r)
	}
}

func TestEntregarPruebasSinListaBloquea(t *testing.T) {
	envio := &envioDePrueba{}
	for _, lista := range [][]string{nil, {}, {" ", ""}} {
		r := entregar(Solicitud{Correo: "yo@example.com"}, envio, comprobante.Pruebas, lista)
		exigirError(t, r, "configuracion")
	}
	if envio.llamadas != 0 {
		t.Fatal("La Lambda de pruebas debe bloquear todo envío sin destinatarios permitidos")
	}
}

func TestEntregarProduccionIgnoraLista(t *testing.T) {
	s, _ := solicitudDeEntrega(t, "yo@example.com", comprobante.Produccion)
	envio := &envioDePrueba{}
	if r := entregar(s, envio, comprobante.Produccion, nil); !r.Enviado || envio.llamadas != 1 {
		t.Fatalf("La entrega de producción no debe requerir lista: %+v", r)
	}
}

func TestEntregarFalloSmtp(t *testing.T) {
	s, _ := solicitudDeEntrega(t, "yo@example.com", comprobante.Produccion)
	casos := []struct {
		tipo string
		err  error
	}{
		{"configuracion", fmt.Errorf("AUTH: %w", &textproto.Error{Code: 535, Msg: "Credenciales inválidas"})},
		{"validacion", &textproto.Error{Code: 550, Msg: "Buzón inexistente"}},
		{"transitorio", &textproto.Error{Code: 451, Msg: "Servicio temporalmente ocupado"}},
		{"transitorio", errors.New("SMTP no disponible")},
	}
	for _, caso := range casos {
		envio := &envioDePrueba{err: caso.err}
		r := entregar(s, envio, comprobante.Produccion, nil)
		exigirError(t, r, caso.tipo)
		if r.Enviado || envio.llamadas != 1 {
			t.Fatalf("SMTP falló y la entrega no se debe confirmar: %+v", r)
		}
	}
}

func TestEntregarRechazaOtroAmbiente(t *testing.T) {
	for _, ambiente := range []comprobante.Ambiente{comprobante.Pruebas, comprobante.Produccion} {
		otro := comprobante.Pruebas
		if ambiente == comprobante.Pruebas {
			otro = comprobante.Produccion
		}
		s, _ := solicitudDeEntrega(t, "yo@example.com", ambiente)
		envio := &envioDePrueba{}
		r := entregar(s, envio, otro, []string{s.Correo})
		exigirError(t, r, "validacion")
		if envio.llamadas != 0 {
			t.Fatal("Una factura de otro ambiente nunca debe llegar al enviador")
		}
	}
}

func TestEntregarRechazaXMLSinAutorizacion(t *testing.T) {
	envio := &envioDePrueba{}
	exigirError(t, entregar(Solicitud{Correo: "yo@example.com", XMLAutorizado: "<factura/>"}, envio, comprobante.Produccion, nil), "validacion")
	if envio.llamadas != 0 {
		t.Fatal("Se intentó entregar un XML sin autorización")
	}
}

func TestMensajeSMTPConservaElContenidoDeLosAdjuntos(t *testing.T) {
	datos := bytes.Repeat([]byte("XML y PDF"), 40)
	mensaje, err := mensajeSMTP("emisor@example.com", "yo@example.com", "Facturación", "Su factura está adjunta.",
		[]Adjunto{{Nombre: "factura.xml", Tipo: "application/xml", Datos: datos}})
	if err != nil {
		t.Fatal(err)
	}
	m, err := mail.ReadMessage(bytes.NewReader(mensaje))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.Header.Date(); err != nil {
		t.Fatalf("El mensaje debe llevar una fecha RFC 5322 válida: %v", err)
	}
	asunto, err := new(mime.WordDecoder).DecodeHeader(m.Header.Get("Subject"))
	if err != nil || asunto != "Facturación" {
		t.Fatalf("El asunto perdió la codificación UTF-8: %q, %v", asunto, err)
	}
	tipo, params, err := mime.ParseMediaType(m.Header.Get("Content-Type"))
	if err != nil || tipo != "multipart/mixed" {
		t.Fatalf("Se esperaba multipart/mixed: %q, %v", tipo, err)
	}
	partes := multipart.NewReader(m.Body, params["boundary"])
	cuerpo, err := partes.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	texto, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, cuerpo))
	if err != nil || string(texto) != "Su factura está adjunta." {
		t.Fatalf("Cuerpo inválido: %q, %v", texto, err)
	}
	adjunto, err := partes.NextPart()
	if err != nil || adjunto.FileName() != "factura.xml" || adjunto.Header.Get("Content-Type") != "application/xml" {
		t.Fatalf("Adjunto MIME inválido: %v", err)
	}
	copia, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, adjunto))
	if err != nil || !bytes.Equal(datos, copia) {
		t.Fatal("La codificación MIME alteró el adjunto")
	}
}

func TestBarrerHastaQueNoQuedan(t *testing.T) {
	var llamadas atomic.Int32
	servidor := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Method != http.MethodPost || req.URL.Path != "/api/facturas/barrido" || req.Header.Get("Authorization") != "Bearer prueba" {
			t.Errorf("Petición de barrido inesperada: %s %s", req.Method, req.URL.Path)
		}
		fmt.Fprintf(w, `{"quedan":%t}`, llamadas.Add(1) < 3)
	}))
	defer servidor.Close()
	r := barrer(t.Context(), servidor.URL, "prueba", servidor.Client(), time.Second)
	if r.Error != nil || llamadas.Load() != 3 {
		t.Fatalf("Se esperaban tres llamadas: %d, %+v", llamadas.Load(), r)
	}
}

func TestBarrerSeDetieneAlFallar(t *testing.T) {
	var llamadas atomic.Int32
	servidor := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		llamadas.Add(1)
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer servidor.Close()
	exigirError(t, barrer(t.Context(), servidor.URL, "prueba", servidor.Client(), time.Second), "transitorio")
	if llamadas.Load() != 1 {
		t.Fatalf("Un error de HTTP debe detener el barrido: %d llamadas", llamadas.Load())
	}
}

func TestBarrerRechazaConexionSinTLS(t *testing.T) {
	var llamadas atomic.Int32
	servidor := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		llamadas.Add(1)
		io.WriteString(w, `{"quedan":false}`)
	}))
	defer servidor.Close()

	r := barrer(t.Context(), servidor.URL, "prueba", servidor.Client(), time.Second)
	if llamadas.Load() != 0 {
		t.Fatal("El barrido no debe enviar el token por HTTP")
	}
	exigirError(t, r, "configuracion")
}

func TestBarrerRespetaLimite(t *testing.T) {
	var llamadas atomic.Int32
	servidor := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		llamadas.Add(1)
		select {
		case <-req.Context().Done():
		case <-time.After(5 * time.Millisecond):
			io.WriteString(w, `{"quedan":true}`)
		}
	}))
	defer servidor.Close()
	inicio := time.Now()
	r := barrer(t.Context(), servidor.URL, "prueba", servidor.Client(), 50*time.Millisecond)
	if r.Error != nil || llamadas.Load() < 1 || llamadas.Load() >= 100 || time.Since(inicio) >= time.Second {
		t.Fatalf("El límite debe detener el barrido: %d llamadas en %v, %+v", llamadas.Load(), time.Since(inicio), r)
	}
}

func TestBarrerNoSigueRedirecciones(t *testing.T) {
	var accesos atomic.Int32
	destino := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		accesos.Add(1)
		io.WriteString(w, `{"quedan":false}`)
	}))
	defer destino.Close()
	origen := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		http.Redirect(w, req, destino.URL, http.StatusTemporaryRedirect)
	}))
	defer origen.Close()
	exigirError(t, barrer(t.Context(), origen.URL, "prueba", origen.Client(), time.Second), "transitorio")
	if accesos.Load() != 0 {
		t.Fatal("El token de barrido no debe salir hacia una redirección")
	}
}

func TestHandlerAccionDesconocida(t *testing.T) {
	r, err := handler(t.Context(), Solicitud{Accion: "desconocida"})
	if err != nil {
		t.Fatalf("El handler devolvió un error de ejecución: %v", err)
	}
	exigirError(t, r, "validacion")
}

func TestHandlerBarrerReutilizaSecretoSinCargarFirma(t *testing.T) {
	var llamadas atomic.Int32
	pos := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		llamadas.Add(1)
		if req.Header.Get("Authorization") != "Bearer prueba" {
			t.Error("No llegó el token de barrido")
		}
		io.WriteString(w, `{"quedan":false}`)
	}))
	defer pos.Close()
	t.Setenv("SRI_SECRETO", "secreto-de-prueba")
	t.Setenv("POS_URL", pos.URL)
	lecturas := 0
	runtime := runtimeLambda{
		clienteBarrido: *pos.Client(),
		leerSecreto: func(_ context.Context, nombre string) (secretoLambda, *ErrorLambda) {
			lecturas++
			if nombre != "secreto-de-prueba" {
				t.Errorf("Nombre inesperado del secreto: %q", nombre)
			}
			return secretoLambda{P12: "base64 inválido", PosBarridoToken: "prueba"}, nil
		},
	}
	for range 2 {
		if r := runtime.despachar(t.Context(), Solicitud{Accion: "barrer"}); r.Error != nil {
			t.Fatalf("El barrido debe funcionar sin poder cargar la firma: %+v", r)
		}
	}
	if lecturas != 1 || llamadas.Load() != 2 {
		t.Fatalf("Se esperaban una lectura del secreto y dos peticiones: %d y %d", lecturas, llamadas.Load())
	}
}
