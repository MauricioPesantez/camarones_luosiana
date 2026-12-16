package main

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/base64"
	"math/big"
	"strings"
	"testing"
	"time"

	"github.com/OsirisRoman/sri-ecuador-go/comprobante"
	"software.sslmate.com/src/go-pkcs12"
)

func TestClienteDeEmisionValidaRUCDeclarado(t *testing.T) {
	const rucEmisor = "1700000001001"
	cfg := Config{RUC: rucEmisor, Ambiente: comprobante.Pruebas}
	clave, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	casos := []struct {
		nombre string
		ruc    string
	}{
		{"sin RUC declarado", ""},
		{"RUC coincidente", rucEmisor},
		{"RUC distinto", "1710034065001"},
	}
	for _, caso := range casos {
		t.Run(caso.nombre, func(t *testing.T) {
			ahora := time.Now()
			plantilla := &x509.Certificate{
				SerialNumber: big.NewInt(1),
				Subject:      pkix.Name{CommonName: "Firmante ficticio"},
				NotBefore:    ahora.Add(-time.Hour),
				NotAfter:     ahora.Add(time.Hour),
				KeyUsage:     x509.KeyUsageDigitalSignature,
			}
			if caso.ruc != "" {
				valor, err := asn1.Marshal(caso.ruc)
				if err != nil {
					t.Fatal(err)
				}
				plantilla.ExtraExtensions = []pkix.Extension{{Id: asn1.ObjectIdentifier{1, 3, 6, 1, 4, 1, 37947, 3, 11}, Value: valor}}
			}
			der, err := x509.CreateCertificate(rand.Reader, plantilla, plantilla, &clave.PublicKey, clave)
			if err != nil {
				t.Fatal(err)
			}
			cert, err := x509.ParseCertificate(der)
			if err != nil {
				t.Fatal(err)
			}
			p12, err := pkcs12.Modern.Encode(clave, cert, nil, "clave-de-prueba")
			if err != nil {
				t.Fatal(err)
			}
			runtime := runtimeLambda{}
			cliente, err := runtime.clienteDeEmision(cfg, &secretoLambda{
				P12: base64.StdEncoding.EncodeToString(p12), P12Password: "clave-de-prueba",
			})
			if caso.ruc != "" && caso.ruc != rucEmisor {
				if err == nil || !strings.Contains(err.Error(), "no coincide") || cliente != nil {
					t.Fatalf("Se esperaba un rechazo por RUC distinto: %v", err)
				}
			} else if err != nil || cliente == nil {
				t.Fatalf("Se esperaba un cliente de emisión válido: %v", err)
			}
		})
	}
}
