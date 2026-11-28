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

## Ubicación, hora y moneda

En el **menú del usuario** (arriba a la derecha) están las opciones **Ver perfil** y **Zona horaria**. La ventana
**Zona horaria** muestra el **lugar** (ciudad y país), el **reloj en vivo**, la **moneda** con su tasa, la zona horaria con
su diferencia UTC, el estado de la detección y la ciudad. La barra superior queda despejada: menú, idioma, modo nocturno,
usuario y Salir. Cada parte es un elemento del control de acceso (`ui.menu.timezone` para la opción y `ui.tz.place`,
`ui.tz.time`, `ui.tz.currency`, `ui.tz.zone`, `ui.tz.gps`, `ui.tz.ask`, `ui.tz.city` para el contenido).

**La detección es automática y transparente: el usuario no elige ningún método.** Se usan dos fuentes a la vez y se comparan:

1. **Navegador**: la zona horaria que informa el navegador → país (sin permisos ni servicios externos). Siempre disponible.
2. **GPS** (si el navegador lo permite): la posición se convierte en país y **ciudad** con la API propia y se actualiza al
   moverse más de 1 km (como máximo una consulta cada 10 s, y una cada 5 min aunque no te muevas). El navegador pide el
   permiso de ubicación una vez; si se deniega, no se vuelve a pedir y se sigue solo con el navegador.

**Comparación y pregunta:** si el país del navegador y el del GPS **coinciden**, manda el GPS (afina la ciudad) y no se
pregunta nada. Si **no coinciden**, aparece **«¿Dónde se encuentra ubicado?»** con tres opciones: *Según el GPS*, *Según el
navegador* u *otro lugar* (país + ciudad). La respuesta se recuerda en ese navegador para esa combinación concreta y solo
se vuelve a preguntar si cambia la discrepancia (p. ej. viaja a otro país). «Decidir después» pospone la pregunta durante
la sesión y mientras tanto manda el navegador. «Corregir mi ubicación» (en la ventana) abre la pregunta cuando se quiera.
El país de una zona horaria no configurada se averigua con `POST /api/geo/zone`; si esa consulta falla, se comparan las
zonas por su desfase con UTC (límite: dos países con el mismo desfase no se distinguen en ese caso de respaldo).

**Plan B:** GPS denegado, sin soporte, tiempo agotado, API caída o sin datos → se sigue con el navegador sin preguntar nada
y la ventana lo explica. Un punto verde en el avatar indica que manda el GPS. `ui.tz.gps` desactiva el GPS para un nivel
(entonces ni se arranca) y `ui.tz.ask` desactiva la pregunta (entonces manda siempre el navegador).
- **API de zona:** `POST /api/geo/zone` con `{ "tz": "America/Bogota", "lang": "es" }` → `{ timezone, country_code, country }`
  (el país de una zona horaria IANA, por el país de la mayoría de sus ciudades; admite alias antiguos como `Asia/Calcutta`).
- **API de geoposición:** `POST /api/geo/reverse` con `{ "lat": 4.71, "lon": -74.07, "lang": "es" }` (requiere sesión; POST
  para que las coordenadas no viajen en la URL) → `{ country_code, country, city, distance_km, timezone, accuracy, source }`.
  Es **100 % offline** (paquetes `all-the-cities` y `tz-lookup`): las coordenadas no salen del servidor, no se envían a
  terceros y no se guardan. El cliente las redondea a ~1 km antes de enviarlas. Límite: 60 consultas cada 5 min por usuario.
  Plan B interno: ciudad (≥ 15 000 hab., a menos de 150 km) → si no hay, solo la zona horaria de las coordenadas
  (`accuracy: "timezone"`) → si tampoco, `accuracy: "none"` y el cliente usa la zona horaria del navegador. Entre ciudades
  a menos de 12 km gana la más poblada (Hoboken → New York City); se descartan barrios y lugares abandonados.
  Límites: no conoce pueblos de menos de 15 000 hab.; cerca de una frontera puede asignar el país vecino si su ciudad
  está más cerca; los nombres de ciudades grandes vienen en inglés (New York City, Mexico City).
- **Ciudad:** cada país tiene una ciudad, su capital por defecto (Colombia → Bogotá), que se muestra junto al país.
  Quien abre el CRM desde otra ciudad la indica en Menú del usuario → Zona horaria → "Estoy en otra ciudad" (se guarda solo
  en ese navegador y solo vale para ese país; "Volver a la capital" la quita). El admin define la capital al crear o
  editar un país.
- Valores de fábrica: Colombia → COP (America/Bogota, tasa 4000, **ajústala a la real**) y el resto del mundo → USD
  con la hora del propio usuario.
- **Los montos se guardan siempre en USD** y se muestran convertidos con la tasa del país. Al crear o editar una
  oportunidad el monto se escribe en la moneda local y se guarda convertido a USD.
- El admin edita todo en la pestaña **Países y monedas**: país, moneda (código ISO), zona horaria (la hora que se
  muestra), otras zonas que detectan ese país y la tasa (unidades por 1 USD). Una zona horaria solo puede
  pertenecer a un país. Un cambio de tasa cambia lo que se muestra, no lo guardado.

## Resetear la contraseña de un usuario (admin)

Para quien no puede recuperar su cuenta (sin acceso a su correo ni a su contraseña). En
**Base de datos → Usuarios**, columna **Resetear contraseña**, con verificación en dos pasos:

1. **Autorización:** el admin declara que el usuario lo autorizó, indica cómo lo verificó (en persona,
   llamada, videollamada u otro) y el motivo.
2. **Verificación:** el admin confirma su identidad con su propia contraseña y elige una contraseña
   generada (se muestra una sola vez) o escribe una.

Queda registrado en la tabla `password_resets` (visible en el visor de BD; no guarda contraseñas). Las
sesiones anteriores del usuario se cierran, y al iniciar sesión verá un aviso de que su contraseña fue
restablecida por un administrador con su autorización. El desafío del paso 1 dura 5 minutos y sirve una
sola vez; tras 5 contraseñas de admin incorrectas se bloquea 15 minutos. No se puede usar sobre la propia cuenta.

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
