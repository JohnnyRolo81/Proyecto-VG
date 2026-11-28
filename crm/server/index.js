import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db from './db.js';
import { CATALOG } from './catalog.js';

const PORT = process.env.PORT || 4000;
// Define JWT_SECRET en producción; en desarrollo se genera uno por arranque.
const SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const STAGES = ['nuevo', 'contactado', 'propuesta', 'ganado', 'perdido'];

const app = express();
app.use(cors());
app.use(express.json());

const wrap = (fn) => (req, res) => {
  try { fn(req, res); } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'Ya existe un registro con esos datos' });
    console.error(e);
    res.status(500).json({ error: 'Error interno' });
  }
};
const sign = (u) => jwt.sign({ id: u.id, role: u.role }, SECRET, { expiresIn: '8h' });
const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, role: u.role, role_label: customLabels[u.role] ?? null,
  created_at: u.created_at, permissions: permsOf(u.role),
});
const bearer = (req) => (req.headers.authorization || '').replace('Bearer ', '');

// ---------- Niveles de acceso y permisos por elemento ----------
// Niveles de fábrica (de menor a mayor): viewer < user < manager < admin. El admin siempre lo puede todo.
// Además el admin puede crear niveles propios (tabla roles); cada nivel tiene sus permisos independientes.
const LEVEL = { viewer: 1, user: 2, manager: 3, admin: 4 };
const BUILTIN = Object.keys(LEVEL);
let ROLES = BUILTIN; // claves de todos los niveles, en orden de columnas: de fábrica, personalizados y admin al final
let customLabels = {}; // clave -> nombre visible de los niveles personalizados
function loadRoles() {
  const custom = db.prepare('SELECT key,label FROM roles ORDER BY created_at, rowid').all();
  customLabels = Object.fromEntries(custom.map((r) => [r.key, r.label]));
  ROLES = ['viewer', 'user', 'manager', ...custom.map((r) => r.key), 'admin'];
}
const roleList = () => ROLES.map((key) => ({ key, label: customLabels[key] ?? null, builtin: BUILTIN.includes(key) }));
loadRoles();

// Catálogo (ver catalog.js): acciones sobre los datos y elementos de la interfaz, activables por rol.
const KEYS = new Set(CATALOG.map((p) => p.key));
// Estos permisos son solo del admin y no se pueden conceder: evitarían una escalada de privilegios
// (p. ej. alguien con "editar usuarios" podría ascenderse a admin).
const LOCKED = new Set(['users.view', 'users.create', 'users.edit', 'users.delete', 'access.manage']);

// Valores de fábrica: viewer solo ve, user crea/edita, manager además borra, el visor de BD queda solo para admin.
function defaultAllowed(role, perm) {
  if (role === 'admin') return true;
  if (perm.startsWith('ui.')) return true; // elementos de interfaz: visibles por defecto; el admin decide qué quitar
  if (!(role in LEVEL)) return false; // niveles personalizados: acciones apagadas hasta que el admin las active
  if (LOCKED.has(perm) || perm === 'db.view') return false;
  const action = perm.split('.')[1];
  const needed = action === 'view' ? 1 : action === 'delete' ? 3 : 2;
  return LEVEL[role] >= needed;
}
function seedDefaults(overwrite = false) {
  db.exec('BEGIN');
  try {
    // "Restaurar de fábrica" solo toca los niveles de fábrica; los niveles creados por el admin no se modifican.
    if (overwrite) db.exec("DELETE FROM role_permissions WHERE role IN ('viewer','user','manager')");
    const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role,permission,allowed) VALUES (?,?,?)');
    for (const role of ROLES.filter((r) => r !== 'admin')) {
      for (const { key } of CATALOG) ins.run(role, key, defaultAllowed(role, key) ? 1 : 0);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

let permCache = {};
function loadPerms() {
  const next = Object.fromEntries(ROLES.map((r) => [r, new Set()]));
  for (const row of db.prepare('SELECT role,permission FROM role_permissions WHERE allowed=1').all()) {
    if (next[row.role] && KEYS.has(row.permission) && !LOCKED.has(row.permission)) next[row.role].add(row.permission);
  }
  permCache = next;
}
const can = (role, perm) => role === 'admin' || !!permCache[role]?.has(perm);
const permsOf = (role) => (role === 'admin' ? CATALOG.map((p) => p.key) : [...(permCache[role] || [])]);
seedDefaults();
loadPerms();

// El rol se lee de la base de datos en cada petición: un cambio de rol o un borrado de usuario aplica de inmediato.
function auth(req, res, next) {
  try {
    const p = jwt.verify(bearer(req), SECRET);
    const u = db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(p.id);
    if (!u) throw new Error('usuario inexistente');
    req.user = u;
    next();
  } catch { res.status(401).json({ error: 'No autorizado' }); }
}
const needs = (perm) => (req, res, next) =>
  can(req.user.role, perm) ? next() : res.status(403).json({ error: 'Permisos insuficientes' });
const adminCount = () => db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin'").get().c;

// ---------- Auth ----------
app.get('/api/auth/status', wrap((req, res) => {
  res.json({ needsSetup: db.prepare('SELECT COUNT(*) c FROM users').get().c === 0 });
}));

// Solo sirve para crear el primer usuario (admin). Después, los usuarios los gestiona un admin en /api/users.
app.post('/api/auth/register', wrap((req, res) => {
  const { name, email, password } = req.body;
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) {
    return res.status(403).json({ error: 'Registro cerrado: un admin debe crear los usuarios' });
  }
  if (!name || !email || !password || password.length < 6) {
    return res.status(400).json({ error: 'Nombre, email y contraseña (mín. 6) requeridos' });
  }
  const r = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
    .run(name, email.toLowerCase(), bcrypt.hashSync(password, 10), 'admin');
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
  res.status(201).json({ token: sign(user), user: publicUser(user) });
}));

// ---------- Gestión de usuarios (solo admin) ----------
const userCols = 'id,name,email,role,created_at';
app.get('/api/users', auth, needs('users.view'), wrap((req, res) => {
  res.json(db.prepare(`SELECT ${userCols} FROM users ORDER BY id`).all());
}));

app.post('/api/users', auth, needs('users.create'), wrap((req, res) => {
  const { name, email, password, role = 'user' } = req.body;
  if (!name || !email || !password || password.length < 6) {
    return res.status(400).json({ error: 'Nombre, email y contraseña (mín. 6) requeridos' });
  }
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rol inválido' });
  const r = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
    .run(name, email.toLowerCase(), bcrypt.hashSync(password, 10), role);
  res.status(201).json(db.prepare(`SELECT ${userCols} FROM users WHERE id=?`).get(r.lastInsertRowid));
}));

app.put('/api/users/:id', auth, needs('users.edit'), wrap((req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'No encontrado' });
  const { name, role, password } = req.body;
  if (role !== undefined) {
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rol inválido' });
    if (target.role === 'admin' && role !== 'admin' && adminCount() <= 1) {
      return res.status(400).json({ error: 'Debe quedar al menos un admin' });
    }
  }
  if (password !== undefined && password.length < 6) return res.status(400).json({ error: 'Contraseña mínima de 6 caracteres' });
  db.prepare('UPDATE users SET name=?, role=?, password_hash=? WHERE id=?').run(
    name ?? target.name, role ?? target.role, password ? bcrypt.hashSync(password, 10) : target.password_hash, target.id);
  res.json(db.prepare(`SELECT ${userCols} FROM users WHERE id=?`).get(target.id));
}));

app.delete('/api/users/:id', auth, needs('users.delete'), wrap((req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'No encontrado' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta' });
  if (target.role === 'admin' && adminCount() <= 1) return res.status(400).json({ error: 'Debe quedar al menos un admin' });
  db.prepare('DELETE FROM users WHERE id=?').run(target.id);
  res.status(204).end();
}));

app.post('/api/auth/login', wrap((req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').toLowerCase());
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/api/auth/me', auth, wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (u) res.json(publicUser(u)); else res.status(401).json({ error: 'No autorizado' });}));

// ---------- CRUD genérico ----------
function crud(path, table, fields, { select, order = `${table}.id DESC`, validate, defaults = {} } = {}) {
  const sel = select || `SELECT * FROM ${table}`;
  app.get(`/api/${path}`, auth, needs(`${path}.view`), wrap((req, res) => res.json(db.prepare(`${sel} ORDER BY ${order}`).all())));
  app.post(`/api/${path}`, auth, needs(`${path}.create`), wrap((req, res) => {
    const err = validate?.(req.body);
    if (err) return res.status(400).json({ error: err });
    const r = db.prepare(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`)
      .run(...fields.map((f) => req.body[f] ?? defaults[f] ?? null));
    res.status(201).json(db.prepare(`${sel} WHERE ${table}.id=?`).get(r.lastInsertRowid));
  }));
  app.put(`/api/${path}/:id`, auth, needs(`${path}.edit`), wrap((req, res) => {
    const err = validate?.(req.body, true);
    if (err) return res.status(400).json({ error: err });
    const keys = fields.filter((f) => f in req.body);
    if (!keys.length) return res.status(400).json({ error: 'Sin cambios' });
    const r = db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`)
      .run(...keys.map((k) => req.body[k]), req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'No encontrado' });
    res.json(db.prepare(`${sel} WHERE ${table}.id=?`).get(req.params.id));
  }));
  app.delete(`/api/${path}/:id`, auth, needs(`${path}.delete`), wrap((req, res) => {
    const r = db.prepare(`DELETE FROM ${table} WHERE id=?`).run(req.params.id);
    if (r.changes) res.status(204).end(); else res.status(404).json({ error: 'No encontrado' });
  }));
}

crud('contacts', 'contacts', ['name', 'email', 'phone', 'company', 'notes'], {
  validate: (b, partial) => (!partial && !b.name ? 'El nombre es requerido' : null),
});
crud('deals', 'deals', ['title', 'amount', 'stage', 'contact_id'], {
  select: 'SELECT deals.*, contacts.name AS contact_name FROM deals LEFT JOIN contacts ON contacts.id = deals.contact_id',
  defaults: { amount: 0, stage: 'nuevo' },
  validate: (b, partial) => {
    if (!partial && !b.title) return 'El título es requerido';
    if (b.stage && !STAGES.includes(b.stage)) return 'Etapa inválida';
    return null;
  },
});
crud('tasks', 'tasks', ['title', 'due_date', 'done', 'contact_id'], {
  select: 'SELECT tasks.*, contacts.name AS contact_name FROM tasks LEFT JOIN contacts ON contacts.id = tasks.contact_id',
  defaults: { done: 0 },
  order: 'tasks.done ASC, tasks.due_date IS NULL, tasks.due_date ASC',
  validate: (b, partial) => (!partial && !b.title ? 'El título es requerido' : null),
});

// ---------- Visor de base de datos (solo admin, solo lectura) ----------
const HIDDEN_COLS = new Set(['password_hash']);
const VIEW_TABLES = ['users', 'contacts', 'deals', 'tasks']; // lista fija: el nombre nunca viene del cliente directamente
const viewCols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).filter((n) => !HIDDEN_COLS.has(n));

app.get('/api/db', auth, needs('db.view'), wrap((req, res) => {
  res.json(VIEW_TABLES.map((name) => ({
    name,
    count: db.prepare(`SELECT COUNT(*) c FROM ${name}`).get().c,
    columns: viewCols(name),
  })));
}));

app.get('/api/db/:table', auth, needs('db.view'), wrap((req, res) => {
  const name = VIEW_TABLES.find((t) => t === req.params.table);
  if (!name) return res.status(404).json({ error: 'Tabla no encontrada' });
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const columns = viewCols(name);
  // Búsqueda opcional: texto en cualquiera de las columnas visibles (parametrizada).
  const q = String(req.query.q || '').trim().slice(0, 100);
  const where = q ? ` WHERE ${columns.map((c) => `CAST(${c} AS TEXT) LIKE ?`).join(' OR ')}` : '';
  const like = q ? columns.map(() => `%${q}%`) : [];
  res.json({
    name, columns, limit, offset,
    total: db.prepare(`SELECT COUNT(*) c FROM ${name}${where}`).get(...like).c,
    rows: db.prepare(`SELECT ${columns.join(',')} FROM ${name}${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...like, limit, offset),
  });
}));

// ---------- Panel de control de acceso ----------
const accessState = () => {
  const counts = Object.fromEntries(db.prepare('SELECT role, COUNT(*) c FROM users GROUP BY role').all().map((r) => [r.role, r.c]));
  return {
    roles: roleList().map((r) => ({ ...r, users: counts[r.key] || 0 })),
    catalog: CATALOG.map((p) => ({ ...p, locked: LOCKED.has(p.key) })),
    matrix: Object.fromEntries(ROLES.map((r) => [r, Object.fromEntries(CATALOG.map((p) => [p.key, can(r, p.key)]))])),
  };
};

app.get('/api/access', auth, needs('access.manage'), wrap((req, res) => res.json(accessState())));

// body: { changes: [{ role, permission, allowed }] } — sirve para un interruptor suelto o para un grupo completo.
app.put('/api/access', auth, needs('access.manage'), wrap((req, res) => {
  const { changes } = req.body;
  if (!Array.isArray(changes) || !changes.length || changes.length > 200) return res.status(400).json({ error: 'Cambios inválidos' });
  for (const c of changes) {
    if (!ROLES.includes(c.role) || c.role === 'admin') return res.status(400).json({ error: 'Rol inválido: el admin siempre tiene todos los permisos' });
    if (!KEYS.has(c.permission)) return res.status(400).json({ error: `Permiso desconocido: ${c.permission}` });
    if (LOCKED.has(c.permission)) return res.status(400).json({ error: `El permiso ${c.permission} es solo del admin` });
    if (typeof c.allowed !== 'boolean') return res.status(400).json({ error: 'allowed debe ser true o false' });
  }
  db.exec('BEGIN');
  try {
    const up = db.prepare('INSERT INTO role_permissions (role,permission,allowed) VALUES (?,?,?) ON CONFLICT(role,permission) DO UPDATE SET allowed=excluded.allowed');
    for (const c of changes) up.run(c.role, c.permission, c.allowed ? 1 : 0);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  loadPerms();
  res.json(accessState());
}));

app.post('/api/access/reset', auth, needs('access.manage'), wrap((req, res) => {
  seedDefaults(true); // solo los niveles de fábrica; los personalizados quedan intactos
  loadPerms();
  res.json(accessState());
}));

// ---------- Niveles de acceso personalizados ----------
// Lista de niveles (clave y nombre visible) para mostrar etiquetas y llenar selectores; no es información sensible.
app.get('/api/roles', auth, wrap((req, res) => res.json(roleList())));

const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
const cleanName = (v) => String(v || '').trim().replace(/\s+/g, ' ');
const nameError = (n) => (n.length < 2 || n.length > 40 ? 'El nombre debe tener entre 2 y 40 caracteres' : null);

// Crea un nivel nuevo como COPIA de otro (base). Desde ahí es independiente: cambiarlo no afecta a los demás.
app.post('/api/access/roles', auth, needs('access.manage'), wrap((req, res) => {
  const name = cleanName(req.body.name);
  const base = req.body.base || 'viewer';
  const err = nameError(name);
  if (err) return res.status(400).json({ error: err });
  if (!ROLES.includes(base)) return res.status(400).json({ error: 'Nivel base inválido' });
  if (Object.values(customLabels).some((l) => l.toLowerCase() === name.toLowerCase())
      || BUILTIN.some((k) => k === slugify(name))) return res.status(409).json({ error: 'Ya existe un nivel con ese nombre' });
  let key = slugify(name) || 'nivel';
  for (let i = 2; ROLES.includes(key); i += 1) key = `${slugify(name) || 'nivel'}_${i}`;

  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO roles (key,label) VALUES (?,?)').run(key, name);
    const ins = db.prepare('INSERT INTO role_permissions (role,permission,allowed) VALUES (?,?,?)');
    // Los permisos bloqueados (usuarios y este panel) nunca se copian: son solo del admin.
    for (const { key: perm } of CATALOG) ins.run(key, perm, !LOCKED.has(perm) && can(base, perm) ? 1 : 0);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  loadRoles();
  loadPerms();
  res.status(201).json({ ...accessState(), created: key });
}));

app.put('/api/access/roles/:key', auth, needs('access.manage'), wrap((req, res) => {
  if (!(req.params.key in customLabels)) return res.status(404).json({ error: 'Solo se pueden renombrar los niveles personalizados' });
  const name = cleanName(req.body.name);
  const err = nameError(name);
  if (err) return res.status(400).json({ error: err });
  if (Object.entries(customLabels).some(([k, l]) => k !== req.params.key && l.toLowerCase() === name.toLowerCase())) {
    return res.status(409).json({ error: 'Ya existe un nivel con ese nombre' });
  }
  db.prepare('UPDATE roles SET label=? WHERE key=?').run(name, req.params.key);
  loadRoles();
  res.json(accessState());
}));

app.delete('/api/access/roles/:key', auth, needs('access.manage'), wrap((req, res) => {
  const key = req.params.key;
  if (!(key in customLabels)) return res.status(404).json({ error: 'Solo se pueden eliminar los niveles personalizados' });
  const n = db.prepare('SELECT COUNT(*) c FROM users WHERE role=?').get(key).c;
  if (n > 0) return res.status(400).json({ error: `El nivel "${customLabels[key]}" tiene ${n} usuario(s). Cámbiales el nivel antes de eliminarlo.` });
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM role_permissions WHERE role=?').run(key);
    db.prepare('DELETE FROM roles WHERE key=?').run(key);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  loadRoles();
  loadPerms();
  res.json(accessState());
}));

// ---------- Dashboard ----------
app.get('/api/dashboard', auth, needs('dashboard.view'), wrap((req, res) => {
  const one = (sql) => db.prepare(sql).get();
  res.json({
    contacts: one('SELECT COUNT(*) c FROM contacts').c,
    openDeals: one("SELECT COUNT(*) c FROM deals WHERE stage NOT IN ('ganado','perdido')").c,
    pipelineValue: one("SELECT COALESCE(SUM(amount),0) s FROM deals WHERE stage NOT IN ('ganado','perdido')").s,
    wonValue: one("SELECT COALESCE(SUM(amount),0) s FROM deals WHERE stage='ganado'").s,
    pendingTasks: one('SELECT COUNT(*) c FROM tasks WHERE done=0').c,
    overdueTasks: one("SELECT COUNT(*) c FROM tasks WHERE done=0 AND due_date < date('now')").c,
    byStage: db.prepare('SELECT stage, COUNT(*) count, COALESCE(SUM(amount),0) total FROM deals GROUP BY stage').all(),
  });
}));

// Rutas /api inexistentes: respuesta JSON en vez del "Cannot GET" por defecto de Express.
app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

// Si existe client/dist (npm run build), el servidor también sirve la interfaz en http://localhost:4000.
const dist = fileURLToPath(new URL('../client/dist', import.meta.url));
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  app.get('/', (req, res) => res.type('html').send(
    '<!doctype html><meta charset="utf-8"><title>API del CRM</title>' +
    '<body style="font-family:system-ui;max-width:560px;margin:60px auto;line-height:1.5">' +
    '<h1>✅ API del CRM funcionando</h1>' +
    '<p>Aquí no hay interfaz. Abre <a href="http://localhost:5173">http://localhost:5173</a> ' +
    '(inicia la interfaz con <code>npm run dev</code> dentro de la carpeta <code>client</code>).</p>'));
}

app.listen(PORT, () => console.log(`API CRM en http://localhost:${PORT}`));
