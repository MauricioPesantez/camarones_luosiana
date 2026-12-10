package main

import (
	"context"
	"errors"
	"time"

	sri "github.com/OsirisRoman/sri-ecuador-go"
	"github.com/OsirisRoman/sri-ecuador-go/esquema"
)

func emitir(ctx context.Context, cfg Config, cli *sri.Cliente, s Solicitud) Respuesta {
	return procesarFactura(ctx, cfg, cli, s, false)
}

func consultar(ctx context.Context, cfg Config, cli *sri.Cliente, s Solicitud) Respuesta {
	return procesarFactura(ctx, cfg, cli, s, true)
}

func procesarFactura(ctx context.Context, cfg Config, cli *sri.Cliente, s Solicitud, soloConsultar bool) Respuesta {
	f, err := armarFactura(cfg, s)
	if err != nil {
		return Respuesta{Error: &ErrorLambda{Tipo: "validacion", Mensaje: err.Error()}}
	}
	preparada, err := cli.Preparar(f)
	if err != nil {
		return mapear(nil, err)
	}

	var resultado *sri.Resultado
	if soloConsultar {
		resultado, err = cli.ConsultarDocumento(ctx, preparada.XMLFirmado)
	} else {
		resultado, err = cli.Reanudar(ctx, preparada.XMLFirmado, preparada.Advertencias)
	}
	respuesta := mapear(resultado, err)
	respuesta.ClaveAcceso = preparada.ClaveAcceso
	respuesta.ImporteTotal = f.InfoFactura.ImporteTotal.Redondear(2).String()
	return respuesta
}

func mapear(res *sri.Resultado, err error) Respuesta {
	if res == nil || res.Estado == sri.EstadoFirmado {
		tipo := "transitorio"
		mensaje := "El SRI no confirmó la recepción del comprobante"
		if err != nil {
			mensaje = err.Error()
			var validacion *sri.ErrorValidacion
			var xsd *esquema.ErrorValidacion
			switch {
			case errors.As(err, &validacion), errors.As(err, &xsd):
				tipo = "validacion"
			case errors.Is(err, sri.ErrSinCertificado), errors.Is(err, sri.ErrAmbiente), errors.Is(err, sri.ErrEmisor):
				tipo = "configuracion"
			}
		}
		return Respuesta{Error: &ErrorLambda{Tipo: tipo, Mensaje: mensaje}}
	}

	r := Respuesta{ClaveAcceso: res.ClaveAcceso}
	for _, mensaje := range res.Mensajes {
		r.Mensajes = append(r.Mensajes, MensajeSri{
			Identificador: mensaje.Identificador, Tipo: mensaje.Tipo,
			Mensaje: mensaje.Mensaje, InformacionAdicional: mensaje.InformacionAdicional,
		})
	}
	switch res.Estado {
	case sri.EstadoAutorizado:
		r.Estado = "EN_PROCESO"
		xml := res.XMLAutorizado()
		fecha, tieneFecha := res.FechaAutorizacion()
		if res.Verificado && len(xml) != 0 && tieneFecha {
			r.Estado = "AUTORIZADO"
			r.XMLAutorizado = string(xml)
			r.FechaAutorizacion = fecha.Format(time.RFC3339)
		}
	case sri.EstadoDiscrepancia:
		r.Estado = "DISCREPANCIA"
		mensaje := sri.ErrDiscrepancia.Error()
		if err != nil {
			mensaje = err.Error()
		}
		r.Mensajes = append([]MensajeSri{{Tipo: "ERROR", Mensaje: mensaje}}, r.Mensajes...)
	case sri.EstadoDevuelto:
		r.Estado = "DEVUELTA"
	case sri.EstadoNoAutorizado:
		r.Estado = "NO_AUTORIZADO"
	case sri.EstadoRecibido:
		r.Estado = "EN_PROCESO"
	default:
		r.Error = &ErrorLambda{Tipo: "transitorio", Mensaje: "El SRI devolvió un estado desconocido"}
	}
	return r
}
