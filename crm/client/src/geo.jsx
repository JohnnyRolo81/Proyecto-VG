import { useEffect, useState } from 'react';
import { api } from './api.js';

// Seguimiento por GPS en tiempo real. El navegador entrega la posición (con permiso del usuario) y este hook la
// convierte en país y ciudad con la API propia POST /api/geo/reverse (offline: nada sale a servicios externos).
//
//  · Las coordenadas se redondean a 2 decimales (~1 km) ANTES de enviarlas: para saber la ciudad no hace falta más.
//  · "Tiempo real": watchPosition avisa de cada cambio, pero solo se consulta a la API si el usuario se movió ≥ 1 km,
//    pasaron 5 min, o la consulta anterior falló; y nunca más de una cada 10 s.
//  · PLAN B: cualquier fallo (permiso denegado, sin GPS, tiempo agotado, API caída, sin datos) NO rompe nada:
//    el estado lo indica y region.jsx vuelve a usar la zona horaria del navegador.
const RAD = Math.PI / 180;
const MOVE_KM = 1;
const REFRESH_MS = 5 * 60 * 1000;
const MIN_GAP_MS = 10 * 1000;
const RETRY_MS = 30 * 1000;

export const kmBetween = (lat1, lon1, lat2, lon2) => {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
};
const round2 = (n) => Math.round(n * 100) / 100;

// Desfase actual de una zona horaria respecto a UTC, en minutos (null si no se puede calcular).
export function offsetMinutes(tz, date = new Date()) {
  try {
    const v = new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(date).find((p) => p.type === 'timeZoneName')?.value || '';
    const m = /GMT([+-])(\d{2}):(\d{2})/.exec(v);
    return m ? (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10)) : 0; // "GMT" a secas = UTC
  } catch { return null; }
}

// País de la zona horaria del navegador (POST /api/geo/zone). Solo se consulta cuando hay GPS que comparar, y se
// guarda en la sesión para no repetirla. Si falla, region.jsx compara las zonas por su desfase (plan B).
export function useZoneCountry(tz, enabled, lang) {
  const [state, setState] = useState({ code: null, name: null, status: 'idle' }); // idle | loading | ok | error
  useEffect(() => {
    if (!enabled) return undefined;
    const key = `crm_zone_${tz}_${lang}`;
    try {
      const cached = sessionStorage.getItem(key);
      if (cached) { setState(JSON.parse(cached)); return undefined; }
    } catch { /* sin almacenamiento */ }
    let cancelled = false;
    setState({ code: null, name: null, status: 'loading' });
    api('/geo/zone', { method: 'POST', body: { tz, lang } })
      .then((r) => {
        const s = { code: r.country_code, name: r.country, status: 'ok' };
        try { sessionStorage.setItem(key, JSON.stringify(s)); } catch { /* sin almacenamiento */ }
        if (!cancelled) setState(s);
      })
      .catch(() => { if (!cancelled) setState({ code: null, name: null, status: 'error' }); });
    return () => { cancelled = true; };
  }, [tz, enabled, lang]);
  return state;
}

const IDLE = { status: 'off', place: null, coords: null, updatedAt: null };

// status: off · locating · active · denied · unavailable · timeout · unsupported · api-error
export function useGps(enabled, lang) {
  const [state, setState] = useState(IDLE);

  useEffect(() => {
    if (!enabled) { setState(IDLE); return undefined; }
    if (!navigator.geolocation) { setState({ ...IDLE, status: 'unsupported' }); return undefined; }
    setState({ ...IDLE, status: 'locating' });

    let cancelled = false;
    let busy = false;
    let last = null; // { lat, lon, at } de la última consulta a la API

    async function resolve(lat, lon) {
      busy = true;
      try {
        const place = await api('/geo/reverse', { method: 'POST', body: { lat, lon, lang } });
        if (!cancelled) setState({ status: 'active', place, coords: { lat, lon }, updatedAt: Date.now() });
      } catch {
        // Si ya había un lugar se conserva (el último conocido); si no, queda "api-error" y se usa el plan B.
        if (!cancelled) setState((s) => ({ ...s, status: s.place ? 'active' : 'api-error', coords: { lat, lon } }));
        if (last) last.at = Date.now() - REFRESH_MS + RETRY_MS; // reintento pronto, no a los 5 min
      }
      busy = false;
    }

    const onPosition = (pos) => {
      const lat = round2(pos.coords.latitude);
      const lon = round2(pos.coords.longitude);
      const now = Date.now();
      const moved = last ? kmBetween(last.lat, last.lon, lat, lon) : Infinity;
      const due = !last || moved >= MOVE_KM || now - last.at >= REFRESH_MS;
      if (busy || !due || (last && now - last.at < MIN_GAP_MS)) return;
      last = { lat, lon, at: now };
      resolve(lat, lon);
    };

    const onError = (err) => {
      if (cancelled) return;
      const status = err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable';
      setState((s) => ({ ...s, status }));
    };

    // Nada de esto debe poder romper la aplicación: si el navegador lanza un error (política de permisos, API ausente…)
    // se pasa al plan B (zona horaria) y la limpieza no falla aunque el GPS ya no exista.
    let watchId = null;
    try {
      watchId = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: false, maximumAge: 30000, timeout: 20000 });
    } catch {
      setState({ ...IDLE, status: 'unavailable' });
      return undefined;
    }
    return () => {
      cancelled = true;
      try { navigator.geolocation?.clearWatch(watchId); } catch { /* no hay nada que liberar */ }
    };
  }, [enabled, lang]);

  return state;
}
