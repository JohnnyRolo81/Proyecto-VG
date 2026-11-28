# Mini CRM — reglas del proyecto

Stack: React (Vite) en `crm/client`, Node + Express + SQLite (`node:sqlite`) en `crm/server`.

## Regla del plan B (obligatoria)

**Todo lo que pueda fallar (permisos del navegador, red, API, datos, dependencias) debe tener un plan B**: un
camino alternativo que mantenga la aplicación funcionando y que diga al usuario qué pasó, en lugar de romperse
o dejar la pantalla en blanco. Al añadir una función nueva:

1. Pregúntate qué pasa si falla cada pieza (¿se deniega el permiso? ¿no hay red? ¿el servidor devuelve error? ¿el dato llega vacío?).
2. Implementa la alternativa (reintento, valor por defecto, otro método) y muestra el motivo si afecta al usuario.
3. Nada de lo que depende de APIs del navegador o de terceros debe poder lanzar una excepción sin capturar
   (incluida la limpieza de efectos). `ErrorBoundary` es la última red, no la primera.
4. Prueba el fallo, no solo el camino feliz.

Planes B existentes: ubicación (navegador y GPS se comparan; si el GPS falla manda el navegador, y si ningún país
coincide, "Resto del mundo"), país de una zona horaria (API → comparar por desfase con UTC), geocodificación (ciudad
cercana → zona horaria de las coordenadas → ninguna), carga de países (reintento + no mostrar valores equivocados),
lecturas de la API (reintento) y errores inesperados de la interfaz (`ErrorBoundary`).

## Regla de texto autoajustable

Ninguna cifra ni texto con información puede salirse de su contenedor (en COP los montos pasan del millón).
Los valores de tarjetas, filas y paneles se dibujan con `<Fit>` (`crm/client/src/fit.jsx`): reduce la letra hasta
que cabe (mínimo 9 px) y, si aun así no cabe o el navegador no puede medir, lo corta con «…» y deja el texto
completo en el tooltip. Al crear un contenedor con datos, usa `<Fit>` en vez de `<span>`/`<strong>` directos.

## Regla de transparencia

Lo que el sistema puede resolver solo no se le pide al usuario: la detección de ubicación es automática y solo se
le pregunta cuando dos fuentes se contradicen («¿Dónde se encuentra ubicado?»), recordando la respuesta.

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
