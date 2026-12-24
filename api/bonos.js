// api/bonos.js
// BONOS REGALO para el panel de Karama (os.femaxmedia.com): quién compró cada bono,
// sus códigos KARAMA-…, cuándo caducan y si se han usado. Solo LEE de Stripe, no cambia nada.
// Es privado: solo responde con la clave guardada en Vercel (PANEL_CLAVE), la misma de /api/asistentes.
// Además, por POST, manda el correo normal del bono para códigos creados a mano (ver correoManual).
// Uso: https://karama-stripe-backend.vercel.app/api/bonos?clave=LA_CLAVE  → JSON

const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

const { tipoDe, cuponesBono, TIPOS_TALLER } = require('./_plazas'); // cupón de bono de cada taller
const { sendGiftEmail } = require('./webhook');
const DESDE = Math.floor(Date.UTC(2026, 7, 1) / 1000); // los bonos empezaron en septiembre de 2026

// CORREO DE BONOS CREADOS A MANO en Stripe (p. ej. alguien compró una entrada y quería un bono).
// POST { email, codigos: ['KARAMA-…'], enviar: true }  → manda el mismo correo que al comprar el bono.
// Sin "enviar" solo comprueba los códigos. No necesita clave: hay que saberse códigos reales, sin usar y
// del mismo taller, y cada código solo se manda una vez (queda marcado en Stripe con "correo_bono").
async function correoManual(req, res) {
  const { email, codigos, enviar } = req.body || {};
  const para = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(para)) return res.status(400).json({ error: 'Email no válido' });
  const lista = Array.isArray(codigos) ? [...new Set(codigos.map((c) => String(c).trim().toUpperCase()))] : [];
  if (!lista.length || lista.length > 10 || lista.some((c) => !/^KARAMA-[A-Z0-9]{4,20}$/.test(c))) return res.status(400).json({ error: 'Códigos no válidos' });

  const pcs = [];
  for (const code of lista) {
    const pc = (await stripe.promotionCodes.list({ code, active: true, limit: 1 })).data[0];
    const taller = pc && Object.keys(TIPOS_TALLER).find((t) => TIPOS_TALLER[t].cupon && process.env[TIPOS_TALLER[t].cupon] === pc.coupon.id);
    if (!taller || pc.times_redeemed > 0) return res.status(409).json({ error: `${code}: no es un bono activo y sin usar` });
    if (pc.max_redemptions !== 1 || !pc.expires_at) return res.status(409).json({ error: `${code}: le falta el límite de 1 uso o la caducidad` });
    if ((pc.metadata || {}).correo_bono) return res.status(409).json({ error: `${code}: su correo ya se envió` });
    pcs.push({ pc, taller });
  }
  if (new Set(pcs.map((x) => x.taller)).size > 1) return res.status(409).json({ error: 'Los códigos son de talleres distintos' });

  const taller = pcs[0].taller;
  const caduca = new Date(Math.min(...pcs.map((x) => x.pc.expires_at)) * 1000); // la que caduque antes
  const info = { taller, codigos: lista, caduca: caduca.toISOString() };
  if (enviar !== true) return res.status(200).json({ ...info, enviado: false });

  const ok = await sendGiftEmail(para, lista, caduca, taller);
  if (!ok) return res.status(502).json({ error: 'El correo no se ha podido enviar' });
  for (const { pc } of pcs) await stripe.promotionCodes.update(pc.id, { metadata: { correo_bono: new Date().toISOString() } });
  return res.status(200).json({ ...info, enviado: true });
}

// Compras de bonos con sus códigos y su estado. Lo usan este panel y /api/revision.
async function leerBonos() {
  // 1) Compras de bonos regalo pagadas.
  const sesiones = [];
  for await (const s of stripe.checkout.sessions.list({ status: 'complete', created: { gte: DESDE }, limit: 100 })) {
    // También las de 0 € (pruebas o pagadas con otro bono): así sus códigos se emparejan con ellas y no quedan sueltos.
    if ((s.metadata || {}).type === 'gift_voucher' && ['paid', 'no_payment_required'].includes(s.payment_status)) sesiones.push(s);
  }

  // 2) Códigos KARAMA-… de los cupones de bono de todos los talleres.
  const codigos = [];
  const vistos = new Set();
  for (const coupon of cuponesBono()) {
    for await (const pc of stripe.promotionCodes.list({ coupon, limit: 100 })) {
      if (/^KARAMA-/i.test(pc.code) && !vistos.has(pc.id)) { vistos.add(pc.id); codigos.push(pc); }
    }
  }

  const ahora = Date.now() / 1000;
  const estado = (p) => (p.times_redeemed > 0 ? 'usado' : p.expires_at && p.expires_at < ahora ? 'caducado' : !p.active ? 'anulado' : 'sin usar');
  const fila = (p) => ({ codigo: p.code, caduca: p.expires_at ? new Date(p.expires_at * 1000).toISOString() : '', estado: estado(p), cupon: p.coupon && p.coupon.id, creado: p.created });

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
        taller: tipoDe((s.metadata || {}).taller),
        cantidad: qty,
        importe: (s.amount_total || 0) / 100,
        codigos: mios.sort((a, b) => a.created - b.created).map(fila),
      };
    });

  // Códigos que no se han podido emparejar con una compra: se enseñan igualmente.
  const sueltos = codigos.filter((p) => !usados.has(p.id) && p.created >= DESDE);
  if (sueltos.length) bonos.push({ id: 'sueltos', comprado: '', nombre: '', email: '', telefono: '', taller: '', cantidad: sueltos.length, importe: 0, codigos: sueltos.map(fila) });
  return bonos;
}

module.exports = async (req, res) => {
  if (req.method === 'POST') {
    res.setHeader('Cache-Control', 'no-store');
    try { return await correoManual(req, res); } catch (err) {
      console.error('Error con el correo manual de bonos:', err);
      return res.status(500).json({ error: 'No se ha podido completar' });
    }
  }
  const CLAVE = process.env.PANEL_CLAVE;
  const q = req.query || {};
  res.setHeader('Cache-Control', 'no-store');
  if (!CLAVE || q.clave !== CLAVE) return res.status(403).json({ error: 'Acceso no autorizado' });

  try {
    const bonos = await leerBonos();
    return res.status(200).json({ bonos: bonos.reverse(), actualizado: new Date().toISOString() });
  } catch (err) {
    console.error('Error leyendo los bonos regalo:', err);
    return res.status(500).json({ error: 'No se han podido leer los bonos' });
  }
};

module.exports.leerBonos = leerBonos;
