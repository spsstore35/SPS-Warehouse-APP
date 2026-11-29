import React, { useEffect, useRef, useState } from 'react';
import {
  PHONE_COUNTRIES,
  getPhoneCountry,
  placeholderFor,
  sanitizeNationalInput,
} from '../utils/phoneCountries';

interface Props {
  country: string;
  national: string;
  onChange: (country: string, national: string) => void;
  className?: string;
  selectClassName?: string;
  inputClassName?: string;
  disabled?: boolean;
  required?: boolean;
}

/** Small flag picture (works on every device, including Windows where flag emoji do not show). */
const Flag: React.FC<{ code: string }> = ({ code }) =>
  code === 'OTHER' ? (
    <span aria-hidden className="inline-flex w-5 h-[15px] items-center justify-center text-[11px] leading-none">
      🌐
    </span>
  ) : (
    <img
      src={`/flags/${code.toLowerCase()}.png`}
      alt=""
      width={20}
      height={15}
      loading="lazy"
      className="w-5 h-[15px] object-cover rounded-[2px] border border-black/10 shrink-0"
    />
  );

/** Country picker with flags (default Egypt) next to the number box. Egypt allows at most 11 digits while typing. */
export const PhoneField: React.FC<Props> = ({
  country,
  national,
  onChange,
  className = '',
  selectClassName = 'border border-slate-300 rounded-lg px-2 py-2 text-sm bg-white',
  inputClassName = 'border border-slate-300 rounded-lg px-3 py-2 text-sm',
  disabled,
  required,
}) => {
  const c = getPhoneCountry(country);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const pick = (code: string) => {
    setOpen(false);
    onChange(code, sanitizeNationalInput(code, national));
  };

  return (
    <div className={`flex gap-2 ${className}`}>
      <div ref={boxRef} className="relative shrink-0">
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Country: ${c.name}`}
          onClick={() => setOpen((o) => !o)}
          className={`${selectClassName} h-full flex items-center gap-1.5 whitespace-nowrap`}
        >
          <Flag code={c.code} />
          <span className="text-xs font-semibold">{c.code === 'OTHER' ? 'Other' : `+${c.dial}`}</span>
          <span aria-hidden className="text-[9px] text-slate-400">▼</span>
        </button>
        {open && (
          <ul
            role="listbox"
            className="absolute z-50 mt-1 left-0 w-64 max-h-64 overflow-auto bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-sm text-slate-900"
          >
            {PHONE_COUNTRIES.map((x) => (
              <li key={x.code} role="option" aria-selected={x.code === country}>
                <button
                  type="button"
                  onClick={() => pick(x.code)}
                  className={`w-full text-left px-3 py-2 flex items-center gap-2 hover:bg-slate-100 ${
                    x.code === country ? 'bg-slate-50 font-bold' : ''
                  }`}
                >
                  <Flag code={x.code} />
                  <span className="flex-1 truncate">{x.code === 'OTHER' ? 'Other country' : x.name}</span>
                  {x.dial && <span className="text-xs text-slate-500">+{x.dial}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        required={required}
        disabled={disabled}
        placeholder={placeholderFor(country)}
        value={national}
        onChange={(e) => onChange(country, sanitizeNationalInput(country, e.target.value))}
        className={`${inputClassName} flex-1 min-w-0`}
        aria-label={`Phone number (${c.name})`}
      />
    </div>
  );
};
