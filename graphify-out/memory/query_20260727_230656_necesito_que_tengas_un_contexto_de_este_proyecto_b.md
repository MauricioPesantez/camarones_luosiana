---
type: "query"
date: "2026-07-27T23:06:56.478118+00:00"
question: "Necesito que tengas un contexto de este proyecto basándote en requirements.md, tasks.md, plan-v2.md, design.md y el grafo actual."
contributor: "graphify"
source_nodes: ["Clean Architecture + SOLID", "Capa application (use cases)", "Capa infrastructure", "Capa presentation", "Order", "PrismaAuditRepository"]
---

# Q: Necesito que tengas un contexto de este proyecto basándote en requirements.md, tasks.md, plan-v2.md, design.md y el grafo actual.

## Answer

Expanded from original query via vocab: [architecture, domain, application, infrastructure, presentation, order, menu, caja, auth, audit, repository, prisma]. El proyecto es un monolito modular Next.js con Clean Architecture: presentación invoca casos de uso, aplicación orquesta puertos, dominio concentra reglas e infraestructura implementa Prisma, JWT, S3, reloj y polling. requirements.md y plan-v2.md son la fuente vigente; tasks.md y design.md describen la base V1 y están desfasados. La fase 0 y F1.1-F1.5 están completas; faltan F1.6-F1.10, impresión, sistema visual, reportes/jornada y endurecimiento. Verificación local: 529 pruebas, typecheck y build exitosos.

## Source Nodes

- Clean Architecture + SOLID
- Capa application (use cases)
- Capa infrastructure
- Capa presentation
- Order
- PrismaAuditRepository