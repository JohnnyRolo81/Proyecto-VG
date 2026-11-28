import React, { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n.jsx';
import { Show } from './perm.jsx';

const ROLE_COLOR = { admin: '#d64545', manager: '#8b5cf6', user: '#3b6ef5', viewer: '#6b7385' };
const GROUPS = ['dashboard', 'contacts', 'deals', 'tasks', 'db', 'users', 'access'];
const GROUP_ICONS = { dashboard: '📊', contacts: '📇', deals: '💼', tasks: '✅', db: '🗄️', users: '👤', access: '🛡️' };

const initials = (s) => String(s).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function ProfileModal({ user, onClose }) {
  const { t, lang } = useLang();
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const since = user.created_at
    ? new Date(`${user.created_at.replace(' ', 'T')}Z`).toLocaleDateString(lang === 'en' ? 'en-US' : 'es-MX', { dateStyle: 'long' })
    : '—';
  const granted = new Set(user.permissions || []);
  const groups = GROUPS.map((g) => ({ g, items: [...granted].filter((p) => p.startsWith(`${g}.`)) })).filter((x) => x.items.length);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <button ref={closeRef} className="modal-close" onClick={onClose} aria-label={t('close')}>×</button>

        <div className="profile-top">
          <span className="avatar avatar-lg">{initials(user.name)}</span>
          <div>
            <h2 id="profile-title">{user.name}</h2>
            <span className="chip" style={{ '--c': ROLE_COLOR[user.role] || '#6b7385' }}>{t(`role.${user.role}`)}</span>
          </div>
        </div>

        <dl className="profile-data">
          <Show id="ui.profile.email"><div><dt>{t('email')}</dt><dd>{user.email}</dd></div></Show>
          <Show id="ui.profile.role"><div><dt>{t('role')}</dt><dd>{t(`role.${user.role}`)}</dd></div></Show>
          <Show id="ui.profile.since"><div><dt>{t('memberSince')}</dt><dd>{since}</dd></div></Show>
        </dl>

        <Show id="ui.profile.permissions">
          <h3 className="profile-sub">{t('myAccess')}</h3>
          {groups.length ? (
            <div className="profile-perms">
              {groups.map(({ g, items }) => (
                <div key={g} className="perm-group">
                  <strong>{GROUP_ICONS[g]} {t(`grp.${g}`)}</strong>
                  <div className="perm-chips">
                    {items.map((p) => <span key={p} className="chip" style={{ '--c': '#1f9d55' }}>{t(`perm.${p}`)}</span>)}
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="muted">{t('noPerms')}</p>}
        </Show>
      </div>
    </div>
  );
}

// Menú desplegable del usuario (en la barra superior). Por ahora: "Ver perfil".
export default function UserMenu({ user }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="user-menu" ref={box}>
      <button className="menu-trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="avatar">{initials(user.name)}</span>
        <span className="menu-name">{user.name}<small>{t(`role.${user.role}`)}</small></span>
        <span className="caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          <Show id="ui.menu.identity"><div className="menu-head"><strong>{user.name}</strong><span className="muted">{user.email}</span></div></Show>
          <Show id="ui.menu.profile"><button role="menuitem" onClick={() => { setOpen(false); setProfile(true); }}>👤 {t('viewProfile')}</button></Show>
        </div>
      )}
      {profile && <ProfileModal user={user} onClose={() => setProfile(false)} />}
    </div>
  );
}
