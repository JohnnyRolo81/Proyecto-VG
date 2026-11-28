# Mini CRM — reglas del proyecto

Stack: React (Vite) en `crm/client`, Node + Express + SQLite (`node:sqlite`) en `crm/server`.

## Regla de control de acceso (obligatoria)

**Todo elemento de la interfaz que se cree (texto, panel, botón, columna, tarjeta, campo…) debe poder
mostrarse u ocultarse por nivel desde la pestaña "Control de acceso".** Un elemento oculto no se dibuja
(no se deja deshabilitado).

Al crear cualquier elemento nuevo:

1. Regístralo en `crm/server/catalog.js` (grupo `ui` + nombre → clave `ui.grupo.nombre`).
2. Envuélvelo en el cliente: `<Show id="ui.grupo.nombre">…</Show>` (`crm/client/src/perm.jsx`).
3. Añade sus textos `'perm.ui.grupo.nombre'` (y `'grp.ui_grupo'` si el grupo es nuevo) en
   `crm/client/src/i18n.jsx`, en español **y** en inglés.
4. Ejecuta `npm run check` en `crm/server`: falla si algo no está registrado, no se usa o no está traducido.

Notas:
- Un id que no esté en el catálogo no se muestra a nadie (ni al admin) y avisa por consola.
- Las acciones sobre datos (ver/crear/editar/eliminar por módulo) también están en el catálogo y se
  validan en el servidor; `Show` solo controla lo visual.
- Las pantallas exclusivas del admin (Usuarios, Control de acceso) están protegidas por permisos bloqueados
  en vez de elementos sueltos. El login no tiene rol todavía, así que sus elementos no se controlan.
- Excepción: los avisos de seguridad obligatorios (p. ej. el aviso de "tu contraseña fue restablecida") no son
  controlables, porque ocultarlos anularía su propósito.
- Al añadir un elemento al catálogo, el servidor lo crea visible para todos los niveles al arrancar.
