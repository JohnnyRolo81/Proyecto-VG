import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(process.env.DB_FILE || 'crm.db');
db.exec(`
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
-- Países: moneda, zona horaria y tasa de cambio (unidades de la moneda por 1 USD). Los montos se guardan en USD.
-- La fila is_default=1 ("Resto del mundo") se usa cuando la zona horaria del usuario no pertenece a ningún país.
CREATE TABLE IF NOT EXISTS regions (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  capital TEXT,
  timezone TEXT,
  timezones TEXT NOT NULL DEFAULT '[]',
  rate REAL NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0
);
-- Niveles de acceso creados por el admin. Los 4 de fábrica (viewer, user, manager, admin) son implícitos.
CREATE TABLE IF NOT EXISTS roles (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  allowed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (role, permission)
);
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT, phone TEXT, company TEXT, notes TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'nuevo',
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  due_date TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);
// Migración: versión de sesión. Al cambiar la contraseña sube en 1 y los tokens emitidos antes dejan de valer.
try { db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'); } catch { /* ya existe */ }

// Migración: ciudad (capital) de cada país, para instalaciones que ya tenían la tabla regions.
try { db.exec('ALTER TABLE regions ADD COLUMN capital TEXT'); } catch { /* ya existe */ }

// Registro de auditoría de contraseñas restablecidas por un admin (no guarda ninguna contraseña).
db.exec(`
CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id INTEGER NOT NULL,
  target_email TEXT NOT NULL,
  admin_id INTEGER NOT NULL,
  admin_email TEXT NOT NULL,
  admin_name TEXT NOT NULL,
  method TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  acknowledged_at TEXT
);
`);
export default db;
