// Import : lecture des fichiers, correspondance des colonnes, dédoublonnage, écriture par paquets.
import Papa from 'papaparse';
import { sb, sbAs, check } from './supabase';
import { normText, normEmail, normPhone, isEmail, splitName, normCountry, levenshtein, sha256Hex, uuid, todayISO, normUrl } from './norm';
import { COUNTRY_LANG, COUNTRY_TZ, LANGUAGES } from './labels';
import { isPersonalEmail } from './parse';
import type { ContactItem, Person, Segment } from './types';

export type Sheet = { headers: string[]; rows: string[][]; fileName: string; kind: 'csv' | 'xlsx' | 'vcf' };

// ---- Lecture -------------------------------------------------------------------
export async function readFile(file: File): Promise<Sheet> {
  const name = file.name;
  const lower = name.toLowerCase();
  if (lower.endsWith('.vcf') || lower.endsWith('.vcard')) return { ...parseVcards(await file.text()), fileName: name, kind: 'vcf' };
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const { readSheet } = await import('read-excel-file/browser');
    const data = (await readSheet(file)) as unknown[][];
    const rows = data.map(r => r.map(c => c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)));
    return { ...headerDetect(rows), fileName: name, kind: 'xlsx' };
  }
  let text = await file.text();
  if (text.includes('\uFFFD')) {
    // Fichier en Windows-1252 (exports Excel français) : on relit avec le bon encodage.
    text = new TextDecoder('windows-1252').decode(await file.arrayBuffer());
  }
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' });
  return { ...headerDetect(parsed.data), fileName: name, kind: 'csv' };
}

/** L'export LinkedIn commence par quelques lignes de notes : on cherche la vraie ligne d'en-têtes. */
function headerDetect(rows: string[][]): { headers: string[]; rows: string[][] } {
  let h = 0;
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const cells = rows[i].filter(c => String(c).trim()).length;
    const known = rows[i].filter(c => guessTarget(String(c)) !== 'ignore').length;
    if (known >= 2 && cells >= 2) { h = i; break; }
  }
  const headers = (rows[h] ?? []).map((c, i) => String(c).trim() || `Colonne ${i + 1}`);
  return { headers, rows: rows.slice(h + 1).filter(r => r.some(c => String(c).trim())) };
}

export function parseVcards(text: string): { headers: string[]; rows: string[][] } {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const headers = ['Prénom', 'Nom', 'Nom complet', 'E-mail 1', 'E-mail 2', 'Téléphone 1', 'Téléphone 2', 'Téléphone 3', 'Organisation', 'Fonction', 'Ville', 'Pays', 'Site', 'Notes'];
  const rows: string[][] = [];
  for (const c of cards) {
    const lines = c.split(/\r?\n/);
    const get = (re: RegExp) => lines.filter(l => re.test(l)).map(l => decodeV(l.slice(l.indexOf(':') + 1), l));
    const n = get(/^N[;:]/i)[0]?.split(';') ?? [];
    const fn = get(/^FN[;:]/i)[0] ?? '';
    const emails = get(/^(item\d+\.)?EMAIL[;:]/i);
    const tels = get(/^(item\d+\.)?TEL[;:]/i);
    const org = (get(/^ORG[;:]/i)[0] ?? '').split(';')[0];
    const title = get(/^TITLE[;:]/i)[0] ?? '';
    const adr = (get(/^(item\d+\.)?ADR[;:]/i)[0] ?? '').split(';');
    const url = get(/^(item\d+\.)?URL[;:]/i)[0] ?? '';
    const note = get(/^NOTE[;:]/i)[0] ?? '';
    rows.push([n[1] ?? '', n[0] ?? '', fn, emails[0] ?? '', emails[1] ?? '', tels[0] ?? '', tels[1] ?? '', tels[2] ?? '', org, title, adr[3] ?? '', adr[6] ?? '', url, note]);
  }
  return { headers, rows };
}

function decodeV(v: string, line: string): string {
  let s = v;
  if (/ENCODING=QUOTED-PRINTABLE/i.test(line)) {
    const bytes = s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    try { s = decodeURIComponent(escape(bytes)); } catch { s = bytes; }
  }
  return s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').trim();
}

// ---- Correspondance des colonnes --------------------------------------------------
export const TARGETS: Record<string, string> = {
  ignore: '— Ne pas importer',
  first_name: 'Prénom',
  last_name: 'Nom',
  full_name: 'Nom complet (à découper)',
  email_pro: 'E-mail pro',
  email_perso: 'E-mail perso',
  email: 'E-mail (type deviné)',
  phone: 'Téléphone',
  mobile: 'Mobile',
  whatsapp: 'WhatsApp',
  linkedin: 'LinkedIn',
  website: 'Site',
  org_name: 'Organisation',
  job_title: 'Fonction',
  city: 'Ville',
  country: 'Pays',
  language: 'Langue',
  tags: 'Étiquettes',
  segment: 'Segment (nom)',
  notes: 'Notes',
  origin: 'Contexte de la rencontre',
  met_on: 'Date de rencontre',
};

const HEADER_RULES: [RegExp, string][] = [
  [/^(first ?name|given ?name|pr[ée]nom|nome|firstname|nombre)$/i, 'first_name'],
  [/^(last ?name|family ?name|surname|nom( de famille)?|cognome|apellidos?|lastname)$/i, 'last_name'],
  [/^(name|full ?name|display ?name|nom complet|nominativo|contact|contatto)$/i, 'full_name'],
  [/^(e-?mail ?(address|1)?( - value)?|email address|courriel|adresse e-?mail|mail|posta elettronica)$/i, 'email'],
  [/^e-?mail ?\d+ - value$/i, 'email'],
  [/(work|pro|business|bureau|lavoro).*e-?mail|e-?mail.*(work|pro|business|bureau|lavoro)/i, 'email_pro'],
  [/(home|perso|personal|privé|privato).*e-?mail|e-?mail.*(home|perso|personal|privé|privato)/i, 'email_perso'],
  [/^(mobile|portable|cellulare|cell|gsm|mobile phone|t[ée]l[ée]phone mobile|m[óo]vil)$/i, 'mobile'],
  [/whatsapp/i, 'whatsapp'],
  [/^(phone|t[ée]l[ée]phone|tel\.?|telefono|phone ?\d+ - value|phone number|num[ée]ro|business phone|t[ée]l\.? (fixe|bureau|pro))$/i, 'phone'],
  [/^phone ?\d+ - value$/i, 'phone'],
  [/^(url|profile url|linkedin|linkedin url|profil linkedin)$/i, 'linkedin'],
  [/^(website|site( web)?|sito( web)?|web ?page|website ?\d+ - value|web)$/i, 'website'],
  [/^(company|organi[sz]ation( 1)?( - name)?|organi[sz]ation name|entreprise|soci[ée]t[ée]|azienda|soci[ée]t[àa]|empresa|h[ôo]tel|agence|agenzia|structure|employeur)$/i, 'org_name'],
  [/^(position|job ?title|title|fonction|poste|ruolo|qualifica|organi[sz]ation( 1)? - title|organi[sz]ation title|cargo)$/i, 'job_title'],
  [/^(city|ville|citt[àa]|comune|localit[àa]|address 1 - city|ciudad|home city|business city)$/i, 'city'],
  [/^(country|pays|paese|nazione|address 1 - country|pa[íi]s|country\/region)$/i, 'country'],
  [/^(language|langue|lingua|idioma)$/i, 'language'],
  [/^(labels|group membership|tags?|[ée]tiquettes?|groupes?|categor(y|ies|ie))$/i, 'tags'],
  [/^(segment|segments)$/i, 'segment'],
  [/^(notes?|commentaires?|remarques?|note|osservazioni)$/i, 'notes'],
  [/^(origine|contexte|rencontre|source|how we met|context)$/i, 'origin'],
  [/^(connected on|date de rencontre|date)$/i, 'met_on'],
];

export function guessTarget(header: string): string {
  const h = header.trim();
  for (const [re, t] of HEADER_RULES) if (re.test(h)) return t;
  return 'ignore';
}

export function sourceKey(headers: string[]): string {
  return headers.map(h => normText(h)).join('|').slice(0, 500);
}

export function guessMapping(headers: string[], rows: string[][]): string[] {
  const m = headers.map(guessTarget);
  // Colonnes sans en-tête reconnu : on regarde le contenu.
  headers.forEach((_, i) => {
    if (m[i] !== 'ignore') return;
    const sample = rows.slice(0, 30).map(r => String(r[i] ?? '').trim()).filter(Boolean);
    if (sample.length && sample.filter(isEmail).length / sample.length > 0.7) m[i] = 'email';
    else if (sample.length && sample.filter(s => /^[+\d][\d\s().-]{7,}$/.test(s)).length / sample.length > 0.7) m[i] = 'phone';
  });
  return m;
}

// ---- Transformation d'une ligne ------------------------------------------------------
export type Incoming = {
  row: number;
  first_name: string; last_name: string;
  contacts: ContactItem[];
  org_name: string; job_title: string;
  city: string; country: string | null; language: string | null;
  tags: string[]; segment_ids: string[]; notes: string; origin: string; met_on: string | null;
  name_norm: string; org_norm: string; city_norm: string; emails: string[]; phones: string[];
};

const LANG_ALIASES: Record<string, string> = { francais: 'fr', french: 'fr', francese: 'fr', italien: 'it', italian: 'it', italiano: 'it', anglais: 'en', english: 'en', inglese: 'en', espagnol: 'es', spanish: 'es', spagnolo: 'es', allemand: 'de', german: 'de', tedesco: 'de', russe: 'ru', russian: 'ru' };

export function toIncoming(sheet: Sheet, mapping: string[], segments: Segment[], defaultCountry: string, source: string): { items: Incoming[]; invalid: number[] } {
  const items: Incoming[] = [];
  const invalid: number[] = [];
  const segByName = new Map(segments.map(s => [normText(s.name), s.id]));
  const today = todayISO();
  sheet.rows.forEach((r, idx) => {
    const v: Incoming = { row: idx + 2, first_name: '', last_name: '', contacts: [], org_name: '', job_title: '', city: '', country: null, language: null, tags: [], segment_ids: [], notes: '', origin: '', met_on: null, name_norm: '', org_norm: '', city_norm: '', emails: [], phones: [] };
    let full = '';
    const raw = (i: number) => String(r[i] ?? '').trim();
    mapping.forEach((t, i) => {
      const val = raw(i);
      if (!val || t === 'ignore') return;
      switch (t) {
        case 'first_name': v.first_name = val; break;
        case 'last_name': v.last_name = val; break;
        case 'full_name': full = val; break;
        case 'email': case 'email_pro': case 'email_perso':
          for (const e of val.split(/[;,\s]+/).filter(isEmail)) {
            const n = normEmail(e);
            if (!v.emails.includes(n)) { v.emails.push(n); v.contacts.push({ kind: 'email', label: t === 'email_pro' ? 'pro' : t === 'email_perso' ? 'perso' : isPersonalEmail(n) ? 'perso' : 'pro', value: n, source, date: today }); }
          }
          break;
        case 'phone': case 'mobile': case 'whatsapp':
          for (const p of val.split(/\s*[;/]\s*|\s:::\s/).filter(x => x.replace(/\D/g, '').length >= 6)) {
            v.contacts.push({ kind: t === 'whatsapp' ? 'whatsapp' : 'phone', label: t === 'mobile' ? 'mobile' : undefined, value: p, source, date: today });
          }
          break;
        case 'linkedin': v.contacts.push({ kind: 'linkedin', value: val, source, date: today }); break;
        case 'website': v.contacts.push({ kind: 'site', value: normUrl(val), source, date: today }); break;
        case 'org_name': v.org_name = val; break;
        case 'job_title': v.job_title = val; break;
        case 'city': v.city = val; break;
        case 'country': v.country = normCountry(val); break;
        case 'language': { const n = normText(val); v.language = LANGUAGES[n] ? n : LANG_ALIASES[n] ?? null; break; }
        case 'tags': v.tags.push(...val.split(/\s*(?:[,;]|:::)\s*/).map(s => s.replace(/^\* ?/, '').trim()).filter(s => s && !/^myContacts$/i.test(s) && !/^\* myContacts$/i.test(s))); break;
        case 'segment': for (const s of val.split(/\s*[,;]\s*/)) { const id = segByName.get(normText(s)); if (id && !v.segment_ids.includes(id)) v.segment_ids.push(id); } break;
        case 'notes': v.notes = v.notes ? v.notes + '\n' + val : val; break;
        case 'origin': v.origin = val; break;
        case 'met_on': { const d = parseDate(val); if (d) v.met_on = d; break; }
      }
    });
    if (full && !v.first_name && !v.last_name) { const s = splitName(full); v.first_name = s.first; v.last_name = s.last; }
    const country = v.country ?? defaultCountry;
    for (const c of v.contacts) if (c.kind === 'phone' || c.kind === 'whatsapp') { c.norm = normPhone(c.value, country); if (c.norm && !v.phones.includes(c.norm)) v.phones.push(c.norm); }
    if (!v.first_name && !v.last_name && !v.emails.length && !v.phones.length) { invalid.push(idx + 2); return; }
    if (!v.first_name && !v.last_name && v.emails.length) v.first_name = v.emails[0].split('@')[0];
    v.name_norm = normText(`${v.first_name} ${v.last_name}`);
    v.org_norm = normText(v.org_name);
    v.city_norm = normText(v.city);
    v.tags = [...new Set(v.tags)];
    items.push(v);
  });
  return { items, invalid };
}

function parseDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  const d = new Date(t);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

// ---- Dédoublonnage ----------------------------------------------------------------------
type Existing = { id: string; name_norm: string; email_norms: string[]; phone_norms: string[]; primary_org_name: string | null; city: string | null; full_name: string };

export type Match = { kind: 'certain' | 'probable'; reason: string; targetId: string; targetName: string; targetIsNew: boolean };
export type Decision = 'merge' | 'keep' | 'skip';
export type Plan = {
  items: Incoming[];
  matches: Map<number, Match>;       // index d'item → doublon trouvé
  decisions: Map<number, Decision>;  // choix pour chaque doublon
  suppressed: number[];              // index bloqués par le registre d'opposition
  invalid: number[];                 // lignes du fichier sans nom, e-mail ni téléphone
};

export async function loadExistingIndex(ws: string, onProgress?: (n: number) => void): Promise<Existing[]> {
  const out: Existing[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await sb.from('people').select('id,name_norm,email_norms,phone_norms,primary_org_name,city,full_name').eq('workspace_id', ws).is('erased_at', null).order('id').range(from, from + 999);
    if (r.error) throw new Error(r.error.message);
    out.push(...(r.data as Existing[]));
    onProgress?.(out.length);
    if (r.data.length < 1000) break;
  }
  return out;
}

export async function buildPlan(ws: string, items: Incoming[], invalid: number[], existing: Existing[]): Promise<Plan> {
  const suppress = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const r = await sb.from('suppression_list').select('email_hash').eq('workspace_id', ws).range(from, from + 999);
    if (r.error) throw new Error(r.error.message);
    r.data.forEach(x => suppress.add(x.email_hash));
    if (r.data.length < 1000) break;
  }
  const byEmail = new Map<string, { id: string; name: string; isNew: boolean }>();
  const byPhone = new Map<string, { id: string; name: string; isNew: boolean }>();
  const byOrg = new Map<string, { id: string; name: string; name_norm: string; isNew: boolean }[]>();
  const byCity = new Map<string, { id: string; name: string; name_norm: string; isNew: boolean }[]>();
  const push = (m: typeof byOrg, k: string, v: { id: string; name: string; name_norm: string; isNew: boolean }) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k)!.push(v); };
  for (const e of existing) {
    const ref = { id: e.id, name: e.full_name, isNew: false };
    e.email_norms.forEach(x => byEmail.set(x, ref));
    e.phone_norms.forEach(x => { if (x.replace(/\D/g, '').length >= 8) byPhone.set(x, ref); });
    push(byOrg, normText(e.primary_org_name), { ...ref, name_norm: e.name_norm });
    push(byCity, normText(e.city), { ...ref, name_norm: e.name_norm });
  }
  const plan: Plan = { items, matches: new Map(), decisions: new Map(), suppressed: [], invalid };
  const near = (a: string, b: string) => a === b || (a.length > 5 && b.length > 5 && levenshtein(a, b, 2) <= (Math.min(a.length, b.length) > 10 ? 2 : 1));
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const hashes = await Promise.all(it.emails.map(sha256Hex));
    if (hashes.some(h => suppress.has(h))) { plan.suppressed.push(i); continue; }
    let m: Match | undefined;
    for (const e of it.emails) { const x = byEmail.get(e); if (x) { m = { kind: 'certain', reason: `même e-mail (${e})`, targetId: x.id, targetName: x.name, targetIsNew: x.isNew }; break; } }
    if (!m) for (const p of it.phones) { const x = byPhone.get(p); if (x && p.replace(/\D/g, '').length >= 8) { m = { kind: 'certain', reason: `même téléphone (${p})`, targetId: x.id, targetName: x.name, targetIsNew: x.isNew }; break; } }
    if (!m && it.name_norm.length > 3) {
      const cands = [...(byOrg.get(it.org_norm) ?? []).map(c => ({ c, why: 'même organisation' })), ...(byCity.get(it.city_norm) ?? []).map(c => ({ c, why: 'même ville' }))];
      const hit = cands.find(({ c }) => near(c.name_norm, it.name_norm));
      if (hit) m = { kind: 'probable', reason: `nom ${hit.c.name_norm === it.name_norm ? 'identique' : 'proche'} et ${hit.why}`, targetId: hit.c.id, targetName: hit.c.name, targetIsNew: hit.c.isNew };
    }
    if (m) {
      plan.matches.set(i, m);
      // Doublon certain : fusion proposée. Probable (homonyme possible) : les deux fiches sont gardées sauf choix contraire.
      plan.decisions.set(i, m.kind === 'certain' ? 'merge' : 'keep');
    } else {
      // Nouvelle fiche : elle sert de cible aux lignes suivantes du même fichier (doublons internes).
      const id = uuid();
      (it as Incoming & { newId?: string }).newId = id;
      const ref = { id, name: `${it.first_name} ${it.last_name}`.trim(), isNew: true };
      it.emails.forEach(x => byEmail.set(x, ref));
      it.phones.forEach(x => byPhone.set(x, ref));
      push(byOrg, it.org_norm, { ...ref, name_norm: it.name_norm });
      push(byCity, it.city_norm, { ...ref, name_norm: it.name_norm });
    }
  }
  return plan;
}

// ---- Exécution -----------------------------------------------------------------------------
export type RunOptions = { ws: string; fileName: string; sourceLabel: string; legalBasis: string; mapping: string[]; headers: string[]; defaultCountry: string; extraSegments: string[] };

export async function runImport(plan: Plan, o: RunOptions, onProgress: (msg: string, pct: number) => void) {
  const c = sbAs('import');
  const today = todayISO();
  const batchId = uuid();
  check(await c.from('import_batches').insert({ id: batchId, workspace_id: o.ws, file_name: o.fileName, source_label: o.sourceLabel, legal_basis: o.legalBasis, row_count: plan.items.length + plan.invalid.length, mapping: { headers: o.headers, mapping: o.mapping }, status: 'en_cours' }));
  check(await c.from('import_mappings').upsert({ workspace_id: o.ws, source_key: sourceKey(o.headers), mapping: { mapping: o.mapping, sourceLabel: o.sourceLabel, legalBasis: o.legalBasis, defaultCountry: o.defaultCountry }, updated_at: new Date().toISOString() }));

  const legal = o.legalBasis === 'a_determiner' ? {} : Object.fromEntries(['email', 'phone', 'whatsapp'].map(ch => [ch, { basis: o.legalBasis, date: today, proof: `Lot d’import « ${o.fileName} » (${o.sourceLabel})` }]));

  // 1. Organisations : on réutilise celles qui existent (même nom normalisé), on crée les autres.
  onProgress('Organisations', 2);
  const orgNames = new Map<string, string>();
  plan.items.forEach((it, i) => { if (it.org_name && (plan.decisions.get(i) ?? 'new') !== 'skip' && !plan.suppressed.includes(i)) orgNames.set(it.org_norm, it.org_name); });
  const orgIds = new Map<string, string>();
  const norms = [...orgNames.keys()];
  for (let i = 0; i < norms.length; i += 200) {
    const r = check(await c.from('organizations').select('id,name_norm').eq('workspace_id', o.ws).in('name_norm', norms.slice(i, i + 200)).is('archived_at', null));
    (r as { id: string; name_norm: string }[]).forEach(x => orgIds.set(x.name_norm, x.id));
  }
  const newOrgs = norms.filter(n => !orgIds.has(n)).map(n => {
    const id = uuid(); orgIds.set(n, id);
    return { id, workspace_id: o.ws, name: orgNames.get(n)!, import_batch_id: batchId, created_via: 'import' };
  });
  for (let i = 0; i < newOrgs.length; i += 500) check(await c.from('organizations').insert(newOrgs.slice(i, i + 500)));

  // 2. Nouvelles personnes.
  const suppressed = new Set(plan.suppressed);
  const toCreate: Record<string, unknown>[] = [];
  const links: Record<string, unknown>[] = [];
  const merges = new Map<string, Incoming[]>(); // cible existante → lignes à fusionner
  let skipped = plan.suppressed.length + plan.invalid.length;
  plan.items.forEach((it, i) => {
    if (suppressed.has(i)) return;
    const m = plan.matches.get(i);
    const d = plan.decisions.get(i);
    if (m && d === 'skip') { skipped++; return; }
    if (m && d === 'merge') {
      if (!merges.has(m.targetId)) merges.set(m.targetId, []);
      merges.get(m.targetId)!.push(it);
      return;
    }
    const id = (it as Incoming & { newId?: string }).newId ?? uuid();
    const country = it.country;
    toCreate.push({
      id, workspace_id: o.ws, first_name: it.first_name, last_name: it.last_name, contacts: it.contacts,
      city: it.city || null, country, contact_language: it.language ?? (country ? COUNTRY_LANG[country] ?? null : null),
      timezone: country ? COUNTRY_TZ[country] ?? null : null, tags: it.tags, segment_ids: [...new Set([...it.segment_ids, ...o.extraSegments])],
      notes: it.notes || null, origin: it.origin || null, met_on: it.met_on, legal_bases: legal, import_batch_id: batchId, created_via: 'import',
    });
    if (it.org_name) links.push({ id: uuid(), workspace_id: o.ws, person_id: id, org_id: orgIds.get(it.org_norm), job_title: it.job_title || null });
  });
  // Les fusions vers une fiche créée par ce même lot se font avant l'insertion.
  // Même règle sans perte : les valeurs différentes vont dans l'historique de la nouvelle fiche.
  const created = new Map(toCreate.map(r => [r.id as string, r]));
  const internalHistory: Record<string, unknown>[] = [];
  let mergedInternal = 0;
  for (const [target, its] of [...merges.entries()]) {
    const row = created.get(target);
    if (!row) continue;
    const conflicts: string[] = [];
    for (const it of its) {
      conflicts.push(...mergeInto(row as unknown as Person, it, o, null));
      mergedInternal++;
      const oid = it.org_name ? orgIds.get(it.org_norm) : undefined;
      if (oid && !links.some(l => l.person_id === target && l.org_id === oid)) {
        links.push({ id: uuid(), workspace_id: o.ws, person_id: target, org_id: oid, job_title: it.job_title || null });
      }
    }
    internalHistory.push({
      id: uuid(), workspace_id: o.ws, person_id: target, kind: 'systeme',
      summary: `${its.length} ligne(s) en double dans l’import « ${o.fileName} » fusionnée(s) dans cette fiche.` + (conflicts.length ? `\nValeurs différentes non reprises, gardées ici :\n${conflicts.map(x => '· ' + x).join('\n')}` : ''),
    });
    merges.delete(target);
  }
  let done = 0;
  const total = toCreate.length + merges.size + links.length || 1;
  for (let i = 0; i < toCreate.length; i += 500) {
    check(await c.from('people').insert(toCreate.slice(i, i + 500)));
    done += Math.min(500, toCreate.length - i);
    onProgress('Création des fiches', 5 + Math.round((done / total) * 90));
  }
  for (let i = 0; i < links.length; i += 500) {
    check(await c.from('person_org_links').insert(links.slice(i, i + 500)));
    done += Math.min(500, links.length - i);
    onProgress('Liens avec les organisations', 5 + Math.round((done / total) * 90));
  }

  // 3. Fusions sans perte avec les fiches existantes.
  const targets = [...merges.keys()];
  const history: Record<string, unknown>[] = [];
  let merged = mergedInternal;
  for (let i = 0; i < targets.length; i += 200) {
    const slice = targets.slice(i, i + 200);
    const rows = check(await c.from('people').select('*').in('id', slice)) as Person[];
    const updates: Record<string, unknown>[] = [];
    const newLinks: Record<string, unknown>[] = [];
    const existingLinks = check(await c.from('person_org_links').select('person_id,org_id').in('person_id', slice)) as { person_id: string; org_id: string }[];
    for (const p of rows) {
      const conflicts: string[] = [];
      for (const it of merges.get(p.id)!) {
        conflicts.push(...mergeInto(p, it, o, null));
        merged++;
        const oid = it.org_name ? orgIds.get(it.org_norm) : undefined;
        if (oid && !existingLinks.some(l => l.person_id === p.id && l.org_id === oid) && !newLinks.some(l => l.person_id === p.id && l.org_id === oid)) {
          newLinks.push({ id: uuid(), workspace_id: o.ws, person_id: p.id, org_id: oid, job_title: it.job_title || null });
        }
      }
      updates.push({
        id: p.id, workspace_id: p.workspace_id, first_name: p.first_name, last_name: p.last_name, contacts: p.contacts, city: p.city, country: p.country,
        contact_language: p.contact_language, timezone: p.timezone, tags: p.tags, segment_ids: p.segment_ids, notes: p.notes, origin: p.origin,
        met_on: p.met_on, legal_bases: p.legal_bases,
      });
      history.push({
        id: uuid(), workspace_id: o.ws, person_id: p.id, kind: 'systeme',
        summary: `Fusion avec l’import « ${o.fileName} » (${o.sourceLabel}).` + (conflicts.length ? `\nValeurs différentes non reprises, gardées ici :\n${conflicts.map(x => '· ' + x).join('\n')}` : ''),
      });
    }
    if (updates.length) check(await c.from('people').upsert(updates, { onConflict: 'id' }));
    if (newLinks.length) check(await c.from('person_org_links').insert(newLinks));
    done += slice.length;
    onProgress('Fusion des doublons', 5 + Math.round((done / total) * 90));
  }
  history.push(...internalHistory);
  for (let i = 0; i < history.length; i += 500) check(await c.from('interactions').insert(history.slice(i, i + 500)));

  const report = { created: toCreate.length, merged, skipped, suppressed: plan.suppressed.length, invalid: plan.invalid.length, orgsCreated: newOrgs.length };
  check(await c.from('import_batches').update({ status: 'termine', created_count: toCreate.length, merged_count: merged, skipped_count: skipped, report }).eq('id', batchId));
  onProgress('Terminé', 100);
  return { batchId, ...report };
}

/** Fusion sans perte : on complète les champs vides, on ajoute les coordonnées nouvelles, on note les conflits. */
function mergeInto(p: Person, it: Incoming, o: RunOptions, _x: null): string[] {
  void _x;
  const conflicts: string[] = [];
  const fill = (key: 'first_name' | 'last_name' | 'city' | 'origin', label: string, val: string) => {
    if (!val) return;
    const cur = (p[key] ?? '') as string;
    if (!cur) (p as Record<string, unknown>)[key] = val;
    else if (normText(cur) !== normText(val)) conflicts.push(`${label} : « ${val} » (fiche : « ${cur} »)`);
  };
  fill('first_name', 'Prénom', it.first_name);
  fill('last_name', 'Nom', it.last_name);
  fill('city', 'Ville', it.city);
  fill('origin', 'Contexte', it.origin);
  if (it.country) {
    if (!p.country) { p.country = it.country; p.timezone = p.timezone ?? COUNTRY_TZ[it.country] ?? null; }
    else if (p.country !== it.country) conflicts.push(`Pays : « ${it.country} » (fiche : « ${p.country} »)`);
  }
  if (it.language && !p.contact_language) p.contact_language = it.language;
  if (!p.contact_language && p.country) p.contact_language = COUNTRY_LANG[p.country] ?? null;
  if (it.met_on && !p.met_on) p.met_on = it.met_on;
  const have = new Set(p.contacts.map(c => `${c.kind}:${c.kind === 'phone' || c.kind === 'whatsapp' ? c.norm || c.value : c.value.toLowerCase()}`));
  for (const c of it.contacts) {
    const k = `${c.kind}:${c.kind === 'phone' || c.kind === 'whatsapp' ? c.norm || c.value : c.value.toLowerCase()}`;
    if (!have.has(k)) { p.contacts = [...p.contacts, c]; have.add(k); }
  }
  p.tags = [...new Set([...(p.tags ?? []), ...it.tags])];
  p.segment_ids = [...new Set([...(p.segment_ids ?? []), ...it.segment_ids, ...o.extraSegments])];
  if (it.notes) p.notes = p.notes ? (p.notes.includes(it.notes) ? p.notes : `${p.notes}\n${it.notes}`) : it.notes;
  if (o.legalBasis !== 'a_determiner' && !p.legal_bases?.email?.basis) {
    const today = todayISO();
    p.legal_bases = { ...(p.legal_bases ?? {}), ...Object.fromEntries(['email', 'phone', 'whatsapp'].filter(ch => !p.legal_bases?.[ch]).map(ch => [ch, { basis: o.legalBasis, date: today, proof: `Lot d’import « ${o.fileName} »` }])) };
  }
  if (it.job_title && it.org_name && normText(p.primary_org_name) && normText(p.primary_org_name) !== it.org_norm) conflicts.push(`Organisation : « ${it.org_name} » (fiche : « ${p.primary_org_name} »), lien ajouté`);
  return conflicts;
}
