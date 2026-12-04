// api/pedido.js
// Lo usa la página de gracias (karamacandle.com/gracias) para saber qué se ha comprado
// y cuánto se ha cobrado DE VERDAD, y registrar la compra en el píxel de Meta con ese importe.
// Uso: /api/pedido?sid=cs_live_…  (el ID del pedido que Stripe pone en la dirección de gracias)
// Solo devuelve datos del pedido (tipo, taller, fecha, plazas, importe). Nunca nombre, email ni teléfono.

const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
const { TALLERES, nombreTaller } = require('./_plazas');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const sid = String((req.query || {}).sid || '');
  if (!/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sid)) return res.status(400).json({ error: 'Pedido no válido' });

  try {
    const s = await stripe.checkout.sessions.retrieve(sid);
    if (s.status !== 'complete') return res.status(404).json({ error: 'Pedido no completado' });
    const m = s.metadata || {};
    const regalo = m.type === 'gift_voucher';
    const t = regalo ? null : TALLERES[m.date_key];
    return res.status(200).json({
      id: s.id,
      tipo: regalo ? 'regalo' : 'reserva',
      taller: nombreTaller(m.taller),
      fecha: t ? String(t.descripcion || '').split(' · ')[0].replace(/\s*\([^)]*\)/, '') : '',
      cantidad: parseInt(m.quantity, 10) || 1,
      importe: (s.amount_total || 0) / 100,
      moneda: String(s.currency || 'eur').toUpperCase(),
      pagado: s.payment_status === 'paid' && s.amount_total > 0,
    });
  } catch (err) {
    console.error('Error leyendo el pedido para la página de gracias:', err.message);
    return res.status(404).json({ error: 'Pedido no encontrado' });
  }
};
