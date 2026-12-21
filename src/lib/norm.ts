import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';
import { COUNTRIES } from './labels';

/** Minuscules sans accents : même règle que norm_text() côté Postgres. */
export function normText(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function normEmail(s: string | null | undefined): string {
  return (s ?? '').trim().toLowerCase();
}

export const EMAIL_RE = /[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
export function isEmail(s: string): boolean {
  return /^[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(s.trim());
}

/** Numéro au format E.164 si possible, sinon chiffres seuls. */
export function normPhone(raw: string | null | undefined, defaultCountry: string = 'FR'): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  const cleaned = s.replace(/^00/, '+');
  try {
    const p = parsePhoneNumberFromString(cleaned, (defaultCountry || 'FR') as CountryCode);
    if (p && p.isPossible()) return p.number;
  } catch { /* ignoré */ }
  return cleaned.replace(/[^0-9+]/g, '');
}

export function prettyPhone(raw: string): string {
  try {
    const p = parsePhoneNumberFromString(raw);
    if (p) return p.formatInternational();
  } catch { /* ignoré */ }
  return raw;
}

export function phoneCountry(e164: string): string | undefined {
  try { return parsePhoneNumberFromString(e164)?.country; } catch { return undefined; }
}

const COUNTRY_ALIASES: Record<string, string> = {
  france: 'FR', francia: 'FR', frankreich: 'FR',
  italie: 'IT', italia: 'IT', italy: 'IT', italien: 'IT',
  espagne: 'ES', espana: 'ES', spain: 'ES', spagna: 'ES',
  'royaume-uni': 'GB', 'united kingdom': 'GB', uk: 'GB', angleterre: 'GB', england: 'GB', 'regno unito': 'GB',
  'etats-unis': 'US', usa: 'US', 'united states': 'US', 'stati uniti': 'US',
  allemagne: 'DE', germany: 'DE', germania: 'DE', deutschland: 'DE',
  suisse: 'CH', switzerland: 'CH', svizzera: 'CH', belgique: 'BE', belgium: 'BE', belgio: 'BE',
  malte: 'MT', malta: 'MT', portugal: 'PT', portogallo: 'PT', grece: 'GR', greece: 'GR', grecia: 'GR',
  'pays-bas': 'NL', netherlands: 'NL', olanda: 'NL', autriche: 'AT', austria: 'AT', irlande: 'IE', ireland: 'IE',
  russie: 'RU', russia: 'RU', canada: 'CA', tunisie: 'TN', tunisia: 'TN', maroc: 'MA', morocco: 'MA',
};

export function normCountry(raw: string | null | undefined): string | null {
  const s = normText(raw);
  if (!s) return null;
  if (/^[a-z]{2}$/.test(s)) return s.toUpperCase();
  if (COUNTRY_ALIASES[s]) return COUNTRY_ALIASES[s];
  for (const [code, name] of Object.entries(COUNTRIES)) if (normText(name) === s) return code;
  return null;
}

/** Découpe « Prénom Nom » ; gère « NOM Prénom » quand le nom est en capitales. */
export function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  const upper = (w: string) => w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w);
  if (upper(parts[0]) && !upper(parts[parts.length - 1])) {
    const i = parts.findIndex(w => !upper(w));
    return { first: parts.slice(i).join(' '), last: titleCase(parts.slice(0, i).join(' ')) };
  }
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
}

export function levenshtein(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

export function normUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s : 'https://' + s;
}

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function uuid(): string {
  return crypto.randomUUID();
}

export function todayISO(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString('sv-SE');
}

export function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return withTime
    ? d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function relDays(iso: string | null | undefined): string {
  if (!iso) return 'jamais';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  const days = Math.round((Date.now() - d.getTime()) / 86400000);
  if (days === 0) return 'aujourd’hui';
  if (days === 1) return 'hier';
  if (days === -1) return 'demain';
  if (days < 0) return `dans ${-days} j`;
  if (days < 31) return `il y a ${days} j`;
  if (days < 365) return `il y a ${Math.round(days / 30)} mois`;
  const y = Math.round(days / 365);
  return `il y a ${y} an${y > 1 ? 's' : ''}`;
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?';
}
