import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLang } from './i18n.jsx';

// País, moneda y hora del lugar donde el usuario abre el CRM.
// Detección: zona horaria del navegador (sin servicios externos ni permisos) → país cuya lista de zonas la contiene;
// si ninguno, el predeterminado ("Resto del mundo"). Los montos se guardan en USD y se muestran convertidos con la tasa.
export const RegionCtx = createContext(null);
export const useRegion = () => useContext(RegionCtx);

export const deviceTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};
export const cityOf = (tz) => String(tz).split('/').pop().replace(/_/g, ' ');

const FALLBACK = { code: 'ROW', name: 'Resto del mundo', currency: 'USD', timezone: null, timezones: [], rate: 1, is_default: true };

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

export function RegionProvider({ regions, reload, children }) {
  const { lang } = useLang();
  const tz = deviceTz();
  const region = useMemo(() => resolveRegion(regions, tz), [regions, tz]);
  // Si el país está configurado, su zona horaria manda; en "Resto del mundo" se usa la del propio dispositivo.
  const displayTz = region.timezone || tz;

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
    return {
      region, deviceTz: tz, displayTz, locale, reload,
      matched: !region.is_default,
      money: (usd) => fmt.format((Number(usd) || 0) * rate), // USD guardado → texto en la moneda local
      toLocal: (usd) => (Number(usd) || 0) * rate, // USD guardado → número en la moneda local
      toUsd: (local) => Math.round(((Number(local) || 0) / rate) * 1e6) / 1e6, // número local → USD para guardar
      // Hora en la zona del país (por defecto HH:MM). Con opts se usan solo esas opciones (p. ej. fecha completa).
      timeIn: (date, opts) => new Intl.DateTimeFormat(locale, { timeZone: displayTz, ...(opts || { hour: '2-digit', minute: '2-digit' }) }).format(date),
    };
  }, [region, tz, displayTz, lang, reload]);

  return <RegionCtx.Provider value={value}>{children}</RegionCtx.Provider>;
}
