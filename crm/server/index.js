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
import { reverse as reverseGeo, validCoords, validZone, zoneCountry as zoneCountryOf, warmUp as warmUpGeo } from './geo.js';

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
const sign = (u) => jwt.sign({ id: u.id, role: u.role, v: u.token_version ?? 0 }, SECRET, { expiresIn: '8h' });
// Último restablecimiento de contraseña (hecho por un admin) que el usuario aún no ha visto.
const pendingReset = (uid) => db.prepare(
  'SELECT id, admin_name, method, created_at FROM password_resets WHERE target_id=? AND acknowledged_at IS NULL ORDER BY id DESC LIMIT 1',
).get(uid) || null;
const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, role: u.role, role_label: customLabels[u.role] ?? null,
  created_at: u.created_at, permissions: permsOf(u.role), reset_notice: pendingReset(u.id),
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
const LOCKED = new Set(['users.view', 'users.create', 'users.edit', 'users.delete', 'access.manage', 'regions.manage']);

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
// Elementos que cambiaron de clave al reubicarlos en la interfaz (barra superior → menú del usuario → ventana
// "Zona horaria"): se conserva lo que el admin ya había configurado para cada nivel y se elimina la clave vieja.
const RENAMED = {
  'ui.header.place': 'ui.tz.place', 'ui.header.time': 'ui.tz.time', 'ui.header.currency': 'ui.tz.currency',
  'ui.menu.place': 'ui.tz.place', 'ui.menu.time': 'ui.tz.time', 'ui.menu.currency': 'ui.tz.currency',
  'ui.profile.location': 'ui.menu.timezone', 'ui.profile.gps': 'ui.tz.gps', 'ui.profile.city': 'ui.tz.city',
};
for (const [from, to] of Object.entries(RENAMED)) {
  db.prepare('INSERT OR IGNORE INTO role_permissions (role,permission,allowed) SELECT role, ?, allowed FROM role_permissions WHERE permission=?').run(to, from);
  db.prepare('DELETE FROM role_permissions WHERE permission=?').run(from);
}
seedDefaults();
loadPerms();

// El rol se lee de la base de datos en cada petición: un cambio de rol o un borrado de usuario aplica de inmediato.
function auth(req, res, next) {
  try {
    const p = jwt.verify(bearer(req), SECRET);
    const u = db.prepare('SELECT id,name,email,role,token_version FROM users WHERE id=?').get(p.id);
    if (!u) throw new Error('usuario inexistente');
    // Cambiar la contraseña sube token_version: las sesiones anteriores al cambio dejan de valer.
    if ((p.v ?? 0) !== u.token_version) throw new Error('sesión anterior al cambio de contraseña');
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
  db.prepare('UPDATE users SET name=?, role=?, password_hash=?, token_version=? WHERE id=?').run(
    name ?? target.name, role ?? target.role, password ? bcrypt.hashSync(password, 10) : target.password_hash,
    password ? target.token_version + 1 : target.token_version, target.id);
  res.json(db.prepare(`SELECT ${userCols} FROM users WHERE id=?`).get(target.id));
}));

// ---- Restablecer la contraseña de un usuario (solo admin) con verificación en DOS pasos ----
// Pensado para cuando el usuario no puede recuperar su cuenta por sí mismo.
//   Paso 1 (start):   el admin declara que el usuario lo autorizó, cómo lo verificó y el motivo → recibe un desafío de 5 min.
//   Paso 2 (confirm): el admin confirma su identidad con su propia contraseña y fija (o genera) la nueva.
// Queda un registro en password_resets y el usuario verá un aviso la próxima vez que entre.
const RESET_METHODS = ['en_persona', 'llamada', 'videollamada', 'otro'];
const resetFails = new Map(); // adminId -> { n, until } — frena los intentos de adivinar la contraseña del admin
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const usedChallenges = new Map(); // jti -> expira (s): cada desafío sirve una sola vez
const pruneChallenges = () => { const now = Date.now() / 1000; for (const [k, exp] of usedChallenges) if (exp < now) usedChallenges.delete(k); };

app.post('/api/users/:id/reset-password/start', auth, needs('users.edit'), wrap((req, res) => {
  const target = db.prepare('SELECT id,name,email FROM users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'No encontrado' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'No puedes restablecer tu propia contraseña por aquí: pídeselo a otro administrador' });
  const { confirmed, method } = req.body;
  const note = String(req.body.note || '').trim();
  if (confirmed !== true) return res.status(400).json({ error: 'Debes confirmar que el usuario autorizó el cambio' });
  if (!RESET_METHODS.includes(method)) return res.status(400).json({ error: 'Indica cómo verificaste la autorización' });
  if (note.length < 5 || note.length > 300) return res.status(400).json({ error: 'El motivo debe tener entre 5 y 300 caracteres' });
  const challenge = jwt.sign({ purpose: 'pwreset', admin: req.user.id, target: target.id, method, note, jti: crypto.randomUUID() }, SECRET, { expiresIn: '5m' });
  res.json({ challenge, expires_in: 300, target });
}));

app.post('/api/users/:id/reset-password/confirm', auth, needs('users.edit'), wrap((req, res) => {
  const lock = resetFails.get(req.user.id);
  if (lock && lock.n >= MAX_FAILS && Date.now() < lock.until) {
    return res.status(429).json({ error: 'Demasiados intentos fallidos. Espera unos minutos.' });
  }
  let c;
  try { c = jwt.verify(String(req.body.challenge || ''), SECRET); } catch { return res.status(400).json({ error: 'La verificación expiró. Empieza de nuevo.' }); }
  if (c.purpose !== 'pwreset' || c.admin !== req.user.id || String(c.target) !== String(req.params.id)) {
    return res.status(400).json({ error: 'Verificación inválida. Empieza de nuevo.' });
  }
  pruneChallenges();
  if (usedChallenges.has(c.jti)) return res.status(400).json({ error: 'Esta verificación ya se usó. Empieza de nuevo.' });
  const me = db.prepare('SELECT name,email,password_hash FROM users WHERE id=?').get(req.user.id);
  // 403 y no 401: un 401 haría que la interfaz cierre la sesión del admin por una contraseña mal escrita.
  if (!bcrypt.compareSync(String(req.body.admin_password || ''), me.password_hash)) {
    const n = (lock && Date.now() < lock.until ? lock.n : 0) + 1;
    resetFails.set(req.user.id, { n, until: Date.now() + LOCK_MS });
    return res.status(403).json({ error: 'Tu contraseña de administrador no es correcta' });
  }
  const target = db.prepare('SELECT id,name,email FROM users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'No encontrado' });

  let password = req.body.new_password;
  const generated = password === undefined || password === '';
  if (generated) password = crypto.randomBytes(9).toString('base64url'); // 12 caracteres aleatorios
  else if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });

  db.exec('BEGIN');
  let resetId;
  try {
    db.prepare('UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?')
      .run(bcrypt.hashSync(password, 10), target.id);
    resetId = db.prepare(`INSERT INTO password_resets (target_id,target_email,admin_id,admin_email,admin_name,method,note)
      VALUES (?,?,?,?,?,?,?)`).run(target.id, target.email, req.user.id, me.email, me.name, c.method, c.note).lastInsertRowid;
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  resetFails.delete(req.user.id);
  usedChallenges.set(c.jti, c.exp);
  // La contraseña solo se devuelve si la generó el servidor (para que el admin se la entregue al usuario una vez).
  res.json({ ok: true, generated, password: generated ? password : undefined, target, reset_id: resetId });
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

// El usuario confirma que vio el aviso de que un admin le restableció la contraseña.
app.post('/api/auth/ack-reset', auth, wrap((req, res) => {
  db.prepare('UPDATE password_resets SET acknowledged_at=CURRENT_TIMESTAMP WHERE target_id=? AND acknowledged_at IS NULL').run(req.user.id);
  res.status(204).end();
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
const HIDDEN_COLS = new Set(['password_hash', 'token_version']);
const VIEW_TABLES = ['users', 'contacts', 'deals', 'tasks', 'password_resets']; // lista fija: el nombre nunca viene del cliente directamente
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

// ---------- Países, monedas y horas ----------
// El cliente detecta el país con la zona horaria del navegador (sin servicios externos): el país cuya lista
// "timezones" la contenga; si ninguno, se usa el predeterminado ("Resto del mundo", USD, hora del propio usuario).
// Los montos se guardan siempre en USD y el cliente los muestra convertidos con la tasa del país.
const DEFAULT_REGION = 'ROW';
const BASE_CURRENCY = 'USD';
const freshRegions = !db.prepare('SELECT 1 FROM regions WHERE code=?').get(DEFAULT_REGION);
db.prepare('INSERT OR IGNORE INTO regions (code,name,currency,timezone,timezones,rate,is_default) VALUES (?,?,?,?,?,?,1)')
  .run(DEFAULT_REGION, 'Resto del mundo', BASE_CURRENCY, null, '[]', 1);
// Colombia solo se siembra la primera vez: si el admin la elimina, no reaparece al reiniciar.
if (freshRegions) {
  db.prepare('INSERT INTO regions (code,name,capital,currency,timezone,timezones,rate,is_default) VALUES (?,?,?,?,?,?,?,0)')
    .run('CO', 'Colombia', 'Bogotá', 'COP', 'America/Bogota', '["America/Bogota"]', 4000);
}
// Instalaciones anteriores a la ciudad por país: Colombia queda con su capital.
db.prepare("UPDATE regions SET capital='Bogotá' WHERE code='CO' AND capital IS NULL").run();
const regionOut = (r) => ({ ...r, timezones: JSON.parse(r.timezones), is_default: !!r.is_default });
const allRegions = () => db.prepare('SELECT * FROM regions ORDER BY is_default, name').all().map(regionOut);
const validTz = (z) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

// Valida y normaliza los datos de un país; devuelve { error } o { value }.
function parseRegion(b, code, isDefault) {
  const name = String(b.name || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60) return { error: 'El nombre debe tener entre 2 y 60 caracteres' };
  const currency = String(b.currency || '').trim().toUpperCase();
  if (!CURRENCIES.has(currency)) return { error: `Moneda no válida: ${b.currency}. Usa un código ISO de 3 letras (COP, USD, EUR…)` };
  // Ciudad del país: por defecto su capital. Quien abre el CRM desde otra ciudad puede indicarla en su perfil.
  let capital = null;
  if (!isDefault) {
    capital = String(b.capital || '').trim().replace(/\s+/g, ' ');
    if (capital.length < 2 || capital.length > 60) return { error: 'Indica la ciudad del país (su capital), de 2 a 60 caracteres' };
  }
  let rate = Number(b.rate);
  if (currency === BASE_CURRENCY) rate = 1; // la moneda base siempre vale 1
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1e9) return { error: 'La tasa debe ser un número mayor que 0' };
  let timezone = null;
  let timezones = [];
  if (!isDefault) {
    timezone = String(b.timezone || '').trim();
    if (!validTz(timezone)) return { error: `Zona horaria no válida: ${b.timezone}. Ejemplo: America/Bogota` };
    const extra = Array.isArray(b.timezones) ? b.timezones.map((z) => String(z).trim()).filter(Boolean) : [];
    timezones = [...new Set([timezone, ...extra])];
    if (timezones.length > 40) return { error: 'Demasiadas zonas horarias (máx. 40)' };
    const bad = timezones.find((z) => !validTz(z));
    if (bad) return { error: `Zona horaria no válida: ${bad}` };
    // Una zona horaria solo puede detectar a un país, si no la detección sería ambigua.
    for (const other of allRegions()) {
      const clash = other.code !== code && timezones.find((z) => other.timezones.includes(z));
      if (clash) return { error: `La zona horaria ${clash} ya pertenece a ${other.name}`, status: 409 };
    }
  }
  return { value: { name, capital, currency, rate, timezone, timezones } };
}

// Lectura para cualquier usuario con sesión: la interfaz la necesita para mostrar lugar, hora y moneda.
app.get('/api/regions', auth, wrap((req, res) => res.json(allRegions())));

app.post('/api/regions', auth, needs('regions.manage'), wrap((req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === DEFAULT_REGION) return res.status(400).json({ error: 'El código del país son 2 letras (ISO), p. ej. CO, MX, ES' });
  if (db.prepare('SELECT 1 FROM regions WHERE code=?').get(code)) return res.status(409).json({ error: `El país ${code} ya existe` });
  const p = parseRegion(req.body, code, false);
  if (p.error) return res.status(p.status || 400).json({ error: p.error });
  const v = p.value;
  db.prepare('INSERT INTO regions (code,name,capital,currency,timezone,timezones,rate,is_default) VALUES (?,?,?,?,?,?,?,0)')
    .run(code, v.name, v.capital, v.currency, v.timezone, JSON.stringify(v.timezones), v.rate);
  res.status(201).json(allRegions());
}));

app.put('/api/regions/:code', auth, needs('regions.manage'), wrap((req, res) => {
  const cur = db.prepare('SELECT * FROM regions WHERE code=?').get(String(req.params.code).toUpperCase());
  if (!cur) return res.status(404).json({ error: 'País no encontrado' });
  const p = parseRegion(req.body, cur.code, !!cur.is_default);
  if (p.error) return res.status(p.status || 400).json({ error: p.error });
  const v = p.value;
  db.prepare('UPDATE regions SET name=?, capital=?, currency=?, timezone=?, timezones=?, rate=? WHERE code=?')
    .run(v.name, v.capital, v.currency, v.timezone, JSON.stringify(v.timezones), v.rate, cur.code);
  res.json(allRegions());
}));

app.delete('/api/regions/:code', auth, needs('regions.manage'), wrap((req, res) => {
  const cur = db.prepare('SELECT * FROM regions WHERE code=?').get(String(req.params.code).toUpperCase());
  if (!cur) return res.status(404).json({ error: 'País no encontrado' });
  if (cur.is_default) return res.status(400).json({ error: 'No se puede eliminar "Resto del mundo": es el valor por defecto' });
  db.prepare('DELETE FROM regions WHERE code=?').run(cur.code);
  res.json(allRegions());
}));

// ---------- Geoposición: coordenadas → país, ciudad y zona horaria (offline, ver geo.js) ----------
// POST (no GET) para que las coordenadas no viajen en la URL. No se guardan ni se registran.
// Límite por usuario para que el seguimiento "en tiempo real" no sature el servidor.
const GEO_LIMIT = 60; // peticiones
const GEO_WINDOW_MS = 5 * 60 * 1000; // por cada 5 minutos
const geoHits = new Map(); // userId -> [timestamps]
app.post('/api/geo/reverse', auth, wrap((req, res) => {
  const now = Date.now();
  const hits = (geoHits.get(req.user.id) || []).filter((t) => now - t < GEO_WINDOW_MS);
  if (hits.length >= GEO_LIMIT) return res.status(429).json({ error: 'Demasiadas consultas de ubicación. Espera unos minutos.' });
  hits.push(now);
  geoHits.set(req.user.id, hits);
  const { lat, lon, lang } = req.body;
  if (!validCoords(lat, lon)) return res.status(400).json({ error: 'Coordenadas inválidas: lat entre -90 y 90, lon entre -180 y 180' });
  res.json(reverseGeo(lat, lon, lang));
}));

// País de una zona horaria (la que informa el navegador): permite comparar "dónde dice estar el navegador" con "dónde
// está según el GPS". Comparte el límite de consultas de la geoposición.
app.post('/api/geo/zone', auth, wrap((req, res) => {
  const now = Date.now();
  const hits = (geoHits.get(req.user.id) || []).filter((t) => now - t < GEO_WINDOW_MS);
  if (hits.length >= GEO_LIMIT) return res.status(429).json({ error: 'Demasiadas consultas de ubicación. Espera unos minutos.' });
  hits.push(now);
  geoHits.set(req.user.id, hits);
  const { tz, lang } = req.body;
  if (!validZone(tz)) return res.status(400).json({ error: 'Zona horaria inválida' });
  res.json({ timezone: tz, ...zoneCountryOf(tz, lang) });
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

app.listen(PORT, () => {
  console.log(`API CRM en http://localhost:${PORT}`);
  setImmediate(warmUpGeo);
});
