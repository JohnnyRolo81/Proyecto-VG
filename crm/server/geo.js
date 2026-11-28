// Transcripción de geoposición (coordenadas → país, ciudad y zona horaria) 100 % OFFLINE:
// las coordenadas no salen del servidor ni se envían a ningún servicio externo, y tampoco se guardan.
//
// PLAN B integrado, en este orden:
//   1. Ciudad más cercana (≥ 15 000 hab.) a menos de MAX_KM → país + ciudad + zona horaria   (accuracy "city")
//   2. Sin ciudad cerca (océano, zona remota) → solo la zona horaria de las coordenadas        (accuracy "timezone")
//   3. Si tampoco hay zona horaria → null en todo y el cliente usa la zona horaria del navegador (accuracy "none")
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MIN_POP = 15000; // ciudades de al menos 15 000 habitantes (~23 000 en el mundo)
const MAX_KM = 150; // más lejos que esto no se considera "la ciudad donde está"
const METRO_KM = 12; // entre ciudades así de cerca se prefiere la más grande (área metropolitana): Hoboken → New York City
const RAD = Math.PI / 180;
// Se descartan barrios y lugares que ya no existen (GeoNames: PPLX barrio, PPLQ abandonado, PPLW destruido, PPLH/PPLCH histórico).
const SKIP_FEATURES = new Set(['PPLX', 'PPLQ', 'PPLW', 'PPLH', 'PPLCH']);

let grid = null; // índice por celdas de 1°×1°: "lat,lon" → ciudades

function load() {
  if (grid) return grid;
  const all = require('all-the-cities'); // ~135 000 ciudades; se filtran y se libera el resto
  grid = new Map();
  for (const c of all) {
    if (c.population < MIN_POP || SKIP_FEATURES.has(c.featureCode)) continue;
    const [lon, lat] = c.loc.coordinates;
    const key = `${Math.floor(lat)},${Math.floor(lon)}`;
    const entry = { name: c.name, country: c.country, lat, lon, pop: c.population };
    if (grid.has(key)) grid.get(key).push(entry); else grid.set(key, [entry]);
  }
  delete require.cache[require.resolve('all-the-cities')];
  return grid;
}

const haversineKm = (lat1, lon1, lat2, lon2) => {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
};

function nearestCity(lat, lon) {
  const cells = load();
  // Radio de búsqueda en celdas: 2° de latitud (~220 km); en longitud se ensancha con la latitud.
  const rLat = 2;
  const rLon = Math.min(40, Math.ceil(2 / Math.max(Math.cos(lat * RAD), 0.05)));
  const found = [];
  for (let i = -rLat; i <= rLat; i += 1) {
    for (let j = -rLon; j <= rLon; j += 1) {
      const cLat = Math.floor(lat) + i;
      const cLon = ((((Math.floor(lon) + j + 180) % 360) + 360) % 360) - 180; // da la vuelta en la línea de fecha
      for (const c of cells.get(`${cLat},${cLon}`) || []) found.push({ ...c, km: haversineKm(lat, lon, c.lat, c.lon) });
    }
  }
  if (!found.length) return null;
  const nearest = found.reduce((a, b) => (b.km < a.km ? b : a));
  if (nearest.km > MAX_KM) return null;
  // Área metropolitana: entre las ciudades muy cercanas a la más próxima se elige la más poblada.
  const reach = Math.max(METRO_KM, nearest.km * 1.5);
  return found.filter((c) => c.km <= reach).reduce((a, b) => (b.pop > a.pop ? b : a));
}

let tzLookup = null;
function timezoneOf(lat, lon) {
  try {
    tzLookup ||= require('tz-lookup');
    return tzLookup(lat, lon);
  } catch { return null; }
}

const countryName = (code, lang) => {
  try { return new Intl.DisplayNames([lang === 'en' ? 'en' : 'es'], { type: 'region' }).of(code) || code; } catch { return code; }
};

// Carga el índice al arrancar (en segundo plano) para que la primera consulta de un usuario no espere ~300 ms.
export const warmUp = () => { try { load(); } catch { /* se cargará en la primera consulta */ } };

export const validCoords = (lat, lon) =>
  typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)
  && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

export function reverse(lat, lon, lang = 'es') {
  const timezone = timezoneOf(lat, lon);
  let city = null;
  try { city = nearestCity(lat, lon); } catch { city = null; } // un fallo del índice no debe tumbar la respuesta: pasa al plan B
  if (city) {
    return {
      country_code: city.country, country: countryName(city.country, lang), city: city.name,
      distance_km: Math.round(city.km), timezone, accuracy: 'city', source: 'offline',
    };
  }
  if (timezone) return { country_code: null, country: null, city: null, distance_km: null, timezone, accuracy: 'timezone', source: 'offline' };
  return { country_code: null, country: null, city: null, distance_km: null, timezone: null, accuracy: 'none', source: 'offline' };
}
