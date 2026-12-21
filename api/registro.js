// api/registro.js
// Formulario de la landing de anuncios (karamacandle.com/experiencias-karama):
// recibe los datos de la persona y los manda al workflow "Karama · Registro"
// de GoHighLevel "Karama · Registro experiencias" (copia del de velas, con su propio Inbound Webhook).
// Ese workflow crea el contacto y le pone la etiqueta karama-registro-exp, que arranca
// "Karama · Recuperación experiencias" (los 3 correos). Lo de la landing de velas no se toca.
//
// Además de lo de siempre (nombre, email, teléfono, personas, fecha) manda:
//   experiencia  → "taller de vela postre" (en minúscula, para usarlo en mitad de una frase en los correos)
//   taller       → velas | recipientes | postre
//   enlace_pago  → la página de pago con su taller, fecha y plazas ya elegidos
//
// URL del webhook: variable GHL_REGISTRO_WEBHOOK en Vercel.

const { TALLERES, TIPOS_TALLER, tipoDe } = require('./_plazas');

// Va a un workflow NUEVO y paralelo ("Karama · Registro experiencias"), nunca al de la landing de velas:
// si la variable no está puesta en Vercel, no se manda nada a GHL (la persona sigue igualmente al pago).
const GHL_WEBHOOK = process.env.GHL_REGISTRO_WEBHOOK || '';
const PAGO_URL = process.env.PAGO_URL || 'https://karamacandle.com/reservar';
// Google Sheet "Reservas experiencias" (Apps Script, una pestaña por experiencia). Opcional.
const SHEET_URL = process.env.REGISTRO_SHEET_URL || '';
const SHEET_CLAVE = process.env.REGISTRO_SHEET_CLAVE || '';
// La página de pago está en la misma web que el formulario (si es de karamacandle.com).
// Las colaboraciones tienen su propia landing, pago y gracias (ej. /glow-charms → /glow-charms-reservar).
const PAGO_PROPIO = { glow: '/glow-charms-reservar' };
function pagoDe(pagina, taller) {
  const ruta = PAGO_PROPIO[taller] || '/reservar';
  try { const u = new URL(pagina); if (/(^|\.)karamacandle\.com$/.test(u.hostname)) return u.origin + ruta; } catch (e) {}
  return PAGO_PROPIO[taller] ? 'https://karamacandle.com' + ruta : PAGO_URL;
}
// Cada colaboración puede ir a su propio workflow de GHL (sus propios correos). Si no está puesto, va al general.
const WEBHOOK_PROPIO = { glow: process.env.GHL_REGISTRO_WEBHOOK_GLOW || '' };

const txt = (v, max = 120) => String(v == null ? '' : v).trim().slice(0, max);

function telefono(t) {
  let d = txt(t, 30).replace(/[^\d+]/g, '');
  if (/^[6789]\d{8}$/.test(d)) d = '+34' + d;
  else if (/^0034/.test(d)) d = '+' + d.slice(2);
  else if (/^34[6789]\d{8}$/.test(d)) d = '+' + d;
  return d;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });

  let b = req.body || {};
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }

  const nombre = txt(b.nombre, 80);
  const email = txt(b.email, 120).toLowerCase();
  const phone = telefono(b.telefono);
  if (nombre.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || phone.replace(/\D/g, '').length < 9) {
    return res.status(400).json({ error: 'Revisa tu nombre, teléfono y email.' });
  }

  const taller = tipoDe(txt(b.taller, 20));
  const esBono = b.tipo === 'bono';
  const personas = Math.max(1, Math.min(10, parseInt(b.personas, 10) || 1));
  const key = !esBono && TALLERES[b.fechaKey] && tipoDe(TALLERES[b.fechaKey].taller) === taller ? b.fechaKey : '';
  const t = key ? TALLERES[key] : null;
  const fechaTxt = esBono ? 'BONO REGALO' : (t ? String(t.descripcion || '').split('·')[0].replace(/\s*\([^)]*\)/g, '').trim() : '');
  const n = TIPOS_TALLER[taller].nombre;
  const experiencia = /^Taller/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n; // "taller de vela postre", para usarlo dentro de una frase en los correos

  const q = new URLSearchParams({ taller });
  if (esBono) { q.set('tipo', 'bono'); q.set('bonos', String(personas)); }
  else { if (key) q.set('fecha', key); q.set('plazas', String(personas)); }
  const enlace = pagoDe(b.pagina, taller) + '?' + q.toString();

  const partes = nombre.split(/\s+/);
  const payload = {
    first_name: partes.shift() || '',
    last_name: partes.join(' '),
    name: nombre,
    email,
    phone,
    personas,
    fecha_taller: fechaTxt,
    fecha_key: esBono ? 'bono' : key,
    tipo: esBono ? 'bono' : 'taller',
    taller,
    experiencia,
    precio: (t && t.precio ? t.precio : TIPOS_TALLER[taller].precio) / 100,
    enlace_pago: enlace,
    etiqueta: 'karama-exp-' + taller, // por si se quiere usar en GHL
    pagina: txt(b.pagina, 500),
    origen: txt(b.origen, 80) || 'web',
  };

  // Copia en la Google Sheet (pestaña de su experiencia). Si falla, no frena nada.
  const hoja = SHEET_URL ? fetch(SHEET_URL, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
    body: JSON.stringify({ accion: 'registro', clave: SHEET_CLAVE, nombre, email, telefono: phone, taller, experiencia: n,
      tipo: payload.tipo, fecha: fechaTxt, fecha_key: payload.fecha_key, personas, importe: payload.precio * personas, origen: payload.origen, pagina: payload.pagina }),
  }).catch((err) => console.error('Hoja de experiencias (registro):', err.message)) : Promise.resolve();

  const webhook = WEBHOOK_PROPIO[taller] || GHL_WEBHOOK;
  if (!webhook) {
    await hoja;
    console.error('Falta GHL_REGISTRO_WEBHOOK en Vercel: el registro no se manda a GHL.');
    return res.status(200).json({ ok: true, enlace, ghl: false });
  }
  try {
    const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!r.ok) console.error('GHL registro respondió', r.status, await r.text().catch(() => ''));
  } catch (err) {
    console.error('No se pudo avisar a GHL del registro:', err);
  }
  await hoja;
  // Aunque GHL falle, la persona sigue a la página de pago.
  return res.status(200).json({ ok: true, enlace });
};
