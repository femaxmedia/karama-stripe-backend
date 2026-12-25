// Panel de pedidos de Karama. Los datos llegan de /api/revision?datos=1 (ver api/revision.js).
{
let ahora = Date.now(), T = {}, F = {}, fechas = [], pedidos = [], bonos = [], completo = true;
const $ = (i) => document.getElementById(i), DIA = 864e5;
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (o) => { const f = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...o }); return (t) => f.format(t).replace(',', ''); };
const dia = fmt({ day: 'numeric', month: 'short', year: 'numeric' }), larga = fmt({ weekday: 'long', day: 'numeric', month: 'long' }), corta = fmt({ weekday: 'short', day: 'numeric', month: 'short' }), hora = fmt({ hour: '2-digit', minute: '2-digit' }), mes = fmt({ year: 'numeric', month: '2-digit' });
const eur = (n) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2, useGrouping: 'always' }).format(n) + ' €', pl = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;
const may = (t) => t[0].toUpperCase() + t.slice(1), norm = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const EST = { pagado: ['Pagado', 'ok'], bono: ['Con bono', ''], reembolsado: ['Reembolsado', 'no'], aplazado: ['Aplazado', 'av'], prueba: ['Prueba', 'pr'], revisar: ['Revisar', 'av'] };
const ORI = { web: 'Web', ig: 'Instagram', fb: 'Facebook', 'chatgpt.com': 'ChatGPT', 'email-newsletter1': 'Newsletter de octubre, correo 1', 'email-newsletter2': 'Newsletter de octubre, correo 2', 'email-correo1': 'Correo de recuperación', newsletter: 'Newsletter de Navidad', '': 'Sin dato (antes de medirlo)' };
const ori = (o) => ORI[o] ?? o, esCorreo = (o) => o.startsWith('email-') || o === 'newsletter';
const vale = (p) => !['prueba', 'reembolsado', 'revisar'].includes(p.estado), neto = (p) => p.estado === 'prueba' ? 0 : p.importe - p.reembolsado;
const S = { tab: 'talleres', per: 't', hoy: false, tt: '', be: '', pn: 40, bn: 40 };
const enPer = (t) => S.per === 't' || mes(t) === mes(S.per === 'm' ? ahora : new Date(new Date(ahora).getFullYear(), new Date(ahora).getMonth() - 1, 15).getTime());
const estB = (b) => b.estado, pronto = (b) => estB(b) === 'libre' && b.caduca && b.caduca - ahora < 30 * DIA;
const quien = (n) => `<b>${esc(n || (completo ? 'Sin nombre' : 'Nombre oculto'))}</b>`;
const tel = (t) => !t ? '' : `<a href="tel:${esc(t.replace(/\s/g, ''))}">${esc(t)}</a>`;
const pinta = (cab, filas, vacio) => filas.length ? `<table><thead><tr>${cab.map((c) => `<th${/^(Plazas|Importe)$/.test(c) ? ' class="n"' : ''}>${c}</th>`).join('')}</tr></thead><tbody>${filas.map((f) => `<tr class="${f.c || ''}">${f.t.map((x, i) => `<td data-l="${cab[i]}"${/^(Plazas|Importe)$/.test(cab[i]) ? ' class="n"' : ''}>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p class="va">${vacio}</p>`;
const etq = (p) => `<span class="e ${EST[p.estado][1]}">${EST[p.estado][0]}</span>` + (!p.codigo ? '' : completo && /^KARAMA-/i.test(p.codigo) ? `<small><button class="lk" data-bono="${esc(p.codigo)}">${esc(p.codigo)}</button></small>` : `<small>${esc(p.codigo)}</small>`);

function kpis() {
  const p = pedidos.filter((x) => enPer(x.creado)), b = bonos.filter((x) => enPer(x.comprado) && !['anulado', 'prueba'].includes(estB(x)));
  $('kp').innerHTML = [[eur(p.reduce((a, x) => a + neto(x), 0)), 'ingresos'], [p.filter((x) => x.tipo === 'reserva' && vale(x)).reduce((a, x) => a + x.plazas, 0), 'plazas reservadas'], [p.filter((x) => x.tipo === 'bono' && vale(x)).reduce((a, x) => a + x.plazas, 0), 'bonos vendidos'], [b.filter((x) => estB(x) === 'libre').length, 'bonos por canjear']].map(([n, t]) => `<div><b>${n}</b><span>${t}</span></div>`).join('');
}
function talleres() {
  $('tt').innerHTML = [['', 'Todos'], ...Object.entries(T).map(([k, t]) => [k, t.n])].map(([k, n]) => `<button data-tt="${k}" aria-pressed="${S.tt === k}">${esc(n)}</button>`).join('');
  const fila = (f, i) => {
    const ps = pedidos.filter((p) => p.fecha === f.k && vale(p) && p.tipo === 'reserva' && p.estado !== 'aplazado').sort((a, b) => a.creado - b.creado), oc = ps.reduce((a, p) => a + p.plazas, 0) + f.extra, q = Math.max(0, f.plazas - oc), pas = f.inicio < ahora;
    const filas = ps.map((p) => ({ t: [`${quien(p.nombre)}<small>${tel(p.tel)}</small>`, p.plazas, etq(p), eur(neto(p)), dia(p.creado)] }));
    if (f.extra < 0) filas.push({ t: ['<b>Plazas liberadas a mano</b><small>Canceladas sin reembolso en Stripe</small>', f.extra, '<span class="e no">A mano</span>', '', ''] });
    if (f.extra > 0) filas.push({ t: [`<b>${esc(f.extraNombre || 'Reserva aparte')}</b><small>Apuntada a mano, fuera de la web</small>`, f.extra, '<span class="e no">A mano</span>', '', ''] });
    return `<details class="d" style="order:${i}" data-k="${f.k}"><summary><div><b>${may(larga(f.inicio))}</b><small>${esc(T[f.taller].n)}, ${hora(f.inicio)} h</small></div><div><div class="oc"><span>${oc} de ${f.plazas} plazas</span></div><div class="bar"><i style="width:${Math.min(100, 100 * oc / f.plazas)}%"></i></div></div><div>${pas ? '<span class="e no">Pasado</span>' : f.cerrada ? '<span class="e pr">Cerrado</span>' : q ? `<span class="e ${q <= 3 ? 'av' : 'ok'}">${q === 1 ? 'Queda 1' : 'Quedan ' + q}</span>` : '<span class="e pr">Completo</span>'}</div></summary>${pinta(['Clienta', 'Plazas', 'Estado', 'Importe', 'Comprado'], filas, 'Todavía no hay reservas para esta fecha.')}</details>`;
  };
  // Dos columnas sueltas: al abrir un taller solo baja la suya. En pantallas estrechas se juntan y «order» mantiene las fechas en orden.
  const cols = (l) => { const h = l.map(fila); return `<div class="dc">${[0, 1].map((c) => `<div>${h.filter((x, i) => i % 2 === c).join('')}</div>`).join('')}</div>`; };
  const fs = fechas.filter((f) => !S.tt || f.taller === S.tt), prox = fs.filter((f) => f.inicio >= ahora), pas = fs.filter((f) => f.inicio < ahora).reverse(), ap = pedidos.filter((p) => p.estado === 'aplazado' && (!S.tt || p.taller === S.tt));
  $('tl').innerHTML = (prox.length ? cols(prox) : '<p class="va">No hay fechas próximas de este taller.</p>')
    + (ap.length ? `<h2 style="margin:28px 0 12px">Aplazados, sin fecha nueva</h2><div class="tb">${pinta(['Clienta', 'Taller', 'Plazas', 'Importe', 'Comprado'], ap.map((p) => ({ t: [`${quien(p.nombre)}<small>${tel(p.tel)}</small>`, esc(T[p.taller].n), p.plazas, eur(neto(p)), dia(p.creado)] })), '')}</div>` : '')
    + (pas.length ? `<details class="pas"><summary>Ver ${pl(pas.length, 'taller pasado', 'talleres pasados')}</summary>${cols(pas)}</details>` : '');
}
const op = (l) => l.map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('');
function opFechas() { const v = $('pf').value; $('pf').innerHTML = op([['', 'Todas'], ['_bono', 'Compra de bono'], ['_ap', 'Aplazado, sin fecha'], ...fechas.filter((f) => !$('pt').value || f.taller === $('pt').value).map((f) => [f.k, `${corta(f.inicio)}, ${hora(f.inicio)} (${T[f.taller].n})`])]); $('pf').value = v; if ($('pf').selectedIndex < 0) $('pf').value = ''; }
function listaPedidos() {
  const q = norm($('pq').value.trim()), t = $('pt').value, f = $('pf').value, e = $('pe').value, o = $('po').value, qn = q.replace(/\s/g, '');
  // «Hoy» manda sobre el periodo de arriba: con «El mes pasado» elegido también tiene que enseñar los de hoy.
  const deHoy = (p) => dia(p.creado) === dia(ahora);
  $('ph').innerHTML = [['', 'Todos los días'], ['1', `Hoy (${pedidos.filter((p) => deHoy(p) && p.estado !== 'prueba').length})`]].map(([k, n]) => `<button data-ph="${k}" aria-pressed="${S.hoy === !!k}">${n}</button>`).join('');
  const l = pedidos.filter((p) => (S.hoy ? deHoy(p) : enPer(p.creado)) && (!t || p.taller === t) && (!f || (f === '_bono' ? p.tipo === 'bono' : f === '_ap' ? p.estado === 'aplazado' : p.fecha === f)) && (!e || p.estado === e) && (o === '*' || p.origen === o)
    && (!q || norm(p.nombre).includes(q) || p.tel.replace(/\s/g, '').includes(qn) || [p.codigo, ...(p.codigos || [])].some((c) => c.toLowerCase().includes(q)))).sort((a, b) => b.creado - a.creado);
  const ok = l.filter(vale), pr = l.filter((p) => p.estado === 'prueba').length, sum = (tp) => ok.filter((p) => p.tipo === tp).reduce((a, p) => a + p.plazas, 0);
  $('ps').innerHTML = `<b>${pl(l.length - pr, 'pedido')}</b>, ${pl(sum('reserva'), 'plaza')}, ${pl(sum('bono'), 'bono')} y <b>${eur(l.reduce((a, p) => a + neto(p), 0))}</b>` + (pr ? `. Además hay ${pl(pr, 'prueba')}, que no ${pr === 1 ? 'suma' : 'suman'}.` : '') + (l.some((p) => p.estado === 'revisar') ? ' Los marcados «Revisar» no tienen un taller reconocido: su importe suma, pero no sus plazas.' : '');
  $('pr').innerHTML = pinta(['Clienta', 'Comprado', 'Taller', 'Plazas', 'Importe', 'Estado', 'Origen'], l.slice(0, S.pn).map((p) => ({ c: p.estado === 'prueba' ? 'pr' : '', t: [`${quien(p.nombre)}<small>${tel(p.tel)}</small>`, `${dia(p.creado)}<small>${hora(p.creado)} h</small>`, esc(T[p.taller].n) + `<small>${p.tipo === 'bono' ? 'Compra de bono' : F[p.fecha] ? may(corta(F[p.fecha].inicio)) + ', ' + hora(F[p.fecha].inicio) + ' h' : 'Sin fecha'}</small>`, p.plazas, eur(p.importe) + (p.reembolsado ? `<small>devueltos ${eur(p.reembolsado)}</small>` : ''), etq(p) + (p.codigos || []).map((c) => `<small><button class="lk" data-bono="${esc(c)}">${esc(c)}</button></small>`).join(''), esc(ori(p.origen))] })), S.hoy ? 'Hoy no hay pedidos con estos filtros.' : 'No hay pedidos con estos filtros.');
  $('pm').hidden = l.length <= S.pn;
}
const CB = [['', 'Todos', () => true], ['libre', 'Sin canjear', (b) => estB(b) === 'libre'], ['pronto', 'Caducan en 30 días', pronto], ['canjeado', 'Canjeados', (b) => estB(b) === 'canjeado'], ['caducado', 'Caducados', (b) => estB(b) === 'caducado'], ['anulado', 'Anulados', (b) => estB(b) === 'anulado'], ['prueba', 'Pruebas', (b) => estB(b) === 'prueba']];
function listaBonos() {
  const q = norm($('bq').value.trim()), t = $('bt').value, base = bonos.filter((b) => enPer(b.comprado) && (!t || b.taller === t) && (!q || norm([b.codigo, b.nombre, b.canje ? b.canje.nombre : ''].join(' ')).includes(q)));
  $('bc').innerHTML = CB.map(([k, n, fn]) => `<button data-be="${k}" aria-pressed="${S.be === k}">${n} (${base.filter((b) => k || estB(b) !== 'prueba').filter(fn).length})</button>`).join('');
  const l = base.filter((b) => S.be || estB(b) !== 'prueba' || q).filter(CB.find((c) => c[0] === S.be)[2]).sort((a, b) => S.be === 'pronto' ? a.caduca - b.caduca : b.comprado - a.comprado);
  $('bs').innerHTML = `<b>${pl(l.length, 'bono')}</b>, con un valor de <b>${eur(l.reduce((a, b) => a + T[b.taller].p, 0))}</b>`;
  const canje = (b) => { const c = b.canje; return !c ? '<small>No se ha localizado el pedido</small>' : `<small>${F[c.fecha] ? may(corta(F[c.fecha].inicio)) + ', ' : c.estado === 'aplazado' ? 'Aplazado, sin fecha, ' : ''}${esc(T[c.taller].n)}${c.tipo === 'bono' ? ' (compra de otro bono)' : ''}${c.estado === 'prueba' ? ' (prueba)' : ''}${c.nombre ? '<br>por ' + esc(c.nombre) : ''}</small>`; };
  const est = (b) => { const e = estB(b); return e === 'canjeado' ? `<span class="e ok">Canjeado</span>${canje(b)}` : e === 'libre' ? `<span class="e ${pronto(b) ? 'av' : ''}">${pronto(b) ? 'Caduca pronto' : 'Sin canjear'}</span>` : e === 'prueba' ? `<span class="e pr">Prueba</span>${b.canje ? canje(b) : ''}` : `<span class="e no">${may(e)}</span>`; };
  $('br').innerHTML = pinta(['Código', 'Comprado por', 'Taller', 'Comprado', 'Caduca', 'Estado y canje'], l.slice(0, S.bn).map((b) => ({ t: [`<b>${esc(b.codigo)}</b>`, `${b.aMano ? 'Creado a mano' : quien(b.nombre)}<small>${tel(b.tel)}</small>`, esc(T[b.taller].n), dia(b.comprado), b.caduca ? dia(b.caduca) : 'No caduca', est(b)] })), 'No hay bonos con estos filtros.');
  $('bm').hidden = l.length <= S.bn;
}
function origen() {
  const l = pedidos.filter((p) => enPer(p.creado) && vale(p)), g = { newsletter: { n: 0, e: 0 } };
  l.forEach((p) => { const x = g[p.origen] ??= { n: 0, e: 0 }; x.n++; x.e += neto(p); });
  const tot = (ks) => ks.reduce((a, k) => ({ n: a.n + g[k].n, e: a.e + g[k].e }), { n: 0, e: 0 }), ks = Object.keys(g), cor = ks.filter(esCorreo), mx = Math.max(1, ...ks.map((k) => g[k].n));
  const f = (n, x, k) => `<div class="or"><div>${k === null ? `<b>${n}</b>` : `<button class="lk" data-or="${esc(k)}">${esc(n)}</button>`}</div><div class="bar"><i style="width:${100 * x.n / mx}%"></i></div><div class="n">${pl(x.n, 'pedido')}</div><div class="n"><b>${eur(x.e)}</b></div></div>`;
  $('ol').innerHTML = [...ks.filter((k) => !esCorreo(k)).map((k) => [ori(k), g[k], k]), ['Correos (todos)', tot(cor), null]].sort((a, b) => b[1].n - a[1].n).map((x) => f(...x)).join('');
  $('oc').innerHTML = cor.sort((a, b) => g[b].n - g[a].n).map((k) => f(ori(k), g[k], k)).join('');
}
let listo = false;
const TABS = { talleres: 'Talleres', pedidos: 'Pedidos', bonos: 'Bonos', origen: 'Origen' };
function ver(t) { S.tab = TABS[t] ? t : 'talleres'; $('nav').innerHTML = Object.entries(TABS).map(([k, n]) => `<a href="#${k}"${k === S.tab ? ' aria-current="page"' : ''}>${n}</a>`).join(''); for (const k in TABS) $('s-' + k).hidden = !listo || k !== S.tab; }
function todo() { kpis(); talleres(); listaPedidos(); listaBonos(); origen(); }
function ir(t) { if (location.hash === '#' + t) ver(t); else location.hash = t; scrollTo(0, 0); }
function limpia() { ['pq', 'pt', 'pf', 'pe'].forEach((i) => $(i).value = ''); $('po').value = '*'; S.hoy = false; S.pn = 40; opFechas(); }
$('po').innerHTML = op([['*', 'Todos']]);
// Rellena los desplegables sin perder lo que estuviera elegido.
function opciones() {
  const pon = (i, l) => { const v = $(i).value; $(i).innerHTML = op(l); $(i).value = v; if ($(i).selectedIndex < 0) $(i).selectedIndex = 0; }, tt = [['', 'Todos'], ...Object.entries(T).map(([k, t]) => [k, t.n])];
  pon('pt', tt); pon('bt', tt); pon('pe', [['', 'Todos'], ...Object.entries(EST).map(([k, v]) => [k, v[0]])]);
  pon('po', [['*', 'Todos'], ...[...new Set(['newsletter', ...pedidos.map((p) => p.origen)])].map((o) => [o, ori(o)])]); opFechas();
}
$('per').onchange = (e) => { S.per = e.target.value; todo(); };
$('pt').onchange = () => { opFechas(); S.pn = 40; listaPedidos(); };
for (const i of ['pf', 'pe', 'po']) $(i).onchange = () => { S.pn = 40; listaPedidos(); };
$('pq').oninput = () => { S.pn = 40; listaPedidos(); }; $('bq').oninput = $('bt').onchange = () => { S.bn = 40; listaBonos(); };
$('pl').onclick = () => { limpia(); listaPedidos(); }; $('pm').onclick = () => { S.pn += 40; listaPedidos(); }; $('bm').onclick = () => { S.bn += 40; listaBonos(); };
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ph],[data-tt],[data-be],[data-bono],[data-or]'); if (!b) return; const d = b.dataset;
  if ('ph' in d) { S.hoy = !!d.ph; S.pn = 40; listaPedidos(); document.querySelector(`[data-ph="${d.ph}"]`).focus(); }
  else if ('tt' in d) { S.tt = d.tt; talleres(); document.querySelector(`[data-tt="${d.tt}"]`).focus(); }
  else if ('be' in d) { S.be = d.be; S.bn = 40; listaBonos(); document.querySelector(`[data-be="${d.be}"]`).focus(); }
  else if ('bono' in d) { S.be = ''; S.per = $('per').value = 't'; $('bt').value = ''; $('bq').value = d.bono; todo(); ir('bonos'); }
  else { limpia(); $('po').value = d.or; listaPedidos(); ir('pedidos'); }
});
addEventListener('hashchange', () => ver(location.hash.slice(1)));
function pon(d) {
  ({ ahora, talleres: T, fechas, pedidos, bonos, completo } = d); F = Object.fromEntries(fechas.map((f) => [f.k, f]));
  const ab = [...document.querySelectorAll('#tl details[open]')].map((x) => x.dataset.k);
  listo = true; $('carga').hidden = true; opciones(); todo(); ver(S.tab);
  ab.forEach((k) => { const x = document.querySelector(`#tl details[data-k="${k}"]`); if (x) x.open = true; });
  $('hora').textContent = `Datos del ${dia(ahora)}, ${hora(ahora)} h`;
  $('aviso').innerHTML = completo ? '' : '<div class="w">Los nombres, teléfonos y códigos de bono están ocultos hasta que se entre con la clave privada.</div>';
}
// Enseña al momento lo último que se vio en este navegador y pide lo nuevo por detrás.
const CAJA = 'karama-panel', clave = new URLSearchParams(location.search).get('clave') || '';
async function carga(fresco) {
  $('act').disabled = true; $('act').textContent = 'Actualizando…';
  try {
    const r = await fetch(`/api/revision?datos=1&clave=${encodeURIComponent(clave)}${fresco ? '&fresco=1' : ''}`, { cache: 'no-store' });
    if (r.status === 403) { try { localStorage.removeItem(CAJA); } catch (e) {} location.reload(); return; }
    if (!r.ok) throw new Error(r.status);
    const d = await r.json(); pon(d);
    try { localStorage.setItem(CAJA, JSON.stringify(d)); } catch (e) {}
  } catch (e) {
    if (listo) $('hora').textContent = `No se ha podido actualizar. Datos del ${dia(ahora)}, ${hora(ahora)} h`; else $('carga').textContent = 'No se han podido leer los pedidos. Pulsa «Actualizar» para probar otra vez.';
  }
  $('act').disabled = false; $('act').textContent = 'Actualizar';
}
$('act').onclick = () => carga(true);
ver(location.hash.slice(1));
try { const g = JSON.parse(localStorage.getItem(CAJA)); if (g) pon(g); } catch (e) {}
carga();
}
