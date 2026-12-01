// api/club.js
// «MI CLUB KARAMA»: la página donde cada clienta ve sus entradas, su nivel, sus
// regalos y su historial. Una sola página para todas: cambian los datos según
// quién entre. Se entra con el email + un código de 6 cifras que llega al correo
// (sin cuentas ni contraseñas). Nunca se enseñan datos solo por escribir un email.
//
// Abrir: https://karama-stripe-backend.vercel.app/api/club
// (cuando esté el subdominio: https://club.karamacandle.com)
//
// Herramientas internas (piden la clave del panel, PANEL_CLAVE):
//  ?clave=X&accion=datos[&simular=1]       → datos del club en JSON (lo usa Femax OS)
//  POST ?clave=X&accion=entregar {email, premio, deshacer} → marcar un premio como entregado (Femax OS)
//  ?clave=X&accion=pruebas                   → PÁGINA DE PRUEBAS con todos los enlaces (no envía nada)
//  ?clave=X&demo=7                           → página de una clienta inventada con 7 entradas
//  ?clave=X&ver=email&simular=1              → página de una clienta real contando TODO su historial
//  ?clave=X&accion=email&tipo=confirmacion&entradas=5 → ver un email en el navegador (no se envía)
//  ?clave=X&ver=email@cliente.com            → ver la página de esa clienta (sin código)
//  ?clave=X&accion=lanzamiento               → lista de quién recibiría el email de lanzamiento (no envía)
//  ?clave=X&accion=lanzamiento&prueba=hola@milicorbo.com&como=email@cliente.com
//                                            → manda el email de lanzamiento de esa clienta SOLO a la prueba
//  ?clave=X&accion=premio&prueba=hola@milicorbo.com&como=email@cliente.com&hito=5
//                                            → manda el email de premio de ejemplo SOLO a la prueba
//  ?clave=X&accion=lanzamiento&enviar=SI     → envío real (solo con CLUB_ACTIVO = true; por tandas)

const club = require('./_club');
const { paginaVistaPanel } = require('./_vista_panel');

const COOKIE = 'club_karama';

function leerCookie(req, nombre) {
  const c = req.headers.cookie || '';
  const m = c.split(/;\s*/).find((x) => x.startsWith(nombre + '='));
  return m ? decodeURIComponent(m.slice(nombre.length + 1)) : '';
}

function html(res, cuerpo, status = 200) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(status).send(cuerpo);
}

// ---------------------------------------------------------------------------
// Diseño común
// ---------------------------------------------------------------------------
function pagina(titulo, contenido, extraHead = '') {
  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#F3D8CF">
<title>${club.esc(titulo)} · Karama Candle</title>
<link rel="icon" href="${club.LOGO_URL}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Fraunces:ital,wght@1,400;1,500&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  :root{--ink:#2E2622;--ink-soft:#4A3F39;--stone:#8C7C77;--blush:#F3D8CF;--blush-soft:#FBEDE8;--blush-deep:#E7BCAC;--paper:#FDF8F3;--line:rgba(46,38,34,.12);}
  *{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:'Inter',sans-serif;background:var(--paper);color:var(--ink);-webkit-font-smoothing:antialiased;min-height:100vh;}
  header{background:var(--blush);padding:26px 18px 46px;text-align:center;}
  header img{width:62px;height:62px;border-radius:50%;box-shadow:0 8px 22px rgba(46,38,34,.14);}
  .eyebrow{font-weight:800;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--ink-soft);margin-top:12px;}
  header h1{font-family:'Archivo Black',sans-serif;text-transform:uppercase;font-size:24px;line-height:1.1;letter-spacing:-.01em;margin-top:6px;}
  header p{font-family:'Fraunces',serif;font-style:italic;font-size:16px;color:var(--ink-soft);margin-top:6px;}
  .nivel{display:inline-block;margin-top:12px;background:var(--ink);color:var(--blush);font-weight:800;font-size:12px;letter-spacing:.08em;text-transform:uppercase;padding:7px 14px;border-radius:100px;}
  .wrap{max-width:560px;margin:0 auto;padding:0 16px 48px;}
  .card{background:#fff;border:1px solid var(--line);border-radius:20px;padding:20px;margin-top:14px;box-shadow:0 8px 22px rgba(46,38,34,.06);}
  .card.top{margin-top:-30px;position:relative;}
  h2{font-family:'Archivo Black',sans-serif;text-transform:uppercase;font-size:14px;letter-spacing:.02em;margin-bottom:12px;}
  .big{font-family:'Archivo Black',sans-serif;font-size:46px;line-height:1;}
  .big small{font-family:'Inter',sans-serif;font-weight:700;font-size:15px;color:var(--stone);margin-left:6px;}
  .frase{font-size:15px;line-height:1.5;margin-top:8px;color:var(--ink-soft);}
  .frase strong{color:var(--ink);}
  .barra{display:grid;grid-template-columns:repeat(15,1fr);gap:4px;margin:18px 0 8px;}
  .barra i{height:12px;border-radius:6px;background:var(--blush-soft);border:1px solid var(--blush-deep);}
  .barra i.on{background:var(--ink);border-color:var(--ink);}
  .barra i.hito{height:18px;margin-top:-3px;}
  .hitos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px;}
  .hitos div{background:var(--paper);border-radius:14px;padding:10px 6px;text-align:center;font-size:12px;color:var(--stone);}
  .hitos div b{display:block;font-size:20px;}
  .hitos div strong{display:block;color:var(--ink);font-size:12.5px;margin-top:2px;}
  .hitos div.ok{background:var(--blush);color:var(--ink-soft);}
  .nota{font-size:12.5px;color:var(--stone);margin-top:12px;line-height:1.5;}
  .regalo{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--line);}
  .regalo:first-of-type{border-top:none;padding-top:0;}
  .regalo .ic{flex:none;width:42px;height:42px;border-radius:50%;background:var(--blush-soft);display:flex;align-items:center;justify-content:center;font-size:20px;}
  .regalo .tx{flex:1;min-width:0;}
  .regalo .tx b{display:block;font-size:15px;}
  .regalo .tx span{display:block;font-size:13px;color:var(--stone);margin-top:2px;line-height:1.45;}
  .estado{flex:none;font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;padding:5px 9px;border-radius:100px;background:var(--blush);}
  .estado.entregado,.estado.canjeado{background:var(--paper);color:var(--stone);}
  .codigo{font-family:'Courier New',monospace;font-weight:700;font-size:20px;letter-spacing:.06em;background:var(--blush-soft);border:1px dashed var(--blush-deep);border-radius:12px;padding:10px;text-align:center;margin-top:8px;user-select:all;}
  .hist{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line);font-size:14px;}
  .hist:first-of-type{border-top:none;padding-top:0;}
  .hist span{color:var(--stone);font-size:12.5px;display:block;margin-top:2px;}
  .hist b{flex:none;background:var(--blush-soft);border-radius:10px;padding:4px 10px;font-size:13px;height:fit-content;}
  .vacio{font-size:14px;color:var(--stone);}
  .btn{display:block;width:100%;text-align:center;background:var(--ink);color:var(--blush);font-weight:800;font-size:14px;letter-spacing:.06em;text-transform:uppercase;text-decoration:none;border:none;border-radius:100px;padding:16px;cursor:pointer;font-family:inherit;}
  .btn:disabled{opacity:.5;}
  .btn.sec{background:transparent;color:var(--ink);border:1.5px solid var(--ink);margin-top:12px;}
  input{width:100%;font-family:inherit;font-size:17px;padding:15px 16px;border:1.5px solid var(--blush-deep);border-radius:14px;background:#fff;color:var(--ink);margin:10px 0 12px;outline:none;}
  input:focus{border-color:var(--ink);}
  input.cod{text-align:center;font-size:28px;letter-spacing:10px;font-weight:800;}
  .msg{font-size:13.5px;margin-top:10px;min-height:18px;color:var(--ink-soft);text-align:center;}
  .msg.err{color:#A4402E;}
  .pie{text-align:center;font-size:12.5px;color:var(--stone);margin-top:22px;line-height:1.7;}
  .pie a{color:var(--ink-soft);}
  .admin{background:#2E2622;color:#F3D8CF;text-align:center;font-size:12px;font-weight:700;padding:8px;}
  @media (min-width:600px){header h1{font-size:28px;}}
</style>${extraHead}</head>
<body>${contenido}</body></html>`;
}

const ESTADO = { pendiente: 'Pendiente', entregado: 'Entregado', canjeado: 'Usado', caducado: 'Caducado', revisar: 'En revisión' };

function paginaSocia(s, admin, simulada) {
  const e = club.esc;
  const barra = Array.from({ length: club.CICLO }, (_, i) => {
    const n = i + 1;
    return `<i class="${n <= s.cuenta ? 'on' : ''}${club.HITOS.some((h) => h.n === n) ? ' hito' : ''}"></i>`;
  }).join('');
  const hitos = club.HITOS.map((h) => `<div class="${s.cuenta >= h.n ? 'ok' : ''}"><b>${h.icono}</b>${h.n} entradas<strong>${e(h.premio)}</strong></div>`).join('');
  const fecha = (sec) => club.fechaEs(sec * 1000);

  const premios = s.premios.filter((p) => p.estado !== 'revisar').sort((a, b) => b.fecha - a.fecha);
  const regalos = premios.map((p) => {
    let detalle = `Conseguido el ${fecha(p.fecha)}.`;
    if (p.estado === 'pendiente') detalle += p.taller ? ' Reserva en la web y usa este código al pagar:' : ' Te lo damos en tu próximo taller.';
    if (p.estado === 'entregado') detalle += p.entregado ? ` Entregado el ${club.fechaEs(Date.parse(p.entregado))}.` : '';
    if (p.estado === 'canjeado') detalle += ' Ya lo has usado. ¡Gracias!';
    if (p.estado === 'caducado') detalle += ' El código ha caducado: escríbenos y lo vemos.';
    const cod = p.taller && p.estado === 'pendiente' && p.codigo
      ? `<div class="codigo">${e(p.codigo)}</div>${p.caducaCodigo ? `<span>Válido hasta el ${club.fechaEs(Date.parse(p.caducaCodigo))}.</span>` : ''}`
      : (p.taller && p.estado === 'pendiente' ? '<span>Te mandaremos el código por email.</span>' : '');
    return `<div class="regalo"><div class="ic">${p.icono}</div><div class="tx"><b>${e(p.premio)}</b><span>${detalle}</span>${cod}</div><span class="estado ${p.estado}">${ESTADO[p.estado]}</span></div>`;
  }).join('') || `<p class="vacio">Aún no tienes regalos. ¡El primero llega con tu entrada número 5!</p>`;

  const historial = s.historial.map((h) => `<div class="hist"><div>${e(h.concepto)}<span>Comprado el ${fecha(h.fecha)}</span></div><b>${h.entradas} entrada${h.entradas > 1 ? 's' : ''}</b></div>`).join('')
    || `<p class="vacio">Aún no hay entradas desde que empezó el club (${club.fechaEs(club.DESDE_MS)}). ¡Tu próxima reserva ya cuenta!</p>`;

  const frase = club.fraseProgreso(s);
  const caduca = s.caduca ? `Tus entradas se mantienen mientras vengas al menos una vez al año: tienes hasta el <b>${club.fechaEs(s.caduca)}</b> para tu próxima reserva.` : '';
  const hayCodigoPendiente = premios.some((p) => p.taller && p.estado === 'pendiente');

  return pagina('Mi Club Karama', `
${admin ? `<div class="admin">${s.demo ? 'Clienta inventada para pruebas' : simulada ? 'Simulación con todo su historial' : 'Vista de administración'} · ${e(s.email)}</div>` : ''}
<header>
  <img src="${club.LOGO_URL}" alt="Karama Candle">
  <div class="eyebrow">Mi Club Karama</div>
  <h1>Hola${s.primerNombre ? ', ' + e(s.primerNombre) : ''}</h1>
  <p>Gracias por crear con nosotras</p>
  ${s.nivel ? `<span class="nivel">Nivel ${e(s.nivel)}</span>` : ''}
</header>
<main class="wrap">
  <section class="card top">
    <div class="big">${s.cuenta}<small>de ${s.siguiente.n} entradas</small></div>
    <p class="frase">${frase}</p>
    <div class="barra">${barra}</div>
    <div class="hitos">${hitos}</div>
    ${caduca ? `<p class="nota">${caduca}</p>` : ''}
    ${s.vueltas ? `<p class="nota">Vueltas completas al club: <b>${s.vueltas}</b> · Entradas en total: <b>${s.total}</b></p>` : ''}
  </section>
  <section class="card">
    <h2>Mis regalos</h2>
    ${regalos}
  </section>
  <section class="card">
    <h2>Mis talleres</h2>
    ${historial}
  </section>
  <section class="card">
    <h2>Cómo funciona</h2>
    <p class="frase" style="margin-top:0">Desde el ${club.fechaEs(club.DESDE_MS)}, cada entrada que compras suma, también las que compras para otras personas y los bonos regalo que regalas. Las entradas reservadas con un bono o con tu taller gratis no suman, para no contar dos veces. Al llegar a 15 el contador vuelve a empezar.</p>
  </section>
  <div style="margin-top:18px"><a class="btn" href="${club.WEB_URL}">${hayCodigoPendiente ? 'Reservar mi taller gratis' : 'Reservar mi próximo taller'}</a></div>
  <p class="pie">¿Algo no cuadra? Escríbenos a <a href="mailto:karamacandle@gmail.com">karamacandle@gmail.com</a><br>${admin ? '' : '<a href="?accion=salir">Salir</a>'}</p>
</main>`);
}

function paginaEntrar() {
  return pagina('Mi Club Karama', `
<header>
  <img src="${club.LOGO_URL}" alt="Karama Candle">
  <div class="eyebrow">Club Karama</div>
  <h1>Tus entradas suman</h1>
  <p>5 entradas, una vela · 10, una vela de recipiente · 15, un taller gratis</p>
</header>
<main class="wrap">
  <section class="card top" id="paso1">
    <h2>Entra en tu club</h2>
    <p class="frase" style="margin-top:0">Escribe el email con el que reservaste y te mandamos un código para entrar. Sin contraseñas.</p>
    <form id="f1"><input type="email" id="email" autocomplete="email" inputmode="email" placeholder="tu@email.com" required>
    <button class="btn" id="b1">Enviarme el código</button></form>
    <p class="msg" id="m1"></p>
  </section>
  <section class="card top" id="paso2" style="display:none">
    <h2>Escribe tu código</h2>
    <p class="frase" style="margin-top:0">Si <b id="donde"></b> tiene reservas en Karama, te acaba de llegar un código de 6 cifras. Mira también en promociones o spam.</p>
    <form id="f2"><input class="cod" id="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······" required>
    <button class="btn" id="b2">Entrar</button></form>
    <p class="msg" id="m2"></p>
    <button class="btn sec" id="otro" type="button">Usar otro email</button>
  </section>
  <p class="pie">¿Dudas? Escríbenos a <a href="mailto:karamacandle@gmail.com">karamacandle@gmail.com</a></p>
</main>
<script>
(function(){
  var reto = null;
  function $(id){ return document.getElementById(id); }
  function post(datos){
    return fetch(location.pathname, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(datos), credentials:'same-origin' })
      .then(function(r){ return r.json(); });
  }
  $('f1').addEventListener('submit', function(ev){
    ev.preventDefault();
    var email = $('email').value.trim();
    $('b1').disabled = true; $('m1').className = 'msg'; $('m1').textContent = 'Enviando…';
    post({ accion:'codigo', email: email }).then(function(r){
      $('b1').disabled = false;
      if (r.espera) { $('m1').className = 'msg err'; $('m1').textContent = 'Te acabamos de mandar un código. Espera un minuto antes de pedir otro.'; return; }
      if (!r.reto) { $('m1').className = 'msg err'; $('m1').textContent = r.error || 'No se ha podido enviar. Inténtalo de nuevo.'; return; }
      reto = r.reto; $('donde').textContent = email; $('m1').textContent = '';
      $('paso1').style.display = 'none'; $('paso2').style.display = 'block'; $('codigo').focus();
    }).catch(function(){ $('b1').disabled = false; $('m1').className = 'msg err'; $('m1').textContent = 'Error de conexión. Inténtalo de nuevo.'; });
  });
  $('f2').addEventListener('submit', function(ev){
    ev.preventDefault();
    $('b2').disabled = true; $('m2').className = 'msg'; $('m2').textContent = 'Comprobando…';
    post({ accion:'entrar', reto: reto, codigo: $('codigo').value }).then(function(r){
      if (r.ok) { $('m2').textContent = '¡Dentro!'; location.reload(); return; }
      $('b2').disabled = false; $('m2').className = 'msg err'; $('m2').textContent = r.error || 'El código no es correcto.';
    }).catch(function(){ $('b2').disabled = false; $('m2').className = 'msg err'; $('m2').textContent = 'Error de conexión. Inténtalo de nuevo.'; });
  });
  $('otro').addEventListener('click', function(){ $('paso2').style.display='none'; $('paso1').style.display='block'; $('codigo').value=''; $('m2').textContent=''; });
})();
</script>`);
}

function paginaMensaje(titulo, texto) {
  return pagina(titulo, `<header><img src="${club.LOGO_URL}" alt="Karama Candle"><div class="eyebrow">Club Karama</div><h1>${club.esc(titulo)}</h1></header>
<main class="wrap"><section class="card top"><p class="frase" style="margin-top:0">${texto}</p></section></main>`);
}


// Página de pruebas: todos los enlaces para ver la experiencia sin enviar nada.
async function paginaPruebas(q) {
  const c = encodeURIComponent(q.clave);
  const base = '';
  const l = (href, texto, nota) => `<a class="item" href="${href}" target="_blank"><b>${texto}</b>${nota ? `<span>${nota}</span>` : ''}</a>`;
  let reales = '';
  try {
    const socias = (await club.clubCompleto(false, { simular: true })).filter((s) => s.total > 0).sort((a, b) => b.total - a.total).slice(0, 8);
    reales = socias.map((s) => l(`?clave=${c}&ver=${encodeURIComponent(s.email)}&simular=1`, club.esc(s.nombre), `${s.total} entradas en su historial · ${s.cuenta} en la vuelta actual`)).join('');
  } catch (err) { reales = '<p class="vacio">No se pudieron cargar las clientas.</p>'; }
  const demos = [[0, 'Recién lanzado: 0 entradas'], [3, '3 entradas: le faltan 2 para la vela'], [5, '5 entradas: vela pendiente'], [12, '12 entradas: vela entregada y vela de recipiente pendiente'], [15, '15 entradas: taller gratis con su código'], [17, '17 entradas: segunda vuelta']];
  return pagina('Pruebas del Club', `
<header>
  <img src="${club.LOGO_URL}" alt="Karama Candle">
  <div class="eyebrow">Solo para Femax y Karama</div>
  <h1>Pruebas del Club</h1>
  <p>Nada de esta página escribe a clientas ni cambia sus datos</p>
</header>
<main class="wrap">
  <style>.item{display:block;text-decoration:none;color:var(--ink);padding:13px 0;border-top:1px solid var(--line);} .item:first-of-type{border-top:none;padding-top:0;} .item b{display:block;font-size:15px;} .item span{display:block;font-size:12.5px;color:var(--stone);margin-top:2px;}</style>
  <section class="card top">
    <h2>1 · Lo que ve la clienta</h2>
    ${l(base + `?accion=salir`, 'Pantalla para entrar (email + código)', 'Prueba a entrar con hola@milicorbo.com: te llega un código de verdad, solo a ti')}
    ${demos.map(([n, t]) => l(`?clave=${c}&demo=${n}`, t, 'Clienta inventada')).join('')}
  </section>
  <section class="card">
    <h2>2 · Los emails</h2>
    ${l(`?clave=${c}&accion=email&tipo=lanzamiento`, 'Email de lanzamiento', 'Lo reciben todas las clientas el día que se active')}
    ${l(`?clave=${c}&accion=email&tipo=confirmacion&entradas=3`, 'Confirmación de reserva con su progreso', 'Lleva 3 entradas')}
    ${l(`?clave=${c}&accion=email&tipo=confirmacion&entradas=5`, 'Confirmación de la reserva que llega a 5', 'Con «¡Has conseguido tu vela!»')}
    ${l(`?clave=${c}&accion=email&tipo=premio&entradas=5`, 'Email de premio: vela', '')}
    ${l(`?clave=${c}&accion=email&tipo=premio&entradas=10`, 'Email de premio: vela de recipiente', '')}
    ${l(`?clave=${c}&accion=email&tipo=premio&entradas=15`, 'Email de premio: taller gratis', 'Con su código para reservar')}
    ${l(`?clave=${c}&accion=email&tipo=codigo`, 'Email con el código de acceso', '')}
    ${l(`?clave=${c}&accion=email&tipo=recordatorio`, 'Recordatorio del día antes, con el botón del club', '')}
    ${l(`?clave=${c}&accion=email&tipo=resena`, 'Email de reseña, con el botón del club', '')}
  </section>
  <section class="card">
    <h2>3 · El panel de Karama (pestaña Club Karama)</h2>
    ${l(`?clave=${c}&accion=vista-panel&simular=1`, 'Panel de Karama · Club Karama (simulación)', 'Como si el club existiera desde la primera venta, con vuestras clientas reales. Así se verá en Femax OS')}
    ${l(`?clave=${c}&accion=vista-panel&simular=0`, 'Panel de Karama · Club Karama (real)', 'Desde el lanzamiento: al principio estará vacío')}
    <p class="frase" style="margin:10px 0 0;font-size:13px">En la pestaña Asistencia del panel, junto a cada persona con un regalo pendiente, saldrá «🎁 Tiene vela pendiente».</p>
  </section>
  <section class="card">
    <h2>4 · Clientas reales (simulación)</h2>
    <p class="frase" style="margin:0 0 10px">Su página como si todo su historial contara. Solo para comprobar que las cifras cuadran.</p>
    ${reales || '<p class="vacio">Todavía no hay compras.</p>'}
  </section>
</main>`);
}

// ---------------------------------------------------------------------------
// Herramientas internas
// ---------------------------------------------------------------------------
// Datos del club en el formato que usa la pestaña «Club Karama» del panel de Karama (Femax OS).
async function datosClub(simular) {
  const socias = await club.clubCompleto(true, { simular });
  return {
    activo: club.CLUB_ACTIVO, desde: club.CLUB_DESDE, simulacion: !!simular,
    hitos: club.HITOS.map((h) => ({ n: h.n, premio: h.premio, nivel: h.nivel, icono: h.icono })),
    socias: socias.filter((s) => s.total > 0 || s.premios.length).map((s) => ({
      email: s.email, nombre: s.nombre, cuenta: s.cuenta, total: s.total, vueltas: s.vueltas, nivel: s.nivel,
      siguiente: { n: s.siguiente.n, premio: s.siguiente.premio }, faltan: s.faltan, caducado: s.caducado,
      ultima: s.ultima ? new Date(s.ultima).toISOString() : '', caduca: s.caduca ? new Date(s.caduca).toISOString() : '',
      premios: s.premios.map((p) => ({ clave: p.clave, hito: p.hito, premio: p.premio, icono: p.icono, taller: p.taller, estado: p.estado,
        fecha: p.fecha ? new Date(p.fecha * 1000).toISOString() : '', entregado: p.entregado || '', codigo: p.codigo || '' })),
    })),
    actualizado: new Date().toISOString(),
  };
}

const LOTE = 20; // emails de lanzamiento por cada vez que se abre el enlace (límite de tiempo de Vercel)

async function herramientas(q, res, req) {
  const accion = q.accion;

  // Datos del club en JSON para Femax OS (sección «Club Karama», vía la función portal-datos de Supabase).
  if (accion === 'datos') return res.status(200).json(await datosClub(!!q.simular));

  // Vista previa de la pestaña «Club Karama» del panel de Karama (Femax OS), con los datos de aquí.
  if (accion === 'vista-panel') {
    const sim = q.simular !== '0';
    const aviso = '<div class="empty" style="text-align:left;margin-bottom:14px"><b>Vista previa</b> de la pestaña «Club Karama» del panel de Karama en Femax OS. Los botones no guardan nada aquí.</div>';
    return html(res, paginaVistaPanel(await datosClub(sim), aviso));
  }

  // Marcar un premio como entregado (o deshacerlo) desde Femax OS.
  if (accion === 'entregar') {
    const b = (req && req.method === 'POST' && req.body && typeof req.body === 'object') ? req.body : q;
    const email = club.normEmail(b.email);
    const premio = String(b.premio || '');
    if (!email || !/^c\d+_h\d+$/.test(premio)) return res.status(400).json({ error: 'Faltan el email o el premio' });
    const st = await club.guardarPremio(email, premio, { e: b.deshacer ? null : club.hoyISO() });
    return res.status(200).json({ ok: true, email, premio, entregado: st.e || '' });
  }

  if (accion === 'pruebas') return html(res, await paginaPruebas(q));

  if (q.demo != null) return html(res, paginaSocia(club.sociaDemo(q.demo), true));

  if (q.ver) {
    const s = await club.clubDe(q.ver, true, { simular: !!q.simular });
    return html(res, paginaSocia(s, true, !!q.simular));
  }

  if (accion === 'email') {
    const s = club.sociaDemo(q.entradas);
    const tipo = String(q.tipo || '');
    let cuerpo = '';
    if (tipo === 'confirmacion') {
      cuerpo = require('./webhook').bookingThanksHtml({ dateDescription: 'Sábado 12 de diciembre, 10:30 a 13:30 (Especial Navidad) · Unibertsitate Etorbidea, 8, Bilbao', quantity: 1, taller: 'velas', bloqueClub: club.bloqueProgreso(s) });
    } else if (tipo === 'premio') {
      const p = s.nuevos[0] || { ...club.HITOS[0], hito: 5, taller: false };
      cuerpo = club.emailPremio(s, { hito: p.hito || p.n, premio: p.premio, corto: p.corto, icono: p.icono, taller: !!p.taller }, p.taller ? 'KARAMA-DEMO7Q' : '', p.taller ? new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10) : '');
    } else if (tipo === 'lanzamiento') {
      cuerpo = club.emailLanzamiento({ ...club.sociaDemo(0), email: 'laura@ejemplo.com' });
    } else if (tipo === 'codigo') {
      cuerpo = club.emailCodigo('482915');
    } else if (tipo === 'recordatorio') {
      const { TALLERES } = require('./_plazas');
      const clave = Object.keys(TALLERES).find((k) => Date.parse(TALLERES[k].inicio) > Date.now()) || Object.keys(TALLERES).pop();
      cuerpo = require('./recordatorio').emailHtml({ nombre: 'Laura', clave, plazas: 1, para: club.PRUEBA_EMAILS[0] });
    } else if (tipo === 'resena') {
      cuerpo = require('./resenas').emailHtml(club.PRUEBA_EMAILS[0]);
    } else return res.status(400).send('Tipo de email no reconocido');
    return html(res, cuerpo);
  }

  if (accion === 'premio') {
    if (!club.esPrueba(q.prueba)) return res.status(400).json({ error: 'Las pruebas solo se mandan a: ' + club.PRUEBA_EMAILS.join(', ') });
    const s = await club.clubDe(q.como || q.prueba, true);
    const h = club.HITOS.find((x) => x.n === parseInt(q.hito, 10)) || club.HITOS[0];
    const p = { hito: h.n, premio: h.premio, corto: h.corto, icono: h.icono, taller: !!h.taller };
    await club.enviarEmail(q.prueba, '[PRUEBA] ' + club.asuntoPremio(p), club.emailPremio(s, p, h.taller ? 'KARAMA-EJEMPLO' : '', h.taller ? new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10) : ''));
    return res.status(200).json({ ok: true, enviado_a: q.prueba, como: s.email, hito: h.n });
  }

  if (accion === 'lanzamiento') {
    const socias = (await club.clubCompleto(true)).filter((s) => s.clienta && !s.baja);

    if (q.prueba) {
      if (!club.esPrueba(q.prueba)) return res.status(400).json({ error: 'Las pruebas solo se mandan a: ' + club.PRUEBA_EMAILS.join(', ') });
      const s = q.como ? socias.find((x) => x.email === club.normEmail(q.como)) || (await club.clubDe(q.como, true)) : (await club.clubDe(q.prueba, true));
      await club.enviarEmail(q.prueba, '[PRUEBA] ' + club.asuntoLanzamiento(s), club.emailLanzamiento(s));
      return res.status(200).json({ ok: true, enviado_a: q.prueba, como: s.email, cuenta: s.cuenta, premios: s.premios.map((p) => p.clave + ':' + p.estado) });
    }

    const pendientes = socias.filter((s) => !s.lanzamiento);
    if (q.enviar !== 'SI') {
      return res.status(200).json({
        activo: club.CLUB_ACTIVO,
        aviso: 'No se ha enviado nada. Para enviar de verdad: CLUB_ACTIVO = true y añadir &enviar=SI.',
        recibirian: pendientes.length,
        ya_enviado: socias.length - pendientes.length,
        lista: pendientes.map((s) => ({ email: s.email, nombre: s.nombre, entradas: s.cuenta, total: s.total, premios: s.premios.filter((p) => p.estado === 'pendiente').map((p) => p.premio) })),
      });
    }
    if (!club.CLUB_ACTIVO) return res.status(400).json({ error: 'El club no está activo (CLUB_ACTIVO = false en api/_club.js). No se envía nada.' });

    const enviados = [];
    const errores = [];
    for (const s of pendientes.slice(0, LOTE)) {
      try {
        await club.enviarEmail(s.email, club.asuntoLanzamiento(s), club.emailLanzamiento(s));
        await club.guardar(s.email, { club_lanzamiento: club.hoyISO() });
        // Los premios que ya tiene quedan avisados (el del taller gratis lleva su propio email con el código).
        for (const p of s.premios.filter((x) => x.estado === 'pendiente' && !x.avisado)) {
          if (p.taller) await club.avisarPremios({ ...s, premios: [p] });
          else await club.guardarPremio(s.email, p.clave, { a: club.hoyISO() });
        }
        enviados.push(s.email);
      } catch (err) {
        console.error('Lanzamiento no enviado a', s.email, err.message);
        errores.push({ email: s.email, error: err.message });
      }
      await club.esperar(600);
    }
    const quedan = Math.max(0, pendientes.length - LOTE);
    return res.status(200).json({ ok: true, enviados: enviados.length, errores, quedan, aviso: quedan ? 'Quedan emails: vuelve a abrir este mismo enlace para mandar la siguiente tanda.' : 'Lanzamiento terminado.' });
  }

  return res.status(400).json({ error: 'Acción no reconocida' });
}

// ---------------------------------------------------------------------------
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || {};

  try {
    // Baja de los correos del club
    if (q.baja) {
      const email = club.leerBaja(String(q.baja));
      if (!email) return html(res, paginaMensaje('Enlace no válido', 'Este enlace no es válido. Escríbenos a karamacandle@gmail.com y lo hacemos a mano.'), 400);
      await club.guardar(email, { club_baja: club.hoyISO() });
      return html(res, paginaMensaje('Hecho', 'No te mandaremos más correos del Club Karama. Tus entradas siguen sumando igual y puedes ver tu club cuando quieras.'));
    }

    // Herramientas internas
    if (q.clave || q.ver) {
      const CLAVE = String(process.env.PANEL_CLAVE || '').trim();
      if (!CLAVE) return res.status(403).send('Acceso no autorizado: esta versión no tiene la variable PANEL_CLAVE.');
      if (String(q.clave || '').trim() !== CLAVE) return res.status(403).send('Acceso no autorizado: la clave no coincide.');
      return await herramientas(q, res, req);
    }

    // Acceso con código
    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      if (b.accion === 'codigo') {
        const r = await club.pedirCodigo(String(b.email || ''));
        return res.status(200).json(r);
      }
      if (b.accion === 'entrar') {
        const r = await club.comprobarCodigo(String(b.reto || ''), String(b.codigo || ''));
        if (r.error) return res.status(200).json({ ok: false, error: r.error });
        res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(r.sesion)}; Path=/; Max-Age=${r.dias * 86400}; HttpOnly; Secure; SameSite=Lax`);
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'Acción no reconocida' });
    }

    if (q.accion === 'salir') {
      res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
      res.setHeader('Location', req.url.split('?')[0]);
      return res.status(302).end();
    }

    const email = club.leerSesion(leerCookie(req, COOKIE));
    if (!email) return html(res, paginaEntrar());
    const s = await club.clubDe(email);
    // Si tiene un taller gratis sin código todavía (premios de antes del lanzamiento), se crea ahora.
    if (club.activoPara(email)) {
      for (const p of s.premios.filter((x) => x.taller && x.estado === 'pendiente' && !x.codigo)) {
        try {
          const st = await club.asegurarCodigo(email, p);
          p.codigo = st.k; p.caducaCodigo = st.x;
        } catch (err) { console.error('Club: no se pudo crear el código del taller gratis', email, err.message); }
      }
    }
    return html(res, paginaSocia(s, false));
  } catch (err) {
    console.error('Error en Mi Club Karama:', err);
    if (req.method === 'POST') return res.status(500).json({ error: 'Algo ha fallado. Inténtalo de nuevo en unos segundos.' });
    return html(res, paginaMensaje('Un momento', 'No hemos podido cargar tu club. Inténtalo de nuevo en unos segundos.'), 500);
  }
};
