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
después solo un admin puede crear usuarios (pestaña "usuarios").

Define `JWT_SECRET` en el entorno del servidor para que las sesiones sobrevivan reinicios.
La base de datos es el archivo `server/crm.db`.
