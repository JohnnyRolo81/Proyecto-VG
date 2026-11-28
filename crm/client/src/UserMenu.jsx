import React, { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n.jsx';
import Fit from './fit.jsx';
import { Show, usePerm, useRoleName, roleColor } from './perm.jsx';
import { useRegion, useNow, cityOf, clockParts, offsetOf, currencyLabel, rateText } from './region.jsx';

const GROUPS = ['dashboard', 'contacts', 'deals', 'tasks', 'db', 'users', 'access', 'regions'];
const GROUP_ICONS = { dashboard: '📊', contacts: '📇', deals: '💼', tasks: '✅', db: '🗄️', users: '👤', access: '🛡️', regions: '🌎' };

const initials = (s) => String(s).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

// Foco en el botón de cerrar al abrir un modal y Esc para cerrarlo.
function useModalKeys(onClose) {
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return closeRef;
}

/* ---------------- Perfil ---------------- */
function ProfileModal({ user, onClose }) {
  const { t, lang } = useLang();
  const roleName = useRoleName();
  const closeRef = useModalKeys(onClose);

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

/* ---------------- Zona horaria (lugar, hora, moneda, método de detección y ciudad) ---------------- */
function TimezoneModal({ onClose }) {
  const { t } = useLang();
  const { can } = usePerm();
  const { region, deviceTz, displayTz, matched, locale, loaded, city, customCity, cityFrom, capital, setCity,
    gps, source, gpsAllowed, askAllowed, detection: d, reopen, clearAnswer } = useRegion();
  const now = useNow(1000);
  const [editCity, setEditCity] = useState(false);
  const [cityDraft, setCityDraft] = useState('');
  const closeRef = useModalKeys(onClose);

  const clock = clockParts(now, displayTz, locale);
  const rate = rateText(region, locale);
  const showHero = can('ui.tz.place') || can('ui.tz.time') || can('ui.tz.currency') || can('ui.tz.zone');
  const showTiles = can('ui.tz.time') || can('ui.tz.currency') || can('ui.tz.zone');

  // Estado de cada método de detección y resultado de compararlos (todo automático: el usuario solo corrige si quiere).
  let gpsText = t('det.gps.off');
  if (gpsAllowed) {
    if (gps.status === 'active' && d.gpsLabel) {
      gpsText = d.gpsLabel + (gps.updatedAt ? ` · ${t('gps.s.updated').replace('{n}', Math.max(0, Math.round((now.getTime() - gps.updatedAt) / 1000)))}` : '');
    } else gpsText = t(`det.gps.${gps.status}`);
  }
  let resultKey = 'det.res.browserOnly';
  if (d.mismatch) resultKey = d.answered ? 'det.res.answered' : 'det.res.pending';
  else if (d.comparable) resultKey = 'det.res.match';
  const resultText = t(resultKey).replace('{pick}', d.answered ? t(`ask.pick.${d.answered.pick}`) : '');

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="tz-title">
        <button ref={closeRef} className="modal-close" onClick={onClose} aria-label={t('close')}>×</button>
        <h2 id="tz-title" style={{ marginTop: 0 }}>🕐 {t('tz.title')}</h2>

        {/* Sin los países cargados aún no se sabe dónde está el usuario: se muestra un hueco, nunca un lugar equivocado. */}
        {!loaded && <div className="loc-hero loc-skeleton" aria-hidden="true" />}

        {loaded && showHero && (
          <>
            <div className="loc-hero">
              <Show id="ui.tz.place">
                <div className="loc-hero-top">
                  <span className="loc-code lg" aria-hidden="true">{region.is_default ? '🌐' : region.code}</span>
                  <div className="loc-hero-names">
                    <div className="loc-city">{city}</div>
                    <div className="loc-country">{region.name}</div>
                  </div>
                  <span className="chip" style={{ '--c': source === 'gps' ? '#1f9d55' : '#6b7385' }}>{source === 'gps' ? '📡' : '🕐'} {t(`gps.src.${source}`)}</span>
                </div>
              </Show>
              {showTiles && (
                <div className="loc-tiles">
                  <Show id="ui.tz.time">
                    <div className="loc-tile loc-tile-time">
                      <span className="loc-tile-k">{t('loc.time')}</span>
                      <Fit as="strong" className="loc-tile-v">{clock.hm}<span className="loc-s">{clock.s}</span> <span className="loc-ap">{clock.period}</span></Fit>
                      <Fit as="small">{clock.date}</Fit>
                    </div>
                  </Show>
                  <Show id="ui.tz.currency">
                    <div className="loc-tile">
                      <span className="loc-tile-k">{t('loc.currency')}</span>
                      <Fit as="strong" className="loc-tile-v">{region.currency}</Fit>
                      <Fit as="small">{`${currencyLabel(region.currency, locale)}${rate ? ` · ${rate}` : ''}`}</Fit>
                    </div>
                  </Show>
                  <Show id="ui.tz.zone">
                    <div className="loc-tile">
                      <span className="loc-tile-k">{t('loc.tz')}</span>
                      <Fit as="strong" className="loc-tile-v loc-tz">{displayTz}</Fit>
                      <Fit as="small">{offsetOf(now, displayTz, locale)}</Fit>
                    </div>
                  </Show>
                </div>
              )}
            </div>
            <p className="muted loc-note">
              {source === 'gps' ? t('det.note.gps') : source === 'manual' ? t('det.note.manual') : (matched ? t('loc.detectedFrom') : t('loc.noMatch')).replace('{tz}', deviceTz)}
            </p>
          </>
        )}

        <Show id="ui.tz.gps">
          <div className="city-box gps-box">
            <div className="city-row">
              <span>🧭 {t('det.title')}</span>
              <span className="chip" style={{ '--c': source === 'gps' ? '#1f9d55' : source === 'manual' ? '#d98a00' : '#6b7385' }}>{t(`gps.src.${source}`)}</span>
            </div>
            <dl className="det-list">
              <div><dt>🧭 {t('det.browser')}</dt><dd>{d.tzLabel} <span className="muted">· {d.tz}</span></dd></div>
              <div><dt>📡 {t('det.gps')}</dt><dd>{gpsText}</dd></div>
              <div><dt>⚖️ {t('det.result')}</dt><dd className={d.mismatch && !d.answered ? 'det-warn' : ''}>{resultText}</dd></div>
            </dl>
            {askAllowed && (
              <div className="row">
                <button onClick={reopen}>📍 {t('det.fix')}</button>
                {d.answered && <button onClick={clearAnswer}>↩️ {t('det.forget')}</button>}
              </div>
            )}
            <p className="muted loc-note" style={{ margin: 0 }}>{t('det.help')}</p>
          </div>
        </Show>

        <Show id="ui.tz.city">
          <div className="city-box">
            <div className="city-row">
              <span>🏙️ {t('loc.city')}: <strong>{city}</strong></span>
              <span className="chip" style={{ '--c': cityFrom === 'custom' ? '#d98a00' : '#1f9d55' }}>
                {cityFrom === 'gps' ? t('gps.src.gps') : cityFrom === 'manual' ? t('gps.src.manual') : cityFrom === 'custom' ? t('loc.otherCity') : (cityFrom === 'capital' ? t('loc.capital') : t('loc.fromTz'))}
              </span>
            </div>
            {cityFrom === 'gps' || cityFrom === 'manual' ? (
              <p className="muted loc-note" style={{ margin: 0 }}>{cityFrom === 'gps' ? t('gps.cityFromGps') : t('ask.cityFromAnswer')}</p>
            ) : editCity ? (
              <form className="city-form" onSubmit={(e) => { e.preventDefault(); setCity(cityDraft); setEditCity(false); }}>
                <input autoFocus required minLength={2} maxLength={60} value={cityDraft} placeholder={t('loc.cityPh')} onChange={(e) => setCityDraft(e.target.value)} />
                <button className="primary">{t('save')}</button>
                <button type="button" onClick={() => setEditCity(false)}>{t('cancel')}</button>
              </form>
            ) : (
              <div className="row">
                <button onClick={() => { setCityDraft(customCity ? city : ''); setEditCity(true); }}>{customCity ? t('loc.changeCity') : t('loc.otherCityBtn')}</button>
                {customCity && <button onClick={() => setCity(null)}>{t('loc.backToCapital').replace('{capital}', capital || cityOf(displayTz))}</button>}
              </div>
            )}
            <p className="muted loc-note" style={{ margin: '8px 0 0' }}>{t('loc.cityHelp')}</p>
          </div>
        </Show>
      </div>
    </div>
  );
}

/* ---------------- Menú del usuario ---------------- */
// Desplegable de la barra superior: identidad, "Ver perfil" y "Zona horaria".
export default function UserMenu({ user }) {
  const { t } = useLang();
  const roleName = useRoleName();
  const { source } = useRegion();
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState(null); // null | 'profile' | 'zone'
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const choose = (name) => { setOpen(false); setModal(name); };

  return (
    <div className="user-menu" ref={box}>
      <button className="menu-trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="avatar-wrap">
          <span className="avatar">{initials(user.name)}</span>
          {source === 'gps' && <span className="status-dot" title={t('gps.src.gps')} />}
        </span>
        <span className="menu-name">{user.name}<small>{roleName(user.role)}</small></span>
        <span className="caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          <Show id="ui.menu.identity">
            <div className="menu-id">
              <span className="avatar avatar-md" aria-hidden="true">{initials(user.name)}</span>
              <div className="menu-id-text">
                <strong>{user.name}</strong>
                <span className="muted">{user.email}</span>
                <span className="chip" style={{ '--c': roleColor(user.role) }}>{roleName(user.role)}</span>
              </div>
            </div>
          </Show>
          <Show id="ui.menu.profile"><button role="menuitem" onClick={() => choose('profile')}>👤 {t('viewProfile')}</button></Show>
          <Show id="ui.menu.timezone"><button role="menuitem" onClick={() => choose('zone')}>🕐 {t('tz.title')}</button></Show>
        </div>
      )}
      {modal === 'profile' && <ProfileModal user={user} onClose={() => setModal(null)} />}
      {modal === 'zone' && <TimezoneModal onClose={() => setModal(null)} />}
    </div>
  );
}
