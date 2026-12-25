// api/revision.js
// PANEL DE PEDIDOS de Karama: talleres y ocupación, todos los pedidos, los bonos
// (y dónde se han canjeado) y de dónde viene cada venta. Solo LEE de Stripe, no cambia nada.
//
// El diseño está en assets/panel/ (panel.css y panel.js). Aquí se preparan los datos:
//   /api/revision?clave=…          → la página
//   /api/revision?clave=…&datos=1  → los datos en JSON (los pide la página; &fresco=1 salta la copia)
//
// CLAVES
//   PANEL_PEDIDOS_CLAVE (Vercel) → la del panel completo, con nombres, teléfonos y códigos.
//   PANEL_CLAVE (Vercel)         → la de /api/asistentes; también abre el panel completo.
//   CLAVE_ANTIGUA                → está a la vista en este repositorio público, así que abre el panel
//                                  SIN datos personales ni códigos de bono. Deja de funcionar en
//                                  cuanto exista PANEL_PEDIDOS_CLAVE.

const { analizarTodo, TALLERES, TIPOS_TALLER, tipoDe } = require('./_plazas');
const { leerBonos } = require('./bonos');

const CLAVE_ANTIGUA = 'karama2026';
const DESDE = Math.floor(Date.UTC(2026, 7, 1) / 1000); // 1 ago 2026: antes de la primera venta
const COPIA_MS = 60 * 1000;
let copia = null; // { cuando, datos } mientras Vercel mantenga viva la función

// 'completo', 'limitado' (sin datos personales) o null (sin acceso).
function acceso(clave) {
  if (!clave || typeof clave !== 'string') return null;
  const { PANEL_PEDIDOS_CLAVE, PANEL_CLAVE } = process.env;
  if (clave === PANEL_PEDIDOS_CLAVE || clave === PANEL_CLAVE) return 'completo';
  return !PANEL_PEDIDOS_CLAVE && clave === CLAVE_ANTIGUA ? 'limitado' : null;
}

function estadoPedido(f) {
  if (/prueba|excluido/.test(f.motivo)) return 'prueba';
  if (/^aplazada/.test(f.motivo)) return 'aplazado';
  if (/reembolsado$/.test(f.motivo)) return 'reembolsado';
  if (!f.cuenta && !f.venta) return !f.importe && !/^KARAMA-/i.test(f.codigo) ? 'prueba' : 'revisar'; // sin fecha reconocida
  return /^KARAMA-/i.test(f.codigo) && f.tipo !== 'gift_voucher' ? 'bono' : 'pagado';
}

function montar(filas, compras) {
  const porId = Object.fromEntries(compras.map((c) => [c.id.slice(-8), c]));
  const pedidos = filas.map((f) => {
    const esBono = f.tipo === 'gift_voucher' && !f.convertido;
    const estado = estadoPedido(f);
    const compra = f.tipo === 'gift_voucher' ? porId[f.id] : null;
    return {
      id: f.id, tipo: esBono ? 'bono' : 'reserva', nombre: f.nombre || f.email || '', tel: f.telefono || '',
      taller: tipoDe(esBono ? f.taller : f.clave ? TALLERES[f.clave].taller : f.tallerCompra),
      fecha: esBono || !f.clave ? '' : f.clave,
      plazas: estado === 'aplazado' ? f.cantidad : f.plazas, importe: f.importe, reembolsado: f.reembolsado,
      creado: f.creado * 1000, estado, origen: f.origen, codigo: f.codigo || '',
      codigos: compra ? compra.codigos.map((c) => c.codigo) : [],
    };
  });

  // Dónde se ha canjeado cada código: el pedido que se pagó con él.
  const canjes = {};
  pedidos.forEach((p) => {
    if (/^KARAMA-/i.test(p.codigo) && p.estado !== 'reembolsado') canjes[p.codigo.toUpperCase()] = { fecha: p.fecha, taller: p.taller, nombre: p.nombre, tipo: p.tipo, estado: p.estado };
  });
  const tallerDeCupon = (id) => tipoDe(Object.keys(TIPOS_TALLER).find((t) => TIPOS_TALLER[t].cupon && process.env[TIPOS_TALLER[t].cupon] === id));
  const ESTADO = { usado: 'canjeado', 'sin usar': 'libre' };
  const bonos = compras.flatMap((c) => c.codigos.map((b) => ({
    codigo: b.codigo, taller: c.taller || tallerDeCupon(b.cupon), nombre: c.nombre || c.email || '', tel: c.telefono || '',
    comprado: b.creado * 1000, caduca: b.caduca ? Date.parse(b.caduca) : 0,
    aMano: c.id === 'sueltos',
    estado: c.id !== 'sueltos' && !c.importe ? 'prueba' : (ESTADO[b.estado] || b.estado),
    canje: canjes[b.codigo.toUpperCase()] || null,
  })));

  return {
    ahora: Date.now(), completo: true,
    talleres: Object.fromEntries(Object.keys(TIPOS_TALLER).map((t) => [t, { n: TIPOS_TALLER[t].nombre.replace(/^Taller de /, '').replace(/^./, (x) => x.toUpperCase()), p: TIPOS_TALLER[t].precio / 100 }])),
    fechas: Object.keys(TALLERES).map((k) => ({ k, taller: tipoDe(TALLERES[k].taller), inicio: Date.parse(TALLERES[k].inicio), plazas: TALLERES[k].plazas, extra: TALLERES[k].extra || 0, extraNombre: TALLERES[k].extraNombre || '', cerrada: !!TALLERES[k].cerrada }))
      .sort((a, b) => a.inicio - b.inicio),
    pedidos, bonos,
  };
}

// Quita todo lo que identifica a una clienta o permite usar un bono.
function sinPrivados(d) {
  const oculto = (c) => (/^KARAMA-/i.test(c) ? 'KARAMA-······' : '');
  return {
    ...d, completo: false,
    fechas: d.fechas.map((f) => ({ ...f, extraNombre: '' })),
    pedidos: d.pedidos.map((p) => ({ ...p, nombre: '', tel: '', codigo: oculto(p.codigo), codigos: [] })),
    bonos: d.bonos.map((b) => ({ ...b, codigo: oculto(b.codigo), nombre: '', tel: '', canje: b.canje && { ...b.canje, nombre: '' } })),
  };
}

async function leerDatos(fresco) {
  if (!fresco && copia && Date.now() - copia.cuando < COPIA_MS) return copia.datos;
  const [filas, compras] = await Promise.all([analizarTodo({ desde: DESDE, panel: true }), leerBonos()]);
  copia = { cuando: Date.now(), datos: montar(filas, compras) };
  return copia.datos;
}

const PAGINA = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Panel de Karama</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Inter:wght@400;500;600;700&display=swap"><link rel="stylesheet" href="/assets/panel/panel.css"></head>
<body>
<header><div class="w"><div class="top"><h1>Panel de Karama</h1><label style="font-size:14px">Compras de <select id="per"><option value="t">Todo</option><option value="m">Este mes</option><option value="a">El mes pasado</option></select></label><button id="act">Actualizar</button><span id="hora" role="status" style="font-size:14px"></span></div><div class="kp" id="kp"></div></div></header>
<div class="eje" id="aviso" role="status"></div>
<nav><div class="w" id="nav"></div></nav>
<main class="w" id="main">
<p class="va" id="carga" role="status">Leyendo los pedidos de Stripe. La primera vez tarda unos segundos.</p>
<section id="s-talleres" hidden><div class="ch" id="tt"></div><div id="tl"></div></section>
<section id="s-pedidos" hidden><div class="ch" id="ph"></div><div class="f">
<label class="q">Buscar<input id="pq" type="search" placeholder="Nombre, teléfono o código"></label><label>Taller<select id="pt"></select></label><label>Fecha del taller<select id="pf"></select></label><label>Estado<select id="pe"></select></label><label>Origen<select id="po"></select></label><button class="lim" id="pl">Quitar filtros</button></div><p class="sum" id="ps" role="status"></p><div class="tb" id="pr"></div><button class="mas" id="pm">Ver más pedidos</button></section>
<section id="s-bonos" hidden><div class="ch" id="bc"></div><div class="f"><label class="q">Buscar<input id="bq" type="search" placeholder="Código, compradora o quien lo canjeó"></label><label>Taller<select id="bt"></select></label></div><p class="sum" id="bs" role="status"></p><div class="tb" id="br"></div><button class="mas" id="bm">Ver más bonos</button></section>
<section id="s-origen" hidden><h2>De dónde vienen las ventas</h2><div class="tb" id="ol"></div><h2>Ventas desde los correos</h2><div class="tb" id="oc"></div><p class="sum" style="margin-top:12px">Pulsa en cualquier origen para ver sus pedidos.</p></section>
</main>
<script src="/assets/panel/panel.js"></script></body></html>`;

module.exports = async (req, res) => {
  const q = req.query || {};
  const modo = acceso(q.clave);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (!modo) return res.status(403).send('Falta la clave o no es correcta');
  if (!q.datos) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(PAGINA);
  }
  try {
    const d = await leerDatos(q.fresco === '1');
    return res.status(200).json(modo === 'completo' ? d : sinPrivados(d));
  } catch (err) {
    console.error('Error en el panel de pedidos:', err);
    return res.status(500).json({ error: 'No se han podido leer los pedidos' });
  }
};

module.exports.montar = montar;
module.exports.sinPrivados = sinPrivados;
