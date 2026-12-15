package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	sri "github.com/OsirisRoman/sri-ecuador-go"
	"github.com/OsirisRoman/sri-ecuador-go/certificado"
	"github.com/OsirisRoman/sri-ecuador-go/comprobante"
	"github.com/OsirisRoman/sri-ecuador-go/xades"
	"github.com/aws/aws-lambda-go/lambda"
	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/secretsmanager"
	"github.com/aws/smithy-go"
)

type secretoLambda struct {
	P12              string `json:"p12"`
	P12Password      string `json:"p12Password"`
	GmailUsuario     string `json:"gmailUsuario"`
	GmailAppPassword string `json:"gmailAppPassword"`
	PosBarridoToken  string `json:"posBarridoToken"`
}

type runtimeLambda struct {
	mu             sync.Mutex
	leerSecreto    func(context.Context, string) (secretoLambda, *ErrorLambda)
	secreto        *secretoLambda
	certificado    *certificado.Certificado
	cliente        *sri.Cliente
	clienteBarrido http.Client
}

var runtimeFacturas = runtimeLambda{leerSecreto: cargarSecreto}

func main() {
	lambda.Start(handler)
}

func handler(ctx context.Context, s Solicitud) (Respuesta, error) {
	return runtimeFacturas.despachar(ctx, s), nil
}

func (l *runtimeLambda) despachar(ctx context.Context, s Solicitud) Respuesta {
	switch s.Accion {
	case "emitir", "consultar", "entregar", "ride", "barrer":
	default:
		return fallo("validacion", "La acción solicitada no es válida")
	}

	if s.Accion == "barrer" {
		secreto, err := l.obtenerSecreto(ctx)
		if err != nil {
			return Respuesta{Error: err}
		}
		return barrer(ctx, os.Getenv("POS_URL"), secreto.PosBarridoToken, &l.clienteBarrido, 50*time.Second)
	}

	var ambiente comprobante.Ambiente
	switch strings.ToLower(strings.TrimSpace(os.Getenv("SRI_AMBIENTE"))) {
	case "pruebas":
		ambiente = comprobante.Pruebas
	case "produccion":
		ambiente = comprobante.Produccion
	default:
		return fallo("configuracion", "SRI_AMBIENTE debe ser pruebas o produccion")
	}
	if s.Accion == "ride" {
		pdf, _, err := generarRide([]byte(s.XMLAutorizado), ambiente)
		if err != nil {
			return fallo("validacion", err.Error())
		}
		return Respuesta{RideBase64: base64.StdEncoding.EncodeToString(pdf)}
	}
	secreto, err := l.obtenerSecreto(ctx)
	if err != nil {
		return Respuesta{Error: err}
	}
	if s.Accion == "entregar" {
		if !direccionValida(secreto.GmailUsuario) || strings.TrimSpace(secreto.GmailAppPassword) == "" {
			return fallo("configuracion", "El secreto debe contener un usuario y una contraseña de aplicación de Gmail válidos")
		}
		envio := gmailEnviador{usuario: secreto.GmailUsuario, contrasena: secreto.GmailAppPassword}
		return entregar(s, envio, ambiente, strings.Split(os.Getenv("CORREOS_PERMITIDOS"), ","))
	}

	cfg := Config{
		Ambiente: ambiente, RUC: os.Getenv("SRI_EMISOR_RUC"),
		RazonSocial: os.Getenv("SRI_EMISOR_RAZON_SOCIAL"), NombreComercial: os.Getenv("SRI_EMISOR_NOMBRE_COMERCIAL"),
		DirMatriz: os.Getenv("SRI_EMISOR_DIR_MATRIZ"), DirEstablecimiento: os.Getenv("SRI_EMISOR_DIR_ESTABLECIMIENTO"),
		ContribuyenteRimpe: os.Getenv("SRI_EMISOR_CONTRIBUYENTE_RIMPE"), ObligadoContabilidad: os.Getenv("SRI_EMISOR_OBLIGADO_CONTABILIDAD"),
	}
	if comprobante.ValidarRUC(cfg.RUC) != nil || strings.TrimSpace(cfg.RazonSocial) == "" ||
		strings.TrimSpace(cfg.DirMatriz) == "" || strings.TrimSpace(cfg.DirEstablecimiento) == "" ||
		cfg.ContribuyenteRimpe != comprobante.RimpeNegocioPopular || cfg.ObligadoContabilidad != "NO" {
		return fallo("configuracion", "La configuración del emisor RIMPE está incompleta o no es válida")
	}
	cliente, errCliente := l.clienteDeEmision(cfg, secreto)
	if errCliente != nil {
		return fallo("configuracion", errCliente.Error())
	}
	if s.Accion == "consultar" {
		return consultar(ctx, cfg, cliente, s)
	}
	return emitir(ctx, cfg, cliente, s)
}

func (l *runtimeLambda) obtenerSecreto(ctx context.Context) (*secretoLambda, *ErrorLambda) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.secreto == nil {
		nombre := strings.TrimSpace(os.Getenv("SRI_SECRETO"))
		if nombre == "" {
			return nil, &ErrorLambda{Tipo: "configuracion", Mensaje: "Falta configurar SRI_SECRETO"}
		}
		secreto, err := l.leerSecreto(ctx, nombre)
		if err != nil {
			return nil, err
		}
		l.secreto = &secreto
	}
	return l.secreto, nil
}

func cargarSecreto(ctx context.Context, nombre string) (secretoLambda, *ErrorLambda) {
	ctx, cancelar := context.WithTimeout(ctx, 6*time.Second)
	defer cancelar()
	cfg, err := awsconfig.LoadDefaultConfig(ctx)
	if err != nil || cfg.Region == "" {
		return secretoLambda{}, &ErrorLambda{Tipo: "configuracion", Mensaje: "No se pudo configurar el cliente de AWS"}
	}
	datos, err := secretsmanager.NewFromConfig(cfg).GetSecretValue(ctx, &secretsmanager.GetSecretValueInput{
		SecretId: aws.String(nombre),
	})
	if err != nil {
		var api smithy.APIError
		if errors.As(err, &api) {
			switch api.ErrorCode() {
			case "AccessDeniedException", "ResourceNotFoundException", "DecryptionFailure", "InvalidParameterException", "InvalidRequestException":
				return secretoLambda{}, &ErrorLambda{Tipo: "configuracion", Mensaje: "No se puede usar el secreto de facturación: " + api.ErrorCode()}
			}
		}
		return secretoLambda{}, &ErrorLambda{Tipo: "transitorio", Mensaje: "No se pudo leer el secreto de facturación"}
	}
	var s secretoLambda
	if datos.SecretString == nil || json.Unmarshal([]byte(*datos.SecretString), &s) != nil {
		return secretoLambda{}, &ErrorLambda{Tipo: "configuracion", Mensaje: "El secreto de facturación debe contener un objeto JSON"}
	}
	return s, nil
}

func (l *runtimeLambda) clienteDeEmision(cfg Config, secreto *secretoLambda) (*sri.Cliente, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.cliente == nil {
		p12, err := base64.StdEncoding.DecodeString(secreto.P12)
		if err != nil || len(p12) == 0 {
			return nil, errors.New("El secreto debe contener el certificado .p12 en base64")
		}
		cert, err := certificado.Cargar(p12, secreto.P12Password)
		if err != nil {
			return nil, errors.New("No se pudo abrir el certificado .p12")
		}
		if ruc := cert.Resumen().RUC; ruc != "" && ruc != cfg.RUC {
			return nil, errors.New("El RUC del certificado no coincide con el RUC del emisor")
		}
		if err := cert.Vigente(time.Now()); err != nil {
			return nil, errors.New("El certificado de firma no está vigente")
		}
		cliente, err := sri.Nuevo(sri.Config{
			Ambiente: cfg.Ambiente, RUC: cfg.RUC, Certificado: cert, Algoritmo: xades.SHA1,
			Espera: sri.Espera{Inicial: time.Second, Intervalo: 2 * time.Second, IntervaloMaximo: 4 * time.Second, Consultas: 4},
		})
		if err != nil {
			return nil, fmt.Errorf("No se pudo configurar el cliente del SRI: %w", err)
		}
		l.certificado, l.cliente = cert, cliente
	} else if err := l.certificado.Vigente(time.Now()); err != nil {
		return nil, errors.New("El certificado de firma no está vigente")
	}
	return l.cliente, nil
}

func barrer(ctx context.Context, posURL, token string, cliente *http.Client, limite time.Duration) Respuesta {
	base, err := url.Parse(strings.TrimSpace(posURL))
	if err != nil || base.Hostname() == "" || base.Scheme != "https" ||
		base.User != nil || base.RawQuery != "" || base.Fragment != "" || strings.TrimSpace(token) == "" {
		return fallo("configuracion", "Se requiere una URL HTTPS del POS y el token de barrido")
	}
	destino := base.JoinPath("api", "facturas", "barrido").String()
	sinRedirecciones := *cliente
	sinRedirecciones.CheckRedirect = func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	}

	ciclo, cancelar := context.WithTimeout(ctx, limite)
	defer cancelar()
	for {
		quedan, err := pedirBarrido(ciclo, destino, strings.TrimSpace(token), &sinRedirecciones)
		if ctx.Err() == nil && errors.Is(ciclo.Err(), context.DeadlineExceeded) {
			return Respuesta{}
		}
		if err != nil {
			return fallo("transitorio", err.Error())
		}
		if !quedan {
			return Respuesta{}
		}
	}
}

func pedirBarrido(ctx context.Context, destino, token string, cliente *http.Client) (bool, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, destino, nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := cliente.Do(req)
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return false, fmt.Errorf("El POS devolvió HTTP %d durante el barrido", res.StatusCode)
	}
	var estado struct {
		Quedan *bool `json:"quedan"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&estado); err != nil || estado.Quedan == nil {
		return false, errors.New("La respuesta del barrido no contiene un estado válido")
	}
	return *estado.Quedan, nil
}

func fallo(tipo, mensaje string) Respuesta {
	return Respuesta{Error: &ErrorLambda{Tipo: tipo, Mensaje: mensaje}}
}
