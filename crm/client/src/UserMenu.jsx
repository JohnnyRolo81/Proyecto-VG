import React, { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n.jsx';
import { Show, useRoleName, roleColor } from './perm.jsx';
import { useRegion, useNow, cityOf } from './region.jsx';

const GROUPS = ['dashboard', 'contacts', 'deals', 'tasks', 'db', 'users', 'access', 'regions'];
const GROUP_ICONS = { dashboard: '📊', contacts: '📇', deals: '💼', tasks: '✅', db: '🗄️', users: '👤', access: '🛡️', regions: '🌎' };

const initials = (s) => String(s).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function ProfileModal({ user, onClose }) {
  const { t, lang } = useLang();
  const roleName = useRoleName();
  const { region, deviceTz, displayTz, matched, locale, timeIn, place, city, customCity, cityFrom, capital, setCity,
    mode, setMode, gps, source, fallbackReason, usingGps } = useRegion();
  const now = useNow(1000);
  const [editCity, setEditCity] = useState(false);
  const [cityDraft, setCityDraft] = useState('');
  let currencyName = region.currency;
  try { currencyName = new Intl.DisplayNames([locale], { type: 'currency' }).of(region.currency) || region.currency; } catch { /* sin nombre */ }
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
            <span className="chip" style={{ '--c': roleColor(user.role) }}>{roleName(user.role)}</span>
          </div>
        </div>

        <dl className="profile-data">
          <Show id="ui.profile.email"><div><dt>{t('email')}</dt><dd>{user.email}</dd></div></Show>
          <Show id="ui.profile.role"><div><dt>{t('role')}</dt><dd>{roleName(user.role)}</dd></div></Show>
          <Show id="ui.profile.since"><div><dt>{t('memberSince')}</dt><dd>{since}</dd></div></Show>
        </dl>

        <Show id="ui.profile.location">
          <h3 className="profile-sub">{t('loc.title')}</h3>
          <dl className="profile-data">
            <div><dt>{t('loc.place')}</dt><dd>{place}</dd></div>
            <div><dt>{t('loc.tz')}</dt><dd>{displayTz}</dd></div>
            <div><dt>{t('loc.time')}</dt><dd>{timeIn(now, { dateStyle: 'medium', timeStyle: 'medium' })}</dd></div>
            <div><dt>{t('loc.currency')}</dt><dd>{currencyName} ({region.currency})</dd></div>
            {region.currency !== 'USD' && (
              <div><dt>{t('loc.rate')}</dt><dd>1 USD = {new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(region.rate)} {region.currency}</dd></div>
            )}
          </dl>
          <p className="muted loc-note">
            {source === 'gps' ? t('gps.detectedByGps') : (matched ? t('loc.detectedFrom') : t('loc.noMatch')).replace('{tz}', deviceTz)}
          </p>

          <Show id="ui.profile.gps">
            <div className="city-box gps-box">
              <div className="city-row">
                <span>📡 {t('gps.title')}</span>
                <span className="chip" style={{ '--c': source === 'gps' ? '#1f9d55' : '#6b7385' }}>{t(`gps.src.${source}`)}</span>
              </div>
              <div className="segmented" role="radiogroup" aria-label={t('gps.title')}>
                <button role="radio" aria-checked={mode === 'tz'} className={mode === 'tz' ? 'active' : ''} onClick={() => setMode('tz')}>🕐 {t('gps.tz')}</button>
                <button role="radio" aria-checked={mode === 'gps'} className={mode === 'gps' ? 'active' : ''} onClick={() => setMode('gps')}>📡 {t('gps.gps')}</button>
              </div>
              {mode === 'gps' && (
                <div className={`gps-status ${fallbackReason ? 'warn' : ''}`} role="status">
                  {fallbackReason && <>↩️ {t(`gps.s.${fallbackReason}`)}</>}
                  {!fallbackReason && gps.status === 'locating' && <>⏳ {t('gps.s.locating')}</>}
                  {!fallbackReason && gps.status === 'active' && gps.place && (
                    <>
                      ✅ {t('gps.s.active')}
                      {gps.place.accuracy !== 'city' && <> · {t('gps.s.accuracyTz')}</>}
                      {gps.updatedAt && <> · {t('gps.s.updated').replace('{n}', Math.max(0, Math.round((now.getTime() - gps.updatedAt) / 1000)))}</>}
                      {gps.coords && <div className="muted">{t('gps.coords')}: {gps.coords.lat}, {gps.coords.lon}</div>}
                    </>
                  )}
                </div>
              )}
              <p className="muted loc-note" style={{ margin: 0 }}>{t('gps.help')}</p>
            </div>
          </Show>

          <Show id="ui.profile.city">
            <div className="city-box">
              <div className="city-row">
                <span>🏙️ {t('loc.city')}: <strong>{city}</strong></span>
                <span className="chip" style={{ '--c': cityFrom === 'custom' ? '#d98a00' : '#1f9d55' }}>
                  {cityFrom === 'gps' ? t('gps.src.gps') : cityFrom === 'custom' ? t('loc.otherCity') : (cityFrom === 'capital' ? t('loc.capital') : t('loc.fromTz'))}
                </span>
              </div>
              {usingGps && cityFrom === 'gps' ? (
                <p className="muted loc-note" style={{ margin: 0 }}>{t('gps.cityFromGps')}</p>
              ) : editCity ? (
                <form className="city-form" onSubmit={(e) => { e.preventDefault(); setCity(cityDraft); setEditCity(false); }}>
                  <input autoFocus required minLength={2} maxLength={60} value={cityDraft} placeholder={t('loc.cityPh')} onChange={(e) => setCityDraft(e.target.value)} />
                  <button className="primary">{t('save')}</button>
                  <button type="button" onClick={() => setEditCity(false)}>{t('cancel')}</button>
                </form>
              ) : (
                <div className="row">
                  <button onClick={() => { setCityDraft(customCity || ''); setEditCity(true); }}>{customCity ? t('loc.changeCity') : t('loc.otherCityBtn')}</button>
                  {customCity && <button onClick={() => setCity(null)}>{t('loc.backToCapital').replace('{capital}', capital || cityOf(displayTz))}</button>}
                </div>
              )}
              <p className="muted loc-note" style={{ margin: '8px 0 0' }}>{t('loc.cityHelp')}</p>
            </div>
          </Show>
        </Show>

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
  const roleName = useRoleName();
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
        <span className="menu-name">{user.name}<small>{roleName(user.role)}</small></span>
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
