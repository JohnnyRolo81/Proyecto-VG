import React, { createContext, useContext } from 'react';
import { useLang } from './i18n.jsx';

// Lista de niveles de acceso (de fábrica y personalizados) que entrega el servidor.
export const RolesCtx = createContext({ roles: [], reload: () => {} });
export const useRoles = () => useContext(RolesCtx);

// Nombre visible de un nivel: los de fábrica se traducen; los personalizados llevan el nombre que puso el admin.
export function useRoleName() {
  const { t } = useLang();
  const { roles } = useRoles();
  return (key) => {
    const r = roles.find((x) => x.key === key);
    if (r && !r.builtin) return r.label;
    return t(`role.${key}`) === `role.${key}` ? key : t(`role.${key}`);
  };
}

const BUILTIN_COLOR = { admin: '#d64545', manager: '#8b5cf6', user: '#3b6ef5', viewer: '#6b7385' };
const PALETTE = ['#0ea5a4', '#d98a00', '#e11d74', '#4f46e5', '#16a34a', '#0284c7'];
// Color estable por nivel: fijo para los de fábrica, derivado de la clave para los personalizados.
export function roleColor(key) {
  if (BUILTIN_COLOR[key]) return BUILTIN_COLOR[key];
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// Permisos del usuario actual (los entrega el servidor en user.permissions).
// Esto solo decide qué se muestra; las acciones sobre los datos las valida siempre la API.
export const PermCtx = createContext({ can: () => false, role: null, userId: null });
export const usePerm = () => useContext(PermCtx);

// REGLA DEL PROYECTO: todo elemento de la interfaz (texto, panel, botón, columna, tarjeta…) va envuelto en
// <Show id="ui.grupo.nombre"> y registrado en server/catalog.js, para poder mostrarlo u ocultarlo por nivel
// desde la pestaña "Control de acceso". Si se oculta, NO se dibuja (no queda deshabilitado).
// Un id que no esté en el catálogo no se muestra a nadie (ni al admin) y avisa por consola.
export function Show({ id, children }) {
  const { can, role } = usePerm();
  if (can(id)) return children;
  if (role === 'admin') console.warn(`[acceso] El elemento "${id}" no está registrado en server/catalog.js, por eso no se muestra.`);
  return null;
}
