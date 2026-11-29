import React from 'react';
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

/** Country picker (default Egypt) next to the number box. Egypt allows at most 11 digits while typing. */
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
  return (
    <div className={`flex gap-2 ${className}`}>
      <select
        aria-label="Country"
        value={country}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value, sanitizeNationalInput(e.target.value, national))}
        className={`${selectClassName} shrink-0 max-w-[8.5rem]`}
      >
        {PHONE_COUNTRIES.map((x) => (
          <option key={x.code} value={x.code}>
            {x.code === 'OTHER' ? 'Other' : `${x.name} +${x.dial}`}
          </option>
        ))}
      </select>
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
