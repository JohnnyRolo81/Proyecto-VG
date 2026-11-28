import React, { createContext, useContext, useEffect, useState } from 'react';

const dict = {
  es: {
    appName: 'Mini CRM', loading: 'Cargando…', save: 'Guardar', cancel: 'Cancelar', edit: 'Editar', delete: 'Borrar',
    create: 'Crear', add: 'Agregar', search: 'Buscar…', logout: 'Salir', login: 'Entrar',
    setupTitle: 'Crea la cuenta de administrador', loginTitle: 'Inicia sesión', createAccount: 'Crear cuenta',
    name: 'Nombre', nameReq: 'Nombre *', email: 'Email', password: 'Contraseña (mín. 6)', phone: 'Teléfono',
    company: 'Empresa', notes: 'Notas', amount: 'Monto', title: 'Título *',
    'tab.dashboard': 'dashboard', 'tab.contactos': 'contactos', 'tab.pipeline': 'pipeline', 'tab.tareas': 'tareas', 'tab.usuarios': 'usuarios',
    'stage.nuevo': 'nuevo', 'stage.contactado': 'contactado', 'stage.propuesta': 'propuesta', 'stage.ganado': 'ganado', 'stage.perdido': 'perdido',
    'd.contacts': 'Contactos', 'd.openDeals': 'Oportunidades abiertas', 'd.pipeline': 'Valor del pipeline', 'd.won': 'Ventas ganadas',
    'd.pending': 'Tareas pendientes', 'd.overdue': 'Tareas vencidas', 'd.byStage': 'Oportunidades por etapa',
    newContact: '+ Contacto', noContacts: 'Sin contactos', confirmDelete: '¿Eliminar',
    newDeal: '+ Oportunidad', noContact: 'Sin contacto', noContactOpt: '— Sin contacto —',
    newTask: 'Nueva tarea…', noTasks: 'Sin tareas',
    createUser: 'Crear usuario', userCreated: 'Usuario creado',
    toLight: 'Cambiar a modo claro', toDark: 'Cambiar a modo nocturno', toggleTheme: 'Alternar modo nocturno',
    switchLang: 'Cambiar idioma a inglés',
  },
  en: {
    appName: 'Mini CRM', loading: 'Loading…', save: 'Save', cancel: 'Cancel', edit: 'Edit', delete: 'Delete',
    create: 'Create', add: 'Add', search: 'Search…', logout: 'Log out', login: 'Sign in',
    setupTitle: 'Create the administrator account', loginTitle: 'Sign in', createAccount: 'Create account',
    name: 'Name', nameReq: 'Name *', email: 'Email', password: 'Password (min. 6)', phone: 'Phone',
    company: 'Company', notes: 'Notes', amount: 'Amount', title: 'Title *',
    'tab.dashboard': 'dashboard', 'tab.contactos': 'contacts', 'tab.pipeline': 'pipeline', 'tab.tareas': 'tasks', 'tab.usuarios': 'users',
    'stage.nuevo': 'new', 'stage.contactado': 'contacted', 'stage.propuesta': 'proposal', 'stage.ganado': 'won', 'stage.perdido': 'lost',
    'd.contacts': 'Contacts', 'd.openDeals': 'Open deals', 'd.pipeline': 'Pipeline value', 'd.won': 'Won sales',
    'd.pending': 'Pending tasks', 'd.overdue': 'Overdue tasks', 'd.byStage': 'Deals by stage',
    newContact: '+ Contact', noContacts: 'No contacts', confirmDelete: 'Delete',
    newDeal: '+ Deal', noContact: 'No contact', noContactOpt: '— No contact —',
    newTask: 'New task…', noTasks: 'No tasks',
    createUser: 'Create user', userCreated: 'User created',
    toLight: 'Switch to light mode', toDark: 'Switch to dark mode', toggleTheme: 'Toggle dark mode',
    switchLang: 'Switch language to Spanish',
  },
};

const LangContext = createContext({ lang: 'es', setLang: () => {}, t: (k) => k });

export function LangProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try {
      const saved = localStorage.getItem('crm_lang');
      if (saved === 'es' || saved === 'en') return saved;
    } catch { /* sin almacenamiento */ }
    return navigator.language?.startsWith('en') ? 'en' : 'es';
  });
  useEffect(() => {
    document.documentElement.lang = lang;
    try { localStorage.setItem('crm_lang', lang); } catch { /* ignorar */ }
  }, [lang]);
  const t = (key) => dict[lang][key] ?? key;
  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
