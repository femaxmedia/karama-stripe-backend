# Club Karama · sistema de recompensas

Rama: `club-karama`. Todo va dentro de este backend (Vercel + Stripe + Resend): sin base de datos aparte ni servicios de pago.

## Reglas
- **Solo cuentan las compras desde el lanzamiento** (`CLUB_DESDE` en `api/_club.js`, ahora 2026-12-01; se pone el día real al activar). Todas las clientas empiezan en 0. Las compras anteriores solo sirven para saber quién es clienta (email de lanzamiento y acceso a su página).
- Se cuenta por email (en minúsculas). Cuentan las entradas pagadas: velas y recipientes por igual, y los bonos regalo para quien los paga.
- No cuentan: reservas a 0 € (con bono regalo o con el taller gratis del club), reembolsos (restan), aplazadas sin fecha nueva ni pruebas.
- 5 entradas → una vela · 10 → una vela de recipiente · 15 → un taller gratis (código KARAMA-… de 1 plaza de velas, válido 6 meses).
- Al llegar a 15 el contador vuelve a 0.
- Caducidad: si pasan 12 meses sin comprar, el contador vuelve a 0 (los premios conseguidos se mantienen).
- Todo se configura arriba de `api/_club.js` (`CLUB_DESDE`, `HITOS`, `CADUCA_MESES`, `CODIGO_MESES`).

## Dónde se guarda
En Stripe, en un Cliente por email con `metadata.club_karama = 1`:
- `p_c1_h5`, `p_c1_h10`, `p_c1_h15`… → JSON con `a` (avisada), `e` (entregado), `k`/`i`/`x` (código del taller gratis).
- `club_lanzamiento`, `club_baja`, `club_ultimo_codigo`, `club_fallos`.
Las entradas no se guardan: se calculan siempre en directo desde los pedidos de Stripe.

## Archivos
| Archivo | Cambio |
|---|---|
| `api/_club.js` (nuevo) | Motor del club: conteo, premios, guardado en Stripe, códigos, acceso por código, emails |
| `api/club.js` (nuevo) | Página «Mi Club Karama» para la clienta + herramientas internas (lanzamiento, pruebas) |
| `api/asistentes.js` | Nueva pestaña **Club Karama** (`&taller=club`) y aviso «🎁 Tiene … pendiente» en la lista de asistentes |
| `api/webhook.js` | Bloque de progreso en la confirmación de reserva y email de premio (nunca dos veces) |
| `api/recordatorio.js`, `api/resenas.js` | Botón «Ver mi Club Karama» |
| `vercel.json` | 60 s para club, asistentes y webhook; `club.karamacandle.com` → `/api/club` |

Funciones de Vercel: pasan de 8 a 9 (límite del plan gratuito: 12).

## Femax OS
El panel del club está en **Femax OS → Paneles → Karama Candle → pestaña Club Karama** (`vClub` en `cliente.js` del repo femax-os; lo ven el equipo y Rosario/Asier). Lee `/api/club?accion=datos` y marca entregas con `POST /api/club?accion=entregar`, siempre a través de la Edge Function `portal-datos` de Supabase (acciones `club` y `club-entregar`, para el equipo y la cuenta de Karama; la simulación solo el equipo; con el secreto `KARAMA_PANEL_CLAVE`). En el portal de Rosario (Asistencia) sale «🎁 Tiene vela pendiente» junto a cada clienta. La pestaña Club Karama del panel de asistentes de Vercel queda como copia de respaldo.

## Seguridad mientras se prueba
`CLUB_ACTIVO = false` en `api/_club.js`: a las clientas no les llega nada del club (la confirmación sale igual que antes). Solo a `PRUEBA_EMAILS` (hola@milicorbo.com, alejandro.femaxmedia@gmail.com).

## Enlaces (con la clave del panel, PANEL_CLAVE)
- **Página de pruebas con todos los enlaces:** `/api/club?clave=CLAVE&accion=pruebas` (clientas inventadas, emails en el navegador, panel simulado; no envía nada a clientas)
- Panel simulado (todo el historial, botones desactivados): `/api/asistentes?clave=CLAVE&taller=club&simular=1`
- Panel: `/api/asistentes?clave=CLAVE&taller=club`
- Página de una clienta: `/api/club?clave=CLAVE&ver=email`
- Lanzamiento (solo lista): `/api/club?clave=CLAVE&accion=lanzamiento`
- Lanzamiento de prueba: `/api/club?clave=CLAVE&accion=lanzamiento&prueba=hola@milicorbo.com&como=email_de_una_clienta`
- Premio de prueba: `/api/club?clave=CLAVE&accion=premio&prueba=hola@milicorbo.com&hito=5` (o 10, 15)
- Lanzamiento real (con CLUB_ACTIVO = true): `/api/club?clave=CLAVE&accion=lanzamiento&enviar=SI` — manda 20 por vez; volver a abrir hasta que diga «terminado».

## Activar
1. Probar en la versión de prueba de Vercel (rama `club-karama`).
2. Unir la rama a `main` → se publica.
3. Poner `CLUB_DESDE` al día del lanzamiento, cambiar `CLUB_ACTIVO` a `true` y publicar.
4. Lanzamiento (enlace de arriba).
5. Opcional: subdominio `club.karamacandle.com` → en Vercel, Settings → Domains, añadirlo; en IONOS, un registro CNAME `club` → `cname.vercel-dns.com`; en Vercel, variable `CLUB_URL = https://club.karamacandle.com`.

## Deshacer
- Apagar el club sin quitar nada: `CLUB_ACTIVO = false`.
- Quitarlo del todo: en Vercel, Deployments → la versión anterior → «Promote to Production»; o revertir el commit del club en `main`.
- Los datos del club en Stripe son clientes con `club_karama = 1` y códigos con `metadata.club_premio`; se pueden borrar sin afectar a ventas ni reservas.
