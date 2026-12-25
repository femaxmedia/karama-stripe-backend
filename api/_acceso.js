// api/_acceso.js
// Quién puede abrir las páginas internas de correos (/api/recordatorio y /api/resenas).
//   'clave' → una persona con la clave del panel (PANEL_PEDIDOS_CLAVE o PANEL_CLAVE, solo en Vercel).
//             Puede ver destinatarios, pedir una fecha y mandar pruebas.
//   'cron'  → la ejecución automática de Vercel. Solo hace el envío que toca: se ignoran los
//             parámetros de la dirección y la respuesta no lleva datos de clientas.
//   null    → sin acceso.
function accesoCorreos(req) {
  const { CRON_SECRET, PANEL_PEDIDOS_CLAVE, PANEL_CLAVE } = process.env;
  const clave = (req.query || {}).clave;
  if (clave && typeof clave === 'string' && (clave === PANEL_PEDIDOS_CLAVE || clave === PANEL_CLAVE)) return 'clave';
  if (CRON_SECRET) return req.headers.authorization === `Bearer ${CRON_SECRET}` ? 'cron' : null;
  return /vercel-cron/i.test(req.headers['user-agent'] || '') ? 'cron' : null;
}

module.exports = { accesoCorreos };
