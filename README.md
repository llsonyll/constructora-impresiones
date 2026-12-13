# Ferretería La Constructora — POS e inventario

Plataforma de la ferretería/librería que también ofrece impresiones y fotocopias: punto de venta con dos cajas
(Ferretería / Copias y librería), inventario, proveedores y compras, ventas del día y reportes, con captura
automática de los trabajos de impresión y copia desde un agente local.

**En producción:** https://web-five-kohl-92.vercel.app/

## Arquitectura

```
┌─────────────────────────────┐        ┌──────────────────────────────┐
│ web/  POS (React + Vite,    │◄──────►│ Supabase (Postgres + Auth +  │
│ PWA offline) en Vercel      │  RLS   │ Storage): products, sales,   │
│ Ventas · Hoy · Reportes ·   │        │ purchase_orders, …           │
│ Inventario · Proveedores    │        └──────────────────────────────┘
└──────────────▲──────────────┘
               │ fetch http://localhost:4000/jobs (misma PC)
┌──────────────┴──────────────┐
│ collector-agent/ (Node.js)  │  PaperCut CSV (impresiones)
│ servicio de Windows         │  SNMP Konica (copias)
│                             │  ticketera térmica (cola → COM/Bluetooth, Windows, red)
│                             │  boletas y facturas bajadas de SOL (Descargas)
└─────────────────────────────┘
```

| Ruta | Contenido |
|---|---|
| `web/` | La aplicación. Ver su [README](web/README.md) (módulos, offline, despliegue). |
| `supabase/` | Migraciones SQL (fuente de verdad del modelo y de las reglas RLS). |
| `collector-agent/` | Agente local: captura de impresiones y copias, cola de la ticketera de tickets y comprobantes bajados de SOL. Ver su [README](collector-agent/README.md). |
| `scripts/` | Utilidades de carga de datos (catálogo desde Excel) y correcciones de datos de una sola vez (`scripts/sql/`, se corren a mano en el SQL Editor). |
| `.claude/` | Harness del agente: `settings.json` (permisos) y `hooks/` (bloquear archivos sensibles en commits, controlar el SQL contra producción, verificar el POS antes de terminar). Skills en `skills/`: `facturas` (facturas escaneadas → órdenes de compra), `stock` (hojas de conteo manuscritas → stock) y `pedidos` (lista de pedido manuscrita → PDF de solicitud al proveedor + cotejo con el catálogo). |
| `CLAUDE.md` | Contexto y reglas que Claude lee al empezar cada sesión. |
| `index.html` | Aviso de mudanza: redirige al POS a quien abra la antigua dirección de GitHub Pages. |

## Historia

Hasta el 07/10/2026 las impresiones y copias se registraban en una app de una sola página (`index.html` en
GitHub Pages, con Firebase). Sus 184 ventas se importaron a Supabase (`sales.legacy_ref`, ver `web/README.md`) y
la app se retiró; Firebase ya no se usa. La lógica de reparto de hojas que nació ahí vive ahora en
`web/src/features/print/`.

## Uso local

- POS: `cd web && npm install && npm run dev` (usa `web/.env.development`).
- Pruebas (búsqueda y surtido, sin dependencias): `cd web && npm test`.
- Agente: seguir [`collector-agent/README.md`](collector-agent/README.md).

## Despliegue

- **POS**: Vercel despliega `web/` en cada merge a `main` (y una vista previa por PR).
- **Base de datos**: las migraciones de `supabase/migrations/` se aplican al proyecto de Supabase.
- **Agente**: copiar los archivos cambiados a la PC de la tienda y reiniciar el servicio `FerreteriaCollector`.
- GitHub Pages solo sirve el aviso de `index.html`.

## Pendientes

- **Catálogos de proveedores (PDF).** Los proveedores mandan catálogos completos, pero solo se les compran algunos
  productos. Propuesta:
  - Guardar el PDF con su fecha en un bucket **privado** de Supabase Storage, por proveedor. No en el repositorio,
    que es público.
  - Una tabla proveedor ↔ producto con solo las líneas que se compran: código y descripción del proveedor, precio
    de lista y fecha del precio. El costo real sigue siendo el de `product_cost_history` (facturas recibidas); el
    precio de lista es solo referencia.
  - Skill `/catalogo`: a partir del PDF, extraer solo las líneas de los productos ya asociados a ese proveedor (más
    los que se indiquen), sin cargar el catálogo entero.
  - `/pedidos`: mostrar el código del proveedor en la solicitud cuando exista.

- **QR en las etiquetas de precio.** Las etiquetas (`/inventario/etiquetas`) se imprimen sin QR porque aún no hay
  un dominio propio: un QR a la dirección de Vercel quedaría roto al mudarse. Con el dominio, agregar un QR por
  producto (p. ej. a una ficha pública con precio y foto) en el espacio libre de la etiqueta.

## Seguridad

La clave publicable de Supabase viaja en el navegador por diseño; los datos se protegen con RLS y roles
(`admin`, `cajero`, `almacen`). `collector-agent/config.json` y `collector-agent/state/` no se versionan (ver
`.gitignore`). No subir facturas ni respaldos con datos de clientes al repositorio: es público.
