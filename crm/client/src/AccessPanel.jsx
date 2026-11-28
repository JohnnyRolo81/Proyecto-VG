import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useLang } from './i18n.jsx';

const GROUP_ICONS = {
  dashboard: '📊', contacts: '📇', deals: '💼', tasks: '✅', db: '🗄️', users: '👤', access: '🛡️',
  ui_header: '🧭', ui_menu: '📂', ui_profile: '📄', ui_dashboard: '📊', ui_contacts: '📇', ui_deals: '💼', ui_tasks: '✅', ui_db: '🗄️',
};

export default function AccessPanel() {
  const { t } = useLang();
  const [state, setState] = useState(null); // { roles, catalog, matrix }
  const [section, setSection] = useState('action'); // 'action' = módulos y acciones · 'ui' = elementos de la interfaz
  const [status, setStatus] = useState(null); // { ok, text }
  const load = () => api('/access').then(setState).catch((e) => setStatus({ ok: false, text: e.message }));
  useEffect(() => { load(); }, []);
  if (!state) return <p>{status ? <span className="error">{status.text}</span> : t('loading')}</p>;

  const { roles, matrix } = state;
  const catalog = state.catalog.filter((p) => p.kind === section);
  const groups = [...new Set(catalog.map((p) => p.group))];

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
      setStatus({ ok: true, text: t('savedOk') });
    } catch (e) {
      setStatus({ ok: false, text: e.message });
      load();
    }
  }
  const toggle = (role, permission, allowed) => apply([{ role, permission, allowed }]);
  const toggleGroup = (role, group, allowed) =>
    apply(catalog.filter((p) => p.group === group && !p.locked).map((p) => ({ role, permission: p.key, allowed })));

  async function reset() {
    if (!confirm(t('confirmReset'))) return;
    try { setState(await api('/access/reset', { method: 'POST' })); setStatus({ ok: true, text: t('savedOk') }); }
    catch (e) { setStatus({ ok: false, text: e.message }); }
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
          <button onClick={reset}>{t('resetDefaults')}</button>
        </div>
      </div>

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
              {roles.map((r) => <th key={r} className="center"><span className={`role-head role-${r}`}>{t(`role.${r}`)}</span></th>)}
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
                            type="checkbox" className="group-check" title={t('whole')} aria-label={`${t(`grp.${g}`)} · ${t(`role.${r}`)}`}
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
                              aria-label={`${t(`perm.${p.key}`)} · ${t(`role.${r}`)}`} />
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
