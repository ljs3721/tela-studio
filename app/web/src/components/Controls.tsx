import { useEffect, useId, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  title,
}: {
  label?: string;
  value: T;
  options: ReadonlyArray<T | SelectOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  title?: string;
}) {
  const id = useId();
  const normalized = options.map(opt => (typeof opt === 'string' ? { value: opt, label: opt } : opt));
  return (
    <div className="field">
      {label && (
        <label className="label" htmlFor={id}>
          {label}
        </label>
      )}
      <select
        id={id}
        value={value}
        disabled={disabled}
        title={title}
        onChange={e => onChange(e.currentTarget.value as T)}
      >
        {normalized.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Segments<T extends string>({
  label,
  value,
  options,
  labels,
  titles,
  onChange,
  secondary,
}: {
  label?: string;
  value: T;
  options: readonly T[];
  labels?: Partial<Record<T, string>>;
  titles?: Partial<Record<T, string>>;
  onChange: (value: T) => void;
  secondary?: boolean;
}) {
  return (
    <div className="field">
      {label && <span className="label">{label}</span>}
      <div className={`segments ${secondary ? 'secondary' : ''}`} role="group" aria-label={label}>
        {options.map(opt => (
          <button
            key={opt}
            type="button"
            title={titles?.[opt]}
            aria-pressed={value === opt}
            onClick={() => onChange(opt)}
          >
            {labels?.[opt] ?? opt}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Modal({
  title,
  wide,
  onClose,
  footer,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => {
      if (e.target === e.currentTarget) onClose();
    }}>
      <div className={`modal-box ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn small" aria-label="关闭窗口" onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
