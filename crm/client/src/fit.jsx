import React, { useLayoutEffect, useRef } from 'react';

/* Texto que se encoge solo para caber en su contenedor (cifras grandes en COP, nombres largos…).
   Plan B: si el navegador no puede medir o la letra ya está en el mínimo, el CSS (.fit) lo corta con «…»
   y el texto completo queda en el tooltip (title), así que nada se sale del panel ni se pierde. */
const MIN_PX = 9;

function fitNow(el) {
  try {
    el.style.fontSize = '';
    const avail = el.clientWidth;
    const need = el.scrollWidth;
    if (!avail || !need || need <= avail) return;
    const base = parseFloat(getComputedStyle(el).fontSize);
    if (!base) return;
    // Un pequeño margen (0,5 px) evita que el redondeo deje el texto cortado.
    const size = Math.max(MIN_PX, Math.floor(((base * (avail - 0.5)) / need) * 10) / 10);
    el.style.fontSize = `${size}px`;
  } catch { /* sin medición: queda el recorte con «…» del CSS */ }
}

export default function Fit({ as: Tag = 'span', className = '', children, title, ...rest }) {
  const ref = useRef(null);
  // Texto plano para el tooltip: solo si los hijos son texto/números.
  const flat = [].concat(children).every((c) => ['string', 'number'].includes(typeof c))
    ? [].concat(children).join('')
    : undefined;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    fitNow(el);
    let ro = null;
    let onResize = null;
    try {
      if (typeof ResizeObserver === 'function') {
        ro = new ResizeObserver(() => fitNow(el));
        ro.observe(el);
      } else {
        onResize = () => fitNow(el);
        window.addEventListener('resize', onResize);
      }
    } catch {
      try { onResize = () => fitNow(el); window.addEventListener('resize', onResize); } catch { /* sin plan de reajuste */ }
    }
    return () => {
      try { if (ro) ro.disconnect(); } catch { /* nada que limpiar */ }
      try { if (onResize) window.removeEventListener('resize', onResize); } catch { /* nada que limpiar */ }
    };
  });

  return <Tag ref={ref} className={`fit ${className}`.trim()} title={title ?? flat} {...rest}>{children}</Tag>;
}
