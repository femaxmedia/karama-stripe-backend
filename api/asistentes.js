// api/asistentes.js
// PANEL DE ASISTENTES para Rosario: elige una fecha y ve quién viene, con
// cuántas entradas, para pasar lista el día del taller. Se actualiza solo.
// Es privado: solo se abre con la clave guardada en Vercel (PANEL_CLAVE).
// Abrir: https://karama-stripe-backend.vercel.app/api/asistentes?clave=LA_CLAVE
//
// Pestaña CLUB KARAMA (…&taller=club): todas las clientas con sus entradas, su
// nivel, lo que les falta y los premios pendientes de entregar (botón «Entregado»).
// En la lista de asistentes sale «🎁 tiene … pendiente» para dárselo ese día.

const { analizarTodo, TALLERES } = require('./_plazas');
const club = require('./_club');

const LOGO_URL = 'https://assets.cdn.filesafe.space/cUbw00M3Wh3pEAW7hgrK/media/6aa9178e90b7ca67e9b4e4f0.png';

function esc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function nombreBonito(nombre, email) {
  let n = (nombre || '').trim();
  if (!n && email) n = email.split('@')[0];
  if (!n) return 'Sin nombre';
  return n.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (x) => x.toUpperCase());
}

function etiquetaFecha(k) {
  return TALLERES[k].descripcion.split(' · ')[0];
}

const tallerDe = (k) => TALLERES[k].taller || 'velas';
const NOMBRE_TALLER = { velas: 'Velas', recipientes: 'Recipientes' };

function etiquetaCorta(k) {
  const m = TALLERES[k].descripcion.match(/^(\S+)\s+(\d+) de (\p{L}+)/u);
  return m ? `${m[1].slice(0, 3)} ${m[2]} ${m[3].slice(0, 3)}` : k;
}


// Fechas próximas (se siguen viendo hasta 4 horas después de empezar el taller).
function fechasProximas() {
  const ahora = Date.now();
  return Object.keys(TALLERES)
    .filter((k) => Date.parse(TALLERES[k].inicio) + 4 * 3600 * 1000 > ahora)
    .sort((a, b) => Date.parse(TALLERES[a].inicio) - Date.parse(TALLERES[b].inicio));
}

// Pestañas: Taller de velas · Taller de recipientes · Club Karama
function pestanas(claveRaw, actual, sim) {
  const clave = encodeURIComponent(claveRaw) + (sim ? '&simular=1' : '');
  const fechas = fechasProximas();
  return Object.keys(NOMBRE_TALLER).map((t) => {
    const n = fechas.filter((k) => tallerDe(k) === t).length;
    return `<a class="tab${t === actual ? ' on' : ''}" href="?clave=${clave}&taller=${t}">Taller de ${NOMBRE_TALLER[t].toLowerCase()}<small>${n} fecha${n === 1 ? '' : 's'}</small></a>`;
  }).join('') + `<a class="tab${actual === 'club' ? ' on' : ''}" href="?clave=${clave}&taller=club">Club Karama<small>recompensas</small></a>`;
}

function cabeceraHtml(titulo) {
  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(titulo)} · Karama Candle</title>
<link rel="icon" href="${LOGO_URL}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Fraunces:ital,wght@1,400;1,500&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style></head>`;
}

const fechaCorta = (ms) => new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Europe/Madrid' });

// ---------------------------------------------------------------------------
// PESTAÑA CLUB KARAMA
// ---------------------------------------------------------------------------
async function panelClub(q, res) {
  const sim = !!q.simular;
  const socias = await club.clubCompleto(true, { simular: sim });
  const clave = esc(q.clave);
  const buscar = esc(q.buscar || '');
  const form = (s, p, deshacer) => `
    <form method="post" action="?clave=${encodeURIComponent(q.clave)}" style="margin:0">
      <input type="hidden" name="email" value="${esc(s.email)}"><input type="hidden" name="premio" value="${esc(p.clave)}">
      ${deshacer ? '<input type="hidden" name="deshacer" value="1"><button class="btn-undo">Deshacer</button>' : '<button class="btn-ok">✓ Entregado</button>'}
    </form>`;

  const todos = [];
  socias.forEach((s) => s.premios.forEach((p) => todos.push({ s, p })));
  const pendientes = todos.filter((x) => x.p.estado === 'pendiente').sort((a, b) => a.p.fecha - b.p.fecha);
  const revisar = todos.filter((x) => x.p.estado === 'revisar');
  const entregados = todos.filter((x) => ['entregado', 'canjeado'].includes(x.p.estado))
    .sort((a, b) => String(b.p.entregado || '').localeCompare(String(a.p.entregado || ''))).slice(0, 25);

  const filaPremio = ({ s, p }, modo) => {
    let det = `${esc(p.premio)} · ${p.hito} entradas · desde el ${fechaCorta(p.fecha * 1000)}`;
    if (p.taller) det += p.codigo ? ` · código <b>${esc(p.codigo)}</b>` : ' · el código se le manda por email';
    if (modo === 'entregado') det = `${esc(p.premio)} · ${p.estado === 'canjeado' ? 'taller gratis ya reservado' : 'entregado el ' + fechaCorta(Date.parse(p.entregado))}`;
    if (modo === 'revisar') det = `<span class="estado-revisar">${esc(p.premio)} entregado, pero ya no le corresponde (¿reembolso?)</span>`;
    const accion = sim ? '' : modo === 'pendiente' ? (p.taller ? '' : form(s, p, false)) : (modo === 'entregado' && p.estado === 'entregado') || modo === 'revisar' ? form(s, p, true) : '';
    return `<div class="cfila" data-q="${esc((s.nombre + ' ' + s.email).toLowerCase())}">
      <div class="info"><div class="nombre">${p.icono} ${esc(s.nombre)}</div><div class="detalle">${det}</div><div class="email">${esc(s.email)}</div></div>
      ${accion}</div>`;
  };

  const lista = socias.filter((s) => s.total > 0).sort((a, b) => b.cuenta - a.cuenta || b.total - a.total || a.nombre.localeCompare(b.nombre)).map((s) => {
    const pend = s.premios.filter((p) => p.estado === 'pendiente').map((p) => p.icono).join(' ');
    const sub = s.cuenta === 0 && s.caducado ? 'Contador caducado (12 meses sin comprar)'
      : `Le ${s.faltan === 1 ? 'falta' : 'faltan'} ${s.faltan} para ${s.siguiente.premio.toLowerCase()}`;
    return `<div class="cfila" data-q="${esc((s.nombre + ' ' + s.email).toLowerCase())}">
      <div class="info">
        <div class="nombre">${esc(s.nombre)}${pend ? ` <span title="Premios pendientes">${pend}</span>` : ''}</div>
        <div class="detalle">${sub}${s.nivel ? ` · ${esc(s.nivel)}` : ''}${s.vueltas ? ` · ${s.vueltas} vuelta${s.vueltas > 1 ? 's' : ''}` : ''} · ${s.total} en total · última ${s.ultima ? fechaCorta(s.ultima) : '—'}</div>
        <div class="email">${esc(s.email)} · <a href="/api/club?clave=${encodeURIComponent(q.clave)}&ver=${encodeURIComponent(s.email)}" target="_blank" style="color:inherit">ver su página</a></div>
        <div class="prog"><i style="width:${Math.round((s.cuenta / club.CICLO) * 100)}%"></i></div>
      </div>
      <span class="nivel-tag"><b>${s.cuenta}</b><small>de ${s.siguiente.n}</small></span>
    </div>`;
  }).join('') || '<p class="vacio">Todavía no hay compras.</p>';

  const conEntradas = socias.filter((s) => s.cuenta > 0).length;
  const hora = new Date().toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(`${cabeceraHtml('Club Karama')}
<body>
<header>
  <img src="${LOGO_URL}" alt="Karama Candle">
  <h1>Club Karama</h1>
  <p>5 entradas, una vela · 10, una vela de recipiente · 15, un taller gratis</p>
</header>
<main class="wrap">
  <nav class="tabs">${pestanas(q.clave, 'club', sim)}</nav>
  ${sim ? '' : `<p class="ayuda">Cuentan las entradas compradas desde el ${club.fechaEs(club.DESDE_MS)}.</p>`}
  ${sim ? '<p class="ayuda" style="background:#2E2622;color:#F3D8CF;border-radius:12px;padding:10px">SIMULACIÓN: cuenta todo el historial como si el club existiera desde la primera venta. Los botones están desactivados.</p>' : ''}
  ${club.CLUB_ACTIVO ? '' : '<p class="ayuda" style="background:#fff;border:1px dashed var(--blush-deep);border-radius:12px;padding:10px">El club aún no está activado: las clientas no reciben ningún email del club todavía.</p>'}
  <section class="club-res" style="margin-top:14px">
    <div><b>${conEntradas}</b><span>clientas sumando</span></div>
    <div><b>${pendientes.length}</b><span>premios por entregar</span></div>
    <div><b>${todos.filter((x) => ['entregado', 'canjeado'].includes(x.p.estado)).length}</b><span>entregados</span></div>
  </section>
  <input class="buscar" id="buscar" type="search" placeholder="Buscar por nombre o email…" value="${buscar}" style="margin-top:14px">

  <h2 class="sec" id="pendientes">Premios por entregar<small>dáselos en su próximo taller</small></h2>
  <section class="lista">${pendientes.map((x) => filaPremio(x, 'pendiente')).join('') || '<p class="vacio">No hay premios pendientes.</p>'}</section>
  ${revisar.length ? `<h2 class="sec">Revisar</h2><section class="lista">${revisar.map((x) => filaPremio(x, 'revisar')).join('')}</section>` : ''}

  <h2 class="sec">Todas las clientas<small>${socias.filter((s) => s.total > 0).length}</small></h2>
  <section class="lista" id="clientas">${lista}</section>

  <h2 class="sec" id="entregados">Últimos entregados</h2>
  <section class="lista">${entregados.map((x) => filaPremio(x, 'entregado')).join('') || '<p class="vacio">Aún no se ha entregado ningún premio.</p>'}</section>

  <p class="act">Actualizado a las ${hora} · el taller gratis se marca solo cuando la clienta lo reserva con su código</p>
</main>
<script>
(function(){
  var input = document.getElementById('buscar');
  var filas = document.querySelectorAll('[data-q]');
  function filtrar(){ var t = input.value.trim().toLowerCase(); filas.forEach(function(f){ f.style.display = !t || f.getAttribute('data-q').indexOf(t) > -1 ? '' : 'none'; }); }
  input.addEventListener('input', filtrar); filtrar();
  document.querySelectorAll('form').forEach(function(f){ var h = document.createElement('input'); h.type = 'hidden'; h.name = 'buscar'; f.appendChild(h); f.addEventListener('submit', function(){ h.value = input.value; }); });
})();
</script>
</body></html>`);
}

const CSS = `
  :root{--ink:#2E2622;--ink-soft:#4A3F39;--stone:#8C7C77;--blush:#F3D8CF;--blush-deep:#E7BCAC;--paper:#FDF8F3;--line:rgba(46,38,34,.12);}
  *{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:'Inter',sans-serif;background:var(--paper);color:var(--ink);-webkit-font-smoothing:antialiased;min-height:100vh;}
  header{background:var(--blush);padding:22px 16px 26px;text-align:center;}
  header img{width:64px;height:64px;border-radius:50%;box-shadow:0 8px 22px rgba(46,38,34,.14);}
  header h1{font-family:'Archivo Black',sans-serif;text-transform:uppercase;font-size:22px;letter-spacing:-.01em;margin-top:12px;}
  header p{font-family:'Fraunces',serif;font-style:italic;font-size:15px;color:var(--ink-soft);margin-top:2px;}
  .wrap{max-width:720px;margin:0 auto;padding:0 16px 40px;}
  .tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:#fff;border:1px solid var(--line);border-radius:16px;padding:5px;margin-top:-22px;position:relative;box-shadow:0 8px 20px rgba(46,38,34,.08);}
  .tab{display:flex;flex-direction:column;align-items:center;gap:1px;text-decoration:none;color:var(--ink);font-weight:800;font-size:14px;padding:10px 6px;border-radius:12px;}
  .tab small{font-weight:600;font-size:11px;color:var(--stone);}
  .tab.on{background:var(--blush);} 
  .chips{display:flex;gap:8px;overflow-x:auto;padding:12px 2px 6px;scrollbar-width:none;}
  .chips::-webkit-scrollbar{display:none;}
  .chip{flex:none;display:flex;flex-direction:column;align-items:center;gap:2px;text-decoration:none;color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:14px;padding:10px 14px;min-width:92px;box-shadow:0 6px 16px rgba(46,38,34,.06);}
  .chip-d{font-weight:800;font-size:13px;text-transform:capitalize;}
  .chip-n{font-size:11.5px;color:var(--stone);}
  .chip.on{background:var(--ink);border-color:var(--ink);}
  .chip.on .chip-d{color:var(--blush);} .chip.on .chip-n{color:#d9c3b8;}
  .resumen{background:#fff;border:1px solid var(--line);border-radius:18px;padding:18px 18px 16px;margin-top:14px;}
  .res-fecha{font-family:'Archivo Black',sans-serif;text-transform:uppercase;font-size:15px;line-height:1.25;}
  .res-nums{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px;}
  .res-nums div{background:var(--paper);border-radius:12px;padding:10px 6px;text-align:center;}
  .res-nums b{display:block;font-family:'Archivo Black',sans-serif;font-size:24px;line-height:1;}
  .res-nums span{display:block;font-size:11.5px;color:var(--stone);margin-top:4px;}
  .res-extra{font-size:12px;color:var(--ink-soft);margin-top:10px;}
  .lista{margin-top:12px;background:#fff;border:1px solid var(--line);border-radius:18px;overflow:hidden;}
  .fila{display:flex;align-items:center;gap:12px;padding:14px 16px;border-top:1px solid var(--line);cursor:pointer;-webkit-tap-highlight-color:transparent;}
  .fila:first-child{border-top:none;}
  .check{position:absolute;opacity:0;pointer-events:none;}
  .caja{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid var(--blush-deep);display:flex;align-items:center;justify-content:center;transition:.15s;}
  .check:checked + .caja{background:var(--ink);border-color:var(--ink);}
  .check:checked + .caja::after{content:'';width:10px;height:6px;border-left:2.5px solid var(--blush);border-bottom:2.5px solid var(--blush);transform:rotate(-45deg) translate(1px,-1px);}
  .info{flex:1;min-width:0;display:flex;flex-direction:column;}
  .nombre{font-weight:700;font-size:15.5px;}
  .detalle{font-size:12.5px;color:var(--stone);margin-top:2px;}
  .detalle a{color:var(--ink-soft);}
  .entradas{flex:none;text-align:center;background:var(--blush);border-radius:12px;padding:6px 10px;min-width:58px;}
  .entradas b{display:block;font-family:'Archivo Black',sans-serif;font-size:20px;line-height:1;}
  .entradas small{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;}
  .fila.ok .nombre{text-decoration:line-through;color:var(--stone);}
  .fila.ok .entradas{background:var(--paper);}
  .vacio{padding:22px 16px;text-align:center;color:var(--stone);font-size:14px;}
  .ayuda,.act{font-size:12px;color:var(--stone);text-align:center;margin-top:14px;line-height:1.5;}
  @media (min-width:720px){header{padding:30px 16px 34px;} header h1{font-size:26px;} .chips{justify-content:center;flex-wrap:wrap;}}

  .tabs{grid-template-columns:repeat(3,1fr);}
  .regalo-tag{display:inline-block;margin-top:5px;background:#2E2622;color:#F3D8CF;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:100px;}
  .club-res{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
  .club-res div{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 6px;text-align:center;}
  .club-res b{display:block;font-family:'Archivo Black',sans-serif;font-size:24px;line-height:1;}
  .club-res span{display:block;font-size:11.5px;color:var(--stone);margin-top:4px;}
  h2.sec{font-family:'Archivo Black',sans-serif;text-transform:uppercase;font-size:14px;margin:22px 2px 8px;}
  h2.sec small{font-family:'Inter',sans-serif;font-weight:600;font-size:12px;color:var(--stone);text-transform:none;margin-left:6px;}
  .cfila{display:flex;align-items:center;gap:12px;padding:13px 16px;border-top:1px solid var(--line);}
  .cfila:first-child{border-top:none;}
  .cfila .info{flex:1;min-width:0;}
  .cfila .email{font-size:12px;color:var(--stone);word-break:break-all;}
  .btn-ok{flex:none;background:var(--ink);color:var(--blush);border:none;border-radius:100px;padding:10px 14px;font-family:inherit;font-weight:800;font-size:12.5px;cursor:pointer;}
  .btn-undo{flex:none;background:none;border:none;color:var(--stone);text-decoration:underline;font-family:inherit;font-size:12px;cursor:pointer;}
  .prog{height:6px;border-radius:3px;background:var(--paper);margin-top:7px;overflow:hidden;}
  .prog i{display:block;height:100%;background:var(--ink);border-radius:3px;}
  .nivel-tag{flex:none;text-align:center;background:var(--blush);border-radius:12px;padding:6px 8px;min-width:64px;}
  .nivel-tag b{display:block;font-family:'Archivo Black',sans-serif;font-size:19px;line-height:1;}
  .nivel-tag small{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;}
  .buscar{width:100%;font-family:inherit;font-size:15px;padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:#fff;margin-top:4px;}
  .estado-revisar{color:#A4402E;font-weight:700;}
`;

module.exports = async (req, res) => {
  const CLAVE = String(process.env.PANEL_CLAVE || '').trim();
  const q = req.query || {};
  res.setHeader('Cache-Control', 'no-store');
  if (!CLAVE) return res.status(403).send('Acceso no autorizado: esta versión no tiene la variable PANEL_CLAVE.');
  if (String(q.clave || '').trim() !== CLAVE) return res.status(403).send('Acceso no autorizado: la clave no coincide.');

  try {
    // Botón «Entregado» (o «Deshacer») del Club Karama.
    if (req.method === 'POST') {
      const b = req.body || {};
      const email = club.normEmail(b.email);
      const premio = String(b.premio || '');
      if (email && /^c\d+_h\d+$/.test(premio)) {
        await club.guardarPremio(email, premio, { e: b.deshacer ? null : club.hoyISO() });
      }
      res.setHeader('Location', `?clave=${encodeURIComponent(q.clave)}&taller=club${b.buscar ? '&buscar=' + encodeURIComponent(b.buscar) : ''}#${b.deshacer ? 'entregados' : 'pendientes'}`);
      return res.status(303).end();
    }

    if (q.taller === 'club') return await panelClub(q, res);

    const [filas, socias] = await Promise.all([
      analizarTodo(),
      club.clubCompleto(false, { simular: !!q.simular }).catch((err) => { console.error('Club: no se pudo cargar para el panel', err); return []; }),
    ]);
    const regalosDe = {};
    socias.forEach((s) => {
      const pend = s.premios.filter((p) => p.estado === 'pendiente' && !p.taller);
      if (pend.length) regalosDe[s.email] = pend.map((p) => p.premio.toLowerCase().replace(/^una /, '')).join(' y ');
    });
    const ahora = Date.now();

    // Próximas fechas (se siguen viendo hasta 4 horas después de empezar el taller).
    const fechas = Object.keys(TALLERES)
      .filter((k) => Date.parse(TALLERES[k].inicio) + 4 * 3600 * 1000 > ahora)
      .sort((a, b) => Date.parse(TALLERES[a].inicio) - Date.parse(TALLERES[b].inicio));

    const porFecha = {};
    fechas.forEach((k) => {
      const reservas = filas
        .filter((f) => f.cuenta && f.clave === k)
        .sort((a, b) => a.creado - b.creado)
        .map((f) => ({ id: f.id, nombre: nombreBonito(f.nombre, f.email), telefono: f.telefono, entradas: f.plazas, bono: !f.importe, regalo: regalosDe[club.normEmail(f.email)] || '' }));
      const web = reservas.reduce((a, r) => a + r.entradas, 0);
      const extra = TALLERES[k].extra || 0;
      // Las plazas añadidas a mano (extra) salen como una fila más en la lista.
      if (extra > 0) reservas.push({ id: 'extra-' + k, nombre: TALLERES[k].extraNombre || 'Reserva por fuera de la web', telefono: '', entradas: extra, manual: true });
      porFecha[k] = { reservas, web, extra, total: web + extra };
    });

    // Pestañas por taller. Por defecto se abre el taller de la fecha más cercana.
    const taller = fechas.includes(q.fecha) ? tallerDe(q.fecha)
      : (NOMBRE_TALLER[q.taller] ? q.taller : (fechas[0] ? tallerDe(fechas[0]) : 'velas'));
    const fechasT = fechas.filter((k) => tallerDe(k) === taller);
    const sel = fechasT.includes(q.fecha) ? q.fecha : fechasT[0];
    const clave = encodeURIComponent(q.clave);
    const tabs = pestanas(q.clave, taller, !!q.simular);
    const hora = new Date().toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });

    const chips = fechasT.map((k) => `
      <a class="chip${k === sel ? ' on' : ''}" href="?clave=${clave}&fecha=${k}${q.simular ? '&simular=1' : ''}">
        <span class="chip-d">${esc(etiquetaCorta(k))}</span>
        <span class="chip-n">${porFecha[k].total} pers.</span>
      </a>`).join('');

    let cuerpo = `<p class="vacio">No hay talleres de ${NOMBRE_TALLER[taller].toLowerCase()} próximos.</p>`;
    if (sel) {
      const d = porFecha[sel];
      const lista = d.reservas.map((r) => {
        const acomp = r.entradas - 1;
        const detalle = r.manual ? `${r.entradas} plaza${r.entradas > 1 ? 's' : ''} reservada${r.entradas > 1 ? 's' : ''} a mano`
          : (acomp > 0 ? `${esc(r.nombre.split(' ')[0])} + ${acomp} acompañante${acomp > 1 ? 's' : ''}` : 'Viene sola/o');
        return `
        <label class="fila" data-id="${esc(r.id)}" data-n="${r.entradas}">
          <input type="checkbox" class="check">
          <span class="caja" aria-hidden="true"></span>
          <span class="info">
            <span class="nombre">${esc(r.nombre)}</span>
            <span class="detalle">${detalle}${r.bono ? ' · bono regalo' : ''}${r.telefono ? ` · <a href="tel:${esc(r.telefono)}">${esc(r.telefono)}</a>` : ''}</span>
            ${r.regalo ? `<span class="regalo-tag">🎁 Tiene ${esc(r.regalo)} pendiente</span>` : ''}
          </span>
          <span class="entradas"><b>${r.entradas}</b><small>entrada${r.entradas > 1 ? 's' : ''}</small></span>
        </label>`;
      }).join('') || '<p class="vacio">Todavía no hay reservas para esta fecha.</p>';

      cuerpo = `
      <section class="resumen">
        <div class="res-fecha">${esc(etiquetaFecha(sel))}</div>
        <div class="res-nums">
          <div><b>${d.total}</b><span>personas</span></div>
          <div><b>${d.reservas.length}</b><span>reservas</span></div>
          <div><b id="llegados">0</b><span>han llegado</span></div>
        </div>
      </section>
      <section class="lista">${lista}</section>
      <p class="ayuda">Toca a cada persona cuando llegue para marcarla. Las marcas se guardan solo en este dispositivo.</p>`;
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(`<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Asistentes · Karama Candle</title>
<link rel="icon" href="${LOGO_URL}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Fraunces:ital,wght@1,400;1,500&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style></head>
<body>
<header>
  <img src="${LOGO_URL}" alt="Karama Candle">
  <h1>Lista de asistentes</h1>
  <p>Talleres Karama · Bilbao</p>
</header>
<main class="wrap">
  <nav class="tabs">${tabs}</nav>
  <nav class="chips">${chips}</nav>
  ${cuerpo}
  <p class="act">Actualizado a las ${hora} · se actualiza solo cada minuto</p>
</main>
<script>
(function(){
  var fecha = ${JSON.stringify(sel || '')};
  function key(id){ return 'karama-llegada-' + fecha + '-' + id; }
  function get(k){ try { return localStorage.getItem(k) === '1'; } catch(e){ return false; } }
  function set(k,v){ try { v ? localStorage.setItem(k,'1') : localStorage.removeItem(k); } catch(e){} }
  var filas = document.querySelectorAll('.fila');
  function contar(){
    var n = 0;
    filas.forEach(function(f){ if (f.querySelector('.check').checked) n += parseInt(f.getAttribute('data-n'),10) || 0; });
    var el = document.getElementById('llegados'); if (el) el.textContent = n;
  }
  filas.forEach(function(f){
    var c = f.querySelector('.check'), id = f.getAttribute('data-id');
    c.checked = get(key(id)); f.classList.toggle('ok', c.checked);
    c.addEventListener('change', function(){ set(key(id), c.checked); f.classList.toggle('ok', c.checked); contar(); });
  });
  contar();
  setInterval(function(){ if (document.visibilityState === 'visible') location.reload(); }, 60000);
})();
</script>
</body></html>`);
  } catch (err) {
    console.error('Error en el panel de asistentes:', err);
    return res.status(500).send('Error cargando el panel. Inténtalo de nuevo en unos segundos.');
  }
};
