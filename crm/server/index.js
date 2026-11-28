import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import db from './db.js';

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
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });
const bearer = (req) => (req.headers.authorization || '').replace('Bearer ', '');

// Niveles de acceso: viewer (solo lectura) < user (crea/edita) < manager (+ borra) < admin (+ gestiona usuarios)
const LEVEL = { viewer: 1, user: 2, manager: 3, admin: 4 };
const ROLES = Object.keys(LEVEL);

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
const requires = (role) => (req, res, next) =>
  LEVEL[req.user.role] >= LEVEL[role] ? next() : res.status(403).json({ error: 'Permisos insuficientes' });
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
app.get('/api/users', auth, requires('admin'), wrap((req, res) => {
  res.json(db.prepare(`SELECT ${userCols} FROM users ORDER BY id`).all());
}));

app.post('/api/users', auth, requires('admin'), wrap((req, res) => {
  const { name, email, password, role = 'user' } = req.body;
  if (!name || !email || !password || password.length < 6) {
    return res.status(400).json({ error: 'Nombre, email y contraseña (mín. 6) requeridos' });
  }
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rol inválido' });
  const r = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
    .run(name, email.toLowerCase(), bcrypt.hashSync(password, 10), role);
  res.status(201).json(db.prepare(`SELECT ${userCols} FROM users WHERE id=?`).get(r.lastInsertRowid));
}));

app.put('/api/users/:id', auth, requires('admin'), wrap((req, res) => {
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

app.delete('/api/users/:id', auth, requires('admin'), wrap((req, res) => {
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
  if (u) res.json(publicUser(u)); else res.status(401).json({ error: 'No autorizado' });
}));

// ---------- CRUD genérico ----------
function crud(path, table, fields, { select, order = `${table}.id DESC`, validate, defaults = {} } = {}) {
  const sel = select || `SELECT * FROM ${table}`;
  app.get(`/api/${path}`, auth, wrap((req, res) => res.json(db.prepare(`${sel} ORDER BY ${order}`).all())));
  app.post(`/api/${path}`, auth, requires('user'), wrap((req, res) => {
    const err = validate?.(req.body);
    if (err) return res.status(400).json({ error: err });
    const r = db.prepare(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`)
      .run(...fields.map((f) => req.body[f] ?? defaults[f] ?? null));
    res.status(201).json(db.prepare(`${sel} WHERE ${table}.id=?`).get(r.lastInsertRowid));
  }));
  app.put(`/api/${path}/:id`, auth, requires('user'), wrap((req, res) => {
    const err = validate?.(req.body, true);
    if (err) return res.status(400).json({ error: err });
    const keys = fields.filter((f) => f in req.body);
    if (!keys.length) return res.status(400).json({ error: 'Sin cambios' });
    const r = db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`)
      .run(...keys.map((k) => req.body[k]), req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'No encontrado' });
    res.json(db.prepare(`${sel} WHERE ${table}.id=?`).get(req.params.id));
  }));
  app.delete(`/api/${path}/:id`, auth, requires('manager'), wrap((req, res) => {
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

app.get('/api/db', auth, requires('admin'), wrap((req, res) => {
  res.json(VIEW_TABLES.map((name) => ({
    name,
    count: db.prepare(`SELECT COUNT(*) c FROM ${name}`).get().c,
    columns: viewCols(name),
  })));
}));

app.get('/api/db/:table', auth, requires('admin'), wrap((req, res) => {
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

// ---------- Dashboard ----------
app.get('/api/dashboard', auth, wrap((req, res) => {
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

app.listen(PORT, () => console.log(`API CRM en http://localhost:${PORT}`));
