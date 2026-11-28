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

function auth(req, res, next) {
  try { req.user = jwt.verify(bearer(req), SECRET); next(); }
  catch { res.status(401).json({ error: 'No autorizado' }); }
}

// ---------- Auth ----------
app.get('/api/auth/status', wrap((req, res) => {
  res.json({ needsSetup: db.prepare('SELECT COUNT(*) c FROM users').get().c === 0 });
}));

// El primer usuario es admin; después solo un admin autenticado crea usuarios.
app.post('/api/auth/register', wrap((req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6) {
    return res.status(400).json({ error: 'Nombre, email y contraseña (mín. 6) requeridos' });
  }
  const first = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  if (!first) {
    try {
      const p = jwt.verify(bearer(req), SECRET);
      if (p.role !== 'admin') throw new Error('no admin');
    } catch { return res.status(403).json({ error: 'Solo un admin puede crear usuarios' }); }
  }
  const r = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
    .run(name, email.toLowerCase(), bcrypt.hashSync(password, 10), first ? 'admin' : 'user');
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
  res.status(201).json({ token: sign(user), user: publicUser(user) });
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
  app.post(`/api/${path}`, auth, wrap((req, res) => {
    const err = validate?.(req.body);
    if (err) return res.status(400).json({ error: err });
    const r = db.prepare(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`)
      .run(...fields.map((f) => req.body[f] ?? defaults[f] ?? null));
    res.status(201).json(db.prepare(`${sel} WHERE ${table}.id=?`).get(r.lastInsertRowid));
  }));
  app.put(`/api/${path}/:id`, auth, wrap((req, res) => {
    const err = validate?.(req.body, true);
    if (err) return res.status(400).json({ error: err });
    const keys = fields.filter((f) => f in req.body);
    if (!keys.length) return res.status(400).json({ error: 'Sin cambios' });
    const r = db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`)
      .run(...keys.map((k) => req.body[k]), req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'No encontrado' });
    res.json(db.prepare(`${sel} WHERE ${table}.id=?`).get(req.params.id));
  }));
  app.delete(`/api/${path}/:id`, auth, wrap((req, res) => {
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
