// api/create-checkout.js
// Función serverless para Vercel. Crea una Stripe Checkout Session con la
// cantidad de plazas y la FECHA que mande la landing, y devuelve la URL de
// pago. Stripe calcula el total automáticamente (precio unitario x
// cantidad), así que el importe que ve el cliente en la landing y el que le
// cobra Stripe en el checkout SIEMPRE coinciden.
//
// No hace falta crear ningún Producto ni Precio en el Dashboard de Stripe.
// Las fechas y el aforo se configuran en api/_plazas.js.

const { datosNavegador, urlGracias } = require('./_meta');
const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

// --- Configuración del taller ---
const UNIT_AMOUNT = 5000; // 50,00 € en céntimos. Cámbialo aquí si sube el precio.
const CURRENCY = 'eur';
const MAX_QTY = 10; // máximo de plazas que se pueden reservar de una vez
const PRODUCT_NAME = 'Taller de vela arco · Karama Candle';
const ADDRESS = 'Unibertsitate Etorbidea, 8, Bilbao';

// Aviso de política de cambios/devoluciones. Sale justo antes del botón de
// pagar, en la propia pantalla de Stripe. Para cambiar el texto, solo hay
// que editar esta línea.
const NO_CHANGES_TEXT = 'No se admiten cambios ni devoluciones.'; // talleres con sinCambios (colaboraciones)
const NO_REFUNDS_TEXT = 'No se realizan reembolsos por cancelaciones voluntarias. Puedes cambiar la fecha avisándonos con un mínimo de 7 días de antelación (sujeto a disponibilidad) o ceder tu plaza a otra persona avisándonos antes.';

// --- Fechas y plazas ---
// Las fechas, el aforo y los cierres manuales ya NO se tocan aquí: están en
// api/_plazas.js (TALLERES). Este archivo comprueba allí cuántas plazas
// quedan antes de mandar a nadie a pagar, así nunca se vende de más.
const { TALLERES, TIPOS_TALLER, tipoDe, nombreTaller, getDisponibilidad } = require('./_plazas');

// Dominio(s) desde los que se puede llamar a esta función (tu landing).
// Pon aquí el dominio real donde vive la landing (ej: "https://www.karamacandle.com").
// Puedes poner varios separados por coma en la variable de entorno ALLOWED_ORIGIN.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGIN || '*')
  .split(',')
  .map((s) => s.trim());

function setCors(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}


// De dónde viene la compra, leído de la dirección de la página desde la que se paga.
// Los botones de los correos de recuperación llevan ?utm_source=email&utm_content=correo1 (2, 3).
function origenDe(url) {
  try {
    const p = new URL(url).searchParams;
    if (p.get('utm_source') === 'email') return 'email-' + (p.get('utm_content') || 'sin-numero');
    return p.get('utm_source') || 'web';
  } catch (e) {
    return 'web';
  }
}

// Atajo para abrir el pago antes: /api/plazas guarda las plazas ya calculadas y responde al momento.
// Si ese dato es de hace menos de 5 minutos y sobran plazas de sobra, no hace falta volver a contar.
// Con pocas plazas, dato viejo o cualquier duda devuelve null y se cuentan las reservas reales en Stripe.
const PLAZAS_URL = 'https://karama-stripe-backend.vercel.app/api/plazas';
const MARGEN = 5;
async function plazasDeSobra(dateKey, qty) {
  try {
    const r = await fetch(PLAZAS_URL, { signal: AbortSignal.timeout(700) });
    if (!r.ok) return null;
    const d = await r.json();
    const f = d.fechas && d.fechas[dateKey];
    const edad = Date.now() - Date.parse(d.actualizado);
    if (!f || f.agotado || f.cerrada || !(edad < 5 * 60 * 1000)) return null;
    return f.quedan - qty >= MARGEN ? f.quedan : null;
  } catch (e) {
    return null;
  }
}

module.exports = async (req, res) => {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  try {
    const { quantity, dateKey, returnUrl, email } = req.body || {};
    // Si la página nos manda el email (formulario de la landing), Stripe lo trae ya escrito.
    const emailOk = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? email.trim().toLowerCase() : undefined;

    const qty = parseInt(quantity, 10);

    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      return res.status(400).json({ error: 'Cantidad no válida' });
    }

    const taller = TALLERES[dateKey];
    if (!taller) {
      return res.status(400).json({ error: 'Fecha no válida' });
    }

    // Fecha cerrada o ya pasada: se responde al momento, sin consultar Stripe.
    const precioPlaza = taller.precio || TIPOS_TALLER[tipoDe(taller.taller)].precio;
    if (taller.cerrada || !precioPlaza || Date.now() >= Date.parse(taller.inicio)) {
      return res.status(409).json({ error: 'Esta fecha se ha agotado. Elige otra fecha.', quedan: 0 });
    }

    // Si la landing manda su propia URL, volvemos ahí tras el pago.
    // Si no, usamos un dominio de reserva (cámbialo si quieres).
    const isValidUrl = typeof returnUrl === 'string' && /^https?:\/\//.test(returnUrl);
    const baseUrl = isValidUrl ? returnUrl.split('?')[0] : 'https://karamacandle.com';

    // Para que el pago se abra rápido, se crea la sesión de Stripe A LA VEZ que se
    // comprueban las plazas (modo rápido: solo los pedidos de esta fecha).
    // Si resulta que no quedan plazas, la sesión se anula y no se usa.
    const crearSesion = stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      phone_number_collection: { enabled: true }, // Stripe pide el teléfono al pagar
      customer_email: emailOk,
      // Código de bono regalo: solo en reservas de 1 plaza. El cupón es del 100 %, así que con
      // 2 o más plazas un solo código dejaría todas a 0 €. Para usar varios códigos, una reserva por código.
      allow_promotion_codes: taller.bonos !== false && qty === 1,
      custom_text: {
        submit: { message: TIPOS_TALLER[tipoDe(taller.taller)].sinCambios ? NO_CHANGES_TEXT : NO_REFUNDS_TEXT },
      },
      line_items: [
        {
          price_data: {
            currency: CURRENCY,
            product_data: {
              name: `${nombreTaller(taller.taller)} · Karama Candle`,
              description: taller.descripcion,
            },
            unit_amount: precioPlaza,
          },
          quantity: qty,
        },
      ],
      // Metadatos: así el webhook sabe la fecha y cantidad para poder
      // mandar el email bonito de agradecimiento por la reserva.
      metadata: {
        type: 'booking',
        date_key: dateKey,
        taller: tipoDe(taller.taller),
        origen: origenDe(returnUrl),
        ...datosNavegador(req, req.body || {}), // para el evento de compra de Meta (api/_meta.js)
        date_description: taller.descripcion,
        quantity: String(qty),
      },
      success_url: urlGracias(returnUrl, 'reserva') || `${baseUrl}?reserva=confirmada`,
      cancel_url: `${baseUrl}?reserva=cancelada`,
    });
    const comprobarPlazas = plazasDeSobra(dateKey, qty).then((n) => (n !== null ? n : getDisponibilidad({ solo: dateKey }).then((d) => d[dateKey].quedan))).catch((err) => {
      // Si Stripe no responde, dejamos pasar la reserva para no perder ventas (queda en los logs de Vercel).
      console.error('No se pudo comprobar el aforo, se deja pasar la reserva:', err);
      return null;
    });
    const [session, quedan] = await Promise.all([crearSesion, comprobarPlazas]);

    if (quedan !== null && (quedan <= 0 || qty > quedan)) {
      stripe.checkout.sessions.expire(session.id).catch(() => {});
      if (quedan <= 0) return res.status(409).json({ error: 'Esta fecha se ha agotado. Elige otra fecha.', quedan: 0 });
      return res.status(409).json({
        error: quedan === 1 ? 'Solo queda 1 plaza para esta fecha.' : `Solo quedan ${quedan} plazas para esta fecha.`,
        quedan,
      });
    }

    return res.status(200).json({ url: session.url });
  } catch (err) {
    console.error('Error creando la sesión de Stripe:', err);
    return res.status(500).json({ error: 'No se pudo crear la sesión de pago' });
  }
};