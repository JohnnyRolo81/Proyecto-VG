import React from 'react';
import { useLang } from './i18n.jsx';

function Fallback() {
  const { t } = useLang();
  return (
    <div className="login">
      <div className="card" role="alert" style={{ maxWidth: 440, textAlign: 'center' }}>
        <h2 style={{ marginTop: 0 }}>⚠️ {t('fatal.title')}</h2>
        <p className="muted">{t('fatal.body')}</p>
        <button className="primary" onClick={() => window.location.reload()}>{t('fatal.reload')}</button>
      </div>
    </div>
  );
}

// Red de seguridad general: si algún componente lanza un error inesperado, en lugar de una pantalla en blanco se muestra
// un aviso con un botón para recargar. El detalle técnico queda en la consola del navegador.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error, info) { console.error('[CRM] Error inesperado en la interfaz:', error, info?.componentStack); }

  render() { return this.state.failed ? <Fallback /> : this.props.children; }
}
