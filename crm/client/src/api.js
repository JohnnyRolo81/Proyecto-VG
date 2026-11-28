let token = localStorage.getItem('crm_token');
let onUnauthorized = () => {};

export const setToken = (t) => {
  token = t;
  if (t) localStorage.setItem('crm_token', t); else localStorage.removeItem('crm_token');
};
export const getToken = () => token;
export const setOnUnauthorized = (fn) => { onUnauthorized = fn; };

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// "Failed to fetch" significa que la petición no llegó al servidor (sin respuesta). Se da, por ejemplo, justo
// después de reiniciar la API, cuando la primera conexión reutilizada ya estaba cerrada.
function networkError() {
  let es = true;
  try { es = localStorage.getItem('crm_lang') !== 'en'; } catch { /* sin almacenamiento */ }
  return new Error(es
    ? 'No se pudo conectar con el servidor. Comprueba que esté en marcha y vuelve a intentarlo.'
    : 'Could not reach the server. Check that it is running and try again.');
}

export async function api(path, { method = 'GET', body } = {}) {
  const send = () => fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let res;
  try {
    res = await send();
  } catch {
    // Solo se reintentan solas las lecturas y el inicio de sesión (no tienen efectos): repetir una escritura
    // podría duplicarla si el servidor sí llegó a procesarla.
    if (method !== 'GET' && path !== '/auth/login') throw networkError();
    await wait(400);
    try { res = await send(); } catch { throw networkError(); }
  }
  if (res.status === 401 && token) onUnauthorized();
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error de red');
  return data;
}
