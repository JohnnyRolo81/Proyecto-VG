# Mini CRM

Stack: React (Vite) + Node/Express + SQLite (`node:sqlite`, requiere Node 22+) + login JWT.

## Arranque

Terminal 1 (API, puerto 4000):

    cd server
    npm install
    npm start

Terminal 2 (web, puerto 5173):

    cd client
    npm install
    npm run dev

Abre http://localhost:5173. La primera cuenta que crees será administrador;
después solo un admin puede crear y gestionar usuarios (pestaña "usuarios").

## Niveles de acceso

Cuatro niveles: `viewer` (solo lectura) < `user` < `manager` < `admin`. El admin siempre
tiene todos los permisos.

El admin los configura en la pestaña **Control de acceso**: una matriz con cada elemento
(ver / crear / editar / eliminar por módulo, ver el visor de base de datos) y un
interruptor por nivel. La casilla de cada grupo enciende o apaga todos sus elementos a la
vez, y "Restaurar valores de fábrica" deshace los cambios.

Valores de fábrica: viewer solo ve, user además crea y edita, manager además elimina; el
visor de base de datos queda solo para admin.

Gestionar usuarios y el propio panel son siempre solo del admin (están bloqueados en la
matriz): concederlos permitiría que alguien se ascienda a admin.

La pestaña tiene dos secciones: **Módulos y acciones** (qué puede hacer cada nivel con los datos) y
**Elementos de la interfaz** (qué botones, textos, tarjetas o columnas ve cada nivel; lo apagado no se dibuja).

**Niveles propios:** con "+ Nuevo nivel" el admin crea un nivel nuevo (p. ej. "Ventas externas") como
copia de los permisos de otro nivel. Desde ahí es independiente: lo que se active o quite en él no
afecta a los demás, y "Restaurar valores de fábrica" solo toca los 3 niveles de fábrica. Se pueden
renombrar y eliminar (si no tienen usuarios), y se asignan a usuarios desde la pestaña Usuarios. Los
permisos de gestionar usuarios y este panel nunca se copian. Los niveles se guardan en la tabla `roles`.

**Regla del proyecto:** todo elemento nuevo de la interfaz se registra en `server/catalog.js` y se
envuelve en `<Show id="ui.…">` para que sea controlable desde el panel. `npm run check` (en `server`)
verifica que se cumpla; `npm start` lo ejecuta como aviso. Detalle en `CLAUDE.md`.

Los permisos se guardan en la tabla `role_permissions`, se aplican en el servidor
(`server/index.js`) y se leen en cada petición, así que un cambio surte efecto de
inmediato. Siempre debe quedar al menos un admin.

Define `JWT_SECRET` en el entorno del servidor para que las sesiones sobrevivan reinicios.
La base de datos es el archivo `server/crm.db`.
