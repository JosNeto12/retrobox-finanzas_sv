// Capa de datos: Supabase (en línea, sincronizado) o modo local (solo este navegador).

export const TABLAS = ['negocios', 'insumos', 'productos', 'ventas', 'gastos'];
const CFG_KEY = 'rbf_config';

function lsGet(k, def) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; }
}
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

export function leerConfig() {
  const archivo = window.RBF_CONFIG || {};
  const local = lsGet(CFG_KEY, {});
  return {
    url: local.url || archivo.SUPABASE_URL || '',
    key: local.key || archivo.SUPABASE_ANON_KEY || '',
    modo: local.modo || (archivo.SUPABASE_URL ? 'supabase' : ''),
  };
}
export function guardarConfig(cfg) { lsSet(CFG_KEY, cfg); }
export function borrarConfig() { try { localStorage.removeItem(CFG_KEY); } catch {} }

const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

// ---------- Modo local ----------
class LocalDB {
  constructor() { this.modo = 'local'; }
  async sesion() { return { email: 'modo local' }; }
  async list(t) { return lsGet('rbf_local_' + t, []); }
  async insert(t, row) {
    const all = await this.list(t);
    const nuevo = { id: uid(), creado: new Date().toISOString(), ...row };
    all.push(nuevo); lsSet('rbf_local_' + t, all); return nuevo;
  }
  async update(t, id, patch) {
    const all = await this.list(t);
    const i = all.findIndex((x) => x.id === id);
    if (i < 0) throw new Error('No encontrado');
    all[i] = { ...all[i], ...patch }; lsSet('rbf_local_' + t, all); return all[i];
  }
  async remove(t, id) {
    lsSet('rbf_local_' + t, (await this.list(t)).filter((x) => x.id !== id));
  }
  async salir() {}
}

// ---------- Supabase ----------
class SupaDB {
  constructor(url, key) {
    this.modo = 'supabase';
    this.sb = window.supabase.createClient(url, key, { auth: { persistSession: true } });
  }
  async sesion() {
    const { data } = await this.sb.auth.getSession();
    return data.session ? { email: data.session.user.email } : null;
  }
  async login(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message === 'Invalid login credentials'
      ? 'Correo o contraseña incorrectos' : error.message);
  }
  async salir() { await this.sb.auth.signOut(); }
  async list(t) {
    const { data, error } = await this.sb.from(t).select('*').order('creado', { ascending: true });
    if (error) throw new Error(`${t}: ${error.message}`);
    return data;
  }
  async insert(t, row) {
    const limpio = { ...row }; delete limpio.id; delete limpio.user_id; delete limpio.creado;
    const { data, error } = await this.sb.from(t).insert(limpio).select().single();
    if (error) throw new Error(error.message);
    return data;
  }
  async update(t, id, patch) {
    const limpio = { ...patch }; delete limpio.id; delete limpio.user_id; delete limpio.creado;
    const { data, error } = await this.sb.from(t).update(limpio).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  }
  async remove(t, id) {
    const { error } = await this.sb.from(t).delete().eq('id', id);
    if (error) throw new Error(error.message);
  }
}

export function crearDB(cfg) {
  if (cfg.modo === 'local') return new LocalDB();
  if (cfg.modo === 'supabase' && cfg.url && cfg.key) return new SupaDB(cfg.url, cfg.key);
  return null;
}

// Copia el contenido de un respaldo JSON a la base actual, re-mapeando los IDs.
export async function importarRespaldo(db, respaldo) {
  const mapa = new Map();
  const nuevoId = (viejo) => mapa.get(viejo) || viejo;
  for (const n of respaldo.negocios || []) {
    const { id, user_id, creado, ...resto } = n;
    const x = await db.insert('negocios', resto); mapa.set(id, x.id);
  }
  for (const i of respaldo.insumos || []) {
    const { id, user_id, creado, ...resto } = i;
    const x = await db.insert('insumos', { ...resto, negocio_id: nuevoId(resto.negocio_id) });
    mapa.set(id, x.id);
  }
  for (const p of respaldo.productos || []) {
    const { id, user_id, creado, ...resto } = p;
    const comps = (resto.componentes || []).map((c) => ({ ...c, insumo_id: nuevoId(c.insumo_id) }));
    const x = await db.insert('productos', { ...resto, componentes: comps, negocio_id: nuevoId(resto.negocio_id) });
    mapa.set(id, x.id);
  }
  for (const t of ['ventas', 'gastos']) {
    for (const r of respaldo[t] || []) {
      const { id, user_id, creado, ...resto } = r;
      if (resto.items) resto.items = resto.items.map((it) => ({ ...it, producto_id: it.producto_id ? nuevoId(it.producto_id) : null }));
      await db.insert(t, { ...resto, negocio_id: nuevoId(resto.negocio_id) });
    }
  }
}
