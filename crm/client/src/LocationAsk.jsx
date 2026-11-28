import React, { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n.jsx';
import { useRegion } from './region.jsx';

// "¿Dónde se encuentra ubicado?": aparece cuando la ubicación que informa el navegador (zona horaria) y la del GPS no
// coinciden, o cuando el usuario pide corregirla. La respuesta se recuerda para esa misma combinación.
export default function LocationAsk() {
  const r = useRegion();
  return r.asking ? <AskDialog r={r} /> : null;
}

function AskDialog({ r }) {
  const { t } = useLang();
  const d = r.detection;
  const [other, setOther] = useState(false);
  const [form, setForm] = useState({ region: r.region.code, city: '' });
  const firstRef = useRef(null);
  const { snooze } = r;

  useEffect(() => { firstRef.current?.focus(); }, [other]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') snooze(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [snooze]);

  const regions = r.regions.length ? r.regions : [r.region];
  const ordered = [...regions.filter((x) => !x.is_default), ...regions.filter((x) => x.is_default)];

  return (
    <div className="modal-backdrop">
      <div className="modal ask" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-body">
        <h2 id="ask-title" style={{ marginTop: 0 }}>📍 {t('ask.title')}</h2>
        <p id="ask-body" className="muted">{d.mismatch ? t('ask.body') : t('ask.bodyForced')}</p>

        <div className="ask-options">
          {d.gpsLabel && (
            <button ref={other ? undefined : firstRef} className="ask-opt" onClick={() => r.answer('gps')}>
              <span className="ask-ico">📡</span>
              <span className="ask-txt"><small>{t('ask.gps')}</small><strong>{d.gpsLabel}</strong></span>
            </button>
          )}
          <button className="ask-opt" onClick={() => r.answer('tz')}>
            <span className="ask-ico">🧭</span>
            <span className="ask-txt"><small>{t('ask.tz')}</small><strong>{d.tzLabel}</strong><small className="muted">{d.tz}</small></span>
          </button>
          {!other ? (
            <button className="ask-opt" onClick={() => setOther(true)}>
              <span className="ask-ico">✏️</span>
              <span className="ask-txt"><strong>{t('ask.other')}</strong></span>
            </button>
          ) : (
            <form className="ask-other" onSubmit={(e) => { e.preventDefault(); r.answer('manual', { region: form.region, city: form.city.trim() }); }}>
              <label className="field"><span className="muted">{t('rg.country')}</span>
                <select value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })}>
                  {ordered.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
                </select>
              </label>
              <label className="field"><span className="muted">{t('loc.city')}</span>
                <input ref={firstRef} required minLength={2} maxLength={60} value={form.city} placeholder={t('loc.cityPh')} onChange={(e) => setForm({ ...form, city: e.target.value })} />
              </label>
              <div className="row"><button className="primary">{t('ask.useThis')}</button><button type="button" onClick={() => setOther(false)}>{t('cancel')}</button></div>
            </form>
          )}
        </div>

        <p className="muted ask-foot">{t('ask.remember')}</p>
        <div className="row"><button onClick={snooze}>{t('ask.later')}</button><span className="muted ask-later">{t('ask.laterHint')}</span></div>
      </div>
    </div>
  );
}
