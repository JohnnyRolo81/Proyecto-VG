import React, { createContext, useContext } from 'react';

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
