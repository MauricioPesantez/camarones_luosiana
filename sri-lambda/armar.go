package main

import (
	"fmt"
	"maps"
	"net/mail"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/OsirisRoman/sri-ecuador-go/comprobante"
	"github.com/OsirisRoman/sri-ecuador-go/decimal"
	"github.com/OsirisRoman/sri-ecuador-go/factura"
)

type Config struct {
	RUC, RazonSocial, NombreComercial, DirMatriz, DirEstablecimiento string
	ContribuyenteRimpe, ObligadoContabilidad                         string
	Ambiente                                                         comprobante.Ambiente
}

var codigoNumericoValido = regexp.MustCompile(`^[0-9]{8}$`)

func armarFactura(cfg Config, s Solicitud) (*factura.Factura, error) {
	if !codigoNumericoValido.MatchString(s.CodigoNumerico) {
		return nil, fmt.Errorf("El código numérico debe tener ocho dígitos")
	}
	fecha, err := time.Parse(time.DateOnly, s.FechaEmision)
	if err != nil || fecha.Format(time.DateOnly) != s.FechaEmision {
		return nil, fmt.Errorf("La fecha de emisión debe ser válida y tener formato AAAA-MM-DD")
	}

	comprador := s.Comprador
	switch comprador.TipoIdentificacion {
	case comprobante.IDCedula, comprobante.IDPasaporte:
	case comprobante.IDRuc:
		cedula, terminaEn001 := strings.CutSuffix(comprador.Identificacion, "001")
		if !terminaEn001 || comprobante.ValidarCedula(cedula) != nil {
			return nil, fmt.Errorf("El RUC debe corresponder a una persona natural")
		}
	default:
		return nil, fmt.Errorf("El comprador debe identificarse con cédula, RUC de persona natural o pasaporte")
	}
	correo, err := mail.ParseAddress(comprador.Correo)
	if err != nil || correo.Address != comprador.Correo {
		return nil, fmt.Errorf("El correo del comprador no es válido")
	}

	f := &factura.Factura{
		InfoTributaria: comprobante.InfoTributaria{
			RUC: cfg.RUC, RazonSocial: cfg.RazonSocial, NombreComercial: cfg.NombreComercial,
			Ambiente: cfg.Ambiente, Estab: s.Estab, PtoEmi: s.PtoEmi, Secuencial: s.Secuencial,
			DirMatriz: cfg.DirMatriz, ContribuyenteRimpe: cfg.ContribuyenteRimpe,
		},
		InfoFactura: factura.InfoFactura{
			FechaEmision: comprobante.NuevaFecha(fecha.Date()), DirEstablecimiento: cfg.DirEstablecimiento,
			ObligadoContabilidad:        cfg.ObligadoContabilidad,
			TipoIdentificacionComprador: comprador.TipoIdentificacion,
			IdentificacionComprador:     comprador.Identificacion,
			RazonSocialComprador:        comprador.RazonSocial,
			DireccionComprador:          comprador.Direccion,
		},
		InfoAdicional: []comprobante.CampoAdicional{{Nombre: "Email", Valor: correo.Address}},
	}

	for i, linea := range s.Lineas {
		cantidad, err := decimalNoNegativo(linea.Cantidad, 6)
		if err != nil || cantidad.EsCero() {
			return nil, fmt.Errorf("Línea %d: la cantidad debe ser un decimal positivo", i+1)
		}
		precio, err := decimalNoNegativo(linea.PrecioUnitario, 6)
		if err != nil {
			return nil, fmt.Errorf("Línea %d: el precio unitario no es válido", i+1)
		}
		descuento, err := decimalNoNegativo(linea.Descuento, 2)
		if err != nil {
			return nil, fmt.Errorf("Línea %d: el descuento no es válido", i+1)
		}
		detalle := factura.LineaIVA(linea.Codigo, linea.Descripcion, cantidad, precio, comprobante.IVA0)
		detalle.Descuento = descuento
		f.Detalles = append(f.Detalles, detalle)
	}

	// El SDK puede ajustar un pago único al recalcular. Validamos los pagos originales.
	f.Calcular()
	totalPagos := decimal.Cero
	for i, pago := range s.Pagos {
		if pago.FormaPago != comprobante.PagoSinSistemaFinanciero && pago.FormaPago != comprobante.PagoOtrosSistFinanciero {
			return nil, fmt.Errorf("Pago %d: la forma de pago debe ser efectivo o transferencia", i+1)
		}
		total, err := decimalNoNegativo(pago.Total, 2)
		if err != nil {
			return nil, fmt.Errorf("Pago %d: el total no es válido", i+1)
		}
		f.InfoFactura.Pagos = append(f.InfoFactura.Pagos, comprobante.Pago{FormaPago: pago.FormaPago, Total: total})
		totalPagos = totalPagos.Sumar(total)
	}
	if !totalPagos.Igual(f.InfoFactura.ImporteTotal) {
		return nil, fmt.Errorf("La suma de los pagos (%s) no coincide con el importe de la factura (%s)",
			totalPagos.Redondear(2), f.InfoFactura.ImporteTotal)
	}

	// El orden de los campos forma parte de la huella del XML.
	// El teléfono sale del comprador, como el correo, para seguir sus correcciones.
	if comprador.Telefono != "" {
		f.InfoAdicional = append(f.InfoAdicional, comprobante.CampoAdicional{Nombre: "Teléfono", Valor: comprador.Telefono})
	}
	for _, nombre := range slices.Sorted(maps.Keys(s.InfoAdicional)) {
		if !strings.EqualFold(nombre, "Email") && !strings.EqualFold(nombre, "Teléfono") {
			f.InfoAdicional = append(f.InfoAdicional, comprobante.CampoAdicional{Nombre: nombre, Valor: s.InfoAdicional[nombre]})
		}
	}
	if _, err := f.GenerarClaveAcceso(s.CodigoNumerico); err != nil {
		return nil, fmt.Errorf("No se pudo generar la clave de acceso: %w", err)
	}
	return f, nil
}

func decimalNoNegativo(entrada string, escala int) (decimal.Decimal, error) {
	valor, err := decimal.Parse(entrada)
	if err != nil || valor.Signo() < 0 || valor.Escala() > escala {
		return decimal.Cero, fmt.Errorf("Se espera un decimal no negativo de hasta %d decimales", escala)
	}
	return valor, nil
}
