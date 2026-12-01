// api/bonos.js
// BONOS REGALO para el panel de Karama (os.femaxmedia.com): quién compró cada bono,
// sus códigos KARAMA-…, cuándo caducan y si se han usado. Solo LEE de Stripe, no cambia nada.
// Es privado: solo responde con la clave guardada en Vercel (PANEL_CLAVE), la misma de /api/asistentes.
// Uso: https://karama-stripe-backend.vercel.app/api/bonos?clave=LA_CLAVE  → JSON

const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

const GIFT_COUPON_ID = process.env.GIFT_COUPON_ID;
const GIFT_COUPON_ID_RECIPIENTES = process.env.GIFT_COUPON_ID_RECIPIENTES;
const DESDE = Math.floor(Date.UTC(2026, 7, 1) / 1000); // los bonos empezaron en septiembre de 2026

module.exports = async (req, res) => {
  const CLAVE = process.env.PANEL_CLAVE;
  const q = req.query || {};
  res.setHeader('Cache-Control', 'no-store');
  if (!CLAVE || q.clave !== CLAVE) return res.status(403).json({ error: 'Acceso no autorizado' });

  try {
    // 1) Compras de bonos regalo pagadas.
    const sesiones = [];
    for await (const s of stripe.checkout.sessions.list({ status: 'complete', created: { gte: DESDE }, limit: 100 })) {
      // También las de 0 € (pruebas o pagadas con otro bono): así sus códigos se emparejan con ellas y no quedan sueltos.
      if ((s.metadata || {}).type === 'gift_voucher' && ['paid', 'no_payment_required'].includes(s.payment_status)) sesiones.push(s);
    }

    // 2) Códigos KARAMA-… de los cupones de bono (velas y recipientes).
    const codigos = [];
    const vistos = new Set();
    for (const coupon of [GIFT_COUPON_ID, GIFT_COUPON_ID_RECIPIENTES].filter(Boolean)) {
      for await (const pc of stripe.promotionCodes.list({ coupon, limit: 100 })) {
        if (/^KARAMA-/i.test(pc.code) && !vistos.has(pc.id)) { vistos.add(pc.id); codigos.push(pc); }
      }
    }

    const ahora = Date.now() / 1000;
    const estado = (p) => (p.times_redeemed > 0 ? 'usado' : p.expires_at && p.expires_at < ahora ? 'caducado' : !p.active ? 'anulado' : 'sin usar');
    const fila = (p) => ({ codigo: p.code, caduca: p.expires_at ? new Date(p.expires_at * 1000).toISOString() : '', estado: estado(p) });

    // 3) Emparejar códigos con su compra: por metadata.session_id, o (códigos antiguos, sin ese dato)
    //    por hora: los creados después del pago (hasta 30 min) y más cercanos a él, tantos como bonos se compraron.
    //    Se recorren las compras en orden, así cada código va a la compra justo anterior.
    const usados = new Set();
    const bonos = sesiones
      .sort((a, b) => a.created - b.created)
      .map((s) => {
        const qty = parseInt((s.metadata || {}).quantity, 10) || 1;
        let mios = codigos.filter((p) => (p.metadata || {}).session_id === s.id);
        if (!mios.length) {
          mios = codigos
            .filter((p) => !usados.has(p.id) && !(p.metadata || {}).session_id && p.created >= s.created - 10 && p.created <= s.created + 1800)
            .sort((a, b) => a.created - b.created)
            .slice(0, qty);
        }
        mios.forEach((p) => usados.add(p.id));
        const c = s.customer_details || {};
        return {
          id: s.id,
          comprado: new Date(s.created * 1000).toISOString(),
          nombre: c.name || '',
          email: c.email || '',
          telefono: c.phone || '',
          taller: (s.metadata || {}).taller === 'recipientes' ? 'recipientes' : 'velas',
          cantidad: qty,
          importe: (s.amount_total || 0) / 100,
          codigos: mios.sort((a, b) => a.created - b.created).map(fila),
        };
      });

    // Códigos que no se han podido emparejar con una compra: se enseñan igualmente.
    const sueltos = codigos.filter((p) => !usados.has(p.id) && p.created >= DESDE);
    if (sueltos.length) bonos.push({ id: 'sueltos', comprado: '', nombre: '', email: '', telefono: '', taller: '', cantidad: sueltos.length, importe: 0, codigos: sueltos.map(fila) });

    return res.status(200).json({ bonos: bonos.reverse(), actualizado: new Date().toISOString() });
  } catch (err) {
    console.error('Error leyendo los bonos regalo:', err);
    return res.status(500).json({ error: 'No se han podido leer los bonos' });
  }
};
