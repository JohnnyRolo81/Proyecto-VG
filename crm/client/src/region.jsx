import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLang } from './i18n.jsx';
import { useGps, useZoneCountry, offsetMinutes } from './geo.jsx';

// País, ciudad, moneda y hora del lugar donde el usuario abre el CRM.
//
// DETECCIÓN AUTOMÁTICA Y TRANSPARENTE (el usuario no elige método):
//   · NAVEGADOR: la zona horaria del navegador → país (sin permisos ni servicios externos). Siempre disponible.
//   · GPS: si el navegador lo permite, la posición se convierte en país y ciudad con la API propia (POST /api/geo/reverse).
//   Se COMPARAN los dos países. Si coinciden, manda el GPS (afina la ciudad). Si NO coinciden, se le pregunta al usuario
//   "¿Dónde se encuentra ubicado?" (LocationAsk) y se recuerda la respuesta para esa combinación; mientras no responda,
//   manda el navegador. Si el GPS no está disponible (denegado, sin soporte, API caída…), se sigue con el navegador (plan B).
// Si ningún país configurado coincide, se usa el predeterminado ("Resto del mundo"). La ciudad es la del GPS, la que el
// usuario indicó, o la capital del país. Los montos se guardan en USD.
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

// ---- Presentación de hora y moneda ----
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

const CITY_KEY = 'crm_city'; // ciudad que no es la capital (solo para ese país)
const CHOICE_KEY = 'crm_loc_choice'; // respuesta a "¿Dónde se encuentra ubicado?": { pair, pick, region?, city? }
const SNOOZE_KEY = 'crm_loc_snooze'; // combinación que el usuario pospuso en esta sesión
const readJson = (key, ok) => {
  try { const v = JSON.parse(localStorage.getItem(key)); return v && ok(v) ? v : null; } catch { return null; }
};
const readSnooze = () => { try { return sessionStorage.getItem(SNOOZE_KEY); } catch { return null; } };

export function RegionProvider({ regions, loaded, reload, gpsAllowed, askAllowed, children }) {
  const { lang } = useLang();
  const lang2 = lang === 'en' ? 'en' : 'es';
  const tz = deviceTz();
  const def = useMemo(() => regions.find((r) => r.is_default) || FALLBACK, [regions]);
  const tzRegion = useMemo(() => resolveRegion(regions, tz), [regions, tz]);
  const [override, setOverride] = useState(() => readJson(CITY_KEY, (v) => v.code && v.city));
  const [choice, setChoice] = useState(() => readJson(CHOICE_KEY, (v) => v.pair && v.pick));
  const [snoozed, setSnoozed] = useState(readSnooze);
  const [forceAsk, setForceAsk] = useState(false); // "Corregir mi ubicación": abre la pregunta aunque coincidan

  // ---- 1) GPS (automático, solo si el nivel del usuario lo permite) ----
  const gps = useGps(!!gpsAllowed, lang2);
  const gpsPlace = gps.status === 'active' ? gps.place : null;
  const gpsCountry = gpsPlace?.country_code ?? null;

  // ---- 2) País del navegador: el configurado para su zona, o el que dice la API para zonas no configuradas ----
  const zone = useZoneCountry(tz, !!gpsPlace, lang2);
  const tzCountry = tzRegion.is_default ? zone.code : tzRegion.code;

  // ---- 3) Comparación navegador ↔ GPS ----
  let comparable = false;
  let mismatch = false;
  if (gpsPlace) {
    if (tzCountry && gpsCountry) { comparable = true; mismatch = tzCountry !== gpsCountry; }
    else if (zone.status !== 'loading' && zone.status !== 'idle') {
      // Plan B: si falta el país de alguno de los dos, se comparan las zonas por su desfase actual con UTC.
      const a = offsetMinutes(tz);
      const b = offsetMinutes(gpsPlace.timezone);
      comparable = a !== null && b !== null;
      mismatch = comparable && a !== b;
    }
  }
  const pair = `${tzCountry || tz}>${gpsCountry || gpsPlace?.timezone || '-'}`; // identifica la discrepancia concreta
  const answered = choice && choice.pair === pair ? choice : null; // respuesta ya dada para esta misma combinación

  // Qué manda: respuesta del usuario (si hay discrepancia, o si corrigió a mano) > GPS si coincide > navegador.
  let pick = 'tz';
  if (answered && (mismatch || answered.pick === 'manual')) pick = answered.pick;
  else if (gpsPlace && comparable && !mismatch) pick = 'gps';

  const needsAnswer = !!askAllowed && mismatch && !answered && snoozed !== pair;
  const asking = !!askAllowed && (needsAnswer || forceAsk);

  // ---- 4) Lugar efectivo ----
  let region = tzRegion;
  let displayTz;
  let city;
  let cityFrom;
  if (pick === 'gps') {
    region = gpsCountry ? (regions.find((r) => !r.is_default && r.code === gpsCountry) || def) : resolveRegion(regions, gpsPlace.timezone);
    // Si el país está configurado, su zona horaria manda; si no, la de las coordenadas del GPS.
    displayTz = region.timezone || gpsPlace.timezone || tz;
    const gpsCity = gpsPlace.accuracy === 'city' ? gpsPlace.city : null;
    city = gpsCity || region.capital || (displayTz ? cityOf(displayTz) : '');
    cityFrom = gpsCity ? 'gps' : region.capital ? 'capital' : 'timezone';
  } else if (pick === 'manual') {
    region = regions.find((r) => r.code === answered.region) || def;
    displayTz = region.timezone || tz;
    city = answered.city || region.capital || cityOf(displayTz);
    cityFrom = 'manual';
  } else {
    displayTz = region.timezone || tz;
    const custom = override && override.code === region.code ? override.city : null; // "estoy en otra ciudad"
    city = custom || region.capital || cityOf(displayTz);
    cityFrom = custom ? 'custom' : region.capital ? 'capital' : 'timezone';
  }
  const source = pick === 'gps' ? 'gps' : pick === 'manual' ? 'manual' : (tzRegion.is_default ? 'default' : 'timezone');

  // Textos de las dos candidatas para la pregunta y el panel de estado.
  const tzLabel = !tzRegion.is_default
    ? [tzRegion.capital, tzRegion.name].filter(Boolean).join(', ')
    : [cityOf(tz), zone.name].filter(Boolean).join(', ');
  const gpsLabel = gpsPlace ? (gpsPlace.city ? `${gpsPlace.city}, ${gpsPlace.country}` : gpsPlace.timezone) : null;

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
    // Guarda la respuesta del usuario a "¿Dónde se encuentra ubicado?" para esta combinación navegador/GPS.
    const answer = (chosen, extra = {}) => {
      const c = { pair, pick: chosen, ...extra };
      try { localStorage.setItem(CHOICE_KEY, JSON.stringify(c)); } catch { /* sin almacenamiento */ }
      setChoice(c);
      setForceAsk(false);
    };
    const clearAnswer = () => {
      try { localStorage.removeItem(CHOICE_KEY); } catch { /* sin almacenamiento */ }
      setChoice(null);
    };
    // "Decidir después": no vuelve a preguntar esta combinación durante la sesión; manda el navegador.
    const snooze = () => {
      try { sessionStorage.setItem(SNOOZE_KEY, pair); } catch { /* sin almacenamiento */ }
      setSnoozed(pair);
      setForceAsk(false);
    };
    return {
      region, loaded, deviceTz: tz, displayTz, locale, reload,
      matched: !region.is_default,
      city, customCity: cityFrom === 'custom', cityFrom, capital: region.capital, setCity,
      place: `${region.name} · ${city}`,
      source, pick, gps, gpsAllowed: !!gpsAllowed, askAllowed: !!askAllowed,
      // Detección: lo que dice cada método y el resultado de compararlos.
      detection: { tz, tzCountry, tzRegion, tzLabel, gpsLabel, gpsPlace, comparable, mismatch, answered, zoneStatus: zone.status },
      needsAnswer, asking, answer, clearAnswer, snooze, reopen: () => setForceAsk(true),
      regions,
      // Hasta que llegan los países no se sabe la moneda: se muestra "…" en lugar de un valor en USD que luego cambiaría.
      money: (usd) => (loaded ? fmt.format((Number(usd) || 0) * rate) : '…'), // USD guardado → texto en la moneda local
      toLocal: (usd) => (Number(usd) || 0) * rate, // USD guardado → número en la moneda local
      toUsd: (local) => Math.round(((Number(local) || 0) / rate) * 1e6) / 1e6, // número local → USD para guardar
      // Hora en la zona del país (por defecto HH:MM). Con opts se usan solo esas opciones (p. ej. fecha completa).
      timeIn: (date, opts) => new Intl.DateTimeFormat(locale, { timeZone: displayTz, ...(opts || { hour: '2-digit', minute: '2-digit' }) }).format(date),
    };
  }, [region, tz, displayTz, lang, reload, loaded, city, cityFrom, source, pick, gps, gpsAllowed, askAllowed, tzCountry, tzRegion, tzLabel,
    gpsLabel, gpsPlace, comparable, mismatch, answered, zone.status, needsAnswer, asking, pair, regions]);

  return <RegionCtx.Provider value={value}>{children}</RegionCtx.Provider>;
}
