// api/plazas.js
// URL pública que leen las landings para saber cuántas plazas quedan:
// https://karama-stripe-backend.vercel.app/api/plazas
// Solo devuelve si cada fecha está agotada, cuántas quedan y su horario
// (no muestra datos de clientes ni importes).

const { getDisponibilidad, TALLERES, TIPOS_TALLER, tipoDe } = require('./_plazas');

// "Sábado 26 de septiembre, 17:00 a 20:00 · …" → "17:00–20:00" (si no, la hora de inicio).
function horarioDe(k) {
  const t = TALLERES[k] || {};
  const m = String(t.descripcion || '').match(/(\d{1,2}:\d{2})\s*a\s*(\d{1,2}:\d{2})/);
  if (m) return `${m[1]}–${m[2]}`;
  const i = String(t.inicio || '').match(/T(\d{2}:\d{2})/);
  return i ? i[1] : '';
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' });

  try {
    const disp = await getDisponibilidad();
    const fechas = {};
    for (const k of Object.keys(disp)) {
      const t = TALLERES[k] || {};
      const tipo = tipoDe(t.taller);
      fechas[k] = {
        quedan: disp[k].quedan, agotado: disp[k].agotado, ultimas: disp[k].ultimas, horario: horarioDe(k),
        // Para la página de pago única (/reservar) y el formulario de la landing de anuncios:
        taller: tipo, precio: (t.precio || TIPOS_TALLER[tipo].precio) / 100, inicio: t.inicio,
        dia: String(t.descripcion || '').split(',')[0].trim(), // "Sábado 30 de enero"
        pasada: disp[k].motivo === 'pasada', cerrada: !!t.cerrada,
      };
    }
    // Vercel guarda la respuesta 15 segundos. Pasado ese tiempo (hasta 1 día) la sigue dando al momento y
    // consulta Stripe por detrás: así nadie espera los ~10 s de la consulta. El pago comprueba siempre las plazas reales.
    res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=86400');
    return res.status(200).json({ fechas, actualizado: new Date().toISOString() });
  } catch (err) {
    console.error('Error calculando plazas:', err);
    return res.status(500).json({ error: 'No se pudieron calcular las plazas' });
  }
};
