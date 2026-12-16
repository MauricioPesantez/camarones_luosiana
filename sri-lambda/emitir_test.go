package main

import (
	"bytes"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	sri "github.com/OsirisRoman/sri-ecuador-go"
	"github.com/OsirisRoman/sri-ecuador-go/comprobante"
	"github.com/OsirisRoman/sri-ecuador-go/sritest"
	"github.com/OsirisRoman/sri-ecuador-go/ws"
	"github.com/OsirisRoman/sri-ecuador-go/xades"
)

func TestEmitirCedulaEfectivo(t *testing.T) {
	cfg, cliente, _ := clienteDePrueba(t)
	r := emitir(t.Context(), cfg, cliente, solicitudDePrueba())
	exigirAutorizada(t, r, "10.75")
}

func TestEmitirCortesiaEnCero(t *testing.T) {
	cfg, cliente, _ := clienteDePrueba(t)
	s := solicitudDePrueba()
	s.Lineas = []Linea{{Codigo: "P03", Descripcion: "Cortesía", Cantidad: "1", PrecioUnitario: "3.50", Descuento: "3.50"}}
	s.Pagos[0].Total = "0.00"
	exigirAutorizada(t, emitir(t.Context(), cfg, cliente, s), "0.00")
}

func TestClaveDeterminista(t *testing.T) {
	cfg, _, _ := clienteDePrueba(t)
	s := solicitudDePrueba()
	f, err := armarFactura(cfg, s)
	if err != nil {
		t.Fatal(err)
	}
	original, err := f.XML()
	if err != nil {
		t.Fatal(err)
	}
	for range 12 {
		otra, err := armarFactura(cfg, s)
		if err != nil {
			t.Fatal(err)
		}
		xml, err := otra.XML()
		if err != nil || !bytes.Equal(original, xml) {
			t.Fatalf("La misma solicitud produjo otro XML: %v", err)
		}
	}
	s.CodigoNumerico = "00000043"
	otra, err := armarFactura(cfg, s)
	if err != nil {
		t.Fatal(err)
	}
	if otra.InfoTributaria.ClaveAcceso == f.InfoTributaria.ClaveAcceso {
		t.Fatal("El código numérico distinto debe cambiar la clave")
	}
}

func TestEmitirDosVecesMismaClave(t *testing.T) {
	cfg, cliente, sim := clienteDePrueba(t)
	s := solicitudDePrueba()
	primera := emitir(t.Context(), cfg, cliente, s)
	exigirAutorizada(t, primera, "10.75")
	original, ok := sim.Registrado(primera.ClaveAcceso)
	if !ok {
		t.Fatal("Falta el primer XML en el simulador")
	}

	segunda := emitir(t.Context(), cfg, cliente, s)
	exigirAutorizada(t, segunda, "10.75")
	registrado, ok := sim.Registrado(segunda.ClaveAcceso)
	if segunda.ClaveAcceso != primera.ClaveAcceso || !ok || !bytes.Equal(original, registrado) {
		t.Fatal("El reintento debe conservar la clave y el primer XML recibido")
	}
}

func TestCorteDespuesDeRecibir(t *testing.T) {
	cfg, cliente, sim := clienteDePrueba(t)
	s := solicitudDePrueba()
	sim.FallarProximas(0)
	primera := emitir(t.Context(), cfg, cliente, s)
	exigirError(t, primera, "transitorio")
	original, ok := sim.Registrado(primera.ClaveAcceso)
	if !ok {
		t.Fatal("El simulador debe registrar la factura antes de cortar la conexión")
	}
	if recepciones, _ := sim.Peticiones(); recepciones != 1 {
		t.Fatalf("La primera invocación debía enviar una vez, envió %d", recepciones)
	}

	segunda := emitir(t.Context(), cfg, cliente, s)
	exigirAutorizada(t, segunda, "10.75")
	registrado, ok := sim.Registrado(segunda.ClaveAcceso)
	if segunda.ClaveAcceso != primera.ClaveAcceso || !ok || !bytes.Equal(original, registrado) {
		t.Fatal("La recuperación debe autorizar el comprobante original")
	}
}

func TestConsultarMientrasEnProceso(t *testing.T) {
	cfg, cliente, sim := clienteDePrueba(t)
	s := solicitudDePrueba()
	sim.ConsultasEnProceso = 3
	primera := emitir(t.Context(), cfg, cliente, s)
	enProceso := consultar(t.Context(), cfg, cliente, s)
	if primera.Estado != "EN_PROCESO" || enProceso.Estado != "EN_PROCESO" || enProceso.ClaveAcceso != primera.ClaveAcceso {
		t.Fatalf("Se esperaba la misma factura en proceso: %+v / %+v", primera, enProceso)
	}
	autorizada := consultar(t.Context(), cfg, cliente, s)
	exigirAutorizada(t, autorizada, "10.75")
	if recepciones, _ := sim.Peticiones(); recepciones != 1 {
		t.Fatalf("Se esperaba una sola recepción, hubo %d", recepciones)
	}
}

func TestMismaClaveOtroDocumento(t *testing.T) {
	cfg, cliente, _ := clienteDePrueba(t)
	s := solicitudDePrueba()
	primera := emitir(t.Context(), cfg, cliente, s)
	exigirAutorizada(t, primera, "10.75")
	s.Lineas[0].Descripcion = "Otro plato del mismo precio"

	for _, r := range []Respuesta{emitir(t.Context(), cfg, cliente, s), consultar(t.Context(), cfg, cliente, s)} {
		if r.Estado != "DISCREPANCIA" || r.ClaveAcceso != primera.ClaveAcceso || r.XMLAutorizado != "" ||
			len(r.Mensajes) == 0 || !strings.Contains(r.Mensajes[0].Mensaje, "otro comprobante") {
			t.Fatalf("Se esperaba una discrepancia sin XML autorizado: %+v", r)
		}
	}
}

func TestMapearRecepcion(t *testing.T) {
	corte := errors.New("corte")
	confirmada := mapear(&sri.Resultado{Estado: sri.EstadoRecibido}, corte)
	if confirmada.Estado != "EN_PROCESO" || confirmada.Error != nil {
		t.Fatalf("La recepción confirmada debe conservarse: %+v", confirmada)
	}
	exigirError(t, mapear(&sri.Resultado{Estado: sri.EstadoFirmado}, corte), "transitorio")
	exigirError(t, mapear(nil, corte), "transitorio")
	sinVerificar := mapear(&sri.Resultado{Estado: sri.EstadoAutorizado}, nil)
	if sinVerificar.Estado != "EN_PROCESO" || sinVerificar.XMLAutorizado != "" {
		t.Fatalf("La autorización requiere verificación: %+v", sinVerificar)
	}
}

func TestErrorDePreparacion(t *testing.T) {
	casos := []struct {
		nombre string
		err    error
		tipo   string
	}{
		{"XML demasiado grande", fmt.Errorf("%w (327681 bytes)", ws.ErrTamano), "validacion"},
		{"firma", errors.New("falló la firma"), "validacion"},
		{"certificado", sri.ErrSinCertificado, "configuracion"},
		{"ambiente", fmt.Errorf("ambiente de emisión: %w", sri.ErrAmbiente), "configuracion"},
		{"emisor", fmt.Errorf("emisor configurado: %w", sri.ErrEmisor), "configuracion"},
	}
	for _, caso := range casos {
		t.Run(caso.nombre, func(t *testing.T) {
			respuesta := errorDePreparacion(caso.err)
			exigirError(t, respuesta, caso.tipo)
			if respuesta.Error.Mensaje != caso.err.Error() {
				t.Fatalf("El mensaje debe conservar la causa: %+v", respuesta.Error)
			}
		})
	}
}

func TestPagosNoCuadran(t *testing.T) {
	cfg, cliente, sim := clienteDePrueba(t)
	s := solicitudDePrueba()
	s.Pagos[0].Total = "10.00"
	exigirError(t, emitir(t.Context(), cfg, cliente, s), "validacion")
	if recepciones, consultas := sim.Peticiones(); recepciones != 0 || consultas != 0 {
		t.Fatalf("La solicitud inválida llegó al SRI: %d recepciones, %d consultas", recepciones, consultas)
	}
}

func TestLeyendaRimpe(t *testing.T) {
	cfg, cliente, _ := clienteDePrueba(t)
	r := emitir(t.Context(), cfg, cliente, solicitudDePrueba())
	exigirAutorizada(t, r, "10.75")
	if !strings.Contains(r.XMLAutorizado, "CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE") {
		t.Fatal("El XML autorizado debe incluir la leyenda RIMPE")
	}
}

func TestDireccionCompradorOpcional(t *testing.T) {
	cfg, cliente, _ := clienteDePrueba(t)
	r := emitir(t.Context(), cfg, cliente, solicitudDePrueba())
	exigirAutorizada(t, r, "10.75")
	if strings.Contains(r.XMLAutorizado, "<direccionComprador>") {
		t.Fatal("Sin dirección, el XML no debe incluir direccionComprador")
	}

	cfg, cliente, _ = clienteDePrueba(t)
	s := solicitudDePrueba()
	s.Comprador.Direccion = "Av. Loja 1-23 & Remigio Crespo"
	r = emitir(t.Context(), cfg, cliente, s)
	exigirAutorizada(t, r, "10.75")
	if !strings.Contains(r.XMLAutorizado, "<direccionComprador>Av. Loja 1-23 &amp; Remigio Crespo</direccionComprador>") {
		t.Fatal("El XML autorizado debe incluir la dirección del comprador escapada")
	}
}

func TestTelefonoCompradorEnInfoAdicional(t *testing.T) {
	cfg, cliente, _ := clienteDePrueba(t)
	s := solicitudDePrueba()
	s.Comprador.Telefono = "0991234567"
	s.InfoAdicional = map[string]string{"Teléfono": "no-debe-salir", "Orden": "#7"}
	r := emitir(t.Context(), cfg, cliente, s)
	exigirAutorizada(t, r, "10.75")
	if !strings.Contains(r.XMLAutorizado, `<campoAdicional nombre="Teléfono">0991234567</campoAdicional>`) || strings.Contains(r.XMLAutorizado, "no-debe-salir") {
		t.Fatal("El teléfono debe salir solo del comprador en la información adicional")
	}
}

func TestRechazaSolicitudesInvalidasAntesDeEnviar(t *testing.T) {
	cfg, cliente, sim := clienteDePrueba(t)
	casos := map[string]func(*Solicitud){
		"sin código numérico": func(s *Solicitud) { s.CodigoNumerico = "" },
		"fecha inválida":      func(s *Solicitud) { s.FechaEmision = "2026-02-30" },
		"sin correo":          func(s *Solicitud) { s.Comprador.Correo = "" },
		"consumidor final":    func(s *Solicitud) { s.Comprador.TipoIdentificacion = "07" },
		"importe mal formado": func(s *Solicitud) { s.Pagos[0].Total = "10,75" },
		"importe subcentavo":  func(s *Solicitud) { s.Pagos[0].Total = "10.751" },
		"pago negativo":       func(s *Solicitud) { s.Pagos[0].Total = "-1.00" },
		"método sin soporte":  func(s *Solicitud) { s.Pagos[0].FormaPago = "19" },
		"rechazo del SDK":     func(s *Solicitud) { s.Comprador.Identificacion = "123" },
	}
	for nombre, modificar := range casos {
		t.Run(nombre, func(t *testing.T) {
			s := solicitudDePrueba()
			modificar(&s)
			exigirError(t, emitir(t.Context(), cfg, cliente, s), "validacion")
		})
	}
	if recepciones, consultas := sim.Peticiones(); recepciones != 0 || consultas != 0 {
		t.Fatalf("Hubo tráfico al SRI para entradas inválidas: %d recepciones, %d consultas", recepciones, consultas)
	}
}

func clienteDePrueba(t *testing.T) (Config, *sri.Cliente, *sritest.Servidor) {
	t.Helper()
	return clienteDePruebaEnAmbiente(t, comprobante.Pruebas)
}

func clienteDePruebaEnAmbiente(t *testing.T, ambiente comprobante.Ambiente) (Config, *sri.Cliente, *sritest.Servidor) {
	t.Helper()
	cfg := Config{
		RUC: "1700000001001", RazonSocial: "Emisor de prueba", NombreComercial: "Local de prueba",
		DirMatriz: "Calle de Prueba 1", DirEstablecimiento: "Calle de Prueba 2",
		ContribuyenteRimpe: comprobante.RimpeNegocioPopular, ObligadoContabilidad: "NO",
		Ambiente: ambiente,
	}
	cert, err := sritest.CertificadoDePrueba()
	if err != nil {
		t.Fatal(err)
	}
	sim := sritest.Nuevo()
	t.Cleanup(sim.Cerrar)
	cliente, err := sri.Nuevo(sri.Config{
		Ambiente: cfg.Ambiente, RUC: cfg.RUC, Certificado: cert, Algoritmo: xades.SHA1,
		Servicios: ws.Nuevo(cfg.Ambiente, ws.ConEndpoints(sim.Endpoints()), ws.ConReintentos(ws.Reintentos{Intentos: 1})),
		Espera:    sri.Espera{Inicial: time.Millisecond, Intervalo: time.Millisecond, Consultas: 2},
	})
	if err != nil {
		t.Fatal(err)
	}
	return cfg, cliente, sim
}

func solicitudDePrueba() Solicitud {
	return Solicitud{
		Accion: "emitir", Estab: "001", PtoEmi: "002", Secuencial: "000000001",
		FechaEmision: comprobante.Hoy().Time().Format(time.DateOnly), CodigoNumerico: "00000042",
		Comprador: Comprador{TipoIdentificacion: "05", Identificacion: "1710034065", RazonSocial: "Cliente de prueba", Correo: "cliente@example.com"},
		Lineas: []Linea{
			{Codigo: "P01", Descripcion: "Encebollado", Cantidad: "2", PrecioUnitario: "4.50", Descuento: "0.00"},
			{Codigo: "P02", Descripcion: "Jugo de piña & limón", Cantidad: "1", PrecioUnitario: "1.75", Descuento: "0.00"},
		},
		Pagos:         []Pago{{FormaPago: "01", Total: "10.75"}},
		InfoAdicional: map[string]string{"Orden": "#12", "Email": "cliente@example.com", "Referencia": "POS"},
	}
}

func exigirAutorizada(t *testing.T, r Respuesta, total string) {
	t.Helper()
	if r.Estado != "AUTORIZADO" || r.Error != nil || r.ImporteTotal != total ||
		len(r.ClaveAcceso) != 49 || !strings.Contains(r.XMLAutorizado, "<autorizacion>") {
		t.Fatalf("Se esperaba la autorización completa por %s, estado %q, total %q, mensajes %+v, error %+v",
			total, r.Estado, r.ImporteTotal, r.Mensajes, r.Error)
	}
	if _, err := time.Parse(time.RFC3339, r.FechaAutorizacion); err != nil {
		t.Fatalf("Fecha de autorización inválida: %v", err)
	}
}

func exigirError(t *testing.T, r Respuesta, tipo string) {
	t.Helper()
	if r.Error == nil || r.Error.Tipo != tipo || r.Estado != "" || r.XMLAutorizado != "" {
		t.Fatalf("Se esperaba error %q sin estado fiscal, estado %q, error %+v", tipo, r.Estado, r.Error)
	}
}
