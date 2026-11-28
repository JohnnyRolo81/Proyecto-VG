// CATÁLOGO ÚNICO de todo lo que se puede controlar desde la pestaña "Control de acceso".
//
// REGLA DEL PROYECTO: todo elemento de la interfaz (texto, panel, botón, columna, tarjeta…) debe estar
// registrado aquí y envuelto en <Show id="ui.…"> en el cliente, para poder mostrarlo u ocultarlo por nivel.
// Para agregar uno nuevo:
//   1. Añade su clave abajo (grupo ui + nombre).
//   2. Envuelve el elemento en el cliente: <Show id="ui.grupo.nombre">…</Show>
//   3. Añade sus textos 'perm.<clave>' (y 'grp.ui_<grupo>' si el grupo es nuevo) en client/src/i18n.jsx, en es y en.
//   4. Ejecuta `npm run check` en /server: falla si falta algo.

const action = (group, actions) => actions.map((a) => ({ key: `${group}.${a}`, group, kind: 'action' }));
const ui = (group, names) => names.map((n) => ({ key: `ui.${group}.${n}`, group: `ui_${group}`, kind: 'ui' }));

export const CATALOG = [
  // ----- Módulos y acciones (qué puede hacer el nivel con los datos) -----
  ...action('dashboard', ['view']),
  ...action('contacts', ['view', 'create', 'edit', 'delete']),
  ...action('deals', ['view', 'create', 'edit', 'delete']),
  ...action('tasks', ['view', 'create', 'edit', 'delete']),
  ...action('db', ['view']),
  ...action('users', ['view', 'create', 'edit', 'delete']),
  ...action('access', ['manage']),
  ...action('regions', ['manage']),

  // ----- Elementos de la interfaz (qué se ve en pantalla) -----
  ...ui('header', ['menu', 'language', 'theme', 'usermenu', 'logout']),
  ...ui('menu', ['identity', 'profile', 'timezone']),
  ...ui('profile', ['email', 'role', 'since', 'permissions']),
  // Ventana "Zona horaria" (opción del menú del usuario): lugar, hora, moneda, zona, método de detección y ciudad.
  // (gps = detección automática por GPS y su estado; ask = la pregunta "¿Dónde se encuentra ubicado?" cuando navegador y GPS no coinciden)
  ...ui('tz', ['place', 'time', 'currency', 'zone', 'gps', 'ask', 'city']),
  ...ui('dashboard', ['contacts', 'open_deals', 'pipeline_value', 'won_value', 'pending_tasks', 'overdue_tasks', 'chart']),
  ...ui('contacts', ['search', 'col.email', 'col.phone', 'col.company']),
  ...ui('deals', ['amount', 'contact', 'stage_select']),
  ...ui('tasks', ['due', 'contact']),
  ...ui('db', ['cards', 'search', 'pagination', 'col.reset_password']),
];
