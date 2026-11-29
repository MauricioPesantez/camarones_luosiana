// Prueba del caso del POS contra el ambiente de pruebas del SRI (celcer).
//
// MODO=celcer   usa el .p12 real (/secrets/firma.p12) y los servicios del SRI.
// MODO=simulador usa sritest y un certificado desechable (ensayo en seco).
//
// Cada caso tiene un secuencial fijo (SECUENCIAL_INICIAL + n). El XML firmado
// se guarda ANTES de enviar; si el programa se corta, al volver a correrlo se
// reenvía ese mismo XML con Reanudar (misma clave, sin duplicar).
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	sri "github.com/OsirisRoman/sri-ecuador-go"
	"github.com/OsirisRoman/sri-ecuador-go/certificado"
	"github.com/OsirisRoman/sri-ecuador-go/comprobante"
	"github.com/OsirisRoman/sri-ecuador-go/decimal"
	"github.com/OsirisRoman/sri-ecuador-go/factura"
	"github.com/OsirisRoman/sri-ecuador-go/ride"
	"github.com/OsirisRoman/sri-ecuador-go/sritest"
	"github.com/OsirisRoman/sri-ecuador-go/ws"
	"github.com/OsirisRoman/sri-ecuador-go/xades"
)

type caso struct {
	nombre    string
	algoritmo xades.Algoritmo
	armar     func(f *factura.Factura)
}

func linea(cod, desc, cant, precio string) factura.Detalle {
	return factura.LineaIVA(cod, desc, decimal.MustParse(cant), decimal.MustParse(precio), comprobante.IVA0)
}

func consumidorFinal(f *factura.Factura) {
	f.InfoFactura.TipoIdentificacionComprador = comprobante.IDConsumidorFinal
	f.InfoFactura.IdentificacionComprador = comprobante.IdentificacionConsumidorFinal
	f.InfoFactura.RazonSocialComprador = "CONSUMIDOR FINAL"
}

var casos = []caso{
	{"Consumidor final, efectivo, ñ y & (RSA-SHA1)", xades.SHA1, func(f *factura.Factura) {
		consumidorFinal(f)
		f.InfoFactura.Pagos = []comprobante.Pago{{FormaPago: comprobante.PagoSinSistemaFinanciero}}
		f.Detalles = []factura.Detalle{linea("P01", "Encebollado de pescado", "2", "4.50"), linea("P02", "Jugo de piña & naranjilla", "2", "1.75")}
	}},
	{"Cédula del titular, transferencia (RSA-SHA256)", xades.SHA256, func(f *factura.Factura) {
		f.InfoFactura.TipoIdentificacionComprador = comprobante.IDCedula
		f.InfoFactura.IdentificacionComprador = f.InfoTributaria.RUC[:10] // persona natural: RUC = cédula + 001
		f.InfoFactura.RazonSocialComprador = f.InfoTributaria.RazonSocial
		f.InfoFactura.Pagos = []comprobante.Pago{{FormaPago: comprobante.PagoOtrosSistFinanciero}}
		f.Detalles = []factura.Detalle{linea("P04", "Camarones apanados", "1", "12.00")}
	}},
	{"Cortesía total, factura en 0,00 (RSA-SHA1)", xades.SHA1, func(f *factura.Factura) {
		consumidorFinal(f)
		f.InfoFactura.Pagos = []comprobante.Pago{{FormaPago: comprobante.PagoSinSistemaFinanciero}}
		l := linea("P03", "Sopa del día (cortesía)", "1", "3.50")
		l.Descuento = decimal.MustParse("3.50")
		f.Detalles = []factura.Detalle{l}
	}},
}

func env(nombre string) string {
	v := strings.TrimSpace(os.Getenv(nombre))
	if v == "" {
		fallar("falta %s en celcer.env", nombre)
	}
	return v
}

func fallar(formato string, args ...any) {
	fmt.Fprintf(os.Stderr, "ERROR: "+formato+"\n", args...)
	os.Exit(1)
}

func main() {
	modo := os.Getenv("MODO")
	ruc := env("SRI_EMISOR_RUC")
	if comprobante.ValidarRUC(ruc) != nil || !strings.HasSuffix(ruc, "001") {
		fallar("SRI_EMISOR_RUC %q no parece un RUC de persona natural (13 dígitos terminados en 001)", ruc)
	}
	inicial, err := strconv.Atoi(env("SECUENCIAL_INICIAL"))
	if err != nil || inicial < 1 {
		fallar("SECUENCIAL_INICIAL debe ser un número mayor que 0")
	}

	var cert *certificado.Certificado
	var servicios *ws.Cliente
	espera := sri.Espera{}
	salida := "salida-" + modo
	switch modo {
	case "celcer":
		cert, err = certificado.CargarArchivo("/secrets/firma.p12", os.Getenv("SRI_P12_PASSWORD"))
		if err != nil {
			fallar("no se pudo abrir el .p12 (¿contraseña correcta?): %v", err)
		}
		r := cert.Resumen()
		fmt.Printf("Certificado: titular %q, emitido por %q, válido del %s al %s, RSA %d bits, RUC declarado %q\n",
			r.Titular, r.Emisor, r.Desde.Format("2006-01-02"), r.Hasta.Format("2006-01-02"), r.BitsRSA, r.RUC)
		if err := cert.Vigente(time.Now()); err != nil {
			fallar("certificado no vigente: %v", err)
		}
		if r.RUC != "" && r.RUC != ruc {
			fallar("el certificado declara el RUC %s y celcer.env dice %s", r.RUC, ruc)
		}
	case "simulador":
		cert, _ = sritest.CertificadoDePrueba()
		sim := sritest.Nuevo()
		defer sim.Cerrar()
		servicios = ws.Nuevo(comprobante.Pruebas, ws.ConEndpoints(sim.Endpoints()))
		espera = sri.Espera{Inicial: time.Millisecond, Intervalo: time.Millisecond, Consultas: 5}
	default:
		fallar("MODO debe ser celcer o simulador")
	}
	if err := os.MkdirAll(salida, 0o700); err != nil {
		fallar("%v", err)
	}

	clientes := map[xades.Algoritmo]*sri.Cliente{}
	for _, alg := range []xades.Algoritmo{xades.SHA1, xades.SHA256} {
		c, err := sri.Nuevo(sri.Config{Ambiente: comprobante.Pruebas, Certificado: cert, RUC: ruc, Algoritmo: alg, Servicios: servicios, Espera: espera})
		if err != nil {
			fallar("%v", err)
		}
		clientes[alg] = c
	}

	for i, c := range casos {
		sec := fmt.Sprintf("%09d", inicial+i)
		base := filepath.Join(salida, fmt.Sprintf("caso%d-%s", i+1, sec))
		fmt.Printf("\n== Caso %d: %s — %s-%s-%s\n", i+1, c.nombre, env("SRI_EMISOR_ESTAB"), env("SRI_EMISOR_PTO_EMI"), sec)
		if _, err := os.Stat(base + ".autorizado.xml"); err == nil {
			fmt.Println("   ya estaba AUTORIZADO; se omite")
			continue
		}
		emitir(clientes[c.algoritmo], c, sec, base, ruc)
	}
	fmt.Printf("\nArchivos en %s/\n", salida)
}

func emitir(cli *sri.Cliente, c caso, sec, base, ruc string) {
	ctx, cancelar := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancelar()

	firmado, err := os.ReadFile(base + ".firmado.xml")
	if err == nil {
		fmt.Println("   reanudando con el XML firmado guardado (misma clave)")
	} else {
		dir := env("SRI_EMISOR_DIR_MATRIZ")
		f := &factura.Factura{
			InfoTributaria: comprobante.InfoTributaria{
				Ambiente: comprobante.Pruebas, RazonSocial: env("SRI_EMISOR_RAZON_SOCIAL"), NombreComercial: os.Getenv("SRI_EMISOR_NOMBRE_COMERCIAL"),
				RUC: ruc, Estab: env("SRI_EMISOR_ESTAB"), PtoEmi: env("SRI_EMISOR_PTO_EMI"), Secuencial: sec,
				DirMatriz: dir, ContribuyenteRimpe: env("SRI_EMISOR_CONTRIBUYENTE_RIMPE"),
			},
			InfoFactura: factura.InfoFactura{
				FechaEmision: comprobante.Hoy(), DirEstablecimiento: env("SRI_EMISOR_DIR_ESTABLECIMIENTO"),
				ObligadoContabilidad: env("SRI_EMISOR_OBLIGADO_CONTABILIDAD"),
			},
		}
		c.armar(f)
		f.Calcular()
		if _, err := f.GenerarClaveAcceso(""); err != nil {
			fallar("clave de acceso: %v", err)
		}
		prep, err := cli.Preparar(f)
		var ev *sri.ErrorValidacion
		if errors.As(err, &ev) {
			fmt.Println("   rechazado localmente, no se envió:", ev.Hallazgos.Error())
			return
		} else if err != nil {
			fmt.Println("   no se pudo firmar, no se envió:", err)
			return
		}
		firmado = prep.XMLFirmado
		if err := os.WriteFile(base+".firmado.xml", firmado, 0o600); err != nil {
			fallar("no se pudo guardar el XML firmado; no se envía: %v", err)
		}
		fmt.Printf("   importe %s, clave %s\n", f.InfoFactura.ImporteTotal, f.InfoTributaria.ClaveAcceso)
	}

	res, err := cli.Reanudar(ctx, firmado, nil)
	if res == nil {
		fmt.Println("   ESTADO DESCONOCIDO (sin respuesta):", err)
		fmt.Println("   → vuelva a correr el script: reenvía el mismo XML")
		return
	}
	fmt.Printf("   estado: %s (verificado: %v)\n", res.Estado, res.Verificado)
	for _, m := range res.Mensajes {
		fmt.Printf("   SRI %s [%s] %s — %s\n", m.Identificador, m.Tipo, m.Mensaje, m.InformacionAdicional)
	}
	if err != nil {
		fmt.Println("   aviso:", err)
	}
	os.WriteFile(base+".estado.txt", []byte(res.Estado.String()+"\n"), 0o600)
	switch {
	case res.Autorizado():
		aut := res.XMLAutorizado()
		os.WriteFile(base+".autorizado.xml", aut, 0o600)
		if pdf, err := ride.Generar(aut, nil); err == nil {
			os.WriteFile(base+".pdf", pdf, 0o600)
		}
		if t, ok := res.FechaAutorizacion(); ok {
			fmt.Println("   autorizado el", t.Format(time.RFC3339))
		}
	case res.Pendiente():
		fmt.Println("   → el SRI aún no responde; vuelva a correr el script más tarde")
	default:
		fmt.Println("   → no autorizado: revisar los mensajes antes de reintentar")
	}
}
