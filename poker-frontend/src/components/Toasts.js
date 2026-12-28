import React, { useState, useEffect } from 'react';
import { subscribeToasts, dismissToast } from '../utils/toast';

const ICONS = { error: '⚠️', success: '✅', info: 'ℹ️' };

// Ekranın üst ortasındaki bildirimler; dokununca kapanır.
function Toasts() {
  const [toasts, setToasts] = useState([]);
  useEffect(() => subscribeToasts(setToasts), []);

  return (
    <div className="toasts" aria-live="polite">
      {toasts.map(t => (
        <button key={t.id} className={`toast ${t.type}`} onClick={() => dismissToast(t.id)} title="Kapat">
          <span aria-hidden="true">{ICONS[t.type]}</span> {t.message}
        </button>
      ))}
    </div>
  );
}

const styles = `
  .toasts { position: fixed; top: 70px; left: 0; right: 0; z-index: 10000; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 0 12px; pointer-events: none; }
  .toast { pointer-events: auto; max-width: 440px; padding: 12px 16px; border: none; border-left: 5px solid #3498db; border-radius: 8px; background: #1f2d3a; color: #ecf0f1; font: inherit; font-size: 15px; line-height: 1.4; text-align: left; overflow-wrap: anywhere; cursor: pointer; box-shadow: 0 6px 20px rgba(0,0,0,0.5); animation: toast-in 0.2s ease-out; }
  .toast.error { border-left-color: #e74c3c; }
  .toast.success { border-left-color: #2ecc71; }
  @keyframes toast-in { from { opacity: 0; transform: translateY(-10px); } to { opacity: 1; transform: none; } }
`;

if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

export default Toasts;
