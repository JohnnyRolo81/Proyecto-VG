import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useLang } from './i18n.jsx';
import { Show, usePerm, useRoleName, roleColor } from './perm.jsx';
import ResetPassword from './ResetPassword.jsx';

const PAGE = 25;
const ICONS = { users: '👤', contacts: '📇', deals: '💼', tasks: '✅', password_resets: '🔑' };
const STAGE_COLOR = { nuevo: '#3b6ef5', contactado: '#d98a00', propuesta: '#8b5cf6', ganado: '#1f9d55', perdido: '#d64545' };
const NUMERIC = new Set(['id', 'amount']);

const initials = (s) => String(s).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
// SQLite guarda created_at en UTC ("YYYY-MM-DD HH:MM:SS"); due_date es solo fecha.
const parseDate = (s) => new Date(s.length > 10 ? `${s.replace(' ', 'T')}Z` : `${s}T00:00:00`);

function Chip({ color, children }) {
  return <span className="chip" style={{ '--c': color }}>{children}</span>;
}

export default function DbViewer() {
  const { t, lang } = useLang();
  const roleName = useRoleName();
  const { can, userId } = usePerm();
  const locale = lang === 'en' ? 'en-US' : 'es-MX';
  const [resetFor, setResetFor] = useState(null); // usuario al que se le restablece la contraseña
  const [reloadKey, setReloadKey] = useState(0);
  const [tables, setTables] = useState([]);
  const [current, setCurrent] = useState('contacts');
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { api('/db').then(setTables).catch((e) => setError(e.message)); }, [reloadKey]);
  useEffect(() => {
    const id = setTimeout(() => { setDebouncedQ(q); setOffset(0); }, 250);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => {
    let stale = false;
    setError('');
    api(`/db/${current}?limit=${PAGE}&offset=${offset}&q=${encodeURIComponent(debouncedQ)}`)
      .then((d) => { if (!stale) setData(d); })
      .catch((e) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [current, offset, debouncedQ, reloadKey]);

  const pick = (name) => { setCurrent(name); setOffset(0); setData(null); setQ(''); setDebouncedQ(''); };
  const fmtDate = (s, withTime) => parseDate(s).toLocaleString(locale, withTime
    ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
  const today = new Date().toISOString().slice(0, 10);
  // La columna "Resetear contraseña" solo existe en la tabla de usuarios y solo para quien puede editar usuarios (admin).
  const showReset = current === 'users' && can('users.edit');

  function renderCell(col, row) {
    const v = row[col];
    if (col === 'acknowledged_at' && !v) return <Chip color="#d98a00">○ {t('ack.pending')}</Chip>;
    if (v === null || v === undefined || v === '') return <span className="dim">—</span>;
    switch (col) {
      case 'method': return <Chip color="#6b7385">{t(`method.${v}`)}</Chip>;
      case 'acknowledged_at': return <span className="dim">{fmtDate(v, true)}</span>;
      case 'id': return <span className="mono dim">#{v}</span>;
      case 'name':
        return <span className="who"><span className="avatar">{initials(v)}</span><strong>{v}</strong></span>;
      case 'title': return <strong>{v}</strong>;
      case 'email': return <a className="link" href={`mailto:${v}`}>{v}</a>;
      case 'role': return <Chip color={roleColor(v)}>{roleName(v)}</Chip>;
      case 'stage': return <Chip color={STAGE_COLOR[v] || '#6b7385'}>{t(`stage.${v}`)}</Chip>;
      case 'amount':
        return <span className="mono">{new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v)}</span>;
      case 'done':
        return v ? <Chip color="#1f9d55">✓ {t('col.done')}</Chip> : <Chip color="#d98a00">○ {t('pending')}</Chip>;
      case 'due_date':
        return <span className={!row.done && v < today ? 'overdue' : ''}>{fmtDate(v)}</span>;
      case 'created_at': return <span className="dim">{fmtDate(v, true)}</span>;
      case 'contact_id': return <Chip color="#6b7385">#{v}</Chip>;
      default: return String(v);
    }
  }

  return (
    <div className="dbv">
      <p className="muted">{t('dbNote')}</p>

      <Show id="ui.db.cards">
        <div className="db-cards">
          {tables.map((tb) => (
            <button key={tb.name} className={`db-card ${tb.name === current ? 'active' : ''}`} onClick={() => pick(tb.name)}>
              <span className="db-icon">{ICONS[tb.name]}</span>
              <span className="db-meta">
                <strong>{t(`tbl.${tb.name}`)}</strong>
                <span className="muted">{tb.name} · {tb.columns.length} {t('columns')}</span>
              </span>
              <span className="db-count">{tb.count}</span>
            </button>
          ))}
        </div>
      </Show>

      <div className="db-panel">
        <div className="db-head">
          <h3>{ICONS[current]} {t(`tbl.${current}`)}</h3>
          <Show id="ui.db.search"><input className="db-search" type="search" placeholder={t('filterRows')} value={q} onChange={(e) => setQ(e.target.value)} /></Show>
        </div>
        {error && <div className="error" style={{ padding: '0 16px 12px' }}>{error}</div>}
        {!data && !error && <p className="muted" style={{ padding: 16 }}>{t('loading')}</p>}
        {data && (
          <>
            <div className="db-scroll">
              <table className="db-table">
                <thead>
                  <tr>
                    {data.columns.map((c) => <th key={c} className={NUMERIC.has(c) ? 'num' : ''}>{t(`col.${c}`)}</th>)}
                    {showReset && <Show id="ui.db.col.reset_password"><th>{t('col.reset_password')}</th></Show>}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.id}>
                      {data.columns.map((c) => <td key={c} className={NUMERIC.has(c) ? 'num' : ''}>{renderCell(c, r)}</td>)}
                      {showReset && (
                        <Show id="ui.db.col.reset_password">
                          <td>
                            <button disabled={r.id === userId} title={r.id === userId ? t('resetSelfTip') : t('resetBtn')}
                              onClick={() => setResetFor(r)}>🔑 {t('resetBtn')}</button>
                          </td>
                        </Show>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.rows.length && (
                <div className="db-empty"><span>{ICONS[current]}</span><p>{debouncedQ ? t('noMatches') : t('empty')}</p></div>
              )}
            </div>
            <Show id="ui.db.pagination">
              <div className="db-foot">
                <span className="muted">{data.total ? offset + 1 : 0}–{Math.min(offset + PAGE, data.total)} {t('of')} {data.total} {t('rows')}</span>
                <span className="row">
                  <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('prev')}</button>
                  <button disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>{t('next')}</button>
                </span>
              </div>
            </Show>
          </>
        )}
      </div>
      {resetFor && <ResetPassword target={resetFor} onClose={() => setResetFor(null)} onDone={() => setReloadKey((k) => k + 1)} />}
    </div>
  );
}
