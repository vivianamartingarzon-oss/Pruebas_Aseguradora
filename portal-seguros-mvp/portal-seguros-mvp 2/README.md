# Portal de Gestión Técnica y Comercial · Seguros del Estado (MVP)

Implementación del MVP descrito en el PRD v0.2 (`PRD-portales-seguros-del-estado.md`, sección 10):
tres portales (Intermediarios, Oficinas y Oficina Principal) que orquestan solicitudes y aprobaciones
técnicas multinivel, renovaciones y consulta de comisiones. **No reemplaza al core**: lee del
datalake y registra el flujo, las decisiones y la trazabilidad.

> Todos los datos de demostración son **ficticios**. Los valores marcados como [SUPUESTO] en el PRD
> (matriz real, SLA en horas hábiles, proveedor de identidad de intermediarios, formato del datalake)
> deben validarse en la Fase 0.

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | React 19 + TypeScript + Vite, sitio estático en Netlify (CDN) |
| API | Una Netlify Function (`netlify/functions/api.mts`) en `/api/*` |
| Tareas programadas | Netlify Scheduled Functions: SLA y escalamiento (cada 15 min), correos (cada 5 min), alertas de renovación (diaria), disparo de sincronización (diaria) |
| Procesos largos | Netlify Background Function `sync-datalake-background` (hasta 15 min) |
| Base de datos | Turso (SQLite / libSQL) con cliente HTTP `@libsql/client/web` |
| ORM y migraciones | Drizzle ORM + drizzle-kit (`db/schema.ts`, `drizzle/`) |
| Adjuntos | Netlify Blobs (la BD guarda metadatos y la clave) |
| Identidad | OIDC: Microsoft Entra ID (internos) y Auth0 u otro OIDC (intermediarios). Modo demostración opcional |
| Correo | Microsoft Graph (`sendMail` desde un buzón corporativo) |
| Excel | ExcelJS (exportación de bandejas, renovaciones y comisiones) |

## Estructura

```
db/            esquema Drizzle y cliente de Turso
drizzle/       migraciones SQL versionadas (generadas con drizzle-kit)
shared/        reglas de dominio puras: matriz, SLA, motor de aprobaciones
server/        API: autenticación, permisos, solicitudes, consultas, administración, tareas
netlify/functions/  funciones de Netlify (API, programadas y background)
src/           aplicación React (páginas en src/pages)
scripts/seed.ts     datos de demostración ficticios
tests/         pruebas unitarias y de integración (criterios de aceptación del PRD §10.4)
```

## Qué cubre del MVP

| Requisito | Dónde |
|---|---|
| RF-01 a RF-09: radicación de los 6 movimientos, validación, radicado único, nivel en vivo, precarga desde póliza, adjuntos, bandeja con filtros, detalle con línea de tiempo, responder devoluciones | `server/solicitudes.ts`, `src/pages/NuevaSolicitud.tsx`, `Solicitudes.tsx`, `SolicitudDetalle.tsx` |
| RF-20 a RF-25, RF-29: matriz configurable y versionada, ruteo por ramo/oficina/rol, aprobación secuencial, 5 acciones con comentario obligatorio, semáforo y escalamiento automático | `shared/motor.ts`, `shared/dominio.ts`, `server/permisos.ts`, `server/tareas.ts` |
| RF-40 a RF-42: renovaciones, alertas 60/30/15 días, renovación precargada | `server/consultas.ts`, `server/tareas.ts`, `src/pages/Renovaciones.tsx` |
| RF-60, RF-61: comisiones en modo consulta | `src/pages/Comisiones.tsx` |
| RF-80 a RF-82: tableros por portal y nacional, exportación a Excel | `server/consultas.ts`, `server/exportar.ts` |
| RF-90 a RF-93: notificaciones por correo y centro de notificaciones | `server/notificaciones.ts`, `server/correo.ts`, `src/pages/Notificaciones.tsx` |
| RF-100 a RF-104: matriz con vista previa del impacto, SLA y alertas, catálogos, usuarios, bitácora | `server/admin.ts`, `src/pages/Admin.tsx` |
| Cierre manual: "Enviada al core" → "Cerrada" con número de póliza | acción `registrar_expedicion` |

**No incluido (fases 2 y 3, según el PRD):** reclamos de comisiones, Teams, delegaciones, criterios
avanzados de matriz, comité, conciliación o escritura con el core, cotizadores.

**Pendiente de decisión o integración (Fase 0):** antivirus de adjuntos, SLA en horas hábiles (hoy
son horas calendario), formato real del export del datalake, logo oficial (hay un marcador "LOGO").

## Desarrollo local

Requisitos: Node 22+.

```bash
npm install
cp .env.example .env            # ajuste SESSION_SECRET
npm run db:migrate              # crea local.db con el esquema
npm run db:seed                 # datos ficticios (use -- --reset para reiniciar)
npm run dev:web                 # http://localhost:5173 (API incluida vía Vite)
```

`npm run dev:web` sirve la API con el mismo router de la función, guarda adjuntos en `.adjuntos/`
y no ejecuta tareas programadas. Para emular Netlify completo use `npm i -g netlify-cli` y
`netlify dev` (http://localhost:8888).

Con `AUTH_DEMO=true` la pantalla de ingreso permite entrar como cualquier usuario de prueba
(intermediario, directores de oficina, técnicos de ramo, gerencia, vicepresidencia, comisiones,
auditoría y administrador).

Pruebas:

```bash
npm test          # 19 pruebas: matriz, SLA, motor y criterios de aceptación del PRD §10.4
npm run build     # verificación de tipos + build de producción
```

## Despliegue

### 1. Turso (una base por entorno)

```bash
# Instalar la CLI: https://docs.turso.tech/cli/installation
turso auth login
turso db locations                       # elija la región más cercana a Colombia
turso db create portal-seguros-prod --location <region>
turso db create portal-seguros-pruebas --location <region>
turso db show portal-seguros-prod --url              # → TURSO_DATABASE_URL (libsql://...)
turso db tokens create portal-seguros-prod           # → TURSO_AUTH_TOKEN
```

Aplicar migraciones y (solo en pruebas/piloto) los datos ficticios:

```bash
TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... npm run db:migrate
TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... npm run db:seed   # opcional
```

En producción, cree el primer administrador con un `INSERT` en `usuarios` (rol `admin`, correo
igual al de Entra ID) o sembrando y luego desactivando los usuarios ficticios desde Administración.

### 2. Netlify

1. Suba este código a un repositorio Git (GitHub, GitLab o Bitbucket).
2. En Netlify: **Add new site → Import an existing project** y elija el repositorio. `netlify.toml`
   ya define el build (`npm run build`), la carpeta `dist`, las funciones y la redirección SPA.
3. En **Site configuration → Environment variables** defina:

| Variable | Obligatoria | Uso |
|---|---|---|
| `TURSO_DATABASE_URL` | Sí | `libsql://<base>-<org>.turso.io` |
| `TURSO_AUTH_TOKEN` | Sí | Token de la base |
| `SESSION_SECRET` | Sí | 32+ caracteres aleatorios (`openssl rand -base64 48`) |
| `AUTH_DEMO` | No | `true` solo en previews/piloto con datos ficticios. Nunca en producción |
| `OIDC_INTERNOS_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET` | Producción | Entra ID: `https://login.microsoftonline.com/<tenant>/v2.0` |
| `OIDC_EXTERNOS_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET` | Producción | Auth0 u otro OIDC para intermediarios |
| `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`, `GRAPH_SENDER` | Para correo | App con permiso `Mail.Send` (aplicación) restringido al buzón remitente |
| `DATALAKE_EXPORT_URL`, `DATALAKE_TOKEN` | Para sincronizar | Export JSON del datalake (formato abajo) |
| `SYNC_SECRET` | Para sincronizar | Protege la Background Function |
| `VITE_MARCA_NOMBRE` | No | Nombre que se muestra en el portal y en los correos (por defecto "Mi Aseguradora"). Requiere volver a desplegar |
| `VITE_MARCA_SUBTITULO` | No | Subtítulo bajo el nombre (por defecto "Portal de Gestión Técnica y Comercial") |

   Use valores distintos por contexto (Production / Deploy Previews) para apuntar cada uno a su base de Turso.
4. Despliegue. Cada rama o PR genera un **Deploy Preview**; `main` publica a producción.

Las funciones programadas solo corren en el despliegue publicado de producción (no en previews).

### 3. Identidad (OIDC)

- **Entra ID:** registre una aplicación web con URI de redirección
  `https://<sitio>/api/auth/oidc/internos/callback`, cree un secreto y use el issuer v2.0 del tenant.
- **Intermediarios (Auth0 u otro OIDC):** URI de redirección `https://<sitio>/api/auth/oidc/externos/callback`.
- El usuario debe existir y estar activo en **Administración → Usuarios** con el mismo correo;
  los internos no pueden entrar por el proveedor externo ni viceversa.

### 4. Formato del export del datalake

`DATALAKE_EXPORT_URL` debe devolver JSON (se hace upsert por lotes y se registra la fecha de corte):

```json
{
  "fechaCorte": "2026-12-15",
  "oficinas": [{ "id": "BOG", "nombre": "Bogotá", "codigo": "11" }],
  "intermediarios": [{ "id": "I1", "nombre": "...", "nit": "...", "oficinaId": "BOG", "activo": true }],
  "polizas": [{ "numero": "CU-11-123456", "ramoId": "CU", "productoId": null, "tomadorNombre": "...",
    "tomadorId": "...", "intermediarioId": "I1", "oficinaId": "BOG", "valorAsegurado": 850000000,
    "prima": 4200000, "vigenciaDesde": "2026-01-10", "vigenciaHasta": "2027-01-10" }],
  "liquidaciones": [{ "id": "LIQ-1", "periodo": "2026-11", "intermediarioId": "I1", "oficinaId": "BOG",
    "ramoId": "CU", "polizaNumero": "CU-11-123456", "primaRecaudada": 3000000, "porcentaje": 20,
    "valor": 600000, "estado": "Pagada", "fechaPago": "2026-12-05", "motivoRetencion": null }]
}
```

Si el datalake solo es accesible en red privada, un conector interno puede publicar este JSON en un
almacenamiento de objetos con URL firmada, o llamar directamente a `sincronizarDatalake` (ver PRD §8.4).

## Seguridad

- Seguridad a nivel de registro en cada consulta (`server/permisos.ts`): el intermediario solo ve lo
  suyo; la oficina, su oficina; la Oficina Principal, todo el país.
- Sesión en cookie `HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS; las escrituras validan el origen.
- Bitácora de solo inserción con usuario, fecha, IP, antes y después.
- Control de concurrencia optimista en las decisiones (dos aprobadores no pueden decidir a la vez).
- Adjuntos: extensiones permitidas (PDF, imágenes, Excel/CSV) y tamaño máximo configurable (≤ 5 MB por
  el límite de cuerpo de las funciones síncronas). Falta antivirus (decisión de Seguridad en Fase 0).
