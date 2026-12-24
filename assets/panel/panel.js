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
const S = { tab: 'inicio', per: 't', tt: '', tv: 'prox', be: '', pn: 40, bn: 40 };
const enPer = (t) => S.per === 't' || mes(t) === mes(S.per === 'm' ? ahora : new Date(new Date(ahora).getFullYear(), new Date(ahora).getMonth() - 1, 15).getTime());
const pronto = (b) => b.estado === 'libre' && b.caduca && b.caduca - ahora < 30 * DIA;
const nom = (n) => esc(n || (completo ? 'Sin nombre' : 'Nombre oculto'));
const tel = (t) => !t ? '' : `<a href="tel:${esc(t.replace(/\s/g, ''))}">${esc(t)}</a>`;
const fTaller = (k, f = corta) => F[k] ? `${may(f(F[k].inicio))}, ${hora(F[k].inicio)}&nbsp;h` : '';
const cuando = (p) => p.tipo === 'bono' ? 'Compra de bono' : fTaller(p.fecha) || 'Sin fecha';
// Columnas: «Nombre|clases». n = a la derecha; x = no sale en móvil (está en la ficha); i1, d1, i2, d2 = sitio en móvil.
const pinta = (cab, filas, vacio) => { const c = cab.map((x) => x.split('|')); return filas.length ? `<table><thead><tr>${c.map(([n, k]) => `<th class="${k}">${n}</th>`).join('')}</tr></thead><tbody>${filas.map((f) => `<tr class="${f.c || ''}" ${f.d || ''}>${f.t.map((x, i) => `<td class="${c[i][1]}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p class="va">${vacio}</p>`; };
const pas = (k, v, n) => `<button data-${k}="${v}" aria-pressed="${S[k] === v}">${n}</button>`;
const eti = (p) => `<span class="e ${EST[p.estado][1]}">${EST[p.estado][0]}</span>`;
const cli = (p) => `<button class="nom" data-p="${esc(p.id)}">${nom(p.nombre)}</button>${p.tel ? `<small>${tel(p.tel)}</small>` : ''}`;
const tPed = (l, vacio) => pinta(['Clienta|i1', 'Taller|i2', 'Plazas|n x', 'Importe|n d1', 'Estado|d2', 'Comprado|x', 'Origen|x'], l.map((p) => ({ c: p.estado === 'prueba' ? 'pr' : '', d: `data-p="${esc(p.id)}"`, t: [cli(p), `${esc(T[p.taller].n)}<small>${cuando(p)}</small>`, p.plazas, eur(p.importe) + (p.reembolsado ? `<small>devueltos ${eur(p.reembolsado)}</small>` : ''), eti(p), `${dia(p.creado)}<small>${hora(p.creado)}&nbsp;h</small>`, esc(ori(p.origen))] })), vacio);
const etiB = (b) => b.estado === 'libre' ? `<span class="e ${pronto(b) ? 'av' : ''}">${pronto(b) ? 'Caduca pronto' : 'Sin canjear'}</span>` : `<span class="e ${{ canjeado: 'ok', prueba: 'pr' }[b.estado] || 'no'}">${may(b.estado)}</span>`;
const canje = (b) => { const c = b.canje; return !c ? (b.estado === 'canjeado' ? 'No se ha localizado el pedido' : '') : `${fTaller(c.fecha) ? fTaller(c.fecha) + ', ' : c.estado === 'aplazado' ? 'Aplazado, sin fecha, ' : ''}${esc(T[c.taller].n)}${c.tipo === 'bono' ? ' (compra de otro bono)' : ''}${c.estado === 'prueba' ? ' (prueba)' : ''}`; };
const tBon = (l, vacio) => pinta(['Código|i1', 'Comprado por|i2', 'Taller|x', 'Comprado|x', 'Caduca|d2', 'Estado y canje|d1'], l.map((b) => ({ d: `data-b="${esc(b.k)}"`, t: [`<button class="nom cod" data-b="${esc(b.k)}">${esc(b.codigo)}</button>`, `${b.aMano ? 'Creado a mano' : nom(b.nombre)}${b.tel ? `<small>${tel(b.tel)}</small>` : ''}`, esc(T[b.taller].n), dia(b.comprado), b.caduca ? dia(b.caduca) : 'No caduca', etiB(b) + (canje(b) ? `<small>${canje(b)}${b.canje && b.canje.nombre ? '<br>por ' + esc(b.canje.nombre) : ''}</small>` : '')] })), vacio);

// Ocupación de una fecha: las reservas que valen y lo apuntado a mano.
function plazas(f) {
  const ps = pedidos.filter((p) => p.fecha === f.k && vale(p) && p.tipo === 'reserva' && p.estado !== 'aplazado').sort((a, b) => a.creado - b.creado), oc = ps.reduce((a, p) => a + p.plazas, 0) + f.extra, q = Math.max(0, f.plazas - oc);
  return { ps, oc, bar: `<div class="bar"><i style="width:${Math.min(100, 100 * oc / f.plazas)}%"></i></div>`, eti: f.inicio < ahora ? '<span class="e no">Pasado</span>' : f.cerrada ? '<span class="e pr">Cerrado</span>' : q ? `<span class="e ${q <= 3 ? 'av' : 'ok'}">${q === 1 ? 'Queda 1' : 'Quedan ' + q}</span>` : '<span class="e pr">Completo</span>' };
}
const aplazados = () => pedidos.filter((p) => p.estado === 'aplazado');
const li = (d, a, b, m = '') => `<button class="li" ${d}><span>${a}</span><span>${b}</span>${m}</button>`;
function inicio() {
  const p = pedidos.filter((x) => enPer(x.creado)), sum = (t) => p.filter((x) => x.tipo === t && vale(x)).reduce((a, x) => a + x.plazas, 0), libres = bonos.filter((b) => enPer(b.comprado) && b.estado === 'libre').length;
  $('kp').innerHTML = [['pedidos', 'Ingresos', eur(p.reduce((a, x) => a + neto(x), 0))], ['talleres', 'Plazas reservadas', sum('reserva')], ['bonos', 'Bonos vendidos', sum('bono')], ['bonos:libre', 'Bonos por canjear', libres]].map(([k, t, n]) => `<button data-ir="${k}"><span>${t}</span><b>${n}</b></button>`).join('');
  $('ip').innerHTML = fechas.filter((f) => f.inicio >= ahora).slice(0, 5).map((f) => { const o = plazas(f); return li(`data-f="${f.k}"`, `<b>${may(corta(f.inicio))}, ${hora(f.inicio)} h</b><small>${esc(T[f.taller].n)}, ${o.oc} de ${f.plazas} plazas</small>`, o.eti, o.bar); }).join('') || '<p class="va">No hay talleres próximos.</p>';
  const n = [['talleres:ap', aplazados().length, 'Clientas aplazadas', 'Pagaron y no tienen fecha nueva'], ['bonos:pronto', bonos.filter(pronto).length, 'Bonos que caducan en 30 días', 'Vendidos y sin canjear'], ['pedidos:revisar', pedidos.filter((x) => x.estado === 'revisar').length, 'Pedidos por revisar', 'Sin taller reconocido']].filter((x) => x[1]);
  $('ia').innerHTML = n.map(([k, c, t, s]) => li(`data-ir="${k}"`, `<b>${t}</b><small>${s}</small>`, `<span class="e av">${c}</span>`)).join('') || '<p class="va">No hay nada pendiente.</p>';
  $('iu').innerHTML = tPed(p.filter((x) => x.estado !== 'prueba').sort((a, b) => b.creado - a.creado).slice(0, 6), 'No hay pedidos en estas fechas.');
}
function talleres() {
  const deT = (x) => !S.tt || x.taller === S.tt, fs = fechas.filter(deT), prox = fs.filter((f) => f.inicio >= ahora), ant = fs.filter((f) => f.inicio < ahora).reverse(), ap = aplazados().filter(deT);
  $('tv').innerHTML = [['prox', 'Próximos', prox], ['pas', 'Pasados', ant], ['ap', 'Aplazados', ap]].map(([k, n, l]) => pas('tv', k, `${n} (${l.length})`)).join('');
  $('tt').innerHTML = [['', 'Todos'], ...Object.entries(T).map(([k, t]) => [k, t.n])].map(([k, n]) => pas('tt', k, esc(n))).join('');
  const fila = (f) => {
    const o = plazas(f), filas = o.ps.map((p) => ({ d: `data-p="${esc(p.id)}"`, t: [cli(p), pl(p.plazas, 'plaza'), eti(p), eur(neto(p)), dia(p.creado)] }));
    if (f.extra) filas.push({ t: [f.extra < 0 ? '<b>Plazas liberadas a mano</b><small>Canceladas sin reembolso en Stripe</small>' : `<b>${esc(f.extraNombre || 'Reserva aparte')}</b><small>Apuntada a mano, fuera de la web</small>`, pl(f.extra, 'plaza'), '<span class="e no">A mano</span>', '', ''] });
    return `<details class="d" data-k="${f.k}"><summary><div><b>${may(larga(f.inicio))}</b><small>${esc(T[f.taller].n)}, ${hora(f.inicio)}&nbsp;h</small></div><div>${o.oc} de ${f.plazas} plazas${o.bar}</div><div>${o.eti}</div></summary>${pinta(['Clienta|i1', 'Plazas|n d1', 'Estado|i2', 'Importe|n d2', 'Comprado|x'], filas, 'Todavía no hay reservas para esta fecha.')}</details>`;
  };
  $('tl').innerHTML = S.tv === 'ap' ? `<div class="tb">${tPed(ap, 'No hay nadie aplazado sin fecha nueva.')}</div>` : (S.tv === 'pas' ? ant : prox).map(fila).join('') || '<p class="va">No hay fechas de este taller.</p>';
}
const op = (l) => l.map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('');
function opFechas() { const v = $('pf').value; $('pf').innerHTML = op([['', 'Todas'], ['_bono', 'Compra de bono'], ['_ap', 'Aplazado, sin fecha'], ...fechas.filter((f) => !$('pt').value || f.taller === $('pt').value).map((f) => [f.k, `${corta(f.inicio)}, ${hora(f.inicio)} (${T[f.taller].n})`])]); $('pf').value = v; if ($('pf').selectedIndex < 0) $('pf').value = ''; }
function listaPedidos() {
  const t = $('pt').value, f = $('pf').value, e = $('pe').value, o = $('po').value;
  const l = pedidos.filter((p) => enPer(p.creado) && (!t || p.taller === t) && (!f || (f === '_bono' ? p.tipo === 'bono' : f === '_ap' ? p.estado === 'aplazado' : p.fecha === f)) && (!e || p.estado === e) && (o === '*' || p.origen === o)).sort((a, b) => b.creado - a.creado);
  const ok = l.filter(vale), pr = l.filter((p) => p.estado === 'prueba').length, sum = (tp) => ok.filter((p) => p.tipo === tp).reduce((a, p) => a + p.plazas, 0);
  $('pl').hidden = !t && !f && !e && o === '*';
  $('ps').innerHTML = `<b>${pl(l.length - pr, 'pedido')}</b>, ${pl(sum('reserva'), 'plaza')}, ${pl(sum('bono'), 'bono')} y <b>${eur(l.reduce((a, p) => a + neto(p), 0))}</b>` + (pr ? `. Además hay ${pl(pr, 'prueba')}, que no ${pr === 1 ? 'suma' : 'suman'}.` : '') + (l.some((p) => p.estado === 'revisar') ? ' Los marcados «Revisar» no tienen un taller reconocido: su importe suma, pero no sus plazas.' : '');
  $('pr').innerHTML = tPed(l.slice(0, S.pn), 'No hay pedidos con estos filtros.');
  $('pm').hidden = l.length <= S.pn;
}
const CB = [['', 'Todos', () => true], ['libre', 'Sin canjear', (b) => b.estado === 'libre'], ['pronto', 'Caducan en 30 días', pronto], ...[['canjeado', 'Canjeados'], ['caducado', 'Caducados'], ['anulado', 'Anulados'], ['prueba', 'Pruebas']].map(([k, n]) => [k, n, (b) => b.estado === k])];
function listaBonos() {
  const t = $('bt').value, base = bonos.filter((b) => enPer(b.comprado) && (!t || b.taller === t)), de = (k) => base.filter((b) => k || b.estado !== 'prueba').filter(CB.find((c) => c[0] === k)[2]);
  $('bc').innerHTML = CB.map(([k, n]) => pas('be', k, `${n} (${de(k).length})`)).join('');
  const l = de(S.be).sort((a, b) => S.be === 'pronto' ? a.caduca - b.caduca : b.comprado - a.comprado);
  $('bs').innerHTML = `<b>${pl(l.length, 'bono')}</b>, con un valor de <b>${eur(l.reduce((a, b) => a + T[b.taller].p, 0))}</b>`;
  $('br').innerHTML = tBon(l.slice(0, S.bn), 'No hay bonos con estos filtros.');
  $('bm').hidden = l.length <= S.bn;
}
function origen() {
  const l = pedidos.filter((p) => enPer(p.creado) && vale(p)), g = { newsletter: { n: 0, e: 0 } };
  l.forEach((p) => { const x = g[p.origen] ??= { n: 0, e: 0 }; x.n++; x.e += neto(p); });
  const tot = (ks) => ks.reduce((a, k) => ({ n: a.n + g[k].n, e: a.e + g[k].e }), { n: 0, e: 0 }), ks = Object.keys(g), cor = ks.filter(esCorreo), mx = Math.max(1, ...ks.map((k) => g[k].n));
  const bar = (x) => `<span class="bar"><i style="width:${100 * x.n / mx}%"></i></span>`, tag = (k) => k === null ? ['div', ''] : ['button', `data-or="${esc(k)}"`];
  const f = ([n, x, k]) => { const [e, d] = tag(k); return `<${e} class="li or" ${d}><b>${esc(n)}</b>${bar(x)}<span>${pl(x.n, 'pedido')}</span><b>${eur(x.e)}</b></${e}>`; };
  const todos = [...ks.filter((k) => !esCorreo(k)).map((k) => [ori(k), g[k], k]), ['Correos (todos)', tot(cor), null]].sort((a, b) => b[1].n - a[1].n);
  $('ol').innerHTML = todos.map(f).join('');
  $('oc').innerHTML = cor.sort((a, b) => g[b].n - g[a].n).map((k) => f([ori(k), g[k], k])).join('');
  $('io').innerHTML = todos.slice(0, 4).map(([n, x, k]) => { const [e, d] = tag(k); return `<${e} class="li" ${d}><span>${esc(n)}</span><span>${pl(x.n, 'pedido')}, <b>${eur(x.e)}</b></span>${bar(x)}</${e}>`; }).join('');
}

// Buscador único: todas las palabras tienen que aparecer en el pedido o en el bono.
function buscar() {
  const ws = norm($('q').value.trim()).split(/\s+/), num = $('q').value.replace(/[\s+-]/g, ''), da = (h, t) => ws.every((w) => h.includes(w)) || (/^\d{4,}$/.test(num) && t.replace(/\D/g, '').includes(num));
  const ps = pedidos.filter((p) => da(norm([p.nombre, p.codigo, ...p.codigos, T[p.taller].n, fTaller(p.fecha, larga), EST[p.estado][0], ori(p.origen), p.tipo].join(' ')), p.tel)).sort((a, b) => b.creado - a.creado);
  const bs = bonos.filter((b) => da(norm([b.codigo, b.nombre, b.canje ? b.canje.nombre : '', b.canje ? fTaller(b.canje.fecha, larga) : '', T[b.taller].n, b.estado, 'bono'].join(' ')), b.tel)).sort((a, b) => b.comprado - a.comprado);
  $('qs').innerHTML = `<b>${pl(ps.length, 'pedido')}</b> y <b>${pl(bs.length, 'bono')}</b>` + (ps.length > 50 || bs.length > 50 ? '. Se enseñan los 50 más recientes de cada uno: escribe algo más para afinar.' : '');
  $('qr').innerHTML = (ps.length ? `<div class="tit"><h2>Pedidos</h2></div><div class="tb">${tPed(ps.slice(0, 50))}</div>` : '') + (bs.length ? `<div class="tit"><h2>Bonos</h2></div><div class="tb">${tBon(bs.slice(0, 50))}</div>` : '') || '<p class="va">No aparece nada. Prueba con el nombre, el teléfono, el código, el taller o la fecha.</p>';
}

// Ficha lateral con todos los datos de un pedido o de un bono. «pila» permite volver a la anterior.
let pila = [];
const dl = (l) => `<dl>${l.filter((x) => x[1] !== '' && x[1] != null).map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
const acc = (t) => { if (!t) return ''; const n = t.replace(/\D/g, ''); return `<div class="ac"><a class="btn" href="tel:${esc(t.replace(/\s/g, ''))}">Llamar</a><a class="btn" href="https://wa.me/${n.length === 9 ? '34' + n : n}" target="_blank" rel="noopener noreferrer">WhatsApp</a></div>`; };
const enlB = (c) => { const b = completo && bonos.find((x) => x.codigo.toUpperCase() === c.toUpperCase()); return b ? `<button class="lk" data-b="${esc(b.k)}">${esc(c)}</button>` : esc(c); };
const misma = (a, b) => a.tel && b.tel ? a.tel.replace(/\D/g, '').slice(-9) === b.tel.replace(/\D/g, '').slice(-9) : !!a.nombre && norm(a.nombre) === norm(b.nombre);
const filaP = (p) => li(`data-p="${esc(p.id)}"`, `<b>${esc(T[p.taller].n)}</b><small>${cuando(p)}, comprado el ${dia(p.creado)}</small>`, eti(p));
function fichaP(p) {
  const otros = pedidos.filter((x) => x !== p && misma(x, p)).sort((a, b) => b.creado - a.creado);
  return `<h2 id="fh">${nom(p.nombre)}</h2>${eti(p)}${acc(p.tel)}` + dl([['Teléfono', tel(p.tel)], ['Qué compró', p.tipo === 'bono' ? pl(p.plazas, 'bono') + ' regalo' : pl(p.plazas, 'plaza')], ['Taller', esc(T[p.taller].n)], ['Fecha', p.tipo === 'bono' ? '' : fTaller(p.fecha, larga) || 'Sin fecha'], ['Pagado', eur(p.importe)], ['Devuelto', p.reembolsado ? eur(p.reembolsado) : ''], ['Código usado', p.codigo ? enlB(p.codigo) : ''], ['Códigos del bono', p.codigos.map(enlB).join('<br>')], ['Comprado', `${dia(p.creado)}, ${hora(p.creado)}&nbsp;h`], ['Origen', esc(ori(p.origen))], ['Referencia', esc(p.id)]])
    + (otros.length ? `<h3>Otros pedidos de esta clienta</h3><div class="ls">${otros.map(filaP).join('')}</div>` : '');
}
function fichaB(b) {
  const ped = completo && b.canje && pedidos.find((p) => p.codigo.toUpperCase() === b.codigo.toUpperCase() && p.estado !== 'reembolsado'), com = completo && pedidos.find((p) => p.codigos.includes(b.codigo));
  return `<h2 id="fh">${esc(b.codigo)}</h2>${etiB(b)}${acc(b.tel)}` + dl([['Comprado por', b.aMano ? 'Creado a mano' : nom(b.nombre)], ['Teléfono', tel(b.tel)], ['Taller', esc(T[b.taller].n)], ['Valor', eur(T[b.taller].p)], ['Comprado', dia(b.comprado)], ['Caduca', b.caduca ? dia(b.caduca) : 'No caduca'], ['Canjeado en', canje(b)], ['Canjeado por', b.canje ? esc(b.canje.nombre) : '']])
    + (ped ? `<h3>Pedido en el que se canjeó</h3><div class="ls">${filaP(ped)}</div>` : '') + (com ? `<h3>Compra del bono</h3><div class="ls">${filaP(com)}</div>` : '');
}
function ficha(k, v, sigue) {
  const x = k === 'p' ? pedidos.find((p) => p.id === v) : bonos.find((b) => b.k === v); if (!x) return;
  if (!$('fi').open) pila = []; if (!sigue) pila.push([k, v]);
  $('fi').innerHTML = `<div class="fc">${pila.length > 1 ? '<button class="btn" data-atras>Volver</button>' : ''}<button class="btn" data-cierra>Cerrar</button></div>${k === 'p' ? fichaP(x) : fichaB(x)}`;
  if (!$('fi').open) $('fi').showModal(); $('fi').scrollTop = 0;
}

let listo = false;
const TABS = {
  inicio: ['Inicio', 'Karama de un <em>vistazo</em>', '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'],
  talleres: ['Talleres', 'Los <em>talleres</em>', '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/>'],
  pedidos: ['Pedidos', 'Todos los <em>pedidos</em>', '<path d="M5 8h14l-1 12H6z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>'],
  bonos: ['Bonos', 'Bonos <em>regalo</em>', '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M4 13h16M12 9v11M12 9c-5 0-5-5-2.5-5S12 9 12 9s0-5 2.5-5S17 9 12 9"/>'],
  origen: ['Origen', 'De dónde <em>vienen</em> las ventas', '<path d="M5 20V11M12 20V4M19 20v-6"/>'],
};
function ver(t) {
  if (t !== undefined) S.tab = TABS[t] ? t : 'inicio';
  const q = $('q').value.trim(), v = q && listo ? 'buscar' : S.tab;
  $('nav').innerHTML = Object.entries(TABS).map(([k, [n, , i]]) => `<a href="#${k}"${k === v ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${i}</svg>${n}</a>`).join('');
  $('h1').innerHTML = v === 'buscar' ? `Buscar <em>${esc(q)}</em>` : TABS[v][1];
  for (const k of [...Object.keys(TABS), 'buscar']) $('s-' + k).hidden = !listo || k !== v;
  $('per').hidden = v === 'talleres' || v === 'buscar'; document.querySelectorAll('#per button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.per === S.per));
  if (v === 'buscar') buscar();
}
function todo() { inicio(); talleres(); listaPedidos(); listaBonos(); origen(); }
function ir(t) { $('q').value = ''; if (location.hash === '#' + t) ver(t); else location.hash = t; scrollTo(0, 0); }
function limpia() { ['pt', 'pf', 'pe'].forEach((i) => $(i).value = ''); $('po').value = '*'; S.pn = 40; opFechas(); }
$('po').innerHTML = op([['*', 'Todos']]);
// Rellena los desplegables sin perder lo que estuviera elegido.
function opciones() {
  const pon = (i, l) => { const v = $(i).value; $(i).innerHTML = op(l); $(i).value = v; if ($(i).selectedIndex < 0) $(i).selectedIndex = 0; }, tt = [['', 'Todos'], ...Object.entries(T).map(([k, t]) => [k, t.n])];
  pon('pt', tt); pon('bt', tt); pon('pe', [['', 'Todos'], ...Object.entries(EST).map(([k, v]) => [k, v[0]])]);
  pon('po', [['*', 'Todos'], ...[...new Set(['newsletter', ...pedidos.map((p) => p.origen)])].map((o) => [o, ori(o)])]); opFechas();
}
$('pt').onchange = () => { opFechas(); S.pn = 40; listaPedidos(); };
for (const i of ['pf', 'pe', 'po']) $(i).onchange = () => { S.pn = 40; listaPedidos(); };
$('bt').onchange = () => { S.bn = 40; listaBonos(); }; $('q').oninput = () => { ver(); scrollTo(0, 0); };
$('pl').onclick = () => { limpia(); listaPedidos(); $('pt').focus(); }; $('pm').onclick = () => { S.pn += 40; listaPedidos(); }; $('bm').onclick = () => { S.bn += 40; listaBonos(); };
document.addEventListener('click', (e) => {
  if (e.target === $('fi')) return $('fi').close();
  const n = e.target.closest('nav a, .logo, .tit a'); if (n) { e.preventDefault(); return ir(n.hash.slice(1)); }
  if (e.target.closest('a')) return;
  const b = e.target.closest('[data-per],[data-tv],[data-tt],[data-be],[data-or],[data-ir],[data-f],[data-p],[data-b],[data-atras],[data-cierra]'); if (!b) return; const d = b.dataset;
  const marca = (k, fn) => { S[k] = d[k]; fn(); document.querySelector(`[data-${k}="${d[k]}"]`).focus(); };
  if ('cierra' in d) $('fi').close();
  else if ('atras' in d) { pila.pop(); ficha(...pila[pila.length - 1], true); }
  else if ('p' in d) ficha('p', d.p);
  else if ('b' in d) ficha('b', d.b);
  else if ('per' in d) { S.per = d.per; todo(); ver(); }
  else if ('tv' in d) marca('tv', talleres);
  else if ('tt' in d) marca('tt', talleres);
  else if ('be' in d) { S.bn = 40; marca('be', listaBonos); }
  else if ('f' in d) { S.tv = 'prox'; S.tt = ''; talleres(); ir('talleres'); const x = document.querySelector(`#tl [data-k="${d.f}"]`); x.open = true; ver('talleres'); x.scrollIntoView({ block: 'center' }); }
  else if ('or' in d) { limpia(); $('po').value = d.or; listaPedidos(); ir('pedidos'); }
  else {
    const [t, x] = d.ir.split(':');
    // Los avisos cuentan todas las fechas, así que quitan el filtro de mes; las cifras lo respetan.
    if (x === 'pronto' || x === 'revisar') { S.per = 't'; todo(); }
    if (t === 'talleres') { S.tv = x || 'prox'; S.tt = ''; talleres(); }
    if (t === 'bonos') { S.be = x || ''; $('bt').value = ''; S.bn = 40; listaBonos(); }
    if (t === 'pedidos') { limpia(); $('pe').value = x || ''; listaPedidos(); }
    ir(t);
  }
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('q').focus(); }
  else if (e.key === 'Escape' && e.target === $('q')) { $('q').value = ''; ver(); }
});
addEventListener('hashchange', () => { $('q').value = ''; ver(location.hash.slice(1)); });
function pon(d) {
  ({ ahora, talleres: T, fechas, pedidos, bonos, completo } = d); F = Object.fromEntries(fechas.map((f) => [f.k, f]));
  bonos.forEach((b, i) => { b.k = completo ? b.codigo : String(i); }); // sin la clave privada todos los códigos se ven iguales
  const ab = [...document.querySelectorAll('#tl details[open]')].map((x) => x.dataset.k);
  listo = true; $('carga').hidden = true; opciones(); todo(); ver();
  ab.forEach((k) => { const x = document.querySelector(`#tl details[data-k="${k}"]`); if (x) x.open = true; });
  $('hora').textContent = `Datos del ${dia(ahora)}, ${hora(ahora)} h`;
  $('aviso').textContent = completo ? '' : 'Los nombres, teléfonos y códigos de bono están ocultos hasta que se entre con la clave privada.';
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
