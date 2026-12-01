// api/_club.js
// CLUB KARAMA · sistema de recompensas. Empieza por "_" para que Vercel NO lo
// publique como URL: lo usan por dentro club.js, asistentes.js, webhook.js,
// recordatorio.js y resenas.js.
//
// Reglas:
//  - La clienta se identifica por su email (en minúsculas).
//  - Cuentan las ENTRADAS (plazas) pagadas con dinero: reservas de velas y de
//    recipientes por igual, y los bonos regalo para quien los paga.
//  - NO cuentan: reservas a 0 € (con bono regalo o con el taller gratis del club,
//    para no contar dos veces), reembolsos (restan), aplazadas sin fecha y pruebas.
//  - Premios: 5 entradas → una vela · 10 → una vela de recipiente · 15 → un taller gratis.
//  - Al llegar a 15 el contador vuelve a 0 y empieza otra vuelta.
//  - Caducidad: si pasan 12 meses sin comprar, el contador vuelve a 0 (los premios
//    ya conseguidos no se pierden).
//  - Solo cuentan las compras DESDE EL LANZAMIENTO (CLUB_DESDE). Las anteriores no suman:
//    todas las clientas empiezan en 0. (Sí se usan para saber quién es clienta: email
//    de lanzamiento y acceso a «Mi Club Karama».)
//
// Dónde se guarda lo que Stripe no sabe (sin base de datos aparte, gratis):
//  en un Cliente de Stripe por email, marcado con metadata club_karama = 1.
//  Cada premio es una clave p_c<vuelta>_h<hito> con JSON:
//    a = fecha del email de aviso · e = fecha de entrega · k = código del taller gratis
//    i = id del código en Stripe · x = caducidad del código
//
// MIENTRAS CLUB_ACTIVO = false NO se manda nada del club a clientas: solo a PRUEBA_EMAILS.

const crypto = require('crypto');
const { stripe, TALLERES, analizarSesion } = require('./_plazas');

// ⬇⬇⬇ CAMBIAR A true CUANDO MILI DÉ EL OK ⬇⬇⬇
const CLUB_ACTIVO = false;
// ⬆⬆⬆ ----------------------------------- ⬆⬆⬆

// ⬇⬇⬇ DÍA DEL LANZAMIENTO: solo cuentan las compras desde este día (hora de Madrid) ⬇⬇⬇
const CLUB_DESDE = process.env.CLUB_DESDE || '2026-12-01';
// ⬆⬆⬆ ------------------------------------------------------------------------------ ⬆⬆⬆
const DESDE_MS = Date.parse(CLUB_DESDE + 'T00:00:00+01:00');

const PRUEBA_EMAILS = ['hola@milicorbo.com', 'alejandro.femaxmedia@gmail.com'];

// Dirección de la página «Mi Club Karama». Cuando esté club.karamacandle.com,
// basta con poner la variable CLUB_URL en Vercel (sin tocar código).
const CLUB_URL = process.env.CLUB_URL || 'https://karama-stripe-backend.vercel.app/api/club';
const WEB_URL = 'https://karamacandle.com';

const HITOS = [
  { n: 5, nivel: 'Chispa', premio: 'Una vela', corto: 'tu vela', icono: '🕯️' },
  { n: 10, nivel: 'Llama', premio: 'Una vela de recipiente', corto: 'tu vela de recipiente', icono: '🫙' },
  { n: 15, nivel: 'Luz Karama', premio: 'Un taller gratis', corto: 'tu taller gratis', icono: '✨', taller: true },
];
const CICLO = 15;
const CADUCA_MESES = 12;  // meses sin comprar para que el contador vuelva a 0
const CODIGO_MESES = 6;   // validez del código del taller gratis
const CACHE_MS = 3 * 60 * 1000;
const MES_MS = 30.44 * 86400 * 1000;
const CADUCA_MS = CADUCA_MESES * MES_MS;

const GIFT_COUPON_ID = process.env.GIFT_COUPON_ID; // el taller gratis usa el cupón del bono de velas (100 %, 1 plaza)
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM = process.env.RESEND_FROM || 'Karama Candle <onboarding@resend.dev>';
const REPLY_TO = 'karamacandle@gmail.com';
const LOGO_URL = 'https://assets.cdn.filesafe.space/cUbw00M3Wh3pEAW7hgrK/media/6aa9178e90b7ca67e9b4e4f0.png';

const INK = '#2E2622';
const INK_SOFT = '#4A3F39';
const CREAM = '#FDF8F3';
const WHITE = '#FFFFFF';
const BLUSH = '#F3D8CF';
const BLUSH_SOFT = '#FBEDE8';
const BLUSH_DEEP = '#E7BCAC';

const normEmail = (e) => String(e || '').trim().toLowerCase();
const esPrueba = (email) => PRUEBA_EMAILS.includes(normEmail(email));
const activoPara = (email) => CLUB_ACTIVO || esPrueba(email);
const hoyISO = () => new Date().toISOString().slice(0, 10);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function primerNombre(nombre) {
  const n = String(nombre || '').trim().split(/\s+/)[0] || '';
  if (!n || /@/.test(n)) return '';
  return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
}
function nombreBonito(nombre, email) {
  let n = (nombre || '').trim();
  if (!n && email) n = email.split('@')[0];
  if (!n) return 'Sin nombre';
  return n.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (x) => x.toUpperCase());
}
function fechaEs(ms, conAnio = true) {
  return new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', ...(conAnio ? { year: 'numeric' } : {}), timeZone: 'Europe/Madrid' });
}

// ---------------------------------------------------------------------------
// 1) LEER LAS COMPRAS DE STRIPE (todas, desde el principio)
// ---------------------------------------------------------------------------

// Convierte un pedido de Stripe en un registro del club, o null si no suma.
async function registroDeSesion(s) {
  const email = normEmail(s.customer_details && s.customer_details.email);
  if (!email || !(s.amount_total > 0)) return null; // 0 € (bonos, taller gratis, pruebas) no suma
  const m = s.metadata || {};
  const pi = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent : null;
  const ch = pi && pi.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
  const reemb = (ch && ch.amount_refunded) || 0;
  if (reemb >= s.amount_total) return null;

  const base = { id: s.id, email, nombre: (s.customer_details && s.customer_details.name) || '', creado: s.created };

  if (m.type === 'gift_voucher') {
    const qty = parseInt(m.quantity, 10) || 1;
    const entradas = qty - Math.round(reemb / (s.amount_total / qty));
    if (entradas <= 0) return null;
    return { ...base, entradas, concepto: `Bono regalo · taller de ${m.taller === 'recipientes' ? 'recipientes' : 'velas'}` };
  }

  const f = await analizarSesion(s);
  let entradas = 0;
  let clave = null;
  if (f.cuenta) {
    entradas = f.plazas; // ya descuenta reembolsos parciales
    clave = f.clave;
  } else if (f.motivo === 'sin fecha reconocida' && m.type === 'booking') {
    // Reserva pagada de una fecha que ya no está en la lista de talleres: cuenta igual.
    const qty = parseInt(m.quantity, 10) || 0;
    const precio = m.taller === 'recipientes' ? 5500 : 5000;
    entradas = qty - Math.round(reemb / precio);
  }
  if (entradas <= 0) return null;
  const t = clave && TALLERES[clave];
  const taller = (t && t.taller) || m.taller || 'velas';
  const fecha = t ? t.descripcion.split(' · ')[0] : (m.date_description || '').split(' · ')[0];
  return { ...base, entradas, concepto: `Taller de ${taller === 'recipientes' ? 'recipientes' : 'velas'}${fecha ? ' · ' + fecha : ''}` };
}

let cache = null;
async function leerRegistros(forzar) {
  if (!forzar && cache && Date.now() - cache.t < CACHE_MS) return cache.registros;
  const sesiones = [];
  await stripe.checkout.sessions
    .list({ status: 'complete', limit: 100, expand: ['data.payment_intent.latest_charge'] })
    .autoPagingEach((s) => { sesiones.push(s); });
  const registros = [];
  for (const s of sesiones) {
    try {
      const r = await registroDeSesion(s);
      if (r) registros.push(r);
    } catch (err) {
      console.error('Club: no se pudo analizar', s.id, err.message);
    }
  }
  cache = { t: Date.now(), registros };
  return registros;
}

// ---------------------------------------------------------------------------
// 2) CALCULAR EL CLUB DE CADA CLIENTA
// ---------------------------------------------------------------------------

// desdeMs = 0 → SIMULACIÓN: cuenta todo el historial (solo para pruebas internas).
function calcularSocia(email, todos, ahora = Date.now(), desdeMs = DESDE_MS) {
  todos = todos.slice().sort((a, b) => a.creado - b.creado);
  const regs = todos.filter((r) => r.creado * 1000 >= desdeMs); // solo desde el lanzamiento
  let vuelta = 1;
  let cuenta = 0;
  let ultima = null;
  let total = 0;
  let nombre = '';
  const premios = [];
  for (const r of regs) {
    const t = r.creado * 1000;
    if (ultima && t - ultima > CADUCA_MS && cuenta > 0) { vuelta += 1; cuenta = 0; }
    for (let i = 0; i < r.entradas; i++) {
      cuenta += 1;
      total += 1;
      const h = HITOS.find((x) => x.n === cuenta);
      if (h) premios.push({ clave: `c${vuelta}_h${h.n}`, vuelta, hito: h.n, premio: h.premio, corto: h.corto, icono: h.icono, taller: !!h.taller, fecha: r.creado, sesion: r.id });
      if (cuenta >= CICLO) { vuelta += 1; cuenta = 0; }
    }
    ultima = t;
  }
  todos.forEach((r) => { if (r.nombre) nombre = r.nombre; });
  const caducado = !!ultima && ahora - ultima > CADUCA_MS && cuenta > 0;
  const actual = caducado ? 0 : cuenta;
  const siguiente = HITOS.find((h) => h.n > actual) || HITOS[0];
  const vueltas = premios.filter((p) => p.hito === CICLO).length;
  const nivel = actual >= 10 ? 'Llama' : actual >= 5 ? 'Chispa' : vueltas > 0 ? 'Luz Karama' : '';
  return {
    email,
    nombre: nombreBonito(nombre, email),
    primerNombre: primerNombre(nombre),
    clienta: todos.length > 0, // ha comprado alguna vez (aunque sea antes del club)
    total,            // entradas desde el lanzamiento
    cuenta: actual,   // entradas de la vuelta actual
    vuelta,
    vueltas,          // vueltas completas (talleres gratis conseguidos)
    nivel,
    siguiente,
    faltan: siguiente.n - actual,
    ultima: ultima ? ultima : null,
    caduca: ultima && actual > 0 ? ultima + CADUCA_MS : null,
    caducado,
    premios,
    historial: regs.slice().reverse().map((r) => ({ fecha: r.creado, concepto: r.concepto, entradas: r.entradas })),
  };
}

function agrupar(registros) {
  const por = new Map();
  for (const r of registros) {
    if (!por.has(r.email)) por.set(r.email, []);
    por.get(r.email).push(r);
  }
  return por;
}

// ---------------------------------------------------------------------------
// 3) LO GUARDADO EN STRIPE (clientes con metadata club_karama = 1)
// ---------------------------------------------------------------------------

const leerJSON = (v) => { try { return JSON.parse(v || '{}'); } catch (e) { return {}; } };

async function clienteDe(email, crear) {
  email = normEmail(email);
  const l = await stripe.customers.list({ email, limit: 20 });
  let c = l.data.find((x) => x.metadata && x.metadata.club_karama === '1');
  if (!c && crear) c = await stripe.customers.create({ email, description: 'Club Karama', metadata: { club_karama: '1' } });
  return c || null;
}

async function todosLosClientes() {
  const out = new Map();
  try {
    await stripe.customers.search({ query: "metadata['club_karama']:'1'", limit: 100 })
      .autoPagingEach((c) => { out.set(normEmail(c.email), c); });
  } catch (err) {
    console.error('Club: búsqueda de clientes falló, se usa la lista completa:', err.message);
    await stripe.customers.list({ limit: 100 }).autoPagingEach((c) => {
      if (c.metadata && c.metadata.club_karama === '1') out.set(normEmail(c.email), c);
    });
  }
  return out;
}

async function guardar(email, cambios) {
  const c = await clienteDe(email, true);
  await stripe.customers.update(c.id, { metadata: cambios });
  Object.assign(c.metadata, cambios);
  return c;
}

async function guardarPremio(email, clave, patch) {
  const c = await clienteDe(email, true);
  const actual = leerJSON(c.metadata['p_' + clave]);
  const nuevo = { ...actual, ...patch };
  Object.keys(nuevo).forEach((k) => { if (nuevo[k] == null || nuevo[k] === '') delete nuevo[k]; });
  await stripe.customers.update(c.id, { metadata: { ['p_' + clave]: JSON.stringify(nuevo) } });
  c.metadata['p_' + clave] = JSON.stringify(nuevo);
  return nuevo;
}

// Códigos del taller gratis ya creados (para saber si se han canjeado).
async function codigosClub() {
  const out = new Map();
  if (!GIFT_COUPON_ID) return out;
  await stripe.promotionCodes.list({ coupon: GIFT_COUPON_ID, limit: 100 }).autoPagingEach((pc) => {
    if (pc.metadata && pc.metadata.club_premio) out.set(pc.id, pc);
  });
  return out;
}

function generarCodigo() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 6; i++) c += chars[crypto.randomInt(chars.length)];
  return `KARAMA-${c}`;
}

// Crea (una sola vez) el código KARAMA-... del taller gratis de un premio.
// Se canjea igual que un bono regalo: 1 plaza de velas a 0 €.
async function asegurarCodigo(email, premio) {
  const c = await clienteDe(email, true);
  const st = leerJSON(c.metadata['p_' + premio.clave]);
  if (st.k) return st;
  if (!GIFT_COUPON_ID) throw new Error('Falta GIFT_COUPON_ID para crear el código del taller gratis');
  const caduca = new Date(Date.now() + CODIGO_MESES * MES_MS);
  caduca.setHours(23, 59, 59, 0);
  const code = generarCodigo();
  const pc = await stripe.promotionCodes.create({
    coupon: GIFT_COUPON_ID,
    code,
    max_redemptions: 1,
    expires_at: Math.floor(caduca.getTime() / 1000),
    metadata: { club_email: normEmail(email), club_premio: premio.clave },
  });
  return guardarPremio(email, premio.clave, { k: code, i: pc.id, x: caduca.toISOString().slice(0, 10) });
}

// Une lo calculado con lo guardado: estado de cada premio.
//  pendiente · entregado · canjeado (taller gratis ya usado) · caducado (código sin usar)
//  revisar → estaba entregado pero ya no le corresponde (por ejemplo, un reembolso).
function estadoPremios(socia, cliente, codigos) {
  const meta = (cliente && cliente.metadata) || {};
  const lista = socia.premios.map((p) => {
    const st = leerJSON(meta['p_' + p.clave]);
    let estado = st.e ? 'entregado' : 'pendiente';
    if (p.taller && st.i && codigos && codigos.has(st.i)) {
      const pc = codigos.get(st.i);
      if (pc.times_redeemed > 0) estado = 'canjeado';
      else if (pc.expires_at && pc.expires_at * 1000 < Date.now()) estado = 'caducado';
    }
    return { ...p, estado, entregado: st.e || '', avisado: st.a || '', codigo: st.k || '', caducaCodigo: st.x || '' };
  });
  const derivados = new Set(socia.premios.map((p) => p.clave));
  Object.keys(meta).filter((k) => k.startsWith('p_') && !derivados.has(k.slice(2))).forEach((k) => {
    const st = leerJSON(meta[k]);
    if (!st.e) return;
    const m = k.match(/^p_c(\d+)_h(\d+)$/);
    const h = m && HITOS.find((x) => x.n === parseInt(m[2], 10));
    if (!h) return;
    lista.push({ clave: k.slice(2), vuelta: parseInt(m[1], 10), hito: h.n, premio: h.premio, corto: h.corto, icono: h.icono, taller: !!h.taller, estado: 'revisar', entregado: st.e, avisado: st.a || '', codigo: st.k || '' });
  });
  return lista;
}

// Todo el club, para el panel de Rosario.
async function clubCompleto(forzar, opts = {}) {
  const desde = opts.simular ? 0 : DESDE_MS;
  const [registros, clientes, codigos] = await Promise.all([leerRegistros(forzar), todosLosClientes(), codigosClub().catch(() => new Map())]);
  const socias = [];
  for (const [email, regs] of agrupar(registros)) {
    const s = calcularSocia(email, regs, Date.now(), desde);
    s.premios = estadoPremios(s, opts.simular ? null : clientes.get(email), codigos);
    s.baja = !!(clientes.get(email) && clientes.get(email).metadata.club_baja);
    s.lanzamiento = (clientes.get(email) && clientes.get(email).metadata.club_lanzamiento) || '';
    socias.push(s);
  }
  // Clientas con un premio guardado pero sin compras que cuenten (todo reembolsado).
  for (const [email, c] of opts.simular ? [] : clientes) {
    if (socias.some((s) => s.email === email)) continue;
    const s = calcularSocia(email, []);
    s.premios = estadoPremios(s, c, codigos);
    if (s.premios.length) socias.push(s);
  }
  return socias;
}

// El club de UNA clienta (página «Mi Club Karama» y emails).
async function clubDe(email, forzar, opts = {}) {
  email = normEmail(email);
  const registros = await leerRegistros(forzar);
  const regs = registros.filter((r) => r.email === email);
  const s = calcularSocia(email, regs, Date.now(), opts.simular ? 0 : DESDE_MS);
  const cliente = opts.simular ? null : await clienteDe(email, false);
  let codigos = new Map();
  if (s.premios.some((p) => p.taller)) codigos = await codigosClub().catch(() => new Map());
  s.premios = estadoPremios(s, cliente, codigos);
  s.baja = !!(cliente && cliente.metadata.club_baja);
  return s;
}

// ---------------------------------------------------------------------------
// 4) TRAS UNA COMPRA (lo llama el webhook)
// ---------------------------------------------------------------------------

// Recalcula el club de quien acaba de comprar. Devuelve su estado (para el bloque
// del email de confirmación) o null si el club no está activo para ese email.
async function trasCompra(session) {
  const email = normEmail(session.customer_details && session.customer_details.email);
  if (!email || !activoPara(email)) return null;
  const registros = await leerRegistros(true);
  // Por si Stripe aún no devuelve este pedido en la lista.
  if (!registros.some((r) => r.id === session.id)) {
    const r = await registroDeSesion(session).catch(() => null);
    if (r) registros.push(r);
  }
  const s = calcularSocia(email, registros.filter((r) => r.email === email));
  const cliente = await clienteDe(email, false);
  s.premios = estadoPremios(s, cliente, new Map());
  s.nuevos = s.premios.filter((p) => p.sesion === session.id);
  return s;
}

// Manda el email de cada premio que aún no se ha avisado. Nunca dos veces.
async function avisarPremios(socia) {
  if (!socia || !activoPara(socia.email)) return [];
  const enviados = [];
  for (const p of socia.premios) {
    if (p.avisado || p.estado !== 'pendiente') continue;
    try {
      let codigo = '';
      let caduca = '';
      if (p.taller) {
        const st = await asegurarCodigo(socia.email, p);
        codigo = st.k; caduca = st.x;
      }
      await enviarEmail(socia.email, asuntoPremio(p), emailPremio(socia, p, codigo, caduca));
      await guardarPremio(socia.email, p.clave, { a: hoyISO() });
      enviados.push(p.clave);
    } catch (err) {
      console.error('Club: no se pudo avisar del premio', p.clave, 'a', socia.email, err.message);
    }
  }
  return enviados;
}

// ---------------------------------------------------------------------------
// 5) ACCESO A «MI CLUB KARAMA» (código de 6 cifras, sin contraseñas)
// ---------------------------------------------------------------------------

const SECRETO = crypto.createHash('sha256')
  .update('club-karama|' + (process.env.CLUB_SECRET || process.env.STRIPE_SECRET_KEY || 'sin-clave'))
  .digest();
const hmac = (txt) => crypto.createHmac('sha256', SECRETO).update(txt).digest();

function firmar(obj) {
  const b = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return b + '.' + hmac(b).toString('base64url').slice(0, 32);
}
function leerFirmado(tok, tipo) {
  if (typeof tok !== 'string' || !tok.includes('.')) return null;
  const [b, f] = tok.split('.');
  const ok = hmac(b).toString('base64url').slice(0, 32);
  if (!f || f.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(f), Buffer.from(ok))) return null;
  try {
    const o = JSON.parse(Buffer.from(b, 'base64url').toString());
    if (o.t !== tipo) return null;
    if (o.x && o.x < Date.now()) return null;
    return o;
  } catch (e) { return null; }
}
function codigoDeReto(reto) {
  return String(hmac('codigo|' + reto).readUInt32BE(0) % 1000000).padStart(6, '0');
}

const RETO_MIN = 10;          // minutos que vale el código
const MAX_FALLOS = 5;         // intentos por código
const ESPERA_REENVIO_S = 45;  // segundos entre dos códigos al mismo email
const SESION_DIAS = 30;

// Pide un código. Si el email no tiene compras no se envía nada, pero la respuesta
// es la misma (así nadie puede averiguar quién es clienta).
async function pedirCodigo(email) {
  email = normEmail(email);
  const reto = firmar({ t: 'r', e: email, x: Date.now() + RETO_MIN * 60000, n: crypto.randomBytes(6).toString('hex') });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { reto };
  const registros = await leerRegistros(false);
  if (!esPrueba(email) && !registros.some((r) => r.email === email)) return { reto }; // los emails de prueba siempre reciben código
  const c = await clienteDe(email, true);
  const ultimo = parseInt(c.metadata.club_ultimo_codigo || '0', 10);
  if (Date.now() - ultimo < ESPERA_REENVIO_S * 1000) return { reto: null, espera: true };
  await guardar(email, { club_ultimo_codigo: String(Date.now()), club_fallos: '' });
  await enviarEmail(email, `${codigoDeReto(reto)} es tu código del Club Karama`, emailCodigo(codigoDeReto(reto)));
  return { reto };
}

// Comprueba el código. Devuelve el token de sesión (cookie) o un error.
async function comprobarCodigo(reto, codigo) {
  const r = leerFirmado(reto, 'r');
  if (!r) return { error: 'El código ha caducado. Pide uno nuevo.' };
  const c = await clienteDe(r.e, false);
  if (!c) return { error: 'El código no es correcto.' };
  const [nonce, n] = String(c.metadata.club_fallos || '').split(':');
  const fallos = nonce === r.n ? parseInt(n, 10) || 0 : 0;
  if (fallos >= MAX_FALLOS) return { error: 'Demasiados intentos. Pide un código nuevo.' };
  const bueno = codigoDeReto(reto);
  const escrito = String(codigo || '').replace(/\D/g, '');
  if (escrito.length !== 6 || !crypto.timingSafeEqual(Buffer.from(escrito), Buffer.from(bueno))) {
    await stripe.customers.update(c.id, { metadata: { club_fallos: `${r.n}:${fallos + 1}` } });
    return { error: 'El código no es correcto.' };
  }
  await stripe.customers.update(c.id, { metadata: { club_fallos: `${r.n}:${MAX_FALLOS}` } }); // el código ya no se puede reutilizar
  return { sesion: firmar({ t: 's', e: r.e, x: Date.now() + SESION_DIAS * 86400000 }), dias: SESION_DIAS };
}

const leerSesion = (tok) => { const o = leerFirmado(tok, 's'); return o ? o.e : null; };
const enlaceBaja = (email) => `${CLUB_URL}?baja=${encodeURIComponent(firmar({ t: 'b', e: normEmail(email) }))}`;
const leerBaja = (tok) => { const o = leerFirmado(tok, 'b'); return o ? o.e : null; };

// ---------------------------------------------------------------------------
// 6) EMAILS (Resend, diseño Karama)
// ---------------------------------------------------------------------------

async function enviarEmail(to, asunto, html) {
  if (!RESEND_API_KEY) throw new Error('Falta RESEND_API_KEY en Vercel');
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: RESEND_FROM, to, reply_to: REPLY_TO, subject: asunto, html }),
  });
  if (!resp.ok) throw new Error(`Resend ${resp.status}: ${await resp.text()}`);
}

const P = `margin:0 0 16px; font-family:Arial,sans-serif; font-size:15.5px; line-height:1.65; color:${INK};`;

function boton(texto, url) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 22px;"><tr>
    <td class="bg-ink" bgcolor="${INK}" style="background:${INK}; border-radius:100px;">
      <a href="${url}" target="_blank" class="text-blush" style="display:inline-block; padding:14px 28px; font-family:Arial,sans-serif; font-size:13.5px; font-weight:bold; letter-spacing:0.6px; color:${BLUSH}; text-decoration:none; border-radius:100px; white-space:nowrap;">${texto}</a>
    </td></tr></table>`;
}

// Barra de progreso hecha con tablas (funciona en todos los correos).
function barraEmail(cuenta) {
  const celdas = [];
  for (let i = 1; i <= CICLO; i++) {
    const h = HITOS.find((x) => x.n === i);
    const lleno = i <= cuenta;
    celdas.push(`<td width="${(100 / CICLO).toFixed(2)}%" style="padding:0 1.5px;"><div style="height:${h ? 14 : 10}px; border-radius:7px; background:${lleno ? INK : '#FFFFFF'}; border:1px solid ${lleno ? INK : BLUSH_DEEP};"></div></td>`);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 6px;"><tr>${celdas.join('')}</tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td width="33%" style="font-family:Arial,sans-serif; font-size:11px; color:${INK_SOFT}; text-align:right;">5 · vela</td>
    <td width="33%" style="font-family:Arial,sans-serif; font-size:11px; color:${INK_SOFT}; text-align:right;">10 · recipiente</td>
    <td width="34%" style="font-family:Arial,sans-serif; font-size:11px; color:${INK_SOFT}; text-align:right;">15 · taller gratis</td>
  </tr></table>`;
}

function fraseProgreso(s) {
  const entradas = (n) => `${n} entrada${n === 1 ? '' : 's'}`;
  if (s.cuenta === 0 && s.vueltas > 0) return `¡Has completado ${s.vueltas > 1 ? s.vueltas + ' vueltas' : 'una vuelta'} al Club Karama! Empiezas otra: te faltan ${entradas(s.faltan)} para ${s.siguiente.corto}.`;
  return `Llevas <strong>${entradas(s.cuenta)}</strong>: te ${s.faltan === 1 ? 'falta' : 'faltan'} <strong>${entradas(s.faltan)}</strong> para ${s.siguiente.corto}.`;
}

// Bloque para el email de confirmación de la reserva.
function bloqueProgreso(s) {
  if (!s) return '';
  const nuevo = (s.nuevos || [])[0];
  const titulo = nuevo ? `${nuevo.icono} ¡Has conseguido ${nuevo.corto}!` : 'Tu Club Karama';
  const texto = nuevo
    ? (nuevo.taller ? 'Te acabamos de mandar otro correo con tu código para reservar tu taller gratis.' : 'Te la damos en tu próximo taller. ') + (nuevo.taller ? '' : fraseProgreso(s))
    : `Con esta reserva sumas en el Club Karama. ${fraseProgreso(s)}`;
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
      <tr><td class="bg-blush" bgcolor="${BLUSH_SOFT}" style="background:${BLUSH_SOFT}; border:1px solid ${BLUSH}; border-radius:14px; padding:18px 20px 14px;">
        <p class="text-ink" style="margin:0 0 8px; font-family:Georgia,serif; font-size:18px; color:${INK};">${titulo}</p>
        <p class="text-ink" style="margin:0 0 10px; font-family:Arial,sans-serif; font-size:14.5px; line-height:1.55; color:${INK};">${texto}</p>
        ${barraEmail(s.cuenta)}
        <p style="margin:14px 0 0; font-family:Arial,sans-serif; font-size:13.5px;"><a href="${CLUB_URL}" target="_blank" style="color:${INK}; font-weight:bold; text-decoration:underline;">Ver mi Club Karama →</a></p>
      </td></tr>
    </table>`;
}

// Fila con el botón «Ver mi Club Karama» para el recordatorio y la reseña.
function filaBotonClub(email) {
  if (!activoPara(email)) return '';
  return `<tr><td class="bg-white" bgcolor="${WHITE}" style="background:${WHITE}; padding:4px 32px 4px;">
    <p class="text-ink" style="margin:0 0 10px; font-family:Arial,sans-serif; font-size:14.5px; line-height:1.6; color:${INK};">🕯️ Cada entrada suma en el <strong>Club Karama</strong>: a las 5 te regalamos una vela, a las 10 una vela de recipiente y a las 15 un taller gratis.</p>
    ${boton('VER MI CLUB KARAMA →', CLUB_URL)}
  </td></tr>`;
}

function envoltorio(cuerpo, preheader, pie = '') {
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light" /><meta name="supported-color-schemes" content="light" /><title></title>
<style>
  :root { color-scheme: light only; supported-color-schemes: light only; }
  [data-ogsc] .bg-ink, [data-ogsb] .bg-ink { background-color:${INK} !important; }
  [data-ogsc] .bg-white, [data-ogsb] .bg-white { background-color:${WHITE} !important; }
  [data-ogsc] .bg-cream, [data-ogsb] .bg-cream { background-color:${CREAM} !important; }
  [data-ogsc] .bg-blush, [data-ogsb] .bg-blush { background-color:${BLUSH_SOFT} !important; }
  [data-ogsc] .text-ink, [data-ogsb] .text-ink { color:${INK} !important; }
  [data-ogsc] .text-blush, [data-ogsb] .text-blush { color:${BLUSH} !important; }
</style></head>
<body class="bg-cream" style="margin:0; padding:0; background:${CREAM};">
<div style="display:none; max-height:0; overflow:hidden; opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="bg-cream" bgcolor="${CREAM}" style="background:${CREAM}; padding:28px 10px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="bg-white" bgcolor="${WHITE}" style="max-width:500px; background:${WHITE}; border-radius:16px; overflow:hidden;">
  <tr><td class="bg-ink" bgcolor="${INK}" style="background:${INK}; padding:28px 24px; text-align:center; border-radius:16px 16px 0 0;">
    <img src="${LOGO_URL}" alt="Karama Candle" width="72" height="72" style="display:inline-block; border-radius:50%;" />
    <p class="text-blush" style="margin:12px 0 0; font-family:Arial,sans-serif; font-size:11.5px; font-weight:bold; letter-spacing:2px; color:${BLUSH};">CLUB KARAMA</p>
  </td></tr>
  <tr><td class="bg-white" bgcolor="${WHITE}" style="background:${WHITE}; padding:30px 32px 4px;">${cuerpo}</td></tr>
  <tr><td class="bg-white" bgcolor="${WHITE}" style="background:${WHITE}; padding:18px 32px 28px; text-align:center; border-radius:0 0 16px 16px;">
    <p style="margin:0; font-family:Arial,sans-serif; font-size:12.5px; color:${INK_SOFT}; opacity:0.75;">Karama Candle · Unibertsitate Etorbidea, 8, Bilbao</p>${pie}
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const firma = `<p class="text-ink" style="margin:0 0 8px; font-family:Arial,sans-serif; font-size:15.5px; line-height:1.6; color:${INK};">Un abrazo,<br><span style="font-family:Georgia,'Times New Roman',serif; font-style:italic; font-size:19px;">Rosario</span></p>`;

function emailCodigo(codigo) {
  return envoltorio(`
    <p class="text-ink" style="${P}">¡Hola! Este es tu código para entrar en tu Club Karama:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr>
      <td class="bg-blush" bgcolor="${BLUSH_SOFT}" style="background:${BLUSH_SOFT}; border:1px solid ${BLUSH_DEEP}; border-radius:12px; padding:16px; text-align:center;">
        <span class="text-ink" style="font-family:'Courier New',monospace; font-size:32px; font-weight:700; letter-spacing:8px; color:${INK};">${codigo}</span>
      </td></tr></table>
    <p class="text-ink" style="${P}">Vale durante ${RETO_MIN} minutos. Si no lo has pedido tú, puedes ignorar este correo.</p>`, `Tu código: ${codigo}`);
}

function asuntoPremio(p) {
  return p.taller ? '✨ ¡Tienes un taller gratis en Karama!' : `${p.icono} ¡Has conseguido ${p.corto} en el Club Karama!`;
}

function emailPremio(s, p, codigo, caduca) {
  const hola = s.primerNombre ? `¡Hola, ${esc(s.primerNombre)}! 🤍` : '¡Hola! 🤍';
  const cuerpo = p.taller ? `
    <p class="text-ink" style="${P}">${hola}</p>
    <p class="text-ink" style="${P}">Ya llevas <strong>15 entradas</strong> en Karama y queremos darte las gracias como te mereces: <strong>tu próximo taller es gratis</strong>. ✨</p>
    <p class="text-ink" style="${P}">Reserva en la web la fecha que quieras y, en el paso de pago, escribe este código. El importe se queda a 0 €:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr>
      <td class="bg-blush" bgcolor="${BLUSH_SOFT}" style="background:${BLUSH_SOFT}; border:1px solid ${BLUSH_DEEP}; border-radius:12px; padding:14px 18px; text-align:center;">
        <span class="text-ink" style="font-family:'Courier New',monospace; font-size:22px; font-weight:700; letter-spacing:0.06em; color:${INK};">${esc(codigo)}</span>
      </td></tr></table>
    <p style="margin:0 0 18px; font-family:Arial,sans-serif; font-size:13px; line-height:1.5; color:${INK_SOFT};">Vale para 1 plaza en el taller de velas${caduca ? ` hasta el <strong>${fechaEs(Date.parse(caduca))}</strong>` : ''}. Tu contador vuelve a empezar: ¡a por la siguiente vuelta!</p>
    ${boton('RESERVAR MI TALLER →', WEB_URL)}
    ${firma}` : `
    <p class="text-ink" style="${P}">${hola}</p>
    <p class="text-ink" style="${P}">¡Ya llevas <strong>${p.hito} entradas</strong> en Karama! Como premio te regalamos <strong>${p.premio.toLowerCase()}</strong> ${p.icono}</p>
    <p class="text-ink" style="${P}">Te la damos en tu próximo taller: no tienes que hacer nada, solo venir.</p>
    ${barraEmail(p.hito)}
    <div style="height:18px;"></div>
    ${boton('VER MI CLUB KARAMA →', CLUB_URL)}
    ${firma}`;
  return envoltorio(cuerpo, p.taller ? 'Tu código para un taller gratis' : `Te regalamos ${p.premio.toLowerCase()}`);
}

function emailLanzamiento(s) {
  const hola = s.primerNombre ? `¡Hola, ${esc(s.primerNombre)}! 🤍` : '¡Hola! 🤍';
  const ya = s.cuenta > 0 ? ` ¡Y ya llevas <strong>${s.cuenta} entrada${s.cuenta === 1 ? '' : 's'}</strong>! ${fraseProgreso(s)}` : '';
  const cuerpo = `
    <p class="text-ink" style="${P}">${hola}</p>
    <p class="text-ink" style="${P}">Estrenamos el <strong>Club Karama</strong>, nuestra forma de darte las gracias por venir a nuestros talleres: a partir de ahora, <strong>cada entrada que compres suma</strong> y, al llegar a ciertos números, te regalamos algo.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
      <tr><td class="bg-blush" bgcolor="${BLUSH_SOFT}" style="background:${BLUSH_SOFT}; border-radius:14px; padding:16px 20px;">
        <p class="text-ink" style="margin:0 0 6px; font-family:Arial,sans-serif; font-size:15px; line-height:1.9; color:${INK};">🕯️ <strong>5 entradas</strong> → una vela<br>🫙 <strong>10 entradas</strong> → una vela de recipiente<br>✨ <strong>15 entradas</strong> → un taller gratis</p>
      </td></tr></table>
    <p class="text-ink" style="${P}">Cuentan también las entradas que compras para otras personas y los bonos regalo que regalas.${ya}</p>
    <p class="text-ink" style="${P}">En tu página del club puedes ver cuántas llevas, tus regalos y tu historial. Entras solo con tu email, sin contraseñas.</p>
    ${boton('VER MI CLUB KARAMA →', CLUB_URL)}
    ${boton('RESERVAR MI PRÓXIMO TALLER →', WEB_URL)}
    ${firma}`;
  const pie = `<p style="margin:10px 0 0; font-family:Arial,sans-serif; font-size:11.5px; color:${INK_SOFT}; opacity:0.7;">Te escribimos porque has hecho un taller con nosotras. <a href="${enlaceBaja(s.email)}" style="color:${INK_SOFT};">No quiero recibir más correos del club</a>.</p>`;
  return envoltorio(cuerpo, 'A partir de ahora, cada entrada que compres tiene premio', pie);
}

function asuntoLanzamiento() {
  return '🕯️ Estrenamos el Club Karama: tus próximas entradas tienen premio';
}

// Clienta INVENTADA con n entradas, para ver cómo queda cada situación (no toca Stripe).
function sociaDemo(n) {
  n = Math.max(0, Math.min(40, parseInt(n, 10) || 0));
  const ahora = Math.floor(Date.now() / 1000);
  const regs = [];
  let quedan = n;
  let i = 0;
  while (quedan > 0) {
    const q = Math.min(quedan, i % 3 === 1 ? 2 : 1);
    regs.push({ id: 'demo_' + i, email: 'laura@ejemplo.com', nombre: 'Laura Prueba', creado: ahora - (n - i) * 12 * 86400, entradas: q,
      concepto: i % 4 === 3 ? 'Taller de recipientes · Sábado 23 de enero' : 'Taller de velas · Sábado 12 de diciembre' });
    quedan -= q; i += 1;
  }
  const s = calcularSocia('laura@ejemplo.com', regs, Date.now(), 0);
  const ultimo = s.premios[s.premios.length - 1];
  s.premios = s.premios.map((p) => ({ ...p,
    estado: p === ultimo ? 'pendiente' : (p.taller ? 'canjeado' : 'entregado'),
    entregado: new Date((p.fecha + 14 * 86400) * 1000).toISOString().slice(0, 10),
    codigo: p.taller ? 'KARAMA-DEMO7Q' : '', caducaCodigo: p.taller ? new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10) : '', avisado: '' }));
  s.nombre = 'Laura Prueba'; s.primerNombre = 'Laura';
  s.nuevos = ultimo && ultimo.hito === (n % CICLO || CICLO) && n > 0 ? [ultimo] : [];
  s.demo = true;
  return s;
}

module.exports = {
  sociaDemo, emailCodigo,
  CLUB_ACTIVO, CLUB_DESDE, DESDE_MS, PRUEBA_EMAILS, CLUB_URL, WEB_URL, HITOS, CICLO, CADUCA_MESES, CODIGO_MESES, LOGO_URL,
  normEmail, esPrueba, activoPara, esc, fechaEs, nombreBonito, esperar, hoyISO,
  registroDeSesion, leerRegistros, calcularSocia, agrupar, clubCompleto, clubDe,
  clienteDe, guardar, guardarPremio, asegurarCodigo, trasCompra, avisarPremios,
  pedirCodigo, comprobarCodigo, leerSesion, leerBaja, enlaceBaja,
  enviarEmail, bloqueProgreso, filaBotonClub, emailPremio, asuntoPremio, emailLanzamiento, asuntoLanzamiento, fraseProgreso,
};
