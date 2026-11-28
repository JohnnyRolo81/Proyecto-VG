import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLang } from './i18n.jsx';

// País, ciudad, moneda y hora del lugar donde el usuario abre el CRM.
// Detección: zona horaria del navegador (sin servicios externos ni permisos) → país cuya lista de zonas la contiene;
// si ninguno, el predeterminado ("Resto del mundo"). La ciudad es la capital del país por defecto; quien está en otra
// ciudad la indica en su perfil (se guarda solo en este navegador). Los montos se guardan en USD y se muestran convertidos.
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

const CITY_KEY = 'crm_city';
const readCity = () => {
  try { const v = JSON.parse(localStorage.getItem(CITY_KEY)); return v && v.code && v.city ? v : null; } catch { return null; }
};

export function RegionProvider({ regions, loaded, reload, children }) {
  const { lang } = useLang();
  const tz = deviceTz();
  const region = useMemo(() => resolveRegion(regions, tz), [regions, tz]);
  // Si el país está configurado, su zona horaria manda; en "Resto del mundo" se usa la del propio dispositivo.
  const displayTz = region.timezone || tz;
  const [override, setOverride] = useState(readCity); // { code, city } — ciudad que no es la capital

  // La ciudad indicada solo vale para el país donde se indicó; si cambia el país detectado, vuelve la capital.
  const customCity = override && override.code === region.code ? override.city : null;
  const city = customCity || region.capital || cityOf(displayTz);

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
    const setCity = (value) => {
      const clean = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const next = clean.length >= 2 ? { code: region.code, city: clean } : null; // vacío o muy corto = volver a la capital
      try { if (next) localStorage.setItem(CITY_KEY, JSON.stringify(next)); else localStorage.removeItem(CITY_KEY); } catch { /* sin almacenamiento */ }
      setOverride(next);
    };
    return {
      region, loaded, deviceTz: tz, displayTz, locale, reload,
      matched: !region.is_default,
      city, customCity: !!customCity, capital: region.capital, setCity,
      place: `${region.name} · ${city}`,
      // Hasta que llegan los países no se sabe la moneda: se muestra "…" en lugar de un valor en USD que luego cambiaría.
      money: (usd) => (loaded ? fmt.format((Number(usd) || 0) * rate) : '…'), // USD guardado → texto en la moneda local
      toLocal: (usd) => (Number(usd) || 0) * rate, // USD guardado → número en la moneda local
      toUsd: (local) => Math.round(((Number(local) || 0) / rate) * 1e6) / 1e6, // número local → USD para guardar
      // Hora en la zona del país (por defecto HH:MM). Con opts se usan solo esas opciones (p. ej. fecha completa).
      timeIn: (date, opts) => new Intl.DateTimeFormat(locale, { timeZone: displayTz, ...(opts || { hour: '2-digit', minute: '2-digit' }) }).format(date),
    };
  }, [region, tz, displayTz, lang, reload, loaded, city, customCity]);

  return <RegionCtx.Provider value={value}>{children}</RegionCtx.Provider>;
}
