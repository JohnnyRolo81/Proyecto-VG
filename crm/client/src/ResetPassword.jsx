import React, { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useLang } from './i18n.jsx';

const METHODS = ['en_persona', 'llamada', 'videollamada', 'otro'];

// Asistente de dos pasos para que un administrador restablezca la contraseña de un usuario que no puede
// recuperar su cuenta. Paso 1: declara la autorización del usuario. Paso 2: confirma su identidad y fija la nueva contraseña.
export default function ResetPassword({ target, onClose, onDone }) {
  const { t } = useLang();
  const [step, setStep] = useState(1); // 1 = autorización · 2 = verificación · 3 = listo
  const [auth, setAuth] = useState({ confirmed: false, method: 'en_persona', note: '' });
  const [challenge, setChallenge] = useState(null);
  const [verify, setVerify] = useState({ adminPw: '', mode: 'generate', newPw: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const firstRef = useRef(null);

  useEffect(() => { firstRef.current?.focus(); }, [step]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  const close = () => { if (step === 3) onDone?.(); onClose(); };

  async function start(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const r = await api(`/users/${target.id}/reset-password/start`, { method: 'POST', body: auth });
      setChallenge(r.challenge);
      setStep(2);
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  async function confirmReset(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const body = { challenge, admin_password: verify.adminPw };
      if (verify.mode === 'custom') body.new_password = verify.newPw;
      setResult(await api(`/users/${target.id}/reset-password/confirm`, { method: 'POST', body }));
      setVerify({ adminPw: '', mode: 'generate', newPw: '' }); // no se conservan contraseñas en memoria del formulario
      setStep(3);
    } catch (err) {
      setError(err.message);
      // Si el desafío ya no sirve (expiró, se usó) se vuelve al paso 1; si solo falló la contraseña, se queda en el 2.
      if (/expir|inválida|ya se usó/i.test(err.message)) { setChallenge(null); setStep(1); }
    }
    setBusy(false);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(result.password); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* sin portapapeles */ }
  }

  const steps = [t('rp.step1'), t('rp.step2'), t('rp.step3')];

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="rp-title">
        <button className="modal-close" onClick={close} aria-label={t('close')}>×</button>
        <h2 id="rp-title" style={{ marginTop: 0 }}>🔑 {t('rp.title')}</h2>

        <ol className="stepper" aria-label="pasos">
          {steps.map((s, i) => (
            <li key={s} className={step === i + 1 ? 'current' : step > i + 1 ? 'done' : ''} aria-current={step === i + 1 ? 'step' : undefined}>
              <span>{step > i + 1 ? '✓' : i + 1}</span>{s}
            </li>
          ))}
        </ol>

        <div className="rp-target">
          <span className="avatar">{String(target.name).split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')}</span>
          <div><strong>{target.name}</strong><div className="muted">{target.email}</div></div>
        </div>

        {step === 1 && (
          <form onSubmit={start} className="grid">
            <p className="muted" style={{ margin: 0 }}>{t('rp.intro')}</p>
            <label className="check-row">
              <input ref={firstRef} type="checkbox" checked={auth.confirmed} onChange={(e) => setAuth({ ...auth, confirmed: e.target.checked })} />
              <span>{t('rp.confirmCheck').replace('{name}', target.name)}</span>
            </label>
            <label className="field">
              <span className="muted">{t('rp.method')}</span>
              <select value={auth.method} onChange={(e) => setAuth({ ...auth, method: e.target.value })}>
                {METHODS.map((m) => <option key={m} value={m}>{t(`method.${m}`)}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="muted">{t('rp.note')}</span>
              <textarea required minLength={5} maxLength={300} value={auth.note} placeholder={t('rp.notePh')}
                onChange={(e) => setAuth({ ...auth, note: e.target.value })} />
            </label>
            {error && <div className="error">{error}</div>}
            <div className="row"><button className="primary" disabled={!auth.confirmed || auth.note.trim().length < 5 || busy}>{t('rp.continue')}</button>
              <button type="button" onClick={close}>{t('cancel')}</button></div>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={confirmReset} className="grid">
            <p className="muted" style={{ margin: 0 }}>{t('rp.step2Intro')}</p>
            <label className="field">
              <span className="muted">{t('rp.adminPw')}</span>
              <input ref={firstRef} type="password" required autoComplete="current-password" value={verify.adminPw}
                onChange={(e) => setVerify({ ...verify, adminPw: e.target.value })} />
            </label>
            <fieldset className="radio-group">
              <legend className="muted">{t('rp.newPwMode')}</legend>
              <label className="check-row"><input type="radio" name="pwmode" checked={verify.mode === 'generate'} onChange={() => setVerify({ ...verify, mode: 'generate' })} /><span>{t('rp.generate')}</span></label>
              <label className="check-row"><input type="radio" name="pwmode" checked={verify.mode === 'custom'} onChange={() => setVerify({ ...verify, mode: 'custom' })} /><span>{t('rp.custom')}</span></label>
              {verify.mode === 'custom' && (
                <input type="text" autoComplete="off" minLength={6} required placeholder={t('rp.newPw')} value={verify.newPw}
                  onChange={(e) => setVerify({ ...verify, newPw: e.target.value })} />
              )}
            </fieldset>
            {error && <div className="error">{error}</div>}
            <div className="row">
              <button className="primary" disabled={busy || !verify.adminPw}>{t('rp.do')}</button>
              <button type="button" disabled={busy} onClick={() => { setError(''); setStep(1); }}>{t('rp.back')}</button>
            </div>
          </form>
        )}

        {step === 3 && result && (
          <div className="grid">
            <div className="rp-ok">✅ <strong>{t('rp.done')}</strong></div>
            <p className="muted" style={{ margin: 0 }}>{t('rp.doneBody').replace('{name}', target.name)}</p>
            {result.generated ? (
              <div className="rp-secret">
                <span className="muted">{t('rp.shareLabel')}</span>
                <div className="rp-secret-row"><code>{result.password}</code><button onClick={copy}>{copied ? `✓ ${t('rp.copied')}` : t('rp.copy')}</button></div>
                <span className="muted">{t('rp.shareHint')}</span>
              </div>
            ) : <p className="muted" style={{ margin: 0 }}>{t('rp.customDone')}</p>}
            <div className="row"><button ref={firstRef} className="primary" onClick={close}>{t('rp.close')}</button></div>
          </div>
        )}
      </div>
    </div>
  );
}

// Aviso que ve el usuario al iniciar sesión después de que un administrador le restableció la contraseña.
// Es un aviso de seguridad: no se puede ocultar desde el control de acceso.
export function ResetNotice({ notice, onAck }) {
  const { t, lang } = useLang();
  const [busy, setBusy] = useState(false);
  const okRef = useRef(null);
  useEffect(() => { okRef.current?.focus(); }, []);
  const when = new Date(`${notice.created_at.replace(' ', 'T')}Z`).toLocaleString(lang === 'en' ? 'en-US' : 'es-MX', { dateStyle: 'long', timeStyle: 'short' });
  async function ack() {
    setBusy(true);
    try { await api('/auth/ack-reset', { method: 'POST' }); } catch { /* si falla, el aviso volverá a mostrarse */ }
    onAck();
  }
  return (
    <div className="modal-backdrop">
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="notice-title">
        <h2 id="notice-title" style={{ marginTop: 0 }}>🔔 {t('notice.title')}</h2>
        <p>{t('notice.body').replace('{admin}', notice.admin_name).replace('{date}', when).replace('{method}', t(`method.${notice.method}`))}</p>
        <p className="muted">{t('notice.changed')}</p>
        <p className="notice-warn">⚠️ {t('notice.warn')}</p>
        <div className="row"><button ref={okRef} className="primary" disabled={busy} onClick={ack}>{t('notice.ok')}</button></div>
      </div>
    </div>
  );
}
