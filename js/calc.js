// Cálculos financieros puros (sin DOM) — se pueden probar con node.

export const ESTADOS_COBRADOS = ['Pagado', 'Entregado'];
export const CAT_INVERSION = 'Equipo / inversión';

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const mesDe = (fecha) => String(fecha).slice(0, 7); // 'YYYY-MM'

export function indexar(lista) {
  const m = new Map();
  for (const x of lista) m.set(x.id, x);
  return m;
}

// Costo unitario de un producto = Σ(cantidad × costo del insumo) + costo extra
export function costoProducto(prod, insumosById) {
  let c = Number(prod.costo_extra) || 0;
  for (const comp of prod.componentes || []) {
    const ins = insumosById.get(comp.insumo_id);
    if (ins) c += (Number(comp.cantidad) || 0) * (Number(ins.costo_unit) || 0);
  }
  return r2(c);
}

export function precioSugerido(costo, negocio) {
  const mult = Number(negocio?.multiplicador_precio) || 2;
  return r2(costo * mult);
}

export function precioProducto(prod, costo, negocio) {
  const p = prod.precio_venta;
  return p === null || p === undefined || p === '' ? precioSugerido(costo, negocio) : r2(p);
}

export function totalesVenta(v) {
  let ingreso = 0, costo = 0, unidades = 0;
  for (const it of v.items || []) {
    const q = Number(it.cantidad) || 0;
    ingreso += q * (Number(it.precio_unit) || 0);
    costo += q * (Number(it.costo_unit) || 0);
    unidades += q;
  }
  ingreso -= Number(v.descuento) || 0;
  return { ingreso: r2(ingreso), costo: r2(costo), margen: r2(ingreso - costo), unidades };
}

export const cobrada = (v) => ESTADOS_COBRADOS.includes(v.estado);

function vacio() {
  return { ingresos: 0, costoVentas: 0, margenBruto: 0, gastosOp: 0, inversion: 0,
           utilidadOp: 0, flujo: 0, unidades: 0, pendientes: 0, numVentas: 0 };
}

// Agrupa por mes. Solo ventas Pagado/Entregado cuentan como ingreso;
// las Cotizadas se suman aparte como "pendientes".
export function resumenMensual(ventas, gastos, negocioId = null) {
  const meses = new Map();
  const get = (m) => { if (!meses.has(m)) meses.set(m, vacio()); return meses.get(m); };
  for (const v of ventas) {
    if (negocioId && v.negocio_id !== negocioId) continue;
    const t = totalesVenta(v), row = get(mesDe(v.fecha));
    if (cobrada(v)) {
      row.ingresos += t.ingreso; row.costoVentas += t.costo;
      row.unidades += t.unidades; row.numVentas += 1;
    } else if (v.estado === 'Cotizado') {
      row.pendientes += t.ingreso;
    }
  }
  for (const g of gastos) {
    if (negocioId && g.negocio_id !== negocioId) continue;
    const row = get(mesDe(g.fecha));
    if (g.categoria === CAT_INVERSION) row.inversion += Number(g.monto) || 0;
    else row.gastosOp += Number(g.monto) || 0;
  }
  for (const row of meses.values()) {
    for (const k of Object.keys(row)) if (k !== 'unidades' && k !== 'numVentas') row[k] = r2(row[k]);
    row.margenBruto = r2(row.ingresos - row.costoVentas);
    row.utilidadOp = r2(row.margenBruto - row.gastosOp);
    row.flujo = r2(row.utilidadOp - row.inversion);
  }
  return new Map([...meses.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function sumar(filas) {
  const s = vacio();
  for (const f of filas) for (const k of Object.keys(s)) s[k] += f[k];
  for (const k of Object.keys(s)) if (k !== 'unidades' && k !== 'numVentas') s[k] = r2(s[k]);
  return s;
}

export function mesesEntre(desde, hasta) { // inclusive, 'YYYY-MM'
  const out = [];
  let [y, m] = desde.split('-').map(Number);
  const [y2, m2] = hasta.split('-').map(Number);
  while (y < y2 || (y === y2 && m <= m2)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

export function sumarMeses(ym, n) {
  let [y, m] = ym.split('-').map(Number);
  m += n;
  while (m > 12) { m -= 12; y++; }
  while (m < 1) { m += 12; y--; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

// Regresión lineal simple y = a + b·x
export function regresion(ys) {
  const n = ys.length;
  const xm = (n - 1) / 2, ym = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  ys.forEach((y, x) => { num += (x - xm) * (y - ym); den += (x - xm) ** 2; });
  const b = den ? num / den : 0;
  return { a: ym - b * xm, b };
}

// Proyección automática con meses COMPLETOS (el mes en curso se excluye porque está incompleto).
// ≥3 meses: tendencia lineal; 1–2 meses: promedio; 0: sin datos.
export function proyeccionAuto(mensual, mesActual, horizonte = 6, ventana = 6, forzar = null) {
  const primero = mensual.size ? [...mensual.keys()][0] : null;
  const ultimoCompleto = sumarMeses(mesActual, -1);
  if (!primero || primero > ultimoCompleto) {
    return { metodo: 'sin-datos', base: [], meses: [] };
  }
  let base = mesesEntre(primero, ultimoCompleto).slice(-ventana);
  const filas = base.map((m) => mensual.get(m) || vacio());
  const series = {
    ingresos: filas.map((f) => f.ingresos),
    costoVentas: filas.map((f) => f.costoVentas),
    gastosOp: filas.map((f) => f.gastosOp),
  };
  const metodo = base.length >= 3 && forzar !== 'promedio' ? 'tendencia' : 'promedio';
  const proyectar = (ys, i) => {
    if (metodo === 'promedio') return ys.reduce((a, b) => a + b, 0) / ys.length;
    const { a, b } = regresion(ys);
    return Math.max(0, a + b * (ys.length + i));
  };
  // El costo de ventas se proyecta como % del ingreso (más estable que su propia tendencia)
  const totI = series.ingresos.reduce((a, b) => a + b, 0);
  const totC = series.costoVentas.reduce((a, b) => a + b, 0);
  const ratioCosto = totI > 0 ? totC / totI : 0;
  const meses = [];
  for (let i = 0; i < horizonte; i++) {
    const ingresos = r2(proyectar(series.ingresos, i));
    const costoVentas = r2(ingresos * ratioCosto);
    const gastosOp = r2(proyectar(series.gastosOp, i));
    const margenBruto = r2(ingresos - costoVentas);
    meses.push({ mes: sumarMeses(mesActual, i), ingresos, costoVentas, gastosOp,
                 margenBruto, utilidadOp: r2(margenBruto - gastosOp) });
  }
  return { metodo, base, ratioCosto, meses };
}

// Inversión total vs utilidad operativa acumulada (todo el histórico)
export function estadoInversion(mensual) {
  const t = sumar([...mensual.values()]);
  const recuperado = Math.max(0, t.utilidadOp);
  const pendiente = r2(Math.max(0, t.inversion - recuperado));
  const pct = t.inversion > 0 ? Math.min(100, (recuperado / t.inversion) * 100) : 100;
  return { inversion: t.inversion, utilidadAcum: t.utilidadOp, pendiente, pct: r2(pct) };
}

export function mesesParaRecuperar(pendiente, utilidadMensual) {
  if (pendiente <= 0) return 0;
  if (utilidadMensual <= 0) return Infinity;
  return Math.ceil(pendiente / utilidadMensual);
}

// Simulador: lineas = [{nombre, cantidad, precio, costo}], escenarios = [{nombre, factor}]
export function simular(lineas, gastosOpMensual, inversionPendiente, escenarios) {
  const unidadesBase = lineas.reduce((a, l) => a + (Number(l.cantidad) || 0), 0);
  const ingresoBase = lineas.reduce((a, l) => a + l.cantidad * l.precio, 0);
  const costoBase = lineas.reduce((a, l) => a + l.cantidad * l.costo, 0);
  const margenUnitProm = unidadesBase > 0 ? (ingresoBase - costoBase) / unidadesBase : 0;
  const equilibrioUnidades = margenUnitProm > 0 ? Math.ceil(gastosOpMensual / margenUnitProm) : Infinity;
  return {
    margenUnitProm: r2(margenUnitProm),
    equilibrioUnidades,
    escenarios: escenarios.map((e) => {
      const ingresos = r2(ingresoBase * e.factor);
      const costoVentas = r2(costoBase * e.factor);
      const margenBruto = r2(ingresos - costoVentas);
      const utilidadOp = r2(margenBruto - gastosOpMensual);
      return {
        ...e, unidades: r2(unidadesBase * e.factor), ingresos, costoVentas, margenBruto,
        margenPct: ingresos > 0 ? r2((margenBruto / ingresos) * 100) : 0,
        gastosOp: r2(gastosOpMensual), utilidadOp, utilidadAnual: r2(utilidadOp * 12),
        rentable: utilidadOp > 0,
        mesesRecuperar: mesesParaRecuperar(inversionPendiente, utilidadOp),
      };
    }),
  };
}

// Ranking de productos vendidos (solo cobrados)
export function rankingProductos(ventas, negocioId = null) {
  const m = new Map();
  for (const v of ventas) {
    if (!cobrada(v) || (negocioId && v.negocio_id !== negocioId)) continue;
    for (const it of v.items || []) {
      const k = it.nombre || '(sin nombre)';
      const r = m.get(k) || { nombre: k, unidades: 0, ingresos: 0, costo: 0 };
      const q = Number(it.cantidad) || 0;
      r.unidades += q; r.ingresos += q * it.precio_unit; r.costo += q * it.costo_unit;
      m.set(k, r);
    }
  }
  return [...m.values()].map((r) => ({ ...r, ingresos: r2(r.ingresos), costo: r2(r.costo),
    margen: r2(r.ingresos - r.costo), margenPct: r.ingresos > 0 ? r2((r.ingresos - r.costo) / r.ingresos * 100) : 0 }))
    .sort((a, b) => b.margen - a.margen);
}
