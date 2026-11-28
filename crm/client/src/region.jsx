import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLang } from './i18n.jsx';
import { useGps } from './geo.jsx';

// País, ciudad, moneda y hora del lugar donde el usuario abre el CRM.
//
// DOS MÉTODOS DE DETECCIÓN (el segundo es el plan B del primero y viceversa):
//   · Zona horaria del navegador (por defecto): sin permisos ni servicios externos → país cuya lista de zonas la contiene.
//   · GPS en tiempo real (opcional, el usuario lo activa en su perfil): coordenadas → país y ciudad con la API propia.
//     Si el GPS falla por cualquier motivo, se vuelve solo a la zona horaria.
// Si ningún país coincide, se usa el predeterminado ("Resto del mundo"). La ciudad es la del GPS, si está activo; si no, la
// que el usuario indicó a mano (solo para ese país); y si no, la capital del país. Los montos se guardan en USD.
export const RegionCtx = createContext(null);
export const useRegion = () => useContext(RegionCtx);

export const deviceTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};
export const cityOf = (tz) => String(tz).split('/').pop().replace(/_/g, ' ');

const FALLBACK = { code: 'ROW', name: 'Resto del mundo', capital: null, currency: 'USD', timezone: null, timezones: [], rate: 1, is_default: true };

export function resolveRegion(regions, tz) {
  const def = regions.find((r) => r.is_default) || FALLBACK;
  return regions.find((r) => !r.is_default && r.timezones.includes(tz)) || def;
}

// Reloj que se actualiza solo.
export function useNow(ms = 15000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

// ---- Presentación de hora y moneda (la usan el menú del usuario y el perfil) ----
// Hora en partes para poder darle estilo: { hm: "07:35", s: ":42", period: "a. m.", date: "sábado, 28 de noviembre" }
export function clockParts(date, tz, locale) {
  try {
    const parts = new Intl.DateTimeFormat(locale, { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
    return {
      hm: `${get('hour')}:${get('minute')}`,
      s: `:${get('second')}`,
      period: get('dayPeriod'),
      date: new Intl.DateTimeFormat(locale, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(date),
    };
  } catch { return { hm: '--:--', s: '', period: '', date: '' }; }
}
// "UTC-5" a partir de la zona horaria.
export function offsetOf(date, tz, locale) {
  try {
    const v = new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(date).find((p) => p.type === 'timeZoneName')?.value;
    return v ? v.replace('GMT', 'UTC') : '';
  } catch { return ''; }
}
// "peso colombiano" a partir de "COP".
export function currencyLabel(code, locale) {
  try { return new Intl.DisplayNames([locale], { type: 'currency' }).of(code) || code; } catch { return code; }
}
export const rateText = (region, locale) =>
  (region.currency === 'USD' ? '' : `1 USD = ${new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(region.rate)} ${region.currency}`);

const CITY_KEY = 'crm_city';
const MODE_KEY = 'crm_geo_mode';
const readCity = () => {
  try { const v = JSON.parse(localStorage.getItem(CITY_KEY)); return v && v.code && v.city ? v : null; } catch { return null; }
};
const readMode = () => {
  try { return localStorage.getItem(MODE_KEY) === 'gps' ? 'gps' : 'tz'; } catch { return 'tz'; }
};
const GPS_FAILURES = ['denied', 'unavailable', 'timeout', 'unsupported', 'api-error'];

export function RegionProvider({ regions, loaded, reload, gpsAllowed, children }) {
  const { lang } = useLang();
  const tz = deviceTz();
  const def = useMemo(() => regions.find((r) => r.is_default) || FALLBACK, [regions]);
  const tzRegion = useMemo(() => resolveRegion(regions, tz), [regions, tz]);
  const [override, setOverride] = useState(readCity); // { code, city } — ciudad que no es la capital
  const [mode, setModeState] = useState(readMode); // 'tz' | 'gps'

  // GPS: solo si el nivel del usuario lo permite (elemento ui.profile.gps del control de acceso) y él lo activó.
  const gpsEnabled = !!gpsAllowed && mode === 'gps';
  const gps = useGps(gpsEnabled, lang === 'en' ? 'en' : 'es');
  const gpsPlace = gpsEnabled && gps.status === 'active' ? gps.place : null;

  // País según el GPS: por código de país si lo hay; si solo hay zona horaria (lejos de una ciudad), por esa zona.
  let gpsRegion = null;
  if (gpsPlace?.country_code) gpsRegion = regions.find((r) => !r.is_default && r.code === gpsPlace.country_code) || def;
  else if (gpsPlace?.timezone) gpsRegion = resolveRegion(regions, gpsPlace.timezone);
  const usingGps = !!gpsRegion;

  const region = usingGps ? gpsRegion : tzRegion;
  // Si el país está configurado, su zona horaria manda; si no, la de las coordenadas (GPS) o la del dispositivo.
  const displayTz = region.timezone || (usingGps ? gpsPlace.timezone : null) || tz;

  const gpsCity = usingGps && gpsPlace.accuracy === 'city' ? gpsPlace.city : null;
  // La ciudad indicada a mano solo vale para el país donde se indicó y mientras no mande el GPS.
  const customCity = !gpsCity && override && override.code === region.code ? override.city : null;
  const city = gpsCity || customCity || region.capital || cityOf(displayTz);
  const cityFrom = gpsCity ? 'gps' : customCity ? 'custom' : region.capital ? 'capital' : 'timezone';

  const source = usingGps ? 'gps' : (tzRegion.is_default ? 'default' : 'timezone');
  // Por qué se está usando el plan B aunque el usuario eligió GPS (null si no hay fallo).
  let fallbackReason = null;
  if (gpsEnabled && !usingGps) {
    if (GPS_FAILURES.includes(gps.status)) fallbackReason = gps.status;
    else if (gps.status === 'active') fallbackReason = 'no-data';
  }

  const value = useMemo(() => {
    const es = lang !== 'en';
    const regional = `es-${region.code}`;
    const locale = !es ? 'en-US' : (region.code.length === 2 && Intl.NumberFormat.supportedLocalesOf([regional]).length ? regional : 'es-MX');
    let fmt;
    try {
      // currencyDisplay "code": en COP y USD el símbolo es el mismo "$"; el código evita confundirlos.
      fmt = new Intl.NumberFormat(locale, { style: 'currency', currency: region.currency, currencyDisplay: 'code', maximumFractionDigits: 0 });
    } catch { fmt = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'code', maximumFractionDigits: 0 }); }
    const rate = region.rate > 0 ? region.rate : 1;
    const setCity = (v) => {
      const clean = String(v || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const next = clean.length >= 2 ? { code: region.code, city: clean } : null; // vacío o muy corto = volver a la capital
      try { if (next) localStorage.setItem(CITY_KEY, JSON.stringify(next)); else localStorage.removeItem(CITY_KEY); } catch { /* sin almacenamiento */ }
      setOverride(next);
    };
    const setMode = (m) => {
      try { localStorage.setItem(MODE_KEY, m); } catch { /* sin almacenamiento */ }
      setModeState(m);
    };
    return {
      region, loaded, deviceTz: tz, displayTz, locale, reload,
      matched: !region.is_default,
      city, customCity: !!customCity, cityFrom, capital: region.capital, setCity,
      place: `${region.name} · ${city}`,
      mode, setMode, gps, gpsAllowed: !!gpsAllowed, usingGps, source, fallbackReason,
      // Hasta que llegan los países no se sabe la moneda: se muestra "…" en lugar de un valor en USD que luego cambiaría.
      money: (usd) => (loaded ? fmt.format((Number(usd) || 0) * rate) : '…'), // USD guardado → texto en la moneda local
      toLocal: (usd) => (Number(usd) || 0) * rate, // USD guardado → número en la moneda local
      toUsd: (local) => Math.round(((Number(local) || 0) / rate) * 1e6) / 1e6, // número local → USD para guardar
      // Hora en la zona del país (por defecto HH:MM). Con opts se usan solo esas opciones (p. ej. fecha completa).
      timeIn: (date, opts) => new Intl.DateTimeFormat(locale, { timeZone: displayTz, ...(opts || { hour: '2-digit', minute: '2-digit' }) }).format(date),
    };
  }, [region, tz, displayTz, lang, reload, loaded, city, customCity, cityFrom, mode, gps, gpsAllowed, usingGps, source, fallbackReason]);

  return <RegionCtx.Provider value={value}>{children}</RegionCtx.Provider>;
}
