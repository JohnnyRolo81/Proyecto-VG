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

| Rol | Ver | Crear / editar | Borrar | Gestionar usuarios |
|---|---|---|---|---|
| viewer (solo lectura) | sí | no | no | no |
| user | sí | sí | no | no |
| manager | sí | sí | sí | no |
| admin | sí | sí | sí | sí |

Los permisos se aplican en el servidor (`server/index.js`) y el rol se lee de la
base de datos en cada petición, así que un cambio de rol o un borrado de usuario
surte efecto de inmediato. Siempre debe quedar al menos un admin.

Define `JWT_SECRET` en el entorno del servidor para que las sesiones sobrevivan reinicios.
La base de datos es el archivo `server/crm.db`.
