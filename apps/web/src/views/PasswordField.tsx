import { useState } from 'react';
export function PasswordField({ id, name, label, disabled = false, autoComplete, describedBy }: { id: string; name: string; label: string; disabled?: boolean; autoComplete: 'current-password' | 'new-password'; describedBy?: string }) {
  const [visible, setVisible] = useState(false);
  return <div className="field"><label htmlFor={id}>{label}</label><div className="password-control">
    <input id={id} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} required disabled={disabled} aria-describedby={describedBy} />
    <button type="button" disabled={disabled} aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
      aria-controls={id} onClick={() => setVisible(value => !value)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
        <circle cx="12" cy="12" r="2.5" />
        {visible && <path d="m3 3 18 18" />}
      </svg>
    </button>
  </div></div>;
}
