package main

type Comprador struct {
	TipoIdentificacion string `json:"tipoIdentificacion"`
	Identificacion     string `json:"identificacion"`
	RazonSocial        string `json:"razonSocial"`
	Correo             string `json:"correo"`
	Direccion          string `json:"direccion,omitempty"`
	Telefono           string `json:"telefono,omitempty"`
}

type Linea struct {
	Codigo         string `json:"codigo"`
	Descripcion    string `json:"descripcion"`
	Cantidad       string `json:"cantidad"`
	PrecioUnitario string `json:"precioUnitario"`
	Descuento      string `json:"descuento"`
}

type Pago struct {
	FormaPago string `json:"formaPago"`
	Total     string `json:"total"`
}

type Solicitud struct {
	Accion         string            `json:"accion"`
	Estab          string            `json:"estab"`
	PtoEmi         string            `json:"ptoEmi"`
	Secuencial     string            `json:"secuencial"`
	FechaEmision   string            `json:"fechaEmision"`
	CodigoNumerico string            `json:"codigoNumerico"`
	Comprador      Comprador         `json:"comprador"`
	Lineas         []Linea           `json:"lineas"`
	Pagos          []Pago            `json:"pagos"`
	InfoAdicional  map[string]string `json:"infoAdicional,omitempty"`
	XMLAutorizado  string            `json:"xmlAutorizado,omitempty"`
	Correo         string            `json:"correo,omitempty"`
}

type MensajeSri struct {
	Identificador        string `json:"identificador"`
	Tipo                 string `json:"tipo"`
	Mensaje              string `json:"mensaje"`
	InformacionAdicional string `json:"informacionAdicional"`
}

type Respuesta struct {
	ClaveAcceso       string       `json:"claveAcceso,omitempty"`
	Estado            string       `json:"estado"`
	ImporteTotal      string       `json:"importeTotal,omitempty"`
	Mensajes          []MensajeSri `json:"mensajes,omitempty"`
	XMLAutorizado     string       `json:"xmlAutorizado,omitempty"`
	FechaAutorizacion string       `json:"fechaAutorizacion,omitempty"`
	Enviado           bool         `json:"enviado"`
	RideBase64        string       `json:"rideBase64,omitempty"`
	Error             *ErrorLambda `json:"error,omitempty"`
}

type ErrorLambda struct {
	Tipo    string `json:"tipo"`
	Mensaje string `json:"mensaje"`
}
