import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { useLang } from './i18n.jsx';
import { useRegion, useNow, deviceTz, resolveRegion } from './region.jsx';

const empty = { code: '', name: '', capital: '', currency: '', timezone: '', timezones: '', rate: '' };
const list = (key) => { try { return Intl.supportedValuesOf(key); } catch { return []; } };

// Pantalla del administrador: países con su moneda, zona horaria y tasa de cambio (unidades por 1 USD).
// Solo admin (permiso bloqueado regions.manage). Lo que se edita aquí afecta a todos los usuarios al recargar.
export default function RegionsAdmin() {
  const { t } = useLang();
  const { reload, locale } = useRegion();
  const [regions, setRegions] = useState([]);
  const [form, setForm] = useState(null); // null = cerrado · { ..., editing: true } al editar
  const [msg, setMsg] = useState(null); // { ok, text }
  const now = useNow(15000);
  const tz = deviceTz();
  const detected = useMemo(() => resolveRegion(regions, tz), [regions, tz]);
  const timeZones = useMemo(() => list('timeZone'), []);
  const currencies = useMemo(() => list('currency'), []);

  const load = useCallback(() => api('/regions').then(setRegions).catch((e) => setMsg({ ok: false, text: e.message })), []);
  useEffect(() => { load(); }, [load]);

  const detectedCity = detected.capital || '';
  const timeNow = (zone) => {
    try { return new Intl.DateTimeFormat(locale, { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(now); } catch { return '—'; }
  };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  function openNew() { setMsg(null); setForm({ ...empty }); }
  function openEdit(r) {
    setMsg(null);
    setForm({
      code: r.code, name: r.name, capital: r.capital || '', currency: r.currency, timezone: r.timezone || '', rate: String(r.rate),
      timezones: r.timezones.filter((z) => z !== r.timezone).join(', '), editing: true, isDefault: r.is_default,
    });
  }

  async function save(e) {
    e.preventDefault();
    setMsg(null);
    const body = {
      code: form.code, name: form.name, capital: form.capital, currency: form.currency, rate: Number(form.rate),
      timezone: form.timezone, timezones: form.timezones.split(',').map((z) => z.trim()).filter(Boolean),
    };
    try {
      const next = await api(form.editing ? `/regions/${form.code}` : '/regions', { method: form.editing ? 'PUT' : 'POST', body });
      setRegions(next);
      reload();
      setForm(null);
      setMsg({ ok: true, text: t('rg.saved') });
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }

  async function remove(r) {
    if (!confirm(`${t('rg.confirmDelete')} "${r.name}"?`)) return;
    try { setRegions(await api(`/regions/${r.code}`, { method: 'DELETE' })); reload(); setMsg({ ok: true, text: t('rg.saved') }); } catch (err) { setMsg({ ok: false, text: err.message }); }
  }

  const usd = form?.currency?.toUpperCase() === 'USD';

  return (
    <div>
      <div className="access-head">
        <div>
          <h3>🌎 {t('rg.title')}</h3>
          <p className="muted">{t('rg.help')}</p>
        </div>
        <div className="access-actions">
          {msg && <span className={msg.ok ? 'ok-msg' : 'error'}>{msg.ok ? '✓ ' : ''}{msg.text}</span>}
          <button className="primary" onClick={openNew}>{t('rg.new')}</button>
        </div>
      </div>

      <div className="card rg-detected">
        <span>🧭 {t('rg.detected')}: <strong>{tz}</strong> → <strong>{detected.name}{detectedCity && ` · ${detectedCity}`}</strong></span>
        <span className="muted">{detected.currency} · {timeNow(detected.timezone || tz)}</span>
      </div>

      {form && (
        <form className="card grid rg-form" onSubmit={save}>
          <h3 style={{ margin: 0 }}>{form.editing ? `${t('edit')}: ${form.name}` : t('rg.new')}</h3>
          <div className="rg-grid">
            <label className="field"><span className="muted">{t('rg.code')}</span>
              <input value={form.code} onChange={set('code')} required maxLength={2} disabled={form.editing} placeholder="CO" style={{ textTransform: 'uppercase' }} />
            </label>
            <label className="field"><span className="muted">{t('rg.country')}</span>
              <input value={form.name} onChange={set('name')} required minLength={2} maxLength={60} placeholder="Colombia" />
            </label>
            {!form.isDefault && (
              <label className="field"><span className="muted">{t('rg.capital')}</span>
                <input value={form.capital} onChange={set('capital')} required minLength={2} maxLength={60} placeholder="Bogotá" />
                <span className="muted rg-hint">{t('rg.capitalHelp')}</span>
              </label>
            )}
            <label className="field"><span className="muted">{t('rg.currency')}</span>
              <input value={form.currency} onChange={set('currency')} required list="rg-currencies" maxLength={3} placeholder="COP" style={{ textTransform: 'uppercase' }} />
            </label>
            <label className="field"><span className="muted">{t('rg.rate')}</span>
              <input type="number" step="any" min="0" required value={usd ? '1' : form.rate} disabled={usd} onChange={set('rate')} placeholder="4000" />
              <span className="muted rg-hint">{usd ? t('rg.rateUsd') : t('rg.rateHelp')}</span>
            </label>
            {!form.isDefault && (
              <>
                <label className="field"><span className="muted">{t('rg.tz')}</span>
                  <input value={form.timezone} onChange={set('timezone')} required list="rg-timezones" placeholder="America/Bogota" />
                  {form.timezone && <span className="muted rg-hint">🕐 {timeNow(form.timezone)}</span>}
                </label>
                <label className="field rg-wide"><span className="muted">{t('rg.detectTz')}</span>
                  <input value={form.timezones} onChange={set('timezones')} placeholder="America/Cancun, America/Tijuana" />
                </label>
              </>
            )}
          </div>
          {form.isDefault && <p className="muted" style={{ margin: 0 }}>{t('rg.defaultNote')}</p>}
          <datalist id="rg-currencies">{currencies.map((c) => <option key={c} value={c} />)}</datalist>
          <datalist id="rg-timezones">{timeZones.map((z) => <option key={z} value={z} />)}</datalist>
          <div className="row"><button className="primary">{t('save')}</button><button type="button" onClick={() => setForm(null)}>{t('cancel')}</button></div>
        </form>
      )}

      <table>
        <thead>
          <tr><th>{t('rg.country')}</th><th>{t('rg.capital')}</th><th>{t('rg.code')}</th><th>{t('rg.currency')}</th><th>{t('rg.rate')}</th><th>{t('rg.tz')}</th><th>{t('rg.detects')}</th><th /></tr>
        </thead>
        <tbody>
          {regions.map((r) => (
            <tr key={r.code} className={r.code === detected.code ? 'rg-current' : ''}>
              <td><strong>{r.name}</strong> {r.code === detected.code && <span className="chip" style={{ '--c': '#1f9d55' }}>{t('rg.you')}</span>}</td>
              <td>{r.capital || <span className="muted">—</span>}</td>
              <td className="mono">{r.is_default ? '—' : r.code}</td>
              <td><strong>{r.currency}</strong></td>
              <td>{r.currency === 'USD' ? '1' : `1 USD = ${new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(r.rate)}`}</td>
              <td>{r.timezone ? <>{r.timezone} <span className="muted">· {timeNow(r.timezone)}</span></> : <span className="muted">{t('rg.userTz')}</span>}</td>
              <td className="muted">{r.is_default ? t('rg.everythingElse') : r.timezones.length}</td>
              <td className="actions">
                <button onClick={() => openEdit(r)}>{t('edit')}</button>
                {!r.is_default && <button className="danger" onClick={() => remove(r)}>{t('delete')}</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
