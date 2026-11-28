import React, { useEffect, useState, useCallback } from 'react';
import { api, setToken, getToken, setOnUnauthorized } from './api.js';
import { useLang } from './i18n.jsx';
import { PermCtx, RolesCtx, usePerm, Show, useRoles, useRoleName } from './perm.jsx';
import DbViewer from './DbViewer.jsx';
import AccessPanel from './AccessPanel.jsx';
import UserMenu from './UserMenu.jsx';
import NavMenu from './NavMenu.jsx';
import { ResetNotice } from './ResetPassword.jsx';
import RegionsAdmin from './RegionsAdmin.jsx';
import { RegionProvider, useRegion, useNow } from './region.jsx';

// REGLA: cada elemento de la interfaz va en <Show id="ui.…"> y se registra en server/catalog.js (ver perm.jsx).

const STAGES = ['nuevo', 'contactado', 'propuesta', 'ganado', 'perdido'];
// Los montos se guardan en USD; se muestran en la moneda del país donde está el usuario (ver region.jsx).
const useMoney = () => useRegion().money;

/* ---------------- Lugar, hora y moneda (barra superior) ---------------- */
function LocationBar() {
  const { t } = useLang();
  const { region, displayTz, timeIn, place, loaded, source } = useRegion();
  const now = useNow(15000);
  if (!loaded) return null; // sin los países cargados aún no se sabe dónde está el usuario: no se muestra un lugar equivocado
  return (
    <div className="locbar">
      <Show id="ui.header.place"><span title={`${displayTz} · ${t(`gps.src.${source}`)}`}>{source === 'gps' ? '📡' : '📍'} {place}</span></Show>
      <Show id="ui.header.time"><span title={displayTz}>🕐 {timeIn(now)}</span></Show>
      <Show id="ui.header.currency"><span>💱 {region.currency}</span></Show>
    </div>
  );
}
const StageOptions = () => {
  const { t } = useLang();
  return STAGES.map((s) => <option key={s} value={s}>{t(`stage.${s}`)}</option>);
};

/* ---------------- Login ---------------- */
function Login({ onLogin }) {
  const { t } = useLang();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  useEffect(() => { api('/auth/status').then((s) => setNeedsSetup(s.needsSetup)).catch(() => {}); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const r = await api(needsSetup ? '/auth/register' : '/auth/login', { method: 'POST', body: form });
      setToken(r.token);
      onLogin(r.user);
    } catch (err) { setError(err.message); }
  }
  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <h1>{t('appName')}</h1>
        <p className="muted">{needsSetup ? t('setupTitle') : t('loginTitle')}</p>
        {needsSetup && <input placeholder={t('name')} value={form.name} onChange={set('name')} required />}
        <input type="email" placeholder={t('email')} value={form.email} onChange={set('email')} required />
        <input type="password" placeholder={t('password')} value={form.password} onChange={set('password')} required />
        {error && <div className="error">{error}</div>}
        <button className="primary">{needsSetup ? t('createAccount') : t('login')}</button>
      </form>
    </div>
  );
}

/* ---------------- Dashboard ---------------- */
function Dashboard() {
  const { t } = useLang();
  const money = useMoney();
  const [d, setD] = useState(null);
  useEffect(() => { api('/dashboard').then(setD); }, []);
  if (!d) return <p>{t('loading')}</p>;
  const max = Math.max(1, ...d.byStage.map((s) => s.count));
  const tiles = [
    ['ui.dashboard.contacts', t('d.contacts'), d.contacts],
    ['ui.dashboard.open_deals', t('d.openDeals'), d.openDeals],
    ['ui.dashboard.pipeline_value', t('d.pipeline'), money(d.pipelineValue)],
    ['ui.dashboard.won_value', t('d.won'), money(d.wonValue)],
    ['ui.dashboard.pending_tasks', t('d.pending'), d.pendingTasks],
    ['ui.dashboard.overdue_tasks', t('d.overdue'), d.overdueTasks],
  ];
  return (
    <>
      <div className="tiles">
        {tiles.map(([id, l, v]) => <Show key={id} id={id}><div className="tile"><span>{l}</span><strong>{v}</strong></div></Show>)}
      </div>
      <Show id="ui.dashboard.chart">
      <div className="card">
        <h3>{t('d.byStage')}</h3>
        {STAGES.map((st) => {
          const row = d.byStage.find((s) => s.stage === st) || { count: 0, total: 0 };
          return (
            <div className="bar-row" key={st}>
              <span className="bar-label">{t(`stage.${st}`)}</span>
              <div className="bar"><div style={{ width: `${(row.count / max) * 100}%` }} /></div>
              <span className="muted">{row.count} · {money(row.total)}</span>
            </div>
          );
        })}
      </div>
      </Show>
    </>
  );
}

/* ---------------- Contactos ---------------- */
const emptyContact = { name: '', email: '', phone: '', company: '', notes: '' };
function Contacts() {
  const { t } = useLang();
  const { can } = usePerm();
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/contacts').then(setItems), []);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault();
    setError('');
    try {
      if (form.id) await api(`/contacts/${form.id}`, { method: 'PUT', body: form });
      else await api('/contacts', { method: 'POST', body: form });
      setForm(null); load();
    } catch (err) { setError(err.message); }
  }
  async function remove(c) {
    if (confirm(`${t('confirmDelete')} ${c.name}?`)) { await api(`/contacts/${c.id}`, { method: 'DELETE' }); load(); }
  }
  const shown = items.filter((c) => [c.name, c.email, c.company].join(' ').toLowerCase().includes(q.toLowerCase()));
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <div className="toolbar">
        <Show id="ui.contacts.search"><input placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} /></Show>
        {can('contacts.create') && <button className="primary" onClick={() => { setError(''); setForm(emptyContact); }}>{t('newContact')}</button>}
      </div>
      {form && (
        <form className="card grid" onSubmit={save}>
          <input placeholder={t('nameReq')} value={form.name} onChange={set('name')} required />
          <input placeholder={t('email')} type="email" value={form.email || ''} onChange={set('email')} />
          <input placeholder={t('phone')} value={form.phone || ''} onChange={set('phone')} />
          <input placeholder={t('company')} value={form.company || ''} onChange={set('company')} />
          <textarea placeholder={t('notes')} value={form.notes || ''} onChange={set('notes')} />
          {error && <div className="error">{error}</div>}
          <div className="row"><button className="primary">{t('save')}</button><button type="button" onClick={() => setForm(null)}>{t('cancel')}</button></div>
        </form>
      )}
      <table>
        <thead>
          <tr>
            <th>{t('name')}</th>
            <Show id="ui.contacts.col.email"><th>{t('email')}</th></Show>
            <Show id="ui.contacts.col.phone"><th>{t('phone')}</th></Show>
            <Show id="ui.contacts.col.company"><th>{t('company')}</th></Show>
            <th />
          </tr>
        </thead>
        <tbody>
          {shown.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <Show id="ui.contacts.col.email"><td>{c.email}</td></Show>
              <Show id="ui.contacts.col.phone"><td>{c.phone}</td></Show>
              <Show id="ui.contacts.col.company"><td>{c.company}</td></Show>
              <td className="actions">
                {can('contacts.edit') && <button onClick={() => { setError(''); setForm(c); }}>{t('edit')}</button>}
                {can('contacts.delete') && <button className="danger" onClick={() => remove(c)}>{t('delete')}</button>}
              </td>
            </tr>
          ))}
          {!shown.length && <tr><td colSpan="5" className="muted">{t('noContacts')}</td></tr>}        </tbody>
      </table>
    </>
  );
}

/* ---------------- Pipeline ---------------- */
function Pipeline() {
  const { t } = useLang();
  const { can } = usePerm();
  const { money, toLocal, toUsd, region } = useRegion();
  const [deals, setDeals] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/deals').then(setDeals), []);
  useEffect(() => { load(); api('/contacts').then(setContacts).catch(() => {}); }, [load]);

  async function save(e) {
    e.preventDefault();
    setError('');
    try {
      // El campo está en la moneda local; se guarda en USD.
      const body = { ...form, amount: toUsd(form.amount), contact_id: form.contact_id ? Number(form.contact_id) : null };
      if (form.id) await api(`/deals/${form.id}`, { method: 'PUT', body });
      else await api('/deals', { method: 'POST', body });
      setForm(null); load();
    } catch (err) { setError(err.message); }
  }
  const move = async (d, stage) => { await api(`/deals/${d.id}`, { method: 'PUT', body: { stage } }); load(); };
  const remove = async (d) => { if (confirm(`${t('confirmDelete')} "${d.title}"?`)) { await api(`/deals/${d.id}`, { method: 'DELETE' }); load(); } };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <div className="toolbar">
        <span />
        {can('deals.create') && <button className="primary" onClick={() => { setError(''); setForm({ title: '', amount: '', stage: 'nuevo', contact_id: '' }); }}>{t('newDeal')}</button>}
      </div>
      {form && (
        <form className="card grid" onSubmit={save}>
          <input placeholder={t('title')} value={form.title} onChange={set('title')} required />
          <input placeholder={`${t('amount')} (${region.currency})`} type="number" min="0" step="any" value={form.amount} onChange={set('amount')} />
          <select value={form.stage} onChange={set('stage')}><StageOptions /></select>
          <select value={form.contact_id || ''} onChange={set('contact_id')}>
            <option value="">{t('noContactOpt')}</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {error && <div className="error">{error}</div>}
          <div className="row"><button className="primary">{t('save')}</button><button type="button" onClick={() => setForm(null)}>{t('cancel')}</button></div>
        </form>
      )}
      <div className="board">
        {STAGES.map((st) => (
          <div className="column" key={st}>
            <h4>{t(`stage.${st}`)} <span className="muted">({deals.filter((d) => d.stage === st).length})</span></h4>
            {deals.filter((d) => d.stage === st).map((d) => (
              <div className="deal" key={d.id}>
                <strong>{d.title}</strong>
                <Show id="ui.deals.contact"><div className="muted">{d.contact_name || t('noContact')}</div></Show>
                <Show id="ui.deals.amount"><div>{money(d.amount)}</div></Show>
                <Show id="ui.deals.stage_select">
                  <select value={d.stage} disabled={!can('deals.edit')} onChange={(e) => move(d, e.target.value)}><StageOptions /></select>
                </Show>
                <div className="actions">
                  {can('deals.edit') && <button onClick={() => { setError(''); setForm({ ...d, amount: Math.round(toLocal(d.amount) * 100) / 100, contact_id: d.contact_id || '' }); }}>{t('edit')}</button>}
                  {can('deals.delete') && <button className="danger" onClick={() => remove(d)}>{t('delete')}</button>}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/* ---------------- Tareas ---------------- */
function Tasks() {
  const { t } = useLang();
  const { can } = usePerm();
  const [tasks, setTasks] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [form, setForm] = useState({ title: '', due_date: '', contact_id: '' });
  const load = useCallback(() => api('/tasks').then(setTasks), []);
  useEffect(() => { load(); api('/contacts').then(setContacts).catch(() => {}); }, [load]);
  const today = new Date().toISOString().slice(0, 10);

  async function add(e) {
    e.preventDefault();
    await api('/tasks', { method: 'POST', body: { title: form.title, due_date: form.due_date || null, contact_id: form.contact_id ? Number(form.contact_id) : null } });
    setForm({ title: '', due_date: '', contact_id: '' }); load();
  }
  const toggle = async (task) => { await api(`/tasks/${task.id}`, { method: 'PUT', body: { done: task.done ? 0 : 1 } }); load(); };
  const remove = async (task) => { await api(`/tasks/${task.id}`, { method: 'DELETE' }); load(); };

  return (
    <>
      {can('tasks.create') && <form className="card toolbar" onSubmit={add}>
        <input placeholder={t('newTask')} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
        <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
        <select value={form.contact_id} onChange={(e) => setForm({ ...form, contact_id: e.target.value })}>
          <option value="">{t('noContactOpt')}</option>
          {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="primary">{t('add')}</button>
      </form>}
      <ul className="tasks">
        {tasks.map((task) => (
          <li key={task.id} className={task.done ? 'done' : ''}>
            <input type="checkbox" checked={!!task.done} disabled={!can('tasks.edit')} onChange={() => toggle(task)} />
            <span className="grow">{task.title} {task.contact_name && <Show id="ui.tasks.contact"><em className="muted">· {task.contact_name}</em></Show>}</span>
            {task.due_date && <Show id="ui.tasks.due"><span className={!task.done && task.due_date < today ? 'overdue' : 'muted'}>{task.due_date}</span></Show>}
            {can('tasks.delete') && <button className="danger" onClick={() => remove(task)}>×</button>}
          </li>
        ))}
        {!tasks.length && <li className="muted">{t('noTasks')}</li>}
      </ul>
    </>
  );
}

/* ---------------- Usuarios (solo admin) ---------------- */
const RoleOptions = () => {
  const { roles } = useRoles();
  const roleName = useRoleName();
  return roles.map((r) => <option key={r.key} value={r.key}>{roleName(r.key)}</option>);
};

function Users() {
  const { t } = useLang();
  const { userId } = usePerm();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'user' });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api('/users').then(setUsers).catch((err) => setMsg(err.message)), []);
  useEffect(() => { load(); }, [load]);

  async function submit(e) {
    e.preventDefault();
    try {
      await api('/users', { method: 'POST', body: form });
      setMsg(`${t('userCreated')}: ${form.email}`);
      setForm({ name: '', email: '', password: '', role: 'user' });
      load();
    } catch (err) { setMsg(err.message); }
  }
  const run = async (fn) => { try { setMsg(''); await fn(); load(); } catch (err) { setMsg(err.message); load(); } };
  const changeRole = (u, role) => run(() => api(`/users/${u.id}`, { method: 'PUT', body: { role } }));
  const resetPassword = (u) => {
    const password = prompt(t('newPassword'));
    if (password) run(() => api(`/users/${u.id}`, { method: 'PUT', body: { password } }));
  };
  const remove = (u) => { if (confirm(`${t('confirmDeleteUser')} ${u.email}?`)) run(() => api(`/users/${u.id}`, { method: 'DELETE' })); };

  return (
    <>
      <form className="card grid" onSubmit={submit}>
        <h3>{t('createUser')}</h3>
        <input placeholder={t('name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input type="email" placeholder={t('email')} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        <input type="password" placeholder={t('password')} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><RoleOptions /></select>
        <button className="primary">{t('create')}</button>
      </form>
      {msg && <div className="error" style={{ marginBottom: 12 }}>{msg}</div>}
      <h3>{t('usersTitle')}</h3>
      <p className="muted">{t('roleHelp')}</p>
      <table>
        <thead><tr><th>{t('name')}</th><th>{t('email')}</th><th>{t('role')}</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name} {u.id === userId && <span className="muted">{t('you')}</span>}</td>
              <td>{u.email}</td>
              <td><select value={u.role} onChange={(e) => changeRole(u, e.target.value)}><RoleOptions /></select></td>
              <td className="actions">
                <button onClick={() => resetPassword(u)}>{t('newPassword').split(' (')[0]}</button>
                {u.id !== userId && <button className="danger" onClick={() => remove(u)}>{t('delete')}</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/* ---------------- App ---------------- */
// Cada pestaña se muestra solo si el nivel del usuario tiene el permiso indicado.
const TABS = [
  { key: 'dashboard', perm: 'dashboard.view', Page: Dashboard },
  { key: 'contactos', perm: 'contacts.view', Page: Contacts },
  { key: 'pipeline', perm: 'deals.view', Page: Pipeline },
  { key: 'tareas', perm: 'tasks.view', Page: Tasks },
  { key: 'usuarios', perm: 'users.view', Page: Users },
  { key: 'basedatos', perm: 'db.view', Page: DbViewer },
  { key: 'acceso', perm: 'access.manage', Page: AccessPanel },
  { key: 'regiones', perm: 'regions.manage', Page: RegionsAdmin },
];

export default function App() {
  const { t, lang, setLang } = useLang();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState('dashboard');
  const [roles, setRoles] = useState([]);
  const reloadRoles = useCallback(() => api('/roles').then(setRoles).catch(() => {}), []);
  const [regions, setRegions] = useState([]);
  const [regionsLoaded, setRegionsLoaded] = useState(false);
  const reloadRegions = useCallback(() => api('/regions').then((r) => { setRegions(r); setRegionsLoaded(true); }).catch(() => {}), []);
  // Si la primera carga falla (p. ej. justo tras reiniciar la API) se reintenta sola hasta que lleguen los países.
  useEffect(() => {
    if (!user || regionsLoaded) return undefined;
    const id = setInterval(reloadRegions, 2500);
    return () => clearInterval(id);
  }, [user, regionsLoaded, reloadRegions]);
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('crm_theme');
      if (saved) return saved;
    } catch { /* sin almacenamiento */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('crm_theme', theme); } catch { /* ignorar */ }
  }, [theme]);

  const logout = useCallback(() => { setToken(null); setUser(null); }, []);
  useEffect(() => {
    setOnUnauthorized(logout);
    if (!getToken()) return setReady(true);
    api('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setReady(true));
  }, [logout]);

  // Al cambiar de pestaña se relee el usuario: así los cambios del panel de acceso se reflejan sin volver a iniciar sesión.
  useEffect(() => {
    if (getToken()) { api('/auth/me').then(setUser).catch(() => {}); reloadRoles(); reloadRegions(); }
  }, [tab, reloadRoles, reloadRegions]);

  const langButton = (
    <button className="lang-toggle" onClick={() => setLang(lang === 'es' ? 'en' : 'es')} title={t('switchLang')} aria-label={t('switchLang')}>
      {lang === 'es' ? 'EN' : 'ES'}
    </button>
  );

  if (!ready) return null;
  if (!user) return (<><div className="floating">{langButton}</div><Login onLogin={setUser} /></>);
  const granted = new Set(user.permissions || []);
  const perms = { can: (p) => granted.has(p), role: user.role, userId: user.id };
  const visible = TABS.filter((x) => granted.has(x.perm));
  const current = visible.find((x) => x.key === tab) || visible[0]; // si pierdes acceso a la pestaña actual, pasa a la primera permitida
  return (
    <RolesCtx.Provider value={{ roles, reload: reloadRoles }}>
    <RegionProvider regions={regions} loaded={regionsLoaded} reload={reloadRegions} gpsAllowed={perms.can('ui.profile.gps')}>
    <PermCtx.Provider value={perms}>
    <div className="app">
      <header>
        <strong>{t('appName')}</strong>
        <Show id="ui.header.menu"><NavMenu items={visible} current={current} onSelect={setTab} /></Show>
        <span className="header-spacer" />
        <LocationBar />
        <Show id="ui.header.language">{langButton}</Show>
        <Show id="ui.header.theme">
          <button
            className="theme-toggle"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? t('toLight') : t('toDark')}
            aria-label={t('toggleTheme')}
          >{theme === 'dark' ? '☀️' : '🌙'}</button>
        </Show>
        <Show id="ui.header.usermenu"><UserMenu user={user} /></Show>
        <Show id="ui.header.logout"><button onClick={logout}>{t('logout')}</button></Show>
      </header>
      {user.reset_notice && <ResetNotice notice={user.reset_notice} onAck={() => setUser((u) => ({ ...u, reset_notice: null }))} />}
      <main>
        {current ? <current.Page key={current.key} /> : <p className="muted">{t('noAccess')}</p>}
      </main>
    </div>
    </PermCtx.Provider>
    </RegionProvider>
    </RolesCtx.Provider>
  );
}
