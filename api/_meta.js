// api/_meta.js
// Evento de COMPRA para el píxel de Meta, enviado desde el servidor (API de Conversiones).
// Es más fiable que el del navegador: llega aunque la clienta tenga bloqueadores o cierre
// la página de Stripe antes de volver, y lleva el importe real cobrado.
//
// Cómo funciona:
//  1. Al pulsar «Reservar» / «Comprar bono», la web manda las cookies del píxel (_fbp, _fbc).
//     create-checkout las guarda, junto con la IP, el navegador y la página, en el pedido de Stripe.
//  2. Cuando Stripe confirma el pago, webhook.js llama a enviarCompra(): manda «Purchase» a Meta
//     con el importe, el email y el teléfono (cifrados con SHA-256, como pide Meta) y esas cookies.
//  - Los pedidos a 0 € (canjes de bono, pruebas) NO se mandan.
//  - event_id = ID del pedido de Stripe: si algún día se añade también la compra desde el
//    navegador con el mismo ID, Meta no la cuenta dos veces.
//
// Variables de Vercel: META_PIXEL_ID (por defecto el de Karama) y META_CAPI_TOKEN (obligatoria;
// se genera en Administrador de eventos → píxel → Configuración → API de Conversiones).
// Sin META_CAPI_TOKEN no se manda nada y todo lo demás funciona igual.
// Para probar: META_TEST_CODE = el código de «Probar eventos» (y quitarlo después).

const crypto = require('crypto');

const PIXEL_ID = process.env.META_PIXEL_ID || '1640004717538673'; // [FxM] TALLERES
const API = 'https://graph.facebook.com/v21.0';

const corta = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');

// Datos del navegador para guardar en los metadatos del pedido (máx. 500 caracteres cada uno).
function datosNavegador(req, body = {}) {
  const h = req.headers || {};
  const ip = String(h['x-forwarded-for'] || h['x-real-ip'] || '').split(',')[0].trim();
  const out = {
    fbp: corta(body.fbp, 120),
    fbc: corta(body.fbc, 250),
    ip: corta(ip, 45),
    ua: corta(h['user-agent'] || '', 450),
    pagina: /^https?:\/\//.test(String(body.returnUrl || '')) ? corta(String(body.returnUrl).split('?')[0], 300) : '',
  };
  Object.keys(out).forEach((k) => { if (!out[k]) delete out[k]; });
  return out;
}

function telefonoNormalizado(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 9) d = '34' + d; // número español sin prefijo
  return d;
}

async function enviarCompra(session, nombreProducto) {
  const token = process.env.META_CAPI_TOKEN;
  if (!token) return; // sin configurar: no se manda nada
  if (!session || !(session.amount_total > 0)) return; // canjes a 0 € y pruebas, fuera
  const m = session.metadata || {};
  const c = session.customer_details || {};

  const user = {};
  if (c.email) user.em = [sha(String(c.email).trim().toLowerCase())];
  const tel = telefonoNormalizado(c.phone);
  if (tel) user.ph = [sha(tel)];
  const partes = String(c.name || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (partes.length) user.fn = [sha(partes[0])];
  if (partes.length > 1) user.ln = [sha(partes[partes.length - 1])];
  user.country = [sha('es')];
  if (m.ip) user.client_ip_address = m.ip;
  if (m.ua) user.client_user_agent = m.ua;
  if (m.fbp) user.fbp = m.fbp;
  if (m.fbc) user.fbc = m.fbc;
  if (session.customer) user.external_id = [sha(String(session.customer))];

  const evento = {
    event_name: 'Purchase',
    event_time: session.created || Math.floor(Date.now() / 1000),
    event_id: session.id,
    action_source: 'website',
    event_source_url: m.pagina || 'https://karamacandle.com',
    user_data: user,
    custom_data: {
      currency: String(session.currency || 'eur').toUpperCase(),
      value: session.amount_total / 100,
      num_items: parseInt(m.quantity, 10) || 1,
      content_name: nombreProducto || '',
      content_type: 'product',
      content_category: m.type === 'gift_voucher' ? 'Bono regalo' : 'Reserva',
    },
  };
  const body = { data: [evento] };
  if (process.env.META_TEST_CODE) body.test_event_code = process.env.META_TEST_CODE;

  try {
    const r = await fetch(`${API}/${PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) console.error('Meta CAPI respondió', r.status, (await r.text()).slice(0, 500));
  } catch (err) {
    console.error('No se pudo mandar la compra a Meta:', err.message);
  }
}

// Página de gracias: después de pagar, Stripe manda a la clienta a <dominio>/gracias
// (solo en la web nueva, karamacandle.com; las landings antiguas siguen volviendo a su página).
// La página lee el importe real con /api/pedido y registra la compra en el píxel.
const GRACIAS_HOSTS = ['karamacandle.com', 'www.karamacandle.com'];
function urlGracias(returnUrl, tipo) {
  try {
    const u = new URL(returnUrl);
    // Web de anuncios (página de pago /reservar, en karamacandle.com o un subdominio): su propia página de gracias.
    // Colaboraciones: /xxx-reservar → /xxx-gracias (ej. /glow-charms-reservar → /glow-charms-gracias).
    const colab = u.pathname.match(/^\/([a-z0-9-]+)-reservar\/?$/);
    if (colab && /(^|\.)karamacandle\.com$/.test(u.hostname)) return `${u.origin}/${colab[1]}-gracias?tipo=${tipo}&sid={CHECKOUT_SESSION_ID}`;
    if (/^\/reservar/.test(u.pathname) && /(^|\.)karamacandle\.com$/.test(u.hostname)) return `${u.origin}/gracias-experiencia?tipo=${tipo}&sid={CHECKOUT_SESSION_ID}`;
    if (GRACIAS_HOSTS.includes(u.hostname)) return `${u.origin}/gracias?tipo=${tipo}&sid={CHECKOUT_SESSION_ID}`;
  } catch (e) {}
  return null;
}

module.exports = { datosNavegador, enviarCompra, urlGracias };
