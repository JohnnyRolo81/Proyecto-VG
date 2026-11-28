import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useLang } from './i18n.jsx';
import { useRoles, useRoleName, roleColor } from './perm.jsx';

const GROUP_ICONS = {
  dashboard: '📊', contacts: '📇', deals: '💼', tasks: '✅', db: '🗄️', users: '👤', access: '🛡️',
  ui_header: '🧭', ui_menu: '📂', ui_profile: '📄', ui_dashboard: '📊', ui_contacts: '📇', ui_deals: '💼', ui_tasks: '✅', ui_db: '🗄️',
};

export default function AccessPanel() {
  const { t } = useLang();
  const roleName = useRoleName();
  const { reload: reloadRoles } = useRoles();
  const [state, setState] = useState(null); // { roles: [{key,label,builtin,users}], catalog, matrix }
  const [section, setSection] = useState('action'); // 'action' = módulos y acciones · 'ui' = elementos de la interfaz
  const [status, setStatus] = useState(null); // { ok, text }
  const [newLevel, setNewLevel] = useState(null); // null = cerrado · { name, base } = formulario abierto
  const load = () => api('/access').then(setState).catch((e) => setStatus({ ok: false, text: e.message }));
  useEffect(() => { load(); }, []);
  if (!state) return <p>{status ? <span className="error">{status.text}</span> : t('loading')}</p>;

  const { matrix } = state;
  const roles = state.roles.map((r) => r.key);
  const catalog = state.catalog.filter((p) => p.kind === section);
  const groups = [...new Set(catalog.map((p) => p.group))];

  const ok = (text) => setStatus({ ok: true, text });
  const fail = (e) => setStatus({ ok: false, text: e.message });
  // Tras crear, renombrar o eliminar niveles se actualizan también los nombres usados en el resto de la app.
  const adopt = (s, text) => { setState(s); reloadRoles(); ok(text); };

  // Aplica el cambio de inmediato en pantalla y lo guarda; si falla, vuelve a leer el estado real del servidor.
  async function apply(changes) {
    setStatus(null);
    setState((s) => {
      const m = Object.fromEntries(Object.entries(s.matrix).map(([r, v]) => [r, { ...v }]));
      changes.forEach((c) => { m[c.role][c.permission] = c.allowed; });
      return { ...s, matrix: m };
    });
    try {
      setState(await api('/access', { method: 'PUT', body: { changes } }));
      ok(t('savedOk'));
    } catch (e) {
      fail(e);
      load();
    }
  }
  const toggle = (role, permission, allowed) => apply([{ role, permission, allowed }]);
  const toggleGroup = (role, group, allowed) =>
    apply(catalog.filter((p) => p.group === group && !p.locked).map((p) => ({ role, permission: p.key, allowed })));

  async function reset() {
    if (!confirm(t('confirmReset'))) return;
    try { setState(await api('/access/reset', { method: 'POST' })); ok(t('savedOk')); } catch (e) { fail(e); }
  }

  async function createLevel(e) {
    e.preventDefault();
    try {
      adopt(await api('/access/roles', { method: 'POST', body: newLevel }), t('levelCreated'));
      setNewLevel(null);
    } catch (err) { fail(err); }
  }
  async function renameLevel(r) {
    const name = prompt(t('promptRename'), r.label);
    if (!name || name.trim() === r.label) return;
    try { adopt(await api(`/access/roles/${r.key}`, { method: 'PUT', body: { name } }), t('levelRenamed')); } catch (err) { fail(err); }
  }
  async function deleteLevel(r) {
    if (!confirm(`${t('confirmDeleteLevel')} "${r.label}"?`)) return;
    try { adopt(await api(`/access/roles/${r.key}`, { method: 'DELETE' }), t('levelDeleted')); } catch (err) { fail(err); }
  }

  return (
    <div className="access">
      <div className="access-head">
        <div>
          <h3>🛡️ {t('accessTitle')}</h3>
          <p className="muted">{section === 'ui' ? t('uiHelp') : t('accessHelp')}</p>
        </div>
        <div className="access-actions">
          {status && <span className={status.ok ? 'ok-msg' : 'error'}>{status.ok ? '✓ ' : ''}{status.text}</span>}
          <button className="primary" onClick={() => setNewLevel(newLevel ? null : { name: '', base: 'viewer' })}>{t('newLevel')}</button>
          <button onClick={reset}>{t('resetDefaults')}</button>
        </div>
      </div>

      {newLevel && (
        <form className="card level-form" onSubmit={createLevel}>
          <div className="level-fields">
            <label>
              <span className="muted">{t('levelName')}</span>
              <input autoFocus required minLength={2} maxLength={40} value={newLevel.name}
                onChange={(e) => setNewLevel({ ...newLevel, name: e.target.value })} placeholder="Ej.: Ventas externas" />
            </label>
            <label>
              <span className="muted">{t('basedOn')}</span>
              <select value={newLevel.base} onChange={(e) => setNewLevel({ ...newLevel, base: e.target.value })}>
                {state.roles.map((r) => <option key={r.key} value={r.key}>{roleName(r.key)}</option>)}
              </select>
            </label>
            <div className="row"><button className="primary">{t('createLevel')}</button><button type="button" onClick={() => setNewLevel(null)}>{t('cancel')}</button></div>
          </div>
          <p className="muted">{t('levelHelp')}</p>
        </form>
      )}

      <div className="segmented" role="tablist">
        {['action', 'ui'].map((s) => (
          <button key={s} role="tab" aria-selected={section === s} className={section === s ? 'active' : ''} onClick={() => setSection(s)}>
            {s === 'action' ? '🔐' : '🧩'} {t(s === 'action' ? 'sectionActions' : 'sectionUi')}
          </button>
        ))}
      </div>

      <div className="db-scroll">
        <table className="access-table">
          <thead>
            <tr>
              <th>{t('element')}</th>
              {state.roles.map((r) => (
                <th key={r.key} className="center">
                  <span className="role-head" style={{ '--c': roleColor(r.key) }}>{roleName(r.key)}</span>
                  <div className="role-meta">
                    <span>{r.users} {t('usersN')}</span>
                    {!r.builtin && (
                      <>
                        <button className="icon-btn" title={t('renameLevel')} aria-label={`${t('renameLevel')}: ${r.label}`} onClick={() => renameLevel(r)}>✏️</button>
                        <button className="icon-btn" disabled={r.users > 0} title={r.users > 0 ? t('hasUsers') : t('deleteLevel')}
                          aria-label={`${t('deleteLevel')}: ${r.label}`} onClick={() => deleteLevel(r)}>🗑️</button>
                      </>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g) => {
            const items = catalog.filter((p) => p.group === g);
            const editable = items.filter((p) => !p.locked);
            return (
              <tbody key={g}>
                <tr className="group-row">
                  <td><span className="group-name">{GROUP_ICONS[g]} {t(`grp.${g}`)}</span></td>
                  {roles.map((r) => {
                    const on = editable.filter((p) => matrix[r][p.key]).length;
                    const all = editable.length > 0 && on === editable.length;
                    const frozen = r === 'admin' || editable.length === 0;
                    return (
                      <td key={r} className="center">
                        {frozen ? <span className="lock" title={r === 'admin' ? t('adminLocked') : t('lockedTip')}>🔒</span> : (
                          <input
                            type="checkbox" className="group-check" title={t('whole')} aria-label={`${t(`grp.${g}`)} · ${roleName(r)}`}
                            checked={all}
                            ref={(el) => { if (el) el.indeterminate = on > 0 && !all; }}
                            onChange={() => toggleGroup(r, g, !all)}
                          />
                        )}
                        {!frozen && <span className="count">{on}/{editable.length}</span>}
                      </td>
                    );
                  })}
                </tr>
                {items.map((p) => (
                  <tr key={p.key}>
                    <td className="perm-name">{t(`perm.${p.key}`)}</td>
                    {roles.map((r) => (
                      <td key={r} className="center">
                        {r === 'admin' || p.locked ? (
                          <span className="lock" title={r === 'admin' ? t('adminLocked') : t('lockedTip')}>{r === 'admin' ? '🔒' : '—'}</span>
                        ) : (
                          <label className="switch">
                            <input type="checkbox" checked={!!matrix[r][p.key]} onChange={(e) => toggle(r, p.key, e.target.checked)}
                              aria-label={`${t(`perm.${p.key}`)} · ${roleName(r)}`} />
                            <span />
                          </label>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="muted" style={{ marginTop: 12 }}>🔒 {t('adminLocked')}</p>
    </div>
  );
}
