import * as C from './calc.js';
import { crearDB, leerConfig, guardarConfig, borrarConfig, TABLAS, importarRespaldo } from './db.js';

// ======================================================================
// Estado
// ======================================================================
const S = {
  db: null, email: '',
  data: { negocios: [], insumos: [], productos: [], ventas: [], gastos: [] },
  negocio: '',           // '' = todos
  vista: 'resumen',
  periodo: 'mes',
  filtroVentas: { mes: '', estado: '' },
  filtroGastos: { mes: '', categoria: '' },
  sim: { cantidades: {}, factores: [0.6, 1, 1.4], gastosOp: null, inversion: null },
  metodoProy: null,      // null = automático, 'promedio' = forzar promedio
  charts: {},
};
const PREFS_KEY = 'rbf_prefs';
const prefs = Object.assign({ precioGalon: 5.0, kmPorGalon: 50 }, leerLS(PREFS_KEY, {}));

const CATEGORIAS_PROD = ['Manual', 'Caja / estuche', 'Label / sticker', 'Cover / inserto', 'Producto', 'Otro'];
const CATEGORIAS_GASTO = ['Equipo / inversión', 'Insumos generales', 'Envío / gasolina', 'Otro'];
const ESTADOS = ['Cotizado', 'Pagado', 'Entregado', 'Cancelado'];
const METODOS = ['Efectivo', 'Transferencia', 'Tarjeta', 'Billetera digital', 'Otro'];

// ======================================================================
// Utilidades
// ======================================================================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
function leerLS(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function guardarPrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => {
  n = Number(n) || 0;
  return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const pct = (n) => (Number.isFinite(n) ? n.toFixed(1) + '%' : '—');
const signo = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mesActual = () => hoy().slice(0, 7);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const nombreMes = (ym) => { const [y, m] = ym.split('-'); return `${MESES[+m - 1]} ${y.slice(2)}`; };
const fechaCorta = (f) => { const [y, m, d] = String(f).split('-'); return `${d}/${m}/${y.slice(2)}`; };
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };

function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'ver' + (error ? ' error' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = ''), error ? 5000 : 2200);
}

const negById = () => C.indexar(S.data.negocios);
const insById = () => C.indexar(S.data.insumos);
const nombreNeg = (id) => negById().get(id)?.nombre || '—';
const colorNeg = (id) => negById().get(id)?.color || '#888';
const filtrarNeg = (lista) => (S.negocio ? lista.filter((x) => x.negocio_id === S.negocio) : lista);
const negocioParaForm = () => S.negocio || S.data.negocios[0]?.id || '';

function infoProducto(p) {
  const costo = C.costoProducto(p, insById());
  const precio = C.precioProducto(p, costo, negById().get(p.negocio_id));
  return { costo, precio, margen: C.r2(precio - costo), margenPct: precio > 0 ? ((precio - costo) / precio) * 100 : 0 };
}

// Insumo "por cara" del negocio (para cotizar manuales por número de caras impresas)
const insumoCara = (negId) => S.data.insumos.find((i) => i.negocio_id === negId && /cara/i.test(i.unidad + ' ' + i.nombre));

// ======================================================================
// Acceso: configuración y login
// ======================================================================
function pantallaAcceso(html) {
  $('#app').hidden = true;
  document.documentElement.dataset.tema = 'mixto';
  const p = $('#pantalla-acceso');
  p.hidden = false;
  p.innerHTML = `<div class="caja"><span class="logo"></span><h1>Retrobox Finanzas</h1>${html}</div>`;
  return p;
}

function mostrarConfiguracion(err = '') {
  const cfg = leerConfig();
  const p = pantallaAcceso(`
    <p class="suave">Conecta tu proyecto de Supabase para guardar tus datos en línea y verlos desde cualquier dispositivo.</p>
    <label class="campo">URL del proyecto (Project URL)
      <input id="cfg-url" placeholder="https://xxxx.supabase.co" value="${esc(cfg.url)}" autocomplete="off"></label>
    <label class="campo">Clave pública (anon / publishable key)
      <input id="cfg-key" placeholder="eyJhbGciOi... o sb_publishable_..." value="${esc(cfg.key)}" autocomplete="off"></label>
    <p class="nota">Usa solo la clave pública. Nunca la clave <b>service_role / secret</b>.</p>
    ${err ? `<p class="error-txt">${esc(err)}</p>` : ''}
    <button class="primario" id="cfg-ok" style="width:100%">Conectar</button>
    <div class="separador">o</div>
    <button id="cfg-local" style="width:100%">Probar sin cuenta (solo en este navegador)</button>`);
  $('#cfg-ok', p).onclick = () => {
    const url = $('#cfg-url').value.trim().replace(/\/+$/, '');
    const key = $('#cfg-key').value.trim();
    if (!/^https:\/\/.+/.test(url) || key.length < 20) return mostrarConfiguracion('Revisa la URL (empieza con https://) y la clave.');
    guardarConfig({ url, key, modo: 'supabase' });
    iniciar();
  };
  $('#cfg-local', p).onclick = () => { guardarConfig({ modo: 'local' }); iniciar(); };
}

function mostrarLogin(err = '') {
  const p = pantallaAcceso(`
    <p class="suave">Inicia sesión con el usuario que creaste en Supabase.</p>
    <label class="campo">Correo <input id="lg-email" type="email" autocomplete="username"></label>
    <label class="campo">Contraseña <input id="lg-pass" type="password" autocomplete="current-password"></label>
    ${err ? `<p class="error-txt">${esc(err)}</p>` : ''}
    <button class="primario" id="lg-ok" style="width:100%">Entrar</button>
    <button class="link" id="lg-cfg">Cambiar conexión</button>`);
  const entrar = async () => {
    const b = $('#lg-ok'); b.disabled = true; b.textContent = 'Entrando…';
    try { await S.db.login($('#lg-email').value.trim(), $('#lg-pass').value); iniciar(); }
    catch (e) { mostrarLogin(e.message); }
  };
  $('#lg-ok', p).onclick = entrar;
  $('#lg-pass', p).onkeydown = (e) => { if (e.key === 'Enter') entrar(); };
  $('#lg-cfg', p).onclick = () => { borrarConfig(); mostrarConfiguracion(); };
}

async function iniciar() {
  const cfg = leerConfig();
  S.db = crearDB(cfg);
  if (!S.db) return mostrarConfiguracion();
  let ses;
  try { ses = await S.db.sesion(); } catch (e) { return mostrarConfiguracion('No se pudo conectar: ' + e.message); }
  if (!ses) return mostrarLogin();
  S.email = ses.email;
  try { await cargarTodo(); } catch (e) {
    const msg = /relation|does not exist|schema cache/i.test(e.message)
      ? 'Las tablas no existen todavía. Ejecuta supabase/schema.sql en el SQL Editor de Supabase.' : e.message;
    return mostrarConfiguracion(msg);
  }
  if (!S.data.negocios.length) await sembrarInicial();
  try { await asegurarEjemplosLePotIt(); } catch (e) { console.warn(e); }
  $('#pantalla-acceso').hidden = true;
  $('#app').hidden = false;
  $('#modo-badge').textContent = S.db.modo === 'local' ? 'Modo local · solo este navegador' : `En línea · ${S.email}`;
  pintarSelectorNegocio();
  render();
}

async function cargarTodo() {
  const res = await Promise.all(TABLAS.map((t) => S.db.list(t)));
  TABLAS.forEach((t, i) => (S.data[t] = res[i]));
}

// Insumos de ejemplo para Le Pot-It: costo en $0 a propósito, para que pongas tu costo real.
const EJEMPLOS_LEPOTIT = [
  ['Tierra negra', 'libra'], ['Hojarasca', 'libra'], ['Maceta', 'unidad'],
  ['Abono orgánico', 'libra'], ['Piedrín decorativo', 'libra'], ['Planta / esqueje', 'unidad'],
];
async function sembrarInicial() {
  const rb = await S.db.insert('negocios', { nombre: 'Retrobox', multiplicador_precio: 2, color: '#e4572e' });
  await S.db.insert('negocios', { nombre: 'Le Pot-It', multiplicador_precio: 2, color: '#4fae6e' });
  await S.db.insert('insumos', { negocio_id: rb.id, nombre: 'Cara impresa tabloide couche', unidad: 'cara', costo_unit: 0.75 });
  await cargarTodo();
}
// Si Le Pot-It no tiene insumos (y no se sembraron antes en este negocio), agrega los ejemplos de plantas
async function asegurarEjemplosLePotIt() {
  const lp = S.data.negocios.find(esLePotIt);
  if (!lp || S.data.insumos.some((i) => i.negocio_id === lp.id)) return;
  const flag = 'rbf_ejemplos_' + lp.id;
  if (leerLS(flag, false)) return;
  for (const [nombre, unidad] of EJEMPLOS_LEPOTIT) await S.db.insert('insumos', { negocio_id: lp.id, nombre, unidad, costo_unit: 0 });
  try { localStorage.setItem(flag, 'true'); } catch {}
  await cargarTodo();
}

// Operaciones con manejo de errores
async function guardar(tabla, row, id = null) {
  try {
    if (id) await S.db.update(tabla, id, row); else await S.db.insert(tabla, row);
    await cargarTodo(); render(); toast('Guardado');
    return true;
  } catch (e) { toast('Error: ' + e.message, true); return false; }
}
async function borrar(tabla, id, que) {
  if (!(await confirmar(`¿Eliminar ${que}? No se puede deshacer.`))) return;
  try { await S.db.remove(tabla, id); await cargarTodo(); render(); toast('Eliminado'); }
  catch (e) { toast('Error: ' + e.message, true); }
}

// ======================================================================
// Modal genérico
// ======================================================================
function abrirModal(html, onSubmit, onMount) {
  const dlg = $('#modal');
  // Formulario nuevo en cada apertura: así no quedan listeners de un modal anterior
  const form = document.createElement('form');
  form.method = 'dialog'; form.id = 'modal-form';
  $('#modal-form').replaceWith(form);
  form.innerHTML = html;
  form.onsubmit = async (e) => {
    const boton = e.submitter?.value;
    if (boton === 'cancelar') return;               // cierra solo
    e.preventDefault();
    const ok = await onSubmit(form);
    if (ok !== false) dlg.close();
  };
  onMount?.(form);
  dlg.showModal();
}
function confirmar(texto) {
  return new Promise((res) => {
    const dlg = $('#modal');
    abrirModal(`<h2>Confirmar</h2><p>${esc(texto)}</p>
      <div class="modal-acciones"><button value="cancelar">Cancelar</button><button class="primario" value="ok">Sí, eliminar</button></div>`,
      () => res(true));
    dlg.addEventListener('close', () => res(false), { once: true });
  });
}
const acciones = (txt = 'Guardar') => `<div class="modal-acciones"><button value="cancelar" formnovalidate>Cancelar</button><button class="primario" value="ok">${txt}</button></div>`;
const opciones = (lista, sel, valor = (x) => x, texto = (x) => x) =>
  lista.map((x) => `<option value="${esc(valor(x))}" ${valor(x) === sel ? 'selected' : ''}>${esc(texto(x))}</option>`).join('');
const opcionesNeg = (sel) => opciones(S.data.negocios, sel, (n) => n.id, (n) => n.nombre);

// ======================================================================
// Navegación
// ======================================================================
function pintarSelectorNegocio() {
  const s = $('#sel-negocio');
  s.innerHTML = `<option value="">Todos (consolidado)</option>` + opcionesNeg(S.negocio);
  s.value = S.negocio;
}
$('#sel-negocio').onchange = (e) => { S.negocio = e.target.value; S.sim.cantidades = {}; render(); };
$('#tabs').onclick = (e) => {
  const b = e.target.closest('button[data-vista]'); if (!b) return;
  S.vista = b.dataset.vista;
  $$('#tabs button').forEach((x) => x.classList.toggle('activo', x === b));
  render(); window.scrollTo({ top: 0 });
};

// Tema visual según el negocio seleccionado
const esLePotIt = (n) => /pot/i.test(n?.nombre || '');
const esRetrobox = (n) => /retro/i.test(n?.nombre || '');
function aplicarTema() {
  const root = document.documentElement;
  const n = S.negocio ? negById().get(S.negocio) : null;
  root.style.removeProperty('--acento');
  let tema = 'mixto';
  if (n && esLePotIt(n)) tema = 'lepotit';
  else if (n && esRetrobox(n)) tema = 'retrobox';
  else if (n) { tema = 'retrobox'; root.style.setProperty('--acento', n.color); }
  root.dataset.tema = tema;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = tema === 'lepotit' ? '#ffffff' : '#141416';
  const titulo = document.querySelector('.marca strong');
  if (titulo) titulo.textContent = n ? `${n.nombre} · Finanzas` : 'Retrobox + Le Pot-It · Finanzas';
}
const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function render() {
  aplicarTema();
  Object.values(S.charts).forEach((c) => c.destroy()); S.charts = {};
  const v = $('#vista');
  v.onclick = v.onchange = v.oninput = null;
  v.innerHTML = { resumen: vResumen, ventas: vVentas, gastos: vGastos, catalogo: vCatalogo, proyeccion: vProyeccion, ajustes: vAjustes }[S.vista]();
  ({ resumen: mResumen, ventas: mVentas, gastos: mGastos, catalogo: mCatalogo, proyeccion: mProyeccion, ajustes: mAjustes }[S.vista])(v);
}

// ======================================================================
// RESUMEN
// ======================================================================
function rangoPeriodo() {
  const m = mesActual();
  switch (S.periodo) {
    case 'mes': return [m, m];
    case 'mesAnt': { const a = C.sumarMeses(m, -1); return [a, a]; }
    case '3m': return [C.sumarMeses(m, -2), m];
    case 'anio': return [m.slice(0, 4) + '-01', m];
    default: return ['0000-01', '9999-12'];
  }
}
const mensualActual = () => C.resumenMensual(S.data.ventas, S.data.gastos, S.negocio || null);

function vResumen() {
  const mensual = mensualActual();
  const [d, h] = rangoPeriodo();
  const filas = [...mensual.entries()].filter(([k]) => k >= d && k <= h).map(([, v]) => v);
  const t = C.sumar(filas);
  const inv = C.estadoInversion(mensual);
  const margenPct = t.ingresos > 0 ? (t.margenBruto / t.ingresos) * 100 : NaN;
  const ranking = C.rankingProductos(
    S.data.ventas.filter((v) => C.mesDe(v.fecha) >= d && C.mesDe(v.fecha) <= h), S.negocio || null).slice(0, 6);
  const pendientesTodos = filtrarNeg(S.data.ventas).filter((v) => v.estado === 'Cotizado');
  const montoPend = C.r2(pendientesTodos.reduce((a, v) => a + C.totalesVenta(v).ingreso, 0));

  let porNegocio = '';
  if (!S.negocio && S.data.negocios.length > 1) {
    const filasN = S.data.negocios.map((n) => {
      const mm = C.resumenMensual(S.data.ventas, S.data.gastos, n.id);
      const tt = C.sumar([...mm.entries()].filter(([k]) => k >= d && k <= h).map(([, v]) => v));
      return `<tr><td><span class="punto" style="background:${esc(n.color)}"></span>${esc(n.nombre)}</td>
        <td class="r num">${money(tt.ingresos)}</td><td class="r num">${money(tt.margenBruto)}</td>
        <td class="r num">${tt.ingresos > 0 ? pct(tt.margenBruto / tt.ingresos * 100) : '—'}</td>
        <td class="r num">${money(tt.gastosOp)}</td><td class="r num ${signo(tt.utilidadOp)}">${money(tt.utilidadOp)}</td></tr>`;
    }).join('');
    porNegocio = `<div class="panel"><h3>Por negocio</h3><div class="tabla-scroll"><table>
      <thead><tr><th>Negocio</th><th class="r">Ingresos</th><th class="r">Margen bruto</th><th class="r">%</th><th class="r">Gastos op.</th><th class="r">Utilidad op.</th></tr></thead>
      <tbody>${filasN}</tbody></table></div></div>`;
  }

  return `
  <div class="fila entre" style="margin-bottom:1rem">
    <h2 style="margin:0">Resumen ${S.negocio ? '· ' + esc(nombreNeg(S.negocio)) : 'consolidado'}</h2>
    <select id="periodo" style="width:auto">
      ${opciones([['mes', 'Este mes'], ['mesAnt', 'Mes anterior'], ['3m', 'Últimos 3 meses'], ['anio', 'Este año'], ['todo', 'Todo el histórico']], S.periodo, (x) => x[0], (x) => x[1])}
    </select>
  </div>
  <div class="kpis">
    <div class="kpi acento"><span>Ingresos cobrados</span><b>${money(t.ingresos)}</b><small>${t.numVentas} ventas · ${t.unidades} uds</small></div>
    <div class="kpi"><span>Costo de lo vendido</span><b>${money(t.costoVentas)}</b><small>materiales / impresión</small></div>
    <div class="kpi"><span>Margen bruto</span><b class="${signo(t.margenBruto)}">${money(t.margenBruto)}</b><small>${pct(margenPct)} del ingreso</small></div>
    <div class="kpi"><span>Gastos operativos</span><b>${money(t.gastosOp)}</b><small>insumos generales, envío, otros</small></div>
    <div class="kpi acento"><span>Utilidad operativa</span><b class="${signo(t.utilidadOp)}">${money(t.utilidadOp)}</b><small>margen − gastos op.</small></div>
    <div class="kpi"><span>Por cobrar (cotizado)</span><b>${money(montoPend)}</b><small>${pendientesTodos.length} pedidos abiertos</small></div>
  </div>
  <div class="grid g2">
    <div class="panel"><h3>Últimos 12 meses</h3><div class="chart-box"><canvas id="ch-mensual"></canvas></div></div>
    <div class="panel">
      <h3>Recuperación de la inversión</h3>
      ${inv.inversion > 0 ? `
        <p style="margin:.2rem 0 .6rem">Invertido en equipo: <b class="num">${money(inv.inversion)}</b> · Utilidad operativa acumulada: <b class="num ${signo(inv.utilidadAcum)}">${money(inv.utilidadAcum)}</b></p>
        <div class="barra"><div style="width:${inv.pct}%"></div></div>
        <p class="nota">${inv.pct >= 100 ? '✔ Inversión recuperada.' : `Recuperado ${pct(inv.pct)}. Faltan <b>${money(inv.pendiente)}</b>. Mira cuántos meses en Proyección.`}</p>`
      : `<p class="suave">Aún no registras compras de equipo. Cuando compres equipo (guillotina, herramientas, estantes…), regístralo en Gastos como <b>Equipo / inversión</b> y aquí verás cuánto llevas recuperado.</p>`}
      <h3 style="margin-top:1.3rem">Productos con más margen (periodo)</h3>
      ${ranking.length ? `<table><thead><tr><th>Producto</th><th class="r">Uds</th><th class="r">Margen</th><th class="r">%</th></tr></thead><tbody>
        ${ranking.map((r) => `<tr><td>${esc(r.nombre)}</td><td class="r num">${r.unidades}</td><td class="r num">${money(r.margen)}</td><td class="r num">${pct(r.margenPct)}</td></tr>`).join('')}
      </tbody></table>` : '<p class="suave">Sin ventas cobradas en este periodo.</p>'}
    </div>
  </div>
  ${porNegocio}`;
}

function mResumen(v) {
  $('#periodo', v).onchange = (e) => { S.periodo = e.target.value; render(); };
  const mensual = mensualActual();
  const meses = C.mesesEntre(C.sumarMeses(mesActual(), -11), mesActual());
  const f = meses.map((m) => mensual.get(m) || C.sumar([]));
  S.charts.m = graficoMensual($('#ch-mensual', v), meses.map(nombreMes), f.map((x) => x.ingresos),
    f.map((x) => C.r2(x.costoVentas + x.gastosOp)), f.map((x) => x.utilidadOp));
}

function graficoMensual(canvas, labels, ingresos, costos, utilidad, proyectadoDesde = null) {
  const grid = cssVar('--grid'), acento = cssVar('--barra-ingreso') || cssVar('--acento'), costo = cssVar('--barra-costo'),
    bien = cssVar('--bien'), suave = cssVar('--suave');
  const alfa = (hex, a) => { const h = hex.replace('#', ''); if (h.length !== 6) return hex;
    return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`; };
  const punteado = (ctx) => (proyectadoDesde !== null && ctx.p1DataIndex >= proyectadoDesde ? [6, 5] : undefined);
  return new Chart(canvas, {
    data: {
      labels,
      datasets: [
        { type: 'bar', label: 'Ingresos', data: ingresos, backgroundColor: labels.map((_, i) => proyectadoDesde !== null && i >= proyectadoDesde ? alfa(acento, .35) : acento), borderRadius: 4, order: 2 },
        { type: 'bar', label: 'Costos + gastos', data: costos, backgroundColor: labels.map((_, i) => proyectadoDesde !== null && i >= proyectadoDesde ? alfa(costo, .45) : costo), borderRadius: 4, order: 2 },
        { type: 'line', label: 'Utilidad operativa', data: utilidad, borderColor: bien, backgroundColor: bien, tension: .3, pointRadius: 3, order: 1, segment: { borderDash: punteado } },
      ],
    },
    options: {
      maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: suave, boxWidth: 12 } },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${money(c.parsed.y)}` } } },
      scales: {
        x: { ticks: { color: suave }, grid: { display: false } },
        y: { ticks: { color: suave, callback: (v) => '$' + v }, grid: { color: grid } },
      },
    },
  });
}

// ======================================================================
// VENTAS
// ======================================================================
function ventasFiltradas() {
  return filtrarNeg(S.data.ventas)
    .filter((v) => (!S.filtroVentas.mes || C.mesDe(v.fecha) === S.filtroVentas.mes) && (!S.filtroVentas.estado || v.estado === S.filtroVentas.estado))
    .sort((a, b) => (b.fecha + b.creado).localeCompare(a.fecha + a.creado));
}

function vVentas() {
  const lista = ventasFiltradas();
  let ti = 0, tc = 0;
  const filas = lista.map((v) => {
    const t = C.totalesVenta(v);
    if (C.cobrada(v)) { ti += t.ingreso; tc += t.costo; }
    const items = (v.items || []).map((i) => `${i.cantidad}× ${esc(i.nombre)}`).join('<br>');
    return `<tr>
      <td class="num c-fecha">${fechaCorta(v.fecha)}</td>
      ${S.negocio ? '' : `<td class="ocultar-movil"><span class="punto" style="background:${esc(colorNeg(v.negocio_id))}"></span>${esc(nombreNeg(v.negocio_id))}</td>`}
      <td class="c-det">${items}${v.notas ? `<br><small>${esc(v.notas)}</small>` : ''}</td>
      <td class="c-est"><select class="estado" data-estado="${v.id}">${opciones(ESTADOS, v.estado)}</select></td>
      <td class="ocultar-movil"><small>${esc(v.metodo_pago || '')}</small></td>
      <td class="r num c-tot">${money(t.ingreso)}</td>
      <td class="r num ocultar-movil">${money(t.costo)}</td>
      <td class="r num c-mar ${signo(t.margen)}"><span class="solo-movil">margen </span>${money(t.margen)}</td>
      <td class="r c-acc" style="white-space:nowrap"><button class="mini" data-editar="${v.id}">Editar</button> <button class="mini peligro" data-borrar="${v.id}">✕</button></td>
    </tr>`;
  }).join('');
  return `
  <div class="fila entre" style="margin-bottom:1rem">
    <h2 style="margin:0">Ventas e histórico</h2>
    <button class="primario" id="nueva-venta">+ Nueva venta</button>
  </div>
  <div class="panel">
    <div class="fila" style="margin-bottom:.8rem">
      <label class="campo" style="width:170px">Mes <input type="month" id="fv-mes" value="${S.filtroVentas.mes}"></label>
      <label class="campo" style="width:170px">Estado <select id="fv-estado"><option value="">Todos</option>${opciones(ESTADOS, S.filtroVentas.estado)}</select></label>
      ${S.filtroVentas.mes || S.filtroVentas.estado ? '<button class="link" id="fv-limpiar" style="margin-top:1.2rem">Quitar filtros</button>' : ''}
    </div>
    ${lista.length ? `<div class="tabla-scroll"><table class="tabla-ventas">
      <thead><tr><th>Fecha</th>${S.negocio ? '' : '<th class="ocultar-movil">Negocio</th>'}<th>Detalle</th><th>Estado</th><th class="ocultar-movil">Pago</th><th class="r">Total</th><th class="r ocultar-movil">Costo</th><th class="r">Margen</th><th></th></tr></thead>
      <tbody>${filas}</tbody>
      <tfoot><tr><td colspan="${S.negocio ? 4 : 5}">Total cobrado (Pagado + Entregado)</td><td class="r num">${money(ti)}</td><td class="r num ocultar-movil">${money(tc)}</td><td class="r num ${signo(ti - tc)}"><span class="solo-movil">margen </span>${money(ti - tc)}</td><td></td></tr></tfoot>
    </table></div>
    <p class="nota">Las ventas <b>Cotizadas</b> no cuentan como ingreso hasta que pasen a Pagado o Entregado. Las Canceladas no cuentan.</p>`
    : `<div class="vacio">No hay ventas ${S.filtroVentas.mes || S.filtroVentas.estado ? 'con estos filtros' : 'todavía'}.<br><br><button class="primario" id="nueva-venta-2">Registrar la primera</button></div>`}
  </div>`;
}

function mVentas(v) {
  const nueva = () => formVenta();
  $('#nueva-venta', v).onclick = nueva;
  $('#nueva-venta-2', v)?.addEventListener('click', nueva);
  $('#fv-mes', v).onchange = (e) => { S.filtroVentas.mes = e.target.value; render(); };
  $('#fv-estado', v).onchange = (e) => { S.filtroVentas.estado = e.target.value; render(); };
  $('#fv-limpiar', v)?.addEventListener('click', () => { S.filtroVentas = { mes: '', estado: '' }; render(); });
  v.onclick = (e) => {
    const ed = e.target.closest('[data-editar]'), bo = e.target.closest('[data-borrar]');
    if (ed) formVenta(S.data.ventas.find((x) => x.id === ed.dataset.editar));
    if (bo) borrar('ventas', bo.dataset.borrar, 'esta venta');
  };
  v.onchange = (e) => {
    const s = e.target.closest('[data-estado]');
    if (s) guardar('ventas', { estado: s.value }, s.dataset.estado);
  };
}

function filaItem(negId, it = {}) {
  const prods = S.data.productos.filter((p) => p.negocio_id === negId && (p.activo !== false || p.id === it.producto_id));
  const sel = it.producto_id || (it.nombre ? '__custom' : '');
  return `<div class="item-venta">
    <label class="campo">Producto
      <select data-f="producto"><option value="">— elegir —</option>${opciones(prods, sel, (p) => p.id, (p) => p.nombre)}<option value="__custom" ${sel === '__custom' ? 'selected' : ''}>✎ Otro / personalizado</option></select></label>
    <label class="campo">Descripción <input data-f="nombre" value="${esc(it.nombre || '')}" required></label>
    <label class="campo">Cant. <input data-f="cantidad" type="number" min="0" step="1" value="${it.cantidad ?? 1}" required></label>
    <label class="campo">Precio u. <input data-f="precio" type="number" min="0" step="0.01" value="${it.precio_unit ?? ''}" required></label>
    <label class="campo">Costo u. <input data-f="costo" type="number" min="0" step="0.01" value="${it.costo_unit ?? ''}" required></label>
    <button type="button" class="mini peligro" data-quitar title="Quitar">✕</button>
    <div class="caras" ${sel === '__custom' ? '' : 'hidden'}>Calcular por caras impresas: <input type="number" min="0" step="1" data-f="caras" placeholder="caras"> <span data-f="caras-info"></span></div>
  </div>`;
}

function formVenta(venta = null) {
  const negId = venta?.negocio_id || negocioParaForm();
  if (!negId) return toast('Primero crea un negocio en Ajustes', true);
  abrirModal(`
    <h2>${venta ? 'Editar venta' : 'Nueva venta'}</h2>
    <div class="campos">
      <label class="campo">Negocio <select name="negocio_id">${opcionesNeg(negId)}</select></label>
      <label class="campo">Fecha <input type="date" name="fecha" value="${venta?.fecha || hoy()}" required></label>
      <label class="campo">Estado <select name="estado">${opciones(ESTADOS, venta?.estado || 'Pagado')}</select></label>
      <label class="campo">Método de pago <select name="metodo_pago"><option value="">—</option>${opciones(METODOS, venta?.metodo_pago || '')}</select></label>
    </div>
    <h3 style="margin-top:1.1rem">Productos</h3>
    <div id="items">${(venta?.items?.length ? venta.items : [{}]).map((it) => filaItem(negId, it)).join('')}</div>
    <button type="button" id="add-item" class="mini" style="margin-top:.6rem">+ Agregar producto</button>
    <div class="campos" style="margin-top:1rem">
      <label class="campo">Descuento ($) <input type="number" name="descuento" min="0" step="0.01" value="${venta?.descuento || 0}"></label>
      <label class="campo" style="grid-column: span 2">Notas (cliente, juego, detalle) <input name="notas" value="${esc(venta?.notas || '')}"></label>
    </div>
    <div class="resumen-form" id="tot-venta"></div>
    ${acciones()}`,
  async (form) => {
    const items = $$('.item-venta', form).map((r) => ({
      producto_id: ($('[data-f=producto]', r).value || '').startsWith('__') ? null : $('[data-f=producto]', r).value || null,
      nombre: $('[data-f=nombre]', r).value.trim(),
      cantidad: num($('[data-f=cantidad]', r).value),
      precio_unit: C.r2(num($('[data-f=precio]', r).value)),
      costo_unit: C.r2(num($('[data-f=costo]', r).value)),
    })).filter((i) => i.nombre && i.cantidad > 0);
    if (!items.length) { toast('Agrega al menos un producto', true); return false; }
    const fd = new FormData(form);
    return guardar('ventas', {
      negocio_id: fd.get('negocio_id'), fecha: fd.get('fecha'), estado: fd.get('estado'),
      metodo_pago: fd.get('metodo_pago') || null, descuento: C.r2(num(fd.get('descuento'))),
      notas: fd.get('notas').trim() || null, items,
    }, venta?.id);
  },
  (form) => {
    const negSel = () => $('[name=negocio_id]', form).value;
    const totales = () => {
      let i = 0, c = 0;
      $$('.item-venta', form).forEach((r) => {
        const q = num($('[data-f=cantidad]', r).value);
        i += q * num($('[data-f=precio]', r).value); c += q * num($('[data-f=costo]', r).value);
      });
      i -= num($('[name=descuento]', form).value);
      const m = i - c;
      $('#tot-venta', form).innerHTML = `<span>Total: <b class="num">${money(i)}</b></span><span>Costo: <b class="num">${money(c)}</b></span>
        <span>Margen: <b class="num ${signo(m)}">${money(m)}</b> <small>${i > 0 ? pct(m / i * 100) : ''}</small></span>`;
    };
    const alElegir = (r) => {
      const val = $('[data-f=producto]', r).value;
      $('.caras', r).hidden = val !== '__custom';
      if (!val || val === '__custom') return totales();
      const p = S.data.productos.find((x) => x.id === val);
      const info = infoProducto(p);
      $('[data-f=nombre]', r).value = p.nombre;
      $('[data-f=precio]', r).value = info.precio.toFixed(2);
      $('[data-f=costo]', r).value = info.costo.toFixed(2);
      totales();
    };
    const porCaras = (r) => {
      const n = num($('[data-f=caras]', r).value);
      const ins = insumoCara(negSel());
      const neg = negById().get(negSel());
      if (!ins) { $('[data-f=caras-info]', r).textContent = 'Crea un insumo con unidad "cara" en Catálogo.'; return; }
      const costo = C.r2(n * ins.costo_unit);
      $('[data-f=costo]', r).value = costo.toFixed(2);
      $('[data-f=precio]', r).value = C.precioSugerido(costo, neg).toFixed(2);
      $('[data-f=caras-info]', r).textContent = `${n} × ${money(ins.costo_unit)} = ${money(costo)} · precio ×${neg.multiplicador_precio}`;
      totales();
    };
    form.addEventListener('input', (e) => {
      const r = e.target.closest('.item-venta');
      if (r && e.target.dataset.f === 'caras') porCaras(r);
      totales();
    });
    form.addEventListener('change', (e) => {
      const r = e.target.closest('.item-venta');
      if (r && e.target.dataset.f === 'producto') alElegir(r);
      if (e.target.name === 'negocio_id') {
        $('#items', form).innerHTML = filaItem(negSel()); totales();
      }
    });
    form.addEventListener('click', (e) => {
      if (e.target.closest('[data-quitar]')) {
        if ($$('.item-venta', form).length > 1) e.target.closest('.item-venta').remove(); totales();
      }
    });
    $('#add-item', form).onclick = () => { $('#items', form).insertAdjacentHTML('beforeend', filaItem(negSel())); };
    totales();
  });
}

// ======================================================================
// GASTOS
// ======================================================================
function vGastos() {
  const lista = filtrarNeg(S.data.gastos)
    .filter((g) => (!S.filtroGastos.mes || C.mesDe(g.fecha) === S.filtroGastos.mes) && (!S.filtroGastos.categoria || g.categoria === S.filtroGastos.categoria))
    .sort((a, b) => (b.fecha + b.creado).localeCompare(a.fecha + a.creado));
  const porCat = {};
  lista.forEach((g) => (porCat[g.categoria] = (porCat[g.categoria] || 0) + Number(g.monto)));
  const total = lista.reduce((a, g) => a + Number(g.monto), 0);
  return `
  <div class="fila entre" style="margin-bottom:1rem">
    <h2 style="margin:0">Gastos</h2>
    <button class="primario" id="nuevo-gasto">+ Nuevo gasto</button>
  </div>
  <div class="kpis">
    ${CATEGORIAS_GASTO.map((c) => `<div class="kpi"><span>${esc(c)}</span><b>${money(porCat[c] || 0)}</b></div>`).join('')}
  </div>
  <div class="panel">
    <div class="fila" style="margin-bottom:.8rem">
      <label class="campo" style="width:170px">Mes <input type="month" id="fg-mes" value="${S.filtroGastos.mes}"></label>
      <label class="campo" style="width:200px">Categoría <select id="fg-cat"><option value="">Todas</option>${opciones(CATEGORIAS_GASTO, S.filtroGastos.categoria)}</select></label>
    </div>
    ${lista.length ? `<div class="tabla-scroll"><table>
      <thead><tr><th>Fecha</th>${S.negocio ? '' : '<th>Negocio</th>'}<th>Categoría</th><th>Descripción</th><th class="r">Monto</th><th></th></tr></thead>
      <tbody>${lista.map((g) => `<tr>
        <td class="num">${fechaCorta(g.fecha)}</td>
        ${S.negocio ? '' : `<td><span class="punto" style="background:${esc(colorNeg(g.negocio_id))}"></span>${esc(nombreNeg(g.negocio_id))}</td>`}
        <td>${esc(g.categoria)}</td><td>${esc(g.descripcion || '')}</td>
        <td class="r num">${money(g.monto)}</td>
        <td class="r" style="white-space:nowrap"><button class="mini" data-editar="${g.id}">Editar</button> <button class="mini peligro" data-borrar="${g.id}">✕</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="${S.negocio ? 3 : 4}">Total</td><td class="r num">${money(total)}</td><td></td></tr></tfoot>
    </table></div>
    <p class="nota"><b>Equipo / inversión</b> no se resta de la utilidad mensual: se mide aparte como inversión a recuperar.</p>`
    : '<div class="vacio">Sin gastos registrados.</div>'}
  </div>`;
}

function mGastos(v) {
  $('#nuevo-gasto', v).onclick = () => formGasto();
  $('#fg-mes', v).onchange = (e) => { S.filtroGastos.mes = e.target.value; render(); };
  $('#fg-cat', v).onchange = (e) => { S.filtroGastos.categoria = e.target.value; render(); };
  v.onclick = (e) => {
    const ed = e.target.closest('[data-editar]'), bo = e.target.closest('[data-borrar]');
    if (ed) formGasto(S.data.gastos.find((x) => x.id === ed.dataset.editar));
    if (bo) borrar('gastos', bo.dataset.borrar, 'este gasto');
  };
}

function formGasto(g = null) {
  const negId = g?.negocio_id || negocioParaForm();
  if (!negId) return toast('Primero crea un negocio en Ajustes', true);
  abrirModal(`
    <h2>${g ? 'Editar gasto' : 'Nuevo gasto'}</h2>
    <div class="campos">
      <label class="campo">Negocio <select name="negocio_id">${opcionesNeg(negId)}</select></label>
      <label class="campo">Fecha <input type="date" name="fecha" value="${g?.fecha || hoy()}" required></label>
      <label class="campo">Categoría <select name="categoria">${opciones(CATEGORIAS_GASTO, g?.categoria || 'Insumos generales')}</select></label>
      <label class="campo">Monto ($) <input type="number" name="monto" min="0" step="0.01" value="${g?.monto ?? ''}" required></label>
    </div>
    <label class="campo" style="margin-top:.75rem">Descripción <input name="descripcion" value="${esc(g?.descripcion || '')}" placeholder="Ej: guillotina, paquete de couche, entrega a cliente…"></label>
    <div id="gas" class="panel" style="margin-top:1rem;background:var(--panel-2)" hidden>
      <h3>Calculadora de gasolina</h3>
      <div class="campos">
        <label class="campo">Km recorridos (ida y vuelta) <input type="number" id="gas-km" min="0" step="0.1"></label>
        <label class="campo">Rendimiento (km/galón) <input type="number" id="gas-rend" min="1" step="0.1" value="${prefs.kmPorGalon}"></label>
        <label class="campo">Precio galón ($) <input type="number" id="gas-precio" min="0" step="0.01" value="${prefs.precioGalon}"></label>
      </div>
      <p class="nota" id="gas-res"></p>
    </div>
    ${acciones()}`,
  async (form) => {
    const fd = new FormData(form);
    return guardar('gastos', {
      negocio_id: fd.get('negocio_id'), fecha: fd.get('fecha'), categoria: fd.get('categoria'),
      monto: C.r2(num(fd.get('monto'))), descripcion: fd.get('descripcion').trim() || null,
    }, g?.id);
  },
  (form) => {
    const sync = () => { $('#gas', form).hidden = $('[name=categoria]', form).value !== 'Envío / gasolina'; };
    const calc = () => {
      const km = num($('#gas-km', form).value), rend = num($('#gas-rend', form).value), pr = num($('#gas-precio', form).value);
      if (!km || !rend) { $('#gas-res', form).textContent = ''; return; }
      const gal = km / rend, monto = C.r2(gal * pr);
      $('[name=monto]', form).value = monto.toFixed(2);
      $('#gas-res', form).textContent = `${km} km ÷ ${rend} km/gal = ${gal.toFixed(2)} gal × ${money(pr)} = ${money(monto)}`;
      if (!$('[name=descripcion]', form).value) $('[name=descripcion]', form).value = `Entrega ${km} km`;
      prefs.kmPorGalon = rend; prefs.precioGalon = pr; guardarPrefs();
    };
    $('[name=categoria]', form).onchange = sync;
    ['#gas-km', '#gas-rend', '#gas-precio'].forEach((s) => ($(s, form).oninput = calc));
    sync();
  });
}

// ======================================================================
// CATÁLOGO
// ======================================================================
function vCatalogo() {
  const negs = S.negocio ? S.data.negocios.filter((n) => n.id === S.negocio) : S.data.negocios;
  return `<h2>Catálogo y costos</h2>
  <p class="suave" style="margin-top:-.3rem">Define tus <b>insumos</b> (lo que te cuesta producir) y arma cada <b>producto</b> como una receta. Si cambias el precio de un insumo, se actualiza el costo de todos los productos; las ventas pasadas conservan el costo de su momento.</p>
  ${negs.map((n) => {
    const ins = S.data.insumos.filter((i) => i.negocio_id === n.id);
    const prods = S.data.productos.filter((p) => p.negocio_id === n.id);
    return `<div class="panel">
      <div class="fila entre"><h2 style="margin:0"><span class="punto" style="background:${esc(n.color)}"></span>${esc(n.nombre)}</h2>
        <small>Precio sugerido = costo × ${Number(n.multiplicador_precio)}</small></div>
      <div class="grid g2" style="margin-top:1rem">
        <div>
          <div class="fila entre"><h3 style="margin:0">Insumos</h3><button class="mini" data-nuevo-insumo="${n.id}">+ Insumo</button></div>
          ${ins.length ? `<table style="margin-top:.4rem"><tbody>${ins.map((i) => `<tr>
            <td>${esc(i.nombre)}<br><small>por ${esc(i.unidad)}</small></td><td class="r num">${Number(i.costo_unit) > 0 ? money(i.costo_unit) : '<span class="neg">pon tu costo</span>'}</td>
            <td class="r" style="white-space:nowrap"><button class="mini" data-editar-insumo="${i.id}">Editar</button> <button class="mini peligro" data-borrar-insumo="${i.id}">✕</button></td></tr>`).join('')}</tbody></table>`
          : '<p class="suave">Sin insumos.</p>'}
        </div>
        <div style="grid-column: span 1">
          <div class="fila entre"><h3 style="margin:0">Productos</h3><button class="mini primario" data-nuevo-prod="${n.id}">+ Producto</button></div>
          ${prods.length ? `<div class="tabla-scroll"><table style="margin-top:.4rem">
            <thead><tr><th>Producto</th><th class="r">Costo</th><th class="r">Precio</th><th class="r">Margen</th><th></th></tr></thead>
            <tbody>${prods.map((p) => { const f = infoProducto(p); return `<tr style="${p.activo === false ? 'opacity:.45' : ''}">
              <td>${esc(p.nombre)}<br><small>${esc(p.categoria)}${p.activo === false ? ' · inactivo' : ''}</small></td>
              <td class="r num">${money(f.costo)}</td><td class="r num">${money(f.precio)}${p.precio_venta == null ? '<br><small>sugerido</small>' : ''}</td>
              <td class="r num ${signo(f.margen)}">${money(f.margen)}<br><small>${pct(f.margenPct)}</small></td>
              <td class="r" style="white-space:nowrap"><button class="mini" data-editar-prod="${p.id}">Editar</button> <button class="mini peligro" data-borrar-prod="${p.id}">✕</button></td></tr>`; }).join('')}</tbody></table></div>`
          : `<p class="suave">Sin productos. Ejemplo: ${esLePotIt(n) ? '"Suculenta en maceta #4" = 1 maceta + 2 lb tierra negra + 0.5 lb hojarasca + 1 planta' : '"Manual Silent Hill 2 (PS2)" = 20 caras impresas'}.</p>`}
        </div>
      </div>
    </div>`;
  }).join('')}`;
}

function mCatalogo(v) {
  v.onclick = (e) => {
    const d = (k) => e.target.closest(`[data-${k}]`)?.dataset;
    let x;
    if ((x = d('nuevo-insumo'))) formInsumo(null, x.nuevoInsumo);
    else if ((x = d('editar-insumo'))) formInsumo(S.data.insumos.find((i) => i.id === x.editarInsumo));
    else if ((x = d('borrar-insumo'))) {
      const usado = S.data.productos.some((p) => (p.componentes || []).some((c) => c.insumo_id === x.borrarInsumo));
      if (usado) return toast('Ese insumo lo usa algún producto. Quítalo de la receta primero.', true);
      borrar('insumos', x.borrarInsumo, 'este insumo');
    }
    else if ((x = d('nuevo-prod'))) formProducto(null, x.nuevoProd);
    else if ((x = d('editar-prod'))) formProducto(S.data.productos.find((p) => p.id === x.editarProd));
    else if ((x = d('borrar-prod'))) borrar('productos', x.borrarProd, 'este producto (las ventas pasadas no se modifican)');
  };
}

function formInsumo(i = null, negId = null) {
  negId = i?.negocio_id || negId;
  abrirModal(`<h2>${i ? 'Editar insumo' : 'Nuevo insumo'} · ${esc(nombreNeg(negId))}</h2>
    <div class="campos">
      <label class="campo" style="grid-column: span 2">Nombre <input name="nombre" value="${esc(i?.nombre || '')}" placeholder="${esLePotIt(negById().get(negId)) ? 'Ej: Tierra negra, hojarasca, maceta' : 'Ej: Foldcote tabloide, grapa, sticker vinil'}" required></label>
      <label class="campo">Unidad <input name="unidad" value="${esc(i?.unidad || 'unidad')}" placeholder="${esLePotIt(negById().get(negId)) ? 'libra, unidad, saco' : 'cara, hoja, unidad'}" required></label>
      <label class="campo">Costo por unidad ($) <input type="number" name="costo_unit" min="0" step="0.0001" value="${i?.costo_unit ?? ''}" required></label>
    </div>
    <p class="nota">Tip: usa la unidad <b>cara</b> para el papel impreso; así la venta personalizada calcula el costo por número de caras.</p>
    ${acciones()}`,
  (form) => {
    const fd = new FormData(form);
    return guardar('insumos', { negocio_id: negId, nombre: fd.get('nombre').trim(), unidad: fd.get('unidad').trim(), costo_unit: num(fd.get('costo_unit')) }, i?.id);
  });
}

function formProducto(p = null, negId = null) {
  negId = p?.negocio_id || negId;
  const ins = S.data.insumos.filter((x) => x.negocio_id === negId);
  const neg = negById().get(negId);
  const filaComp = (c = {}) => `<div class="comp">
    <select data-c="insumo"><option value="">— insumo —</option>${opciones(ins, c.insumo_id, (x) => x.id, (x) => `${x.nombre} (${money(x.costo_unit)}/${x.unidad})`)}</select>
    <input data-c="cantidad" type="number" min="0" step="any" value="${c.cantidad ?? ''}" placeholder="cantidad">
    <button type="button" class="mini peligro" data-quitar-comp>✕</button></div>`;
  abrirModal(`<h2>${p ? 'Editar producto' : 'Nuevo producto'} · ${esc(neg?.nombre)}</h2>
    <div class="campos">
      <label class="campo" style="grid-column: span 2">Nombre <input name="nombre" value="${esc(p?.nombre || '')}" placeholder="${esLePotIt(neg) ? 'Ej: Suculenta en maceta #4' : 'Ej: Manual Silent Hill 2 (PS2)'}" required></label>
      <label class="campo">Categoría <select name="categoria">${opciones(CATEGORIAS_PROD, p?.categoria || (esLePotIt(neg) ? 'Producto' : 'Manual'))}</select></label>
    </div>
    <h3 style="margin-top:1rem">Receta de costo</h3>
    ${ins.length ? '' : '<p class="error-txt">Este negocio no tiene insumos. Puedes usar solo "Costo extra" o crear insumos primero.</p>'}
    <div id="comps">${(p?.componentes?.length ? p.componentes : [{}]).map(filaComp).join('')}</div>
    <button type="button" class="mini" id="add-comp">+ Insumo</button>
    <div class="campos" style="margin-top:1rem">
      <label class="campo">Costo extra por unidad ($) <input type="number" name="costo_extra" min="0" step="0.01" value="${p?.costo_extra || 0}"></label>
      <label class="campo">Precio de venta ($) <input type="number" name="precio_venta" min="0" step="0.01" value="${p?.precio_venta ?? ''}" placeholder="vacío = sugerido"></label>
      <label class="campo">Estado <select name="activo"><option value="1">Activo</option><option value="0" ${p?.activo === false ? 'selected' : ''}>Inactivo</option></select></label>
    </div>
    <div class="resumen-form" id="tot-prod"></div>
    ${acciones()}`,
  (form) => {
    const fd = new FormData(form);
    const componentes = $$('.comp', form).map((r) => ({ insumo_id: $('[data-c=insumo]', r).value, cantidad: num($('[data-c=cantidad]', r).value) }))
      .filter((c) => c.insumo_id && c.cantidad > 0);
    const pv = fd.get('precio_venta');
    return guardar('productos', {
      negocio_id: negId, nombre: fd.get('nombre').trim(), categoria: fd.get('categoria'), componentes,
      costo_extra: C.r2(num(fd.get('costo_extra'))), precio_venta: pv === '' ? null : C.r2(num(pv)), activo: fd.get('activo') === '1',
    }, p?.id);
  },
  (form) => {
    const tot = () => {
      const comps = $$('.comp', form).map((r) => ({ insumo_id: $('[data-c=insumo]', r).value, cantidad: num($('[data-c=cantidad]', r).value) }));
      const costo = C.costoProducto({ componentes: comps, costo_extra: num($('[name=costo_extra]', form).value) }, insById());
      const sug = C.precioSugerido(costo, neg);
      const pv = $('[name=precio_venta]', form).value;
      const precio = pv === '' ? sug : num(pv);
      $('[name=precio_venta]', form).placeholder = `sugerido ${money(sug)}`;
      const m = precio - costo;
      $('#tot-prod', form).innerHTML = `<span>Costo: <b class="num">${money(costo)}</b></span><span>Precio: <b class="num">${money(precio)}</b></span>
        <span>Margen: <b class="num ${signo(m)}">${money(m)}</b> <small>${precio > 0 ? pct(m / precio * 100) : ''}</small></span>`;
    };
    form.addEventListener('input', tot); form.addEventListener('change', tot);
    form.addEventListener('click', (e) => { if (e.target.closest('[data-quitar-comp]')) { e.target.closest('.comp').remove(); tot(); } });
    $('#add-comp', form).onclick = () => $('#comps', form).insertAdjacentHTML('beforeend', filaComp());
    tot();
  });
}

// ======================================================================
// PROYECCIÓN
// ======================================================================
function vProyeccion() {
  const mensual = mensualActual();
  const pr = C.proyeccionAuto(mensual, mesActual(), 6, 6, S.metodoProy);
  const inv = C.estadoInversion(mensual);
  let auto;
  if (pr.metodo === 'sin-datos') {
    auto = `<p class="suave">Todavía no hay meses completos con datos. La proyección automática usa meses cerrados (el mes en curso está incompleto). Con 1–2 meses usa promedio; desde 3 meses calcula la tendencia. Mientras tanto usa el simulador de abajo.</p>`;
  } else {
    const prom = C.r2(pr.meses.reduce((a, m) => a + m.utilidadOp, 0) / pr.meses.length);
    const total6 = C.r2(pr.meses.reduce((a, m) => a + m.utilidadOp, 0));
    const mr = C.mesesParaRecuperar(inv.pendiente, prom);
    auto = `
      <p class="suave" style="margin-top:0">Basado en ${pr.base.length} ${pr.base.length === 1 ? 'mes cerrado' : 'meses cerrados'} (${nombreMes(pr.base[0])} – ${nombreMes(pr.base.at(-1))}) usando
        <b>${pr.metodo === 'tendencia' ? 'tendencia lineal' : 'promedio'}</b>. Costo de lo vendido proyectado = ${pct(pr.ratioCosto * 100)} del ingreso (tu histórico).
        ${pr.base.length < 3 ? '<br>⚠ Menos de 3 meses: tómalo como referencia, no como pronóstico.' : ''}</p>
      ${pr.base.length >= 3 ? `<label class="campo" style="max-width:320px;margin-bottom:1rem">Método
        <select id="metodo-proy"><option value="">Tendencia (sigue el crecimiento o caída)</option>
        <option value="promedio" ${S.metodoProy === 'promedio' ? 'selected' : ''}>Promedio (conservador: repite tu nivel actual)</option></select></label>` : ''}
      <div class="veredicto ${prom > 0 ? 'si' : 'no'}" style="margin-bottom:1rem">
        <b>${prom > 0 ? '✔ Rentable con tu ritmo actual' : '✖ No rentable con tu ritmo actual'}</b><br>
        Utilidad operativa proyectada: <b class="num">${money(prom)}</b>/mes · <b class="num">${money(total6)}</b> en 6 meses.
        ${inv.pendiente > 0 ? `<br>Inversión pendiente ${money(inv.pendiente)}: ${mr === Infinity ? 'no se recupera a este ritmo.' : `se recupera en ~<b>${mr} ${mr === 1 ? 'mes' : 'meses'}</b>.`}` : ''}
      </div>
      <div class="chart-box"><canvas id="ch-proy"></canvas></div>
      <div class="tabla-scroll" style="margin-top:1rem"><table>
        <thead><tr><th>Mes</th><th class="r">Ingresos</th><th class="r">Costo vendido</th><th class="r">Gastos op.</th><th class="r">Utilidad op.</th></tr></thead>
        <tbody>${pr.meses.map((m) => `<tr><td>${nombreMes(m.mes)}</td><td class="r num">${money(m.ingresos)}</td><td class="r num">${money(m.costoVentas)}</td>
          <td class="r num">${money(m.gastosOp)}</td><td class="r num ${signo(m.utilidadOp)}">${money(m.utilidadOp)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  // Simulador
  const prods = filtrarNeg(S.data.productos).filter((p) => p.activo !== false);
  const ultimos3 = C.mesesEntre(C.sumarMeses(mesActual(), -3), C.sumarMeses(mesActual(), -1)).map((m) => mensual.get(m)).filter(Boolean);
  const gastoProm = ultimos3.length ? C.r2(ultimos3.reduce((a, f) => a + f.gastosOp, 0) / ultimos3.length) : 0;
  if (S.sim.gastosOp === null) S.sim.gastosOp = gastoProm;
  if (S.sim.inversion === null) S.sim.inversion = inv.pendiente;

  return `
  <h2>Proyección y rentabilidad</h2>
  <div class="panel"><h3>Automática · próximos 6 meses</h3>${auto}</div>
  <div class="panel">
    <h3>Simulador: ¿y si vendo…?</h3>
    <p class="suave" style="margin-top:0">Pon cuántas unidades por mes crees vender. Precio y costo salen del catálogo (puedes ajustarlos aquí sin cambiar el catálogo).</p>
    ${prods.length ? `<div class="tabla-scroll"><table id="sim-tabla">
      <thead><tr><th>Producto</th>${S.negocio ? '' : '<th>Negocio</th>'}<th class="r">Uds/mes</th><th class="r">Precio</th><th class="r">Costo</th><th class="r">Margen/mes</th></tr></thead>
      <tbody>${prods.map((p) => {
        const f = infoProducto(p), s = S.sim.cantidades[p.id] || { q: 0, precio: f.precio, costo: f.costo };
        return `<tr data-sim="${p.id}"><td>${esc(p.nombre)}</td>${S.negocio ? '' : `<td><small>${esc(nombreNeg(p.negocio_id))}</small></td>`}
          <td class="r"><input type="number" min="0" step="1" data-s="q" value="${s.q}" style="width:80px"></td>
          <td class="r"><input type="number" min="0" step="0.01" data-s="precio" value="${s.precio}" style="width:95px"></td>
          <td class="r"><input type="number" min="0" step="0.01" data-s="costo" value="${s.costo}" style="width:95px"></td>
          <td class="r num" data-s="margen"></td></tr>`;
      }).join('')}</tbody></table></div>`
    : '<p class="error-txt">Crea productos en Catálogo para usar el simulador.</p>'}
    <div class="campos" style="margin-top:1rem">
      <label class="campo">Gastos operativos fijos / mes ($) <input type="number" id="sim-gastos" min="0" step="0.01" value="${S.sim.gastosOp}"></label>
      <label class="campo">Inversión a recuperar ($) <input type="number" id="sim-inv" min="0" step="0.01" value="${S.sim.inversion}"></label>
      ${['Pesimista', 'Base', 'Optimista'].map((n, i) => `<label class="campo">Factor ${n} <input type="number" min="0" step="0.05" data-factor="${i}" value="${S.sim.factores[i]}"></label>`).join('')}
    </div>
    <p class="nota">Gastos por defecto = promedio de tus últimos 3 meses cerrados (${money(gastoProm)}). Inversión por defecto = lo que falta recuperar del equipo registrado. Factor 0.6 = vendes 60% de lo planeado.</p>
    <div id="sim-res" style="margin-top:1rem"></div>
  </div>`;
}

function mProyeccion(v) {
  const mensual = mensualActual();
  const pr = C.proyeccionAuto(mensual, mesActual(), 6, 6, S.metodoProy);
  $('#metodo-proy', v)?.addEventListener('change', (e) => { S.metodoProy = e.target.value || null; render(); });
  if (pr.metodo !== 'sin-datos') {
    const hist = pr.base.map((m) => mensual.get(m) || C.sumar([]));
    const labels = [...pr.base, ...pr.meses.map((m) => m.mes)].map(nombreMes);
    S.charts.p = graficoMensual($('#ch-proy', v), labels,
      [...hist.map((h) => h.ingresos), ...pr.meses.map((m) => m.ingresos)],
      [...hist.map((h) => C.r2(h.costoVentas + h.gastosOp)), ...pr.meses.map((m) => C.r2(m.costoVentas + m.gastosOp))],
      [...hist.map((h) => h.utilidadOp), ...pr.meses.map((m) => m.utilidadOp)], pr.base.length);
  }
  const prods = new Map(S.data.productos.map((p) => [p.id, p]));
  const calcular = () => {
    $$('[data-sim]', v).forEach((r) => {
      const s = { q: num($('[data-s=q]', r).value), precio: num($('[data-s=precio]', r).value), costo: num($('[data-s=costo]', r).value) };
      S.sim.cantidades[r.dataset.sim] = s;
      $('[data-s=margen]', r).textContent = money(s.q * (s.precio - s.costo));
    });
    S.sim.gastosOp = num($('#sim-gastos', v).value);
    S.sim.inversion = num($('#sim-inv', v).value);
    $$('[data-factor]', v).forEach((i) => (S.sim.factores[+i.dataset.factor] = num(i.value)));
    const lineas = Object.entries(S.sim.cantidades).filter(([id, s]) => prods.has(id) && s.q > 0)
      .map(([id, s]) => ({ nombre: prods.get(id).nombre, cantidad: s.q, precio: s.precio, costo: s.costo }));
    const out = $('#sim-res', v);
    if (!lineas.length) { out.innerHTML = '<p class="suave">Pon al menos una cantidad mayor a 0.</p>'; return; }
    const r = C.simular(lineas, S.sim.gastosOp, S.sim.inversion,
      ['Pesimista', 'Base', 'Optimista'].map((n, i) => ({ nombre: n, factor: S.sim.factores[i] })));
    const base = r.escenarios[1];
    out.innerHTML = `
      <div class="veredicto ${base.rentable ? 'si' : 'no'}" style="margin-bottom:1rem">
        <b>${base.rentable ? '✔ Sí sale rentable' : '✖ No sale rentable'} en el escenario base</b><br>
        ${base.rentable ? `Ganas <b class="num">${money(base.utilidadOp)}</b>/mes (${money(base.utilidadAnual)}/año).` : `Pierdes <b class="num">${money(-base.utilidadOp)}</b>/mes.`}
        Margen promedio por unidad: <b class="num">${money(r.margenUnitProm)}</b>.
        ${Number.isFinite(r.equilibrioUnidades) ? `Necesitas vender <b>${r.equilibrioUnidades} uds/mes</b> con esta mezcla para cubrir los gastos fijos.` : 'Con margen ≤ 0 no hay punto de equilibrio: sube precios o baja costos.'}
      </div>
      <div class="grid g3">${r.escenarios.map((e) => `<div class="escenario">
        <div class="fila entre"><b>${e.nombre}</b><span class="chip ${e.rentable ? 'Entregado' : 'Cancelado'}" style="text-decoration:none">${e.rentable ? 'Rentable' : 'Pérdida'}</span></div>
        <dl>
          <dt>Unidades/mes</dt><dd>${e.unidades}</dd>
          <dt>Ingresos</dt><dd>${money(e.ingresos)}</dd>
          <dt>Costo vendido</dt><dd>${money(e.costoVentas)}</dd>
          <dt>Margen bruto</dt><dd>${money(e.margenBruto)} · ${pct(e.margenPct)}</dd>
          <dt>Gastos fijos</dt><dd>${money(e.gastosOp)}</dd>
          <dt><b>Utilidad/mes</b></dt><dd class="${signo(e.utilidadOp)}"><b>${money(e.utilidadOp)}</b></dd>
          <dt>Utilidad/año</dt><dd class="${signo(e.utilidadAnual)}">${money(e.utilidadAnual)}</dd>
          <dt>Recupera inversión</dt><dd>${S.sim.inversion <= 0 ? '—' : e.mesesRecuperar === Infinity ? 'nunca' : e.mesesRecuperar + ' meses'}</dd>
        </dl></div>`).join('')}</div>`;
  };
  v.oninput = calcular;
  calcular();
}

// ======================================================================
// AJUSTES
// ======================================================================
function vAjustes() {
  return `<h2>Ajustes</h2>
  <div class="panel">
    <div class="fila entre"><h3 style="margin:0">Negocios</h3><button class="mini primario" id="nuevo-neg">+ Negocio</button></div>
    <table style="margin-top:.5rem"><thead><tr><th>Negocio</th><th class="r">Precio sugerido</th><th></th></tr></thead><tbody>
    ${S.data.negocios.map((n) => `<tr><td><span class="punto" style="background:${esc(n.color)}"></span>${esc(n.nombre)}</td>
      <td class="r num">costo × ${Number(n.multiplicador_precio)}</td>
      <td class="r"><button class="mini" data-editar-neg="${n.id}">Editar</button></td></tr>`).join('')}
    </tbody></table>
  </div>
  <div class="panel">
    <h3>Respaldo</h3>
    <p class="suave" style="margin-top:0">Descarga todos tus datos en un archivo JSON. Sirve también para pasar del modo local a Supabase.</p>
    <div class="fila"><button id="exportar">Descargar respaldo</button>
      <label class="btn" style="display:inline-block">Importar respaldo<input type="file" id="importar" accept="application/json" hidden></label>
      <button id="csv">Ventas en CSV (Excel)</button></div>
  </div>
  <div class="panel">
    <h3>Conexión</h3>
    <p style="margin-top:0">${S.db.modo === 'local' ? '<b>Modo local</b>: los datos solo existen en este navegador.' : `<b>Supabase</b> · sesión: ${esc(S.email)}`}</p>
    <div class="fila">${S.db.modo === 'supabase' ? '<button id="salir">Cerrar sesión</button>' : ''}<button id="cambiar-con">Cambiar conexión</button></div>
  </div>`;
}

function mAjustes(v) {
  $('#nuevo-neg', v).onclick = () => formNegocio();
  v.onclick = (e) => { const x = e.target.closest('[data-editar-neg]'); if (x) formNegocio(S.data.negocios.find((n) => n.id === x.dataset.editarNeg)); };
  $('#exportar', v).onclick = () => {
    const blob = new Blob([JSON.stringify({ version: 1, exportado: new Date().toISOString(), ...S.data }, null, 2)], { type: 'application/json' });
    descargar(blob, `retrobox-finanzas-${hoy()}.json`);
  };
  $('#csv', v).onclick = () => {
    const filas = [['fecha', 'negocio', 'estado', 'metodo_pago', 'producto', 'cantidad', 'precio_unit', 'costo_unit', 'subtotal', 'costo_total', 'margen', 'descuento_venta', 'notas']];
    for (const vt of [...S.data.ventas].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
      for (const it of vt.items || []) {
        filas.push([vt.fecha, nombreNeg(vt.negocio_id), vt.estado, vt.metodo_pago || '', it.nombre, it.cantidad, it.precio_unit, it.costo_unit,
          C.r2(it.cantidad * it.precio_unit), C.r2(it.cantidad * it.costo_unit), C.r2(it.cantidad * (it.precio_unit - it.costo_unit)), vt.descuento || 0, vt.notas || '']);
      }
    }
    const csv = '﻿' + filas.map((f) => f.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    descargar(new Blob([csv], { type: 'text/csv' }), `ventas-${hoy()}.csv`);
  };
  $('#importar', v).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.negocios)) throw new Error('El archivo no es un respaldo válido');
      if (!(await confirmar(`¿Importar ${data.ventas?.length || 0} ventas, ${data.gastos?.length || 0} gastos y ${data.productos?.length || 0} productos? Se AGREGAN a lo que ya tienes.`))) return;
      await importarRespaldo(S.db, data); await cargarTodo(); pintarSelectorNegocio(); render(); toast('Respaldo importado');
    } catch (err) { toast('Error: ' + err.message, true); }
  };
  $('#salir', v)?.addEventListener('click', async () => { await S.db.salir(); iniciar(); });
  $('#cambiar-con', v).onclick = () => { borrarConfig(); mostrarConfiguracion(); };
}

function descargar(blob, nombre) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function formNegocio(n = null) {
  abrirModal(`<h2>${n ? 'Editar negocio' : 'Nuevo negocio'}</h2>
    <div class="campos">
      <label class="campo" style="grid-column: span 2">Nombre <input name="nombre" value="${esc(n?.nombre || '')}" required></label>
      <label class="campo">Precio sugerido = costo × <input type="number" name="mult" min="1" step="0.05" value="${n?.multiplicador_precio ?? 2}" required></label>
      <label class="campo">Color <input type="color" name="color" value="${esc(n?.color || '#5b8def')}" style="height:42px;padding:.2rem"></label>
    </div>
    <p class="nota">Multiplicador 2 = vendes al doble del costo = 50% de margen sobre el precio.</p>
    ${acciones()}`,
  async (form) => {
    const fd = new FormData(form);
    const ok = await guardar('negocios', { nombre: fd.get('nombre').trim(), multiplicador_precio: num(fd.get('mult')), color: fd.get('color') }, n?.id);
    pintarSelectorNegocio(); return ok;
  });
}

// ======================================================================
iniciar();
