/**
 * Phone numbers with a country choice (default Egypt).
 * Stored format (same as the unique-phone / login logic already uses):
 *   Egypt          -> 01xxxxxxxxx (11 digits, local form)
 *   other country  -> +<country code><national number> (digits only after the +)
 */
export interface PhoneCountry {
  code: string;
  name: string;
  dial: string;
  /** Allowed national-number lengths (after removing a leading 0 where that country uses one). */
  lengths: number[];
  trunkZero: boolean;
  /** Optional extra pattern on the national number. */
  pattern?: RegExp;
}

export const DEFAULT_PHONE_COUNTRY = 'EG';

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { code: 'EG', name: 'Egypt', dial: '20', lengths: [10], trunkZero: true, pattern: /^1[0125][0-9]{8}$/ },
  { code: 'SA', name: 'Saudi Arabia', dial: '966', lengths: [9], trunkZero: true, pattern: /^5[0-9]{8}$/ },
  { code: 'AE', name: 'United Arab Emirates', dial: '971', lengths: [9], trunkZero: true, pattern: /^5[0-9]{8}$/ },
  { code: 'KW', name: 'Kuwait', dial: '965', lengths: [8], trunkZero: false },
  { code: 'QA', name: 'Qatar', dial: '974', lengths: [8], trunkZero: false },
  { code: 'JO', name: 'Jordan', dial: '962', lengths: [9], trunkZero: true, pattern: /^7[0-9]{8}$/ },
  { code: 'LB', name: 'Lebanon', dial: '961', lengths: [7, 8], trunkZero: true },
  { code: 'US', name: 'United States', dial: '1', lengths: [10], trunkZero: false, pattern: /^[2-9][0-9]{9}$/ },
  { code: 'CA', name: 'Canada', dial: '1', lengths: [10], trunkZero: false, pattern: /^[2-9][0-9]{9}$/ },
  { code: 'GB', name: 'United Kingdom', dial: '44', lengths: [10], trunkZero: true, pattern: /^[1-9][0-9]{9}$/ },
  { code: 'DE', name: 'Germany', dial: '49', lengths: [10, 11], trunkZero: true },
  { code: 'FR', name: 'France', dial: '33', lengths: [9], trunkZero: true, pattern: /^[1-9][0-9]{8}$/ },
  { code: 'IT', name: 'Italy', dial: '39', lengths: [9, 10], trunkZero: false },
  { code: 'AU', name: 'Australia', dial: '61', lengths: [9], trunkZero: true, pattern: /^[2-9][0-9]{8}$/ },
  { code: 'OTHER', name: 'Other country (type the full number with +)', dial: '', lengths: [], trunkZero: false },
];

export function getPhoneCountry(code: string): PhoneCountry {
  return PHONE_COUNTRIES.find((c) => c.code === code) || PHONE_COUNTRIES[0];
}

/** Keeps only what a person can type for this country (digits; "OTHER" also allows a leading +). */
export function sanitizeNationalInput(country: string, raw: string): string {
  if (country === 'OTHER') {
    const plus = raw.trim().startsWith('+') ? '+' : '';
    return (plus + raw.replace(/\D/g, '')).slice(0, 17);
  }
  let digits = raw.replace(/\D/g, '');
  if (country === 'EG') {
    if (digits.startsWith('0020') && digits.length >= 14) digits = '0' + digits.slice(4);
    else if (digits.startsWith('20') && digits.length >= 12) digits = '0' + digits.slice(2);
    return digits.slice(0, 11);
  }
  return digits.slice(0, 15);
}

export interface PhoneCheck {
  ok: boolean;
  /** Value to save (see the stored format above). */
  value: string;
  error: string;
}

export function validatePhone(countryCode: string, rawNational: string): PhoneCheck {
  const c = getPhoneCountry(countryCode);
  const digits = (rawNational || '').replace(/\D/g, '');
  const bad = (error: string): PhoneCheck => ({ ok: false, value: '', error });

  if (!digits) return bad('Please type the phone number.');

  if (c.code === 'EG') {
    let local = digits;
    // pasted international forms: +20 1x..., 0020 1x..., 20 1x...
    if (local.startsWith('0020') && local.length === 14) local = '0' + local.slice(4);
    else if (local.startsWith('20') && local.length === 12) local = '0' + local.slice(2);
    if (local.length !== 11) return bad('An Egypt mobile number must be exactly 11 digits, like 01012345678.');
    if (!/^01[0125][0-9]{8}$/.test(local)) {
      return bad('An Egypt mobile number starts with 010, 011, 012 or 015, like 01012345678.');
    }
    return { ok: true, value: local, error: '' };
  }

  if (c.code === 'OTHER') {
    if (!rawNational.trim().startsWith('+') && !digits.startsWith('00')) {
      return bad('Start the number with + and the country code, like +4915112345678.');
    }
    const all = digits.startsWith('00') ? digits.slice(2) : digits;
    if (all.length < 8 || all.length > 15) return bad('This phone number looks too short or too long.');
    return { ok: true, value: '+' + all, error: '' };
  }

  let national = digits;
  // allow a pasted +<dial> / 00<dial> prefix
  if (national.startsWith('00' + c.dial)) national = national.slice(2 + c.dial.length);
  else if (rawNational.trim().startsWith('+') && national.startsWith(c.dial)) national = national.slice(c.dial.length);
  if (c.trunkZero && national.startsWith('0')) national = national.slice(1);
  if (!c.lengths.includes(national.length)) {
    const want = c.lengths.join(' or ');
    return bad(`A ${c.name} number needs ${want} digits (after the country code +${c.dial}).`);
  }
  if (c.pattern && !c.pattern.test(national)) return bad(`This does not look like a valid ${c.name} number.`);
  return { ok: true, value: `+${c.dial}${national}`, error: '' };
}

/** Split a stored phone back into country + the text to show in the box (for editing). */
export function splitStoredPhone(stored?: string | null): { country: string; national: string } {
  const s = (stored || '').trim();
  if (!s || s === 'N/A') return { country: DEFAULT_PHONE_COUNTRY, national: '' };
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+') && !(digits.startsWith('20') && digits.length === 12)) {
    const sorted = PHONE_COUNTRIES.filter((c) => c.dial).sort((a, b) => b.dial.length - a.dial.length);
    for (const c of sorted) {
      if (digits.startsWith(c.dial)) {
        // US and Canada share +1: show United States.
        const pick = c.dial === '1' ? getPhoneCountry('US') : c;
        const rest = digits.slice(pick.dial.length);
        if (pick.lengths.includes(rest.length) || (pick.trunkZero && pick.lengths.includes(rest.length))) {
          return { country: pick.code, national: rest };
        }
      }
    }
    return { country: 'OTHER', national: '+' + digits };
  }
  if (digits.startsWith('0020') && digits.length === 14) return { country: 'EG', national: '0' + digits.slice(4) };
  if (digits.startsWith('20') && digits.length === 12) return { country: 'EG', national: '0' + digits.slice(2) };
  return { country: 'EG', national: digits.slice(0, 11) };
}

export function placeholderFor(country: string): string {
  switch (country) {
    case 'EG': return '01012345678';
    case 'US': case 'CA': return '2025550123';
    case 'GB': return '7911123456';
    case 'SA': case 'AE': return '501234567';
    case 'OTHER': return '+4915112345678';
    default: return 'Phone number';
  }
}
