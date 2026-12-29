// api/_plazas.js
// AQUÍ SE CONFIGURAN LOS TALLERES Y SUS PLAZAS. Es el único sitio que hay que
// tocar para añadir fechas, cambiar el aforo o cerrar una fecha a mano.
//
// Este archivo empieza por "_" a propósito: así Vercel NO lo publica como
// una URL, solo lo usan por dentro create-checkout, plazas, revision y webhook.
//
// Qué cuenta como plaza ocupada (pedido completado en Stripe):
//   ✔ Reservas pagadas con dinero.
//   ✔ Reservas a 0 € pagadas con un bono regalo real (código KARAMA-XXXXXX).
//   ✘ Reservas a 0 € con cualquier otro código (pruebas).
//   ✘ Reservas reembolsadas (si el reembolso es parcial, se restan las plazas devueltas).
//   ✘ Compras de bonos regalo (no tienen fecha).
//   ✘ Pedidos cuyo ID esté en EXCLUIR.
//   ↪ Si el pago tiene el metadato "fecha_nueva", cuenta en esa fecha (cambio de fecha).
// Comprobar pedido a pedido: /api/revision (panel de pedidos)

const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

const ADDRESS = 'Unibertsitate Etorbidea, 8, Bilbao';
const UNIT_AMOUNT = 5000; // precio de una plaza en céntimos (para calcular reembolsos parciales)

// --- Tipos de taller ---
// Nombre y precio por defecto de cada taller. Lo usan el pago, los bonos, los
// correos y el panel. Para añadir un taller nuevo: se añade aquí y sus fechas abajo.
// cupon → variable de entorno de Vercel con el cupón de Stripe de su bono regalo.
const TIPOS_TALLER = {
  velas:       { nombre: 'Taller de vela arco',   precio: 5000, cupon: 'GIFT_COUPON_ID' },
  recipientes: { nombre: 'Taller de recipientes', precio: 5500, cupon: 'GIFT_COUPON_ID_RECIPIENTES' },
  postre:      { nombre: 'Taller de vela postre', precio: 6000, cupon: 'GIFT_COUPON_ID_POSTRE' },
  // Glow & Charms (con Pozik): sin bono regalo (cupon vacío) y sin cambios ni devoluciones.
  glow:        { nombre: 'Glow & Charms Experience', precio: 6000, cupon: '', sinCambios: true },
};
const tipoDe = (t) => (TIPOS_TALLER[t] ? t : 'velas');
// Cupones de bono antiguos (del 100 %), cuyos códigos ya vendidos siguen valiendo
// hasta que caduquen: el panel de bonos y los reembolsos los siguen buscando.
// "Abono regalo" = 3WAdb77B. Se pueden añadir más en Vercel: GIFT_COUPON_IDS_ANTIGUOS=id1,id2
const CUPONES_ANTIGUOS = (process.env.GIFT_COUPON_IDS_ANTIGUOS || '3WAdb77B').split(',').map((s) => s.trim()).filter(Boolean);
// Todos los cupones de bono (actuales de cada taller + antiguos).
const cuponesBono = () => [...new Set([...Object.values(TIPOS_TALLER).map((t) => process.env[t.cupon]), ...CUPONES_ANTIGUOS].filter(Boolean))];
const nombreTaller = (t) => TIPOS_TALLER[tipoDe(t)].nombre;

// A partir de cuántas plazas libres se muestra "ÚLTIMAS X PLAZAS".
const AVISO_ULTIMAS = 3;

// Pedidos que NO deben contar aunque parezcan válidos (pruebas, etc.).
// Pon los 8 últimos caracteres del ID que sale en la página de revisión,
// por ejemplo: const EXCLUIR = ['xncdrnF5', 'CY4nYGEj'];
const EXCLUIR = [
  '8jFjg4d9', // 4 dic 2026: prueba de Mili de la web nueva
];
// Lo mismo, pero por el código de bono con el que se pagó la reserva (más fácil de copiar sin erratas).
const EXCLUIR_CODIGOS = ['KARAMA-9QUWEB']; // 4 dic 2026: prueba de Mili

// --- Talleres ---
// clave        → tiene que coincidir con el value del <option> en las landings.
// inicio       → día y hora del taller. Pasada esa hora, la fecha se cierra sola.
// descripcion  → lo que sale en Stripe y en el email.
// plazas       → aforo total del taller.
// extra        → plazas ocupadas que NO han pasado por la web. Puede ser negativo.
// extraNombre  → (opcional) cómo sale ese extra en el panel de asistentes, ej. 'Colaboración'.
// cerrada      → true = AGOTADO siempre, cuente lo que cuente.
// taller       → (opcional) 'recipientes' o 'postre'. Si no se pone, es taller de vela arco.
// precio       → (opcional) precio por plaza en céntimos. Si no se pone, el de su taller (TIPOS_TALLER).
// bonos        → (opcional) false = no se puede usar bono regalo en esta fecha.
const TALLERES = {
  sep26: {
    inicio: '2026-09-26T17:00:00+02:00',
    descripcion: `Sábado 26 de septiembre, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: true,
  },
  oct10: {
    inicio: '2026-10-10T10:30:00+02:00',
    descripcion: `Sábado 10 de octubre, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: true, // completo: últimas plazas reservadas por privado
  },
  oct18: {
    inicio: '2026-10-18T10:30:00+02:00',
    descripcion: `Domingo 18 de octubre, 10:30 a 13:30 · ${ADDRESS}`,
    // 15 pagadas en la web + 1 por fuera = 16 ocupadas → quedan 2 (hubo un cambio de fecha)
    plazas: 18, extra: 1, cerrada: false,
  },
  oct24: {
    inicio: '2026-10-24T17:00:00+02:00',
    descripcion: `Sábado 24 de octubre, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: true, // completo
  },
  // --- Noviembre (horario de invierno: +01:00) ---
  nov07: {
    inicio: '2026-11-07T17:00:00+01:00',
    descripcion: `Sábado 7 de noviembre, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: -2, cerrada: false, // se liberaron 2 plazas pagadas en la web (cancelación sin reembolso en Stripe)
  },
  nov15: {
    inicio: '2026-11-15T10:30:00+01:00',
    descripcion: `Domingo 15 de noviembre, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 2, extraNombre: 'Colaboración', cerrada: false, // 2 plazas para una colaboración de Rosario
  },
  nov21: {
    inicio: '2026-11-21T17:00:00+01:00',
    descripcion: `Sábado 21 de noviembre, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 3, extraNombre: 'Colaboración', cerrada: false, // 2 de colaboración de Rosario + 1 reservada por fuera
  },
  nov22: {
    inicio: '2026-11-22T10:30:00+01:00',
    descripcion: `Domingo 22 de noviembre, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  nov29: {
    inicio: '2026-11-29T10:30:00+01:00',
    descripcion: `Domingo 29 de noviembre, 10:30 a 13:30 (Especial Navidad) · ${ADDRESS}`,
    plazas: 18, extra: 2, cerrada: false, // 2 plazas reservadas por fuera de la web
  },
  // --- Diciembre · Especial Navidad ---
  dic06: {
    inicio: '2026-12-06T10:30:00+01:00',
    descripcion: `Domingo 6 de diciembre, 10:30 a 13:30 (Especial Navidad) · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false, // reabierto el 4 dic 2026 (las 2 plazas que se guardaron para una pareja)
  },
  dic12: {
    inicio: '2026-12-12T10:30:00+01:00',
    descripcion: `Sábado 12 de diciembre, 10:30 a 13:30 (Especial Navidad) · ${ADDRESS}`,
    plazas: 18, extra: 2, cerrada: false, // 2 plazas reservadas por fuera de la web
  },
  dic13: {
    inicio: '2026-12-13T10:30:00+01:00',
    descripcion: `Domingo 13 de diciembre, 10:30 a 13:30 (Especial Navidad) · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  dic20: {
    inicio: '2026-12-20T10:30:00+01:00',
    descripcion: `Domingo 20 de diciembre, 10:30 a 13:30 (Especial Navidad) · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  dic26: {
    inicio: '2026-12-26T17:00:00+01:00',
    descripcion: `Sábado 26 de diciembre, 17:00 a 20:00 (Especial Navidad) · ${ADDRESS}`,
    plazas: 18, extra: 1, extraNombre: 'Jennifer (reserva aparte)', cerrada: false,
  },
  dic27: {
    inicio: '2026-12-27T10:30:00+01:00',
    descripcion: `Domingo 27 de diciembre, 10:30 a 13:30 (Especial Navidad) · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  // --- ENERO 2027 ---
  ene02: {
    inicio: '2027-01-02T10:30:00+01:00',
    descripcion: `Sábado 2 de enero, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 1, extraNombre: 'Leire (reserva aparte)', cerrada: false,
  },
  ene09: {
    inicio: '2027-01-09T17:00:00+01:00',
    descripcion: `Sábado 9 de enero, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  ene15: {
    inicio: '2027-01-15T17:00:00+01:00',
    descripcion: `Viernes 15 de enero, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  ene24: {
    inicio: '2027-01-24T11:00:00+01:00',
    descripcion: `Domingo 24 de enero, 11:00 a 14:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  // --- FEBRERO 2027 --- (los días 20 y 27 hay dos turnos: m = mañana, t = tarde; en Stripe, fecha_nueva con la clave exacta)
  // Pendientes de abrir: recipientes (iba el domingo 21, que desde el 29 dic es de vela arco) y domingo 28 (vela postre).
  feb05: {
    inicio: '2027-02-05T17:00:00+01:00',
    descripcion: `Viernes 5 de febrero, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb06: {
    inicio: '2027-02-06T17:00:00+01:00',
    descripcion: `Sábado 6 de febrero, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb07: {
    inicio: '2027-02-07T10:30:00+01:00',
    descripcion: `Domingo 7 de febrero, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb13: {
    inicio: '2027-02-13T10:30:00+01:00',
    descripcion: `Sábado 13 de febrero, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb20m: {
    inicio: '2027-02-20T10:30:00+01:00',
    descripcion: `Sábado 20 de febrero, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb20t: {
    inicio: '2027-02-20T17:00:00+01:00',
    descripcion: `Sábado 20 de febrero, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb21: {
    inicio: '2027-02-21T10:30:00+01:00',
    descripcion: `Domingo 21 de febrero, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb26: {
    inicio: '2027-02-26T17:00:00+01:00',
    descripcion: `Viernes 26 de febrero, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb27m: {
    inicio: '2027-02-27T10:30:00+01:00',
    descripcion: `Sábado 27 de febrero, 10:30 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  feb27t: {
    inicio: '2027-02-27T17:00:00+01:00',
    descripcion: `Sábado 27 de febrero, 17:00 a 20:00 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  // --- GLOW & CHARMS EXPERIENCE (60 €) · página /glow-charms-experience de karamacandle.com ---
  glow_ene16: {
    taller: 'glow', bonos: false,
    inicio: '2027-01-16T11:00:00+01:00',
    descripcion: `Sábado 16 de enero, 11:00 a 13:30 · ${ADDRESS}`,
    plazas: 18, extra: 0, cerrada: false,
  },
  // --- TALLER DE RECIPIENTES (55 €) ---
  rec_nov28: {
    taller: 'recipientes', precio: 5500,
    inicio: '2026-11-28T10:30:00+01:00',
    descripcion: `Sábado 28 de noviembre, 10:30 a 13:30 (Taller de recipientes) · ${ADDRESS}`,
    plazas: 15, extra: 0, cerrada: false,
  },
  rec_ene17: {
    taller: 'recipientes', precio: 5500,
    inicio: '2027-01-17T10:30:00+01:00',
    descripcion: `Domingo 17 de enero, 10:30 a 13:00 (Taller de recipientes) · ${ADDRESS}`,
    plazas: 15, extra: 0, cerrada: false,
  },
  rec_ene23: {
    taller: 'recipientes', precio: 5500,
    inicio: '2027-01-23T10:30:00+01:00',
    descripcion: `Sábado 23 de enero, 10:30 a 13:00 (Taller de recipientes) · ${ADDRESS}`,
    plazas: 15, extra: 0, cerrada: false,
  },
  // --- TALLER DE VELA POSTRE (60 €) ---
  pos_ene31: {
    taller: 'postre', precio: 6000,
    inicio: '2027-01-31T10:30:00+01:00',
    descripcion: `Domingo 31 de enero, 10:30 a 13:30 (Taller de vela postre) · ${ADDRESS}`,
    plazas: 15, extra: 0, cerrada: false,
  },
};

// Hasta cuántos días atrás se buscan pedidos en Stripe.
const DIAS_ATRAS = 150;

// Reconoce la fecha en cualquier texto ("... 24 de octubre ...").
function claveDeTexto(txt) {
  if (!txt) return null;
  for (const k of Object.keys(TALLERES)) {
    const m = TALLERES[k].descripcion.match(/(\d+) de (\p{L}+)/u);
    if (m && new RegExp(`(^|\\D)${m[1]} de ${m[2]}`, 'iu').test(txt)) return k;
  }
  return null;
}

// Clave del taller a partir de los datos guardados en el pedido.
function claveDeSesion(session) {
  const m = session.metadata || {};
  if (m.type && m.type !== 'booking') return null;
  if (m.date_key && TALLERES[m.date_key]) return m.date_key;
  return claveDeTexto(m.date_description);
}

async function codigoDescuento(session) {
  try {
    const s = await stripe.checkout.sessions.retrieve(session.id, { expand: ['total_details.breakdown'] });
    const discounts = (s.total_details && s.total_details.breakdown && s.total_details.breakdown.discounts) || [];
    for (const d of discounts) {
      let pc = d.discount && d.discount.promotion_code;
      if (typeof pc === 'string') pc = await stripe.promotionCodes.retrieve(pc);
      if (pc && pc.code) return pc.code;
    }
  } catch (err) {
    console.error('No se pudo leer el código de descuento de', session.id, err.message);
  }
  return '';
}

// Analiza un pedido y dice si ocupa plazas, en qué fecha, cuántas y por qué.
// opts.solo = clave de una fecha: modo rápido (lo usa el pago). Solo analiza a fondo
// los pedidos de esa fecha; los demás se descartan sin más llamadas a Stripe.
// opts.panel = true (panel de pedidos): lee el código en cualquier pedido con descuento,
// también si se canjeó un bono pagando una diferencia.
async function analizarSesion(s, opts = {}) {
  const m = s.metadata || {};
  const out = {
    id: s.id.slice(-8), creado: s.created, tipo: m.type || '(sin tipo)',
    clave: null, plazas: 0, importe: (s.amount_total || 0) / 100, reembolsado: 0,
    codigo: '', cuenta: false, motivo: '',
  };
  // Datos del cliente (solo los usa el panel de asistentes, protegido con clave).
  const cd = s.customer_details || {};
  out.nombre = cd.name || '';
  out.email = cd.email || '';
  out.telefono = cd.phone || '';
  out.origen = m.origen || ''; // web, ig, fb, email-correo1…
  out.cantidad = parseInt(m.quantity, 10) || 0; // lo comprado, aunque ya no ocupe plaza
  out.tallerCompra = tipoDe(m.taller || (TALLERES[m.date_key] || {}).taller);
  if (opts.panel && s.total_details && s.total_details.amount_discount > 0) out.codigo = await codigoDescuento(s);
  if (m.type === 'gift_voucher') {
    // Compra de bono regalo: es una venta, pero no ocupa plaza en ninguna fecha.
    const ch = s.payment_intent && s.payment_intent.latest_charge;
    out.reembolsado = ((ch && ch.amount_refunded) || 0) / 100;
    out.plazas = parseInt(m.quantity, 10) || 0;
    out.taller = tipoDe(m.taller); // de qué taller es el bono
    out.venta = s.amount_total > 0 && out.reembolsado * 100 < s.amount_total;
    out.motivo = out.venta ? 'bono regalo pagado' : (s.amount_total > 0 ? 'bono reembolsado' : 'bono a 0 € (prueba)');

    // Bono comprado por error en vez de reservar: en Stripe, en el pago del bono,
    // se añade el metadato "fecha_nueva" (ej. ene24) y se archivan sus códigos.
    // Entonces cuenta como reserva de esa fecha (plazas, panel, recordatorio, reseña).
    const piG = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent : null;
    const fechaBono = String((piG && piG.metadata && piG.metadata.fecha_nueva) || m.fecha_nueva || '').trim();
    if (fechaBono && out.venta) {
      const nueva = TALLERES[fechaBono] ? fechaBono : claveDeTexto(fechaBono);
      if (nueva) {
        const qty = out.plazas;
        const devueltas = out.reembolsado > 0 && qty ? Math.round((out.reembolsado * 100) / (s.amount_total / qty)) : 0;
        out.clave = nueva;
        out.plazas = Math.max(0, qty - devueltas);
        out.cuenta = out.plazas > 0;
        out.convertido = true;
        out.motivo = 'bono convertido en reserva (fecha_nueva)';
      } else console.error('fecha_nueva no reconocida en bono', s.id, fechaBono);
    }
    return out;
  }

  out.clave = claveDeSesion(s);

  // Cambio de fecha hecho a mano: en Stripe, en el pago, se añade el metadato
  // "fecha_nueva" con la clave del taller (ej. ene24) o el texto "24 de enero".
  // Con "aplazada" la reserva deja de ocupar plaza hasta que se le ponga fecha.
  const pi = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent : null;
  const fechaNueva = String((pi && pi.metadata && pi.metadata.fecha_nueva) || m.fecha_nueva || '').trim();
  if (fechaNueva) {
    if (/^aplazad/i.test(fechaNueva)) { out.clave = null; out.motivo = 'aplazada (sin fecha nueva)'; return out; }
    const nueva = TALLERES[fechaNueva] ? fechaNueva : claveDeTexto(fechaNueva);
    if (nueva) { out.fechaOriginal = out.clave; out.clave = nueva; }
    else console.error('fecha_nueva no reconocida en', s.id, fechaNueva);
  }
  out.plazas = parseInt(m.quantity, 10) || 0;
  if (opts.solo && out.clave !== opts.solo) { out.motivo = 'otra fecha'; return out; }

  // Pedidos antiguos sin datos: miramos el producto que se vendió.
  if (!out.clave || !out.plazas) {
    try {
      const items = await stripe.checkout.sessions.listLineItems(s.id, { limit: 10, expand: ['data.price.product'] });
      let qty = 0;
      for (const li of items.data) {
        const p = li.price && li.price.product;
        const txt = [li.description, p && p.name, p && p.description].filter(Boolean).join(' · ');
        const k = claveDeTexto(txt);
        if (k) { out.clave = out.clave || k; qty += li.quantity || 0; }
      }
      if (!out.plazas) out.plazas = qty;
    } catch (err) {
      console.error('No se pudieron leer los productos de', s.id, err.message);
    }
  }

  if (EXCLUIR.includes(out.id)) { out.motivo = 'excluido a mano'; return out; }
  if (!out.clave) { out.motivo = 'sin fecha reconocida'; return out; }

  const charge = s.payment_intent && s.payment_intent.latest_charge;
  out.reembolsado = ((charge && charge.amount_refunded) || 0) / 100;
  if (s.amount_total > 0 && out.reembolsado * 100 >= s.amount_total) { out.motivo = 'reembolsado'; return out; }
  if (out.reembolsado > 0) out.plazas = Math.max(0, out.plazas - Math.round((out.reembolsado * 100) / (TALLERES[out.clave].precio || TIPOS_TALLER[tipoDe(TALLERES[out.clave].taller)].precio)));

  if (!s.amount_total) {
    out.codigo = out.codigo || await codigoDescuento(s);
    if (!/^KARAMA-/i.test(out.codigo)) { out.motivo = '0 € sin bono regalo (prueba)'; return out; }
    if (EXCLUIR_CODIGOS.includes(out.codigo.toUpperCase())) { out.motivo = 'excluido a mano'; return out; }
  }

  out.cuenta = out.plazas > 0;
  out.motivo = out.cuenta ? (s.amount_total ? 'pagado' : 'pagado con bono regalo') : 'sin plazas';
  return out;
}

async function analizarTodo(opts = {}) {
  const ahora = Math.floor(Date.now() / 1000);
  const desde = opts.desde || ahora - DIAS_ATRAS * 86400;
  // El periodo se reparte en tramos que se piden a Stripe a la vez (antes, una página detrás de otra: ~10 s al pagar).
  // Los tramos no se pisan ni dejan huecos; el último queda abierto. Se juntan del más nuevo al más antiguo, como los da Stripe.
  const TRAMOS = 10;
  const corte = (n) => desde + Math.floor(((ahora - desde) * n) / TRAMOS);
  const tramos = await Promise.all(Array.from({ length: TRAMOS }, async (_, n) => {
    const lista = [];
    const created = n === TRAMOS - 1 ? { gte: corte(n) } : { gte: corte(n), lt: corte(n + 1) };
    await stripe.checkout.sessions
      .list({ status: 'complete', created, limit: 100, expand: ['data.payment_intent.latest_charge'] })
      .autoPagingEach((s) => { lista.push(s); });
    return lista;
  }));
  const sesiones = tramos.reverse().flat();
  // Se analizan de 10 en 10 a la vez (antes de uno en uno: era lo que hacía lento el pago).
  const filas = new Array(sesiones.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(10, sesiones.length) }, async () => {
    while (i < sesiones.length) { const n = i++; filas[n] = await analizarSesion(sesiones[n], opts); }
  }));
  return filas;
}

// Devuelve, por cada fecha: { plazas, vendidas, extra, ocupadas, quedan,
// agotado, ultimas, motivo }
async function getDisponibilidad(opts = {}) {
  const filas = await analizarTodo(opts);
  const vendidas = {};
  Object.keys(TALLERES).forEach((k) => { vendidas[k] = 0; });
  filas.forEach((f) => { if (f.cuenta && vendidas[f.clave] !== undefined) vendidas[f.clave] += f.plazas; });

  const ahora = Date.now();
  const out = {};
  for (const k of Object.keys(TALLERES)) {
    const t = TALLERES[k];
    const ocupadas = vendidas[k] + (t.extra || 0);
    const pasada = ahora >= Date.parse(t.inicio);
    let quedan = Math.max(0, t.plazas - ocupadas);
    let motivo = quedan <= 0 ? 'completa' : null;
    if (pasada) { quedan = 0; motivo = 'pasada'; }
    if (t.cerrada || !(t.precio || TIPOS_TALLER[tipoDe(t.taller)].precio)) { quedan = 0; motivo = 'cerrada'; }

    out[k] = {
      plazas: t.plazas,
      vendidas: vendidas[k],
      extra: t.extra || 0,
      ocupadas,
      quedan,
      agotado: quedan <= 0,
      ultimas: quedan > 0 && quedan <= AVISO_ULTIMAS,
      motivo,
    };
  }
  return out;
}

module.exports = { stripe, ADDRESS, TALLERES, TIPOS_TALLER, tipoDe, nombreTaller, cuponesBono, AVISO_ULTIMAS, claveDeSesion, codigoDescuento, analizarTodo, analizarSesion, DIAS_ATRAS, getDisponibilidad };
