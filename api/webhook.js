// api/webhook.js
// Stripe llama a esta función automáticamente cada vez que se completa un
// pago (evento "checkout.session.completed") o se hace un reembolso
// (evento "charge.refunded": desactiva los códigos del bono reembolsado).
// Según el tipo de compra:
//  - Abono regalo: generamos un código nuevo y único por cada plaza
//    comprada, y lo mandamos por email a quien lo compró.
//  - Reserva normal del taller: mandamos un email bonito de agradecimiento
//    con los datos de la reserva.
//
// IMPORTANTE: hay que registrar esta URL en Stripe (Developers → Webhooks
// → Add endpoint) para que Stripe sepa que tiene que avisar aquí. Instru-
// cciones completas en INSTRUCCIONES.md.

const { enviarCompra } = require('./_meta');
const Stripe = require('stripe');
const fs = require('fs');
const path = require('path');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
const { TALLERES, TIPOS_TALLER, tipoDe, nombreTaller, cuponesBono, claveDeSesion, codigoDescuento, getDisponibilidad } = require('./_plazas');

// A quién se avisa cuando una fecha se agota. Se puede cambiar con la
// variable de entorno NOTIFY_EMAIL en Vercel (varios separados por coma).
const NOTIFY_EMAILS = (process.env.NOTIFY_EMAIL || 'alejandro.femaxmedia@gmail.com,karamacandle@gmail.com')
  .split(',').map((s) => s.trim()).filter(Boolean);

// Hoja de leads del formulario de RECIPIENTES: cuando alguien paga recipientes
// (reserva o bono), se marca "Pagado = Sí" en su fila.
const RECIPIENTES_SHEET_URL = 'https://script.google.com/macros/s/AKfycbwW0SkcPT6ivhXiEIydq8jSTEoqB1xMkxLpQv22vzmz3WtD5koa-dQKRn9Yr4Z2qzjuXw/exec';
const RECIPIENTES_SHEET_CLAVE = 'karama-rec-2026';

// Hoja "Reservas experiencias" (una pestaña por experiencia): marca la fila como pagada
// o, si compró sin pasar por el formulario, añade la compra. Solo si REGISTRO_SHEET_URL está en Vercel.
async function marcarPagadoExperiencias(session) {
  const url = process.env.REGISTRO_SHEET_URL;
  const m = session.metadata || {};
  const c = session.customer_details || {};
  if (!url || !c.email) return;
  // Solo compras hechas desde la web de anuncios (/reservar → /gracias-experiencia); las de la web y landings antiguas no entran.
  if (!/\/gracias-experiencia/.test(session.success_url || '')) return;
  const esBono = m.type === 'gift_voucher';
  const t = TALLERES[m.date_key];
  try {
    await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
      body: JSON.stringify({
        accion: 'pagado', clave: process.env.REGISTRO_SHEET_CLAVE || '',
        email: c.email, nombre: c.name || '', telefono: c.phone || '',
        taller: tipoDe(m.taller), experiencia: nombreTaller(m.taller), tipo: esBono ? 'bono' : 'taller',
        fecha: esBono ? 'BONO REGALO' : (t ? String(t.descripcion || '').split('·')[0].replace(/\s*\([^)]*\)/g, '').trim() : ''),
        fecha_key: esBono ? 'bono' : (m.date_key || ''), personas: parseInt(m.quantity, 10) || 1,
        importe: (session.amount_total || 0) / 100, codigo: session.id.slice(-8), origen: m.origen || '',
      }),
    });
  } catch (err) {
    console.error('Hoja de experiencias (pagado):', err.message);
  }
}

async function marcarPagadoEnHoja(session) {
  const m = session.metadata || {};
  const email = session.customer_details && session.customer_details.email;
  if (m.taller !== 'recipientes' || !email) return;
  try {
    await fetch(RECIPIENTES_SHEET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ accion: 'pagado', clave: RECIPIENTES_SHEET_CLAVE, email }),
      redirect: 'follow',
    });
  } catch (err) {
    console.error('No se pudo marcar el pago en la hoja de recipientes:', err.message);
  }
}

const GIFT_COUPON_ID = process.env.GIFT_COUPON_ID; // cupón 100 % del bono de VELAS (solo aplicable al producto de velas)
// Cupón 100 % del bono de RECIPIENTES (solo aplicable al producto de recipientes).
// Si no está configurado, los bonos de recipientes usan el de velas (como antes).
const GIFT_COUPON_ID_RECIPIENTES = process.env.GIFT_COUPON_ID_RECIPIENTES;
// Cupón del bono de cada taller (variable de entorno indicada en TIPOS_TALLER).
// Si falta, NO se usa el de otro taller: se avisa por email.
function cuponDe(taller) {
  return process.env[TIPOS_TALLER[tipoDe(taller)].cupon] || null;
}
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM = process.env.RESEND_FROM || 'Karama Candle <onboarding@resend.dev>';

// Logo de Karama Candle, alojado en la Media Library de GHL. Si algún día
// cambias el logo, solo hay que cambiar esta URL.
const LOGO_URL = 'https://assets.cdn.filesafe.space/cUbw00M3Wh3pEAW7hgrK/media/6aa9178e90b7ca67e9b4e4f0.png';

// --- Colores de marca (los mismos que usa la landing) ---
const COLOR_INK = '#2E2622';
const COLOR_INK_SOFT = '#4A3F39';
const COLOR_CREAM = '#FDF8F3';
const COLOR_WHITE = '#FFFFFF';
const COLOR_BLUSH = '#F3D8CF';
const COLOR_BLUSH_DEEP = '#E7BCAC';

// Vercel necesita el cuerpo de la petición "en crudo" (sin parsear como
// JSON) para poder comprobar la firma de Stripe. Por eso desactivamos el
// bodyParser por defecto solo en esta función.
module.exports.config = {
  api: {
    bodyParser: false,
  },
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Los bonos regalo caducan a los 3 meses de la compra.
const GIFT_VALID_MONTHS = 3;

function giftExpiryDate() {
  const d = new Date();
  d.setMonth(d.getMonth() + GIFT_VALID_MONTHS);
  d.setHours(23, 59, 59, 0);
  return d;
}

function formatDateEs(d) {
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });
}

function generateCode() {
  // Código legible, ej: KARAMA-7F3K9Q
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O/1/I para evitar confusiones
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `KARAMA-${code}`;
}

// Cabecera común de los dos emails: fondo oscuro + logo centrado.
function emailHeader() {
  return `
    <tr>
      <td class="bg-ink" bgcolor="${COLOR_INK}" style="background:${COLOR_INK}; padding:28px 24px; text-align:center; border-radius:16px 16px 0 0;">
        <img src="${LOGO_URL}" alt="Karama Candle" width="72" height="72" style="display:inline-block; border-radius:50%;" />
      </td>
    </tr>
  `;
}

// Pie común de los dos emails.
function emailFooter() {
  return `
    <tr>
      <td class="bg-white" bgcolor="${COLOR_WHITE}" style="background:${COLOR_WHITE}; padding:22px 32px 30px; text-align:center; border-radius:0 0 16px 16px;">
        <p class="text-ink-soft" style="margin:0; font-family:Arial,sans-serif; font-size:12.5px; color:${COLOR_INK_SOFT}; opacity:0.75;">
          Karama Candle · Unibertsitate Etorbidea, 8, Bilbao
        </p>
      </td>
    </tr>
  `;
}

// Envoltorio general del email (fondo crema, tarjeta centrada).
//
// IMPORTANTE: la app de Gmail en el móvil tiene un "modo oscuro" muy
// agresivo que invierte los colores del email aunque se le avise con
// <meta name="color-scheme">. Cuando hace esto, marca los elementos que ha
// tocado con un atributo especial (data-ogsc para el texto, data-ogsb para
// el fondo). El truco que usamos aquí es apuntar directamente a esos
// atributos en la hoja de estilos de abajo, con !important, para "deshacer"
// el cambio de Gmail y devolver el color exacto de Karama. Así el email se
// ve igual en el ordenador y en el móvil, tanto en modo claro como oscuro.
function emailWrapper(bodyHtml, preheader) {
  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <title></title>
        <style>
          :root { color-scheme: light only; supported-color-schemes: light only; }
          [data-ogsc] .bg-ink, [data-ogsb] .bg-ink { background-color: ${COLOR_INK} !important; }
          [data-ogsc] .bg-white, [data-ogsb] .bg-white { background-color: ${COLOR_WHITE} !important; }
          [data-ogsc] .bg-cream, [data-ogsb] .bg-cream { background-color: ${COLOR_CREAM} !important; }
          [data-ogsc] .bg-blush, [data-ogsb] .bg-blush { background-color: ${COLOR_BLUSH} !important; }
          [data-ogsc] .text-ink, [data-ogsb] .text-ink { color: ${COLOR_INK} !important; }
          [data-ogsc] .text-ink-soft, [data-ogsb] .text-ink-soft { color: ${COLOR_INK_SOFT} !important; }
          [data-ogsc] .text-ink-70, [data-ogsb] .text-ink-70 { color: ${COLOR_INK} !important; opacity: 0.7 !important; }
        </style>
      </head>
      <body class="bg-cream" style="margin:0; padding:0; background:${COLOR_CREAM};">
        <div style="display:none; max-height:0; overflow:hidden; opacity:0;">${preheader}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="bg-cream" bgcolor="${COLOR_CREAM}" style="background:${COLOR_CREAM}; padding:32px 12px;">
          <tr>
            <td align="center">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="bg-white" bgcolor="${COLOR_WHITE}" style="max-width:480px; background:${COLOR_WHITE}; border-radius:16px; overflow:hidden; font-family:Arial,sans-serif;">
                ${emailHeader()}
                <tr>
                  <td class="bg-white" bgcolor="${COLOR_WHITE}" style="background:${COLOR_WHITE}; padding:32px 32px 8px;">
                    ${bodyHtml}
                  </td>
                </tr>
                ${emailFooter()}
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;
}

async function sendEmail(toEmail, subject, html, attachments) {
  if (!RESEND_API_KEY) {
    console.error('Falta RESEND_API_KEY: no se puede enviar el email "' + subject + '"');
    return false;
  }

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: RESEND_FROM,
      to: toEmail,
      subject,
      html,
      ...(attachments ? { attachments } : {}),
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    console.error('Error mandando el email "' + subject + '":', resp.status, text);
    // Si falla por el adjunto, se manda igual sin él: el código del bono tiene que llegar siempre.
    if (attachments) return sendEmail(toEmail, subject, html);
    return false;
  }
  return true;
}

// Tarjeta regalo para imprimir que se adjunta al email del bono (assets/tarjeta-bono-regalo.jpg).
function tarjetaRegalo() {
  try {
    const b = fs.readFileSync(path.join(process.cwd(), 'assets', 'tarjeta-bono-regalo.jpg'));
    return [{ filename: 'Tarjeta-regalo-Karama-Candle.jpg', content: b.toString('base64') }];
  } catch (err) {
    console.error('No se pudo leer la tarjeta regalo:', err.message);
    return undefined;
  }
}

async function sendGiftEmail(toEmail, codes, expiresAt, taller) {
  const tallerBono = 'el ' + nombreTaller(taller).replace(/^Taller/, 'taller');
  const isPlural = codes.length > 1;
  const expiryText = expiresAt ? formatDateEs(expiresAt) : '';

  const codesHtml = codes
    .map(
      (c) => `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px;">
          <tr>
            <td class="bg-blush" bgcolor="${COLOR_BLUSH}" style="background:${COLOR_BLUSH}; border:1px solid ${COLOR_BLUSH_DEEP}; border-radius:12px; padding:14px 18px; text-align:center;">
              <span class="text-ink" style="font-family:'Courier New',monospace; font-size:21px; font-weight:700; letter-spacing:0.06em; color:${COLOR_INK};">${c}</span>
            </td>
          </tr>
        </table>
      `
    )
    .join('');

  const body = `
    <h1 class="text-ink" style="margin:0 0 14px; font-family:Georgia,serif; font-size:24px; color:${COLOR_INK};">¡Gracias por tu compra!</h1>
    <p class="text-ink-soft" style="margin:0 0 18px; font-size:15px; line-height:1.55; color:${COLOR_INK_SOFT};">
      Aquí tienes ${isPlural ? 'tus códigos de bono regalo' : 'tu código de bono regalo'} para ${tallerBono} de Karama Candle:
    </p>
    ${codesHtml}
    <p class="text-ink-soft" style="margin:22px 0 10px; font-size:14.5px; line-height:1.55; color:${COLOR_INK_SOFT};">
      Para regalarlo, comparte ${isPlural ? 'uno de estos códigos' : 'este código'} con la persona a la que se lo quieras regalar.
      Cuando reserve su plaza en la web, podrá introducirlo en el paso de pago y el importe se pondrá a 0€ automáticamente.
    </p>
    <p class="text-ink-soft" style="margin:0 0 22px; font-size:13px; line-height:1.5; color:${COLOR_INK_SOFT}; opacity:0.8;">
      Cada código solo se puede usar una vez${expiryText ? ` y es válido hasta el <strong>${expiryText}</strong> (3 meses desde la compra). Pasado ese plazo, caduca.` : '.'}
    </p>
    <p class="text-ink-soft" style="margin:0 0 22px; font-size:14.5px; line-height:1.55; color:${COLOR_INK_SOFT};">
      🎁 Te adjuntamos una tarjeta regalo por si quieres imprimirla y dársela a quien vas a regalar el taller.
    </p>
    <p class="text-ink" style="margin:0; font-family:Georgia,serif; font-size:15px; color:${COLOR_INK};">
      ¡Gracias por elegir Karama Candle!
    </p>
  `;

  const html = emailWrapper(body, 'Tu bono regalo ya está listo');
  return sendEmail(toEmail, 'Tu bono regalo — Karama Candle', html, tarjetaRegalo());
}

async function sendBookingThanksEmail(toEmail, { dateDescription, quantity, taller }) {
  const nombreDelTaller = /^Taller/.test(nombreTaller(taller)) ? 'el ' + nombreTaller(taller).replace(/^Taller/, 'taller') : 'la ' + nombreTaller(taller);
  const plazasText = quantity > 1 ? `${quantity} plazas` : '1 plaza';

  const body = `
    <h1 class="text-ink" style="margin:0 0 14px; font-family:Georgia,serif; font-size:24px; color:${COLOR_INK};">¡Gracias por tu reserva!</h1>
    <p class="text-ink-soft" style="margin:0 0 18px; font-size:15px; line-height:1.55; color:${COLOR_INK_SOFT};">
      Ya tienes tu plaza confirmada para ${nombreDelTaller} de Karama Candle. Aquí tienes el resumen de tu reserva:
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">
      <tr>
        <td class="bg-blush" bgcolor="${COLOR_BLUSH}" style="background:${COLOR_BLUSH}; border-radius:12px; padding:18px 20px;">
          <p class="text-ink-70" style="margin:0 0 6px; font-size:13px; text-transform:uppercase; letter-spacing:0.05em; color:${COLOR_INK}; opacity:0.7;">Fecha del taller</p>
          <p class="text-ink" style="margin:0 0 14px; font-size:15.5px; font-weight:700; color:${COLOR_INK};">${dateDescription || 'Consulta tu fecha en la confirmación de Stripe'}</p>
          <p class="text-ink-70" style="margin:0 0 6px; font-size:13px; text-transform:uppercase; letter-spacing:0.05em; color:${COLOR_INK}; opacity:0.7;">Plazas reservadas</p>
          <p class="text-ink" style="margin:0; font-size:15.5px; font-weight:700; color:${COLOR_INK};">${plazasText}</p>
        </td>
      </tr>
    </table>
    <p class="text-ink-soft" style="margin:0 0 22px; font-size:14.5px; line-height:1.55; color:${COLOR_INK_SOFT};">
      Te esperamos en Unibertsitate Etorbidea, 8, Bilbao. ${TIPOS_TALLER[tipoDe(taller)].sinCambios ? 'Si tienes cualquier duda, escríbenos a' : 'Si necesitas cambiar algo de tu reserva, escríbenos a'}
      <strong>karamacandle@gmail.com</strong> y te ayudamos encantadas.
    </p>
    <p class="text-ink" style="margin:0; font-family:Georgia,serif; font-size:15px; color:${COLOR_INK};">
      ¡Nos vemos muy pronto!
    </p>
  `;

  const html = emailWrapper(body, 'Tu plaza en el taller ya está confirmada');
  await sendEmail(toEmail, 'Reserva confirmada — Karama Candle', html);
}

// Aviso interno: cuando una reserva deja la fecha sin plazas, mandamos un
// email a Karama. La landing ya se marca como AGOTADO sola; esto es solo
// para que lo sepáis al momento.
async function avisarSiAgotado(session) {
  const k = claveDeSesion(session);
  if (!k) return;
  const disp = await getDisponibilidad();
  const d = disp[k];
  if (!d || d.motivo !== 'completa') return;

  const sobreventa = d.ocupadas > d.plazas;
  const fechaCorta = TALLERES[k].descripcion.split(' · ')[0];
  const body = `
    <h1 class="text-ink" style="margin:0 0 14px; font-family:Georgia,serif; font-size:24px; color:${COLOR_INK};">${sobreventa ? '¡Ojo! Hay más plazas vendidas que aforo' : 'Taller completo'}</h1>
    <p class="text-ink-soft" style="margin:0 0 18px; font-size:15px; line-height:1.55; color:${COLOR_INK_SOFT};">
      <strong>${TALLERES[k].descripcion}</strong>
    </p>
    <p class="text-ink-soft" style="margin:0 0 18px; font-size:15px; line-height:1.55; color:${COLOR_INK_SOFT};">
      Plazas ocupadas: <strong>${d.ocupadas} de ${d.plazas}</strong> (${d.vendidas} pagadas en la web${d.extra ? `, ${d.extra} añadidas a mano` : ''}).
    </p>
    <p class="text-ink-soft" style="margin:0 0 22px; font-size:14.5px; line-height:1.55; color:${COLOR_INK_SOFT};">
      La fecha ya aparece como <strong>AGOTADO</strong> en las landings y en la página de pago, y nadie más puede reservarla. No hace falta hacer nada.
    </p>
  `;
  await sendEmail(NOTIFY_EMAILS, `${sobreventa ? '⚠️ Sobreventa' : 'Agotado'}: ${fechaCorta}`, emailWrapper(body, 'Fecha completa'));
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).send('Método no permitido');
  }

  let event;
  try {
    const rawBody = await readRawBody(req);
    const signature = req.headers['stripe-signature'];
    event = stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Firma de webhook no válida:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    await marcarPagadoEnHoja(session); // solo actúa si es de recipientes
    await marcarPagadoExperiencias(session);
    // Compra para el píxel de Meta (solo pagos de más de 0 €; ver api/_meta.js).
    {
      const md = session.metadata || {};
      const prod = md.type === 'gift_voucher' ? `Bono regalo · ${nombreTaller(md.taller)}` : nombreTaller(md.taller);
      await enviarCompra(session, prod);
    }
    const metadata = session.metadata || {};
    const buyerEmail = session.customer_details && session.customer_details.email;

    if (metadata.type === 'gift_voucher') {
      try {
        const qty = parseInt(metadata.quantity, 10) || 1;

        // Seguridad: un bono pagado a 0 € con otro bono (KARAMA-...) no genera códigos nuevos.
        const codigoUsado = session.amount_total ? '' : await codigoDescuento(session);
        if (/^KARAMA-/i.test(codigoUsado)) {
          console.error('Bono pagado con otro bono regalo (' + codigoUsado + '): no se generan códigos.', session.id);
        } else if (!cuponDe(metadata.taller)) {
          const falta = TIPOS_TALLER[tipoDe(metadata.taller)].cupon;
          console.error('Falta configurar ' + falta + ' en las variables de entorno. Pedido:', session.id);
          await sendEmail(NOTIFY_EMAILS, '⚠️ Bono pagado sin código — falta cupón en Vercel',
            emailWrapper(`<p>Se ha pagado un bono de <b>${nombreTaller(metadata.taller)}</b> (${metadata.quantity || 1} uds, ${buyerEmail || 'sin email'}) pero falta la variable <b>${falta}</b> en Vercel, así que NO se ha generado el código. Hay que crearlo a mano en Stripe y mandárselo.</p><p>Pedido: ${session.id}</p>`, 'Falta cupón de bono'));
        } else {
          const codes = [];
          const expiresAt = giftExpiryDate();
          for (let i = 0; i < qty; i++) {
            const code = generateCode();
            await stripe.promotionCodes.create({
              coupon: cuponDe(metadata.taller),
              code,
              max_redemptions: 1,
              expires_at: Math.floor(expiresAt.getTime() / 1000), // caduca a los 3 meses
              // Para poder desactivarlo solo si se reembolsa esta compra.
              metadata: { session_id: session.id, payment_intent: String(session.payment_intent || '') },
            });
            codes.push(code);
          }

          if (buyerEmail) {
            await sendGiftEmail(buyerEmail, codes, expiresAt, metadata.taller);
          } else {
            console.error('No se encontró el email del comprador para mandar los códigos:', codes);
          }
        }
      } catch (err) {
        console.error('Error generando/enviando el abono regalo:', err);
        // No devolvemos error 500 a Stripe por esto: el pago ya se ha
        // cobrado bien. Si algo falla aquí, hay que mirarlo a mano
        // (los logs de Vercel dicen el motivo).
      }
    } else if (metadata.type === 'booking') {
      try {
        if (buyerEmail) {
          await sendBookingThanksEmail(buyerEmail, {
            dateDescription: metadata.date_description,
            quantity: parseInt(metadata.quantity, 10) || 1,
            taller: metadata.taller,
          });
        } else {
          console.error('No se encontró el email del comprador para mandar el email de agradecimiento.');
        }
      } catch (err) {
        console.error('Error enviando el email de agradecimiento de la reserva:', err);
      }
      try {
        await avisarSiAgotado(session);
      } catch (err) {
        console.error('Error comprobando si la fecha se ha agotado:', err);
      }
    }
  }

  // Reembolso: si es la compra de un bono regalo, se desactivan sus códigos
  // para que no se puedan usar. (Hay que tener el evento "charge.refunded"
  // marcado en el webhook de Stripe.)
  if (event.type === 'charge.refunded') {
    try {
      await desactivarBonosReembolsados(event.data.object);
    } catch (err) {
      console.error('Error desactivando los bonos de un reembolso:', err);
    }
  }

  return res.status(200).json({ received: true });
};

// ---------------------------------------------------------------------------
// REEMBOLSO DE BONOS REGALO
// Busca los códigos KARAMA-... que se generaron con la compra reembolsada y
// los desactiva. Reembolso total = todos sus códigos; reembolso parcial = solo
// los que correspondan (por ejemplo, 1 de 2), empezando por los no usados.
// Avisa por email de lo que ha hecho, o de lo que hay que mirar a mano.
// ---------------------------------------------------------------------------
async function desactivarBonosReembolsados(charge) {
  if (!charge.payment_intent) return;
  const sesiones = await stripe.checkout.sessions.list({ payment_intent: charge.payment_intent, limit: 1 });
  const session = sesiones.data[0];
  if (!session || (session.metadata || {}).type !== 'gift_voucher') return; // no es un bono

  const m = session.metadata || {};
  const qty = parseInt(m.quantity, 10) || 1;
  const total = session.amount_total || charge.amount || 0;
  const reembolsado = charge.amount_refunded || 0;
  const precioBono = total / qty;
  const aQuitar = reembolsado >= total ? qty : Math.min(qty, Math.round(reembolsado / precioBono));
  const email = (session.customer_details && session.customer_details.email) || '(sin email)';
  if (!aQuitar) return;

  // 1) Códigos de esta compra (los nuevos llevan el ID de la compra guardado).
  const coupons = cuponesBono();
  let codigos = [];
  for (const coupon of coupons) {
    for await (const pc of stripe.promotionCodes.list({ coupon, limit: 100 })) {
      if (pc.metadata && pc.metadata.session_id === session.id) codigos.push(pc);
    }
  }

  // 2) Códigos antiguos (sin ese dato): los creados en los 3 minutos siguientes
  //    al pago. Solo se usan si sale exactamente el número de bonos comprados.
  let porHora = false;
  if (!codigos.length) {
    const desde = charge.created - 10;
    const hasta = charge.created + 180;
    const candidatos = [];
    for (const coupon of coupons) {
      for await (const pc of stripe.promotionCodes.list({ coupon, limit: 100, created: { gte: desde, lte: hasta } })) {
        if (/^KARAMA-/i.test(pc.code)) candidatos.push(pc);
      }
    }
    if (candidatos.length === qty) { codigos = candidatos; porHora = true; }
  }

  if (!codigos.length) {
    await avisarReembolsoBono(email, reembolsado, [], [], [],
      'No he podido identificar automáticamente qué códigos son de esta compra. Desactívalos a mano en Stripe → Catálogo de productos → Cupones → Abono regalo → Códigos promocionales.');
    return;
  }

  // Primero los que no se han usado; los ya canjeados no se pueden anular.
  codigos.sort((a, b) => (a.times_redeemed || 0) - (b.times_redeemed || 0));
  const desactivados = [];
  const yaInactivos = [];
  const usados = [];
  for (const pc of codigos) {
    if (desactivados.length + yaInactivos.length >= aQuitar) break;
    if (!pc.active) { yaInactivos.push(pc.code); continue; }
    if (pc.times_redeemed > 0) { usados.push(pc.code); continue; }
    await stripe.promotionCodes.update(pc.id, { active: false });
    desactivados.push(pc.code);
  }
  if (!desactivados.length && !usados.length) return; // ya estaba todo hecho (Stripe repite eventos)

  await avisarReembolsoBono(email, reembolsado, desactivados, usados, codigos.map((c) => c.code),
    porHora ? 'Era una compra antigua: los códigos se han identificado por la hora de compra. Revisa que coinciden con los del email que recibió la clienta.' : '');
}

async function avisarReembolsoBono(email, reembolsado, desactivados, usados, todos, nota) {
  const li = (arr) => arr.map((c) => `<li style="margin:0 0 4px;"><strong>${c}</strong></li>`).join('');
  const body = `
    <h1 class="text-ink" style="margin:0 0 14px; font-family:Georgia,serif; font-size:24px; color:${COLOR_INK};">Bono regalo reembolsado</h1>
    <p class="text-ink-soft" style="margin:0 0 14px; font-size:15px; line-height:1.55; color:${COLOR_INK_SOFT};">
      Compra de <strong>${email}</strong> · reembolsado: <strong>${(reembolsado / 100).toFixed(2)} €</strong>
    </p>
    ${desactivados.length ? `<p style="margin:0 0 6px; font-size:15px; color:${COLOR_INK_SOFT};">Códigos desactivados (ya no se pueden usar):</p><ul style="margin:0 0 16px; padding-left:20px; color:${COLOR_INK_SOFT};">${li(desactivados)}</ul>` : ''}
    ${usados.length ? `<p style="margin:0 0 6px; font-size:15px; color:${COLOR_INK_SOFT};">⚠️ Estos códigos ya se habían usado para reservar y no se pueden anular. Revisa esa reserva:</p><ul style="margin:0 0 16px; padding-left:20px; color:${COLOR_INK_SOFT};">${li(usados)}</ul>` : ''}
    ${todos.length && todos.length !== desactivados.length ? `<p style="margin:0 0 16px; font-size:14px; color:${COLOR_INK_SOFT};">Códigos de esa compra: ${todos.join(', ')}</p>` : ''}
    ${nota ? `<p style="margin:0 0 16px; font-size:14px; line-height:1.55; color:${COLOR_INK_SOFT};">${nota}</p>` : ''}
  `;
  await sendEmail(NOTIFY_EMAILS, `Bono regalo reembolsado · ${email}`, emailWrapper(body, 'Bono regalo reembolsado'));
}

// La usa api/bonos.js para mandar el correo de códigos creados a mano en Stripe.
module.exports.sendGiftEmail = sendGiftEmail;
