import React, { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n.jsx';

const ICONS = {
  dashboard: '📊', contactos: '📇', pipeline: '💼', tareas: '✅',
  usuarios: '👤', basedatos: '🗄️', acceso: '🛡️', regiones: '🌎',
};

// Menú general de navegación: reúne todos los accesos (pestañas) en un solo desplegable para no llenar la barra superior.
// items: pestañas que el usuario puede ver · current: la activa · onSelect(key)
export default function NavMenu({ items, current, onSelect }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="nav-menu" ref={box}>
      <button className="menu-trigger nav-trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">☰</span>
        <span className="menu-name">{t('menu.title')}{current && <small>{ICONS[current.key]} {t(`tab.${current.key}`)}</small>}</span>
        <span className="caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="menu-pop nav-pop" role="menu">
          {items.map((x) => (
            <button key={x.key} role="menuitem" className={x.key === current?.key ? 'active' : ''} aria-current={x.key === current?.key ? 'page' : undefined}
              onClick={() => { onSelect(x.key); setOpen(false); }}>
              <span className="nav-ico" aria-hidden="true">{ICONS[x.key]}</span>{t(`tab.${x.key}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
