// Découpage local d'un bloc de texte collé (signature de mail, carte de visite tapée, profil copié).
// Règles simples et prévisibles : e-mail, téléphone, site, LinkedIn, fonction, organisation, nom.
import { EMAIL_RE, normPhone, splitName, titleCase, normCountry } from './norm';

export type Proposal = { field: string; label: string; value: string; on: boolean };

const TITLE_WORDS = /\b(directeur|directrice|director|direttore|direttrice|responsable|manager|gérant|gérante|fondateur|fondatrice|founder|co-?founder|ceo|cfo|coo|cto|cmo|président|présidente|presidente|president|chargée?|chef|head|owner|titolare|amministratore|consultant|consultante|commercial|commerciale|assistant|assistante|guide|accompagnateur|accompagnatrice|conseiller|conseillère|coordinat|coordinateur|coordinatrice|project|projet|marketing|communication|ventes|sales|export|achats|buyer|reception|réception|receptionist|concierge|sommelier|chef de|partner|associé|associée|avocat|ingénieur|engineer|professeur|professor|docente|curat|conservat)/i;
const ORG_WORDS = /\b(sas|sarl|sa|srl|spa|s\.p\.a\.|s\.r\.l\.|gmbh|ltd|llc|inc|hôtel|hotel|hôtels|agence|agency|agenzia|tour|travel|viaggi|voyages|group|groupe|gruppo|studio|cabinet|museum|musée|museo|fondation|fondazione|association|associazione|université|università|university|consulting|sicilia|resort|b&b|villa|palazzo|cantina|domaine|château)\b/i;
const NOISE = /^(cordialement|bien à vous|bien cordialement|best regards|regards|kind regards|cordiali saluti|distinti saluti|saluti|un saluto|merci|thanks|grazie|--|__|sent from|envoyé de|inviato da)/i;
const ADDRESS = /\b(\d{5}|rue|avenue|av\.|boulevard|bd|via|viale|piazza|corso|street|st\.|road|cedex|bp)\b/i;

export function parseBlock(text: string, defaultCountry = 'FR'): Proposal[] {
  const out: Proposal[] = [];
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).filter(l => !NOISE.test(l));
  const used = new Set<number>();
  const add = (field: string, label: string, value: string) => {
    if (!value || out.some(p => p.field === field && p.value === value)) return;
    out.push({ field, label, value, on: true });
  };

  lines.forEach((l, i) => {
    for (const m of l.matchAll(new RegExp(EMAIL_RE.source, 'gi'))) { add('email', 'E-mail', m[0].toLowerCase()); used.add(i); }
    const li = l.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[\w%\-]+\/?/i);
    if (li) { add('linkedin', 'LinkedIn', li[0].startsWith('http') ? li[0] : 'https://' + li[0]); used.add(i); }
    const site = l.match(/\b((?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|fr|it|eu|net|org|es|de|uk|co\.uk|io|travel|info|biz)(?:\/[^\s]*)?)\b/i);
    if (site && !li && !l.includes('@')) { add('site', 'Site', site[1]); used.add(i); }
    const phones = l.match(/(?:\+|00)?[\d][\d\s().\-/]{7,}\d/g);
    if (phones) {
      for (const ph of phones) {
        const digits = ph.replace(/\D/g, '');
        if (digits.length < 8 || digits.length > 15) continue;
        const isMobile = /\b(mob|mobile|cell|portable|port\.|gsm|whatsapp|wa)\b/i.test(l) || /^(\+?33|0)\s?[67]/.test(ph.trim()) || /^(\+?39\s?)?3\d{2}/.test(ph.trim());
        add(isMobile ? 'mobile' : 'phone', isMobile ? 'Mobile' : 'Téléphone', normPhone(ph, defaultCountry));
        used.add(i);
      }
    }
  });

  // Ville et pays depuis une ligne d'adresse (« 31000 Toulouse », « 90133 Palermo PA », « Italia »)
  lines.forEach((l, i) => {
    if (used.has(i)) return;
    const cp = l.match(/\b(\d{5})\s+([A-Za-zÀ-ÿ' -]{2,40})/);
    if (cp && ADDRESS.test(l)) {
      add('city', 'Ville', titleCase(cp[2].replace(/\b(cedex|pa|ct|me|tp|ag|rg|sr|en|cl)\b.*$/i, '').trim()));
      used.add(i);
    } else if (ADDRESS.test(l) && /\d/.test(l)) used.add(i);
    const c = normCountry(l) ?? normCountry(l.split(/[,–·|]/).pop());
    if (c) { add('country', 'Pays', c); used.add(i); }
  });

  const rest = lines.map((l, i) => ({ l, i })).filter(x => !used.has(x.i) && x.l.length < 80);
  // Nom : première ligne courte de 2 à 4 mots, sans chiffres ni mots de fonction ou d'organisation.
  const nameLine = rest.find(x => /^[\p{L}' .-]+$/u.test(x.l) && x.l.split(' ').length >= 2 && x.l.split(' ').length <= 4 && !TITLE_WORDS.test(x.l) && !ORG_WORDS.test(x.l));
  if (nameLine) {
    const n = splitName(nameLine.l);
    add('first_name', 'Prénom', n.first);
    add('last_name', 'Nom', n.last);
    used.add(nameLine.i);
  }
  // Fonction et organisation : « Directrice commerciale · Hôtel X », « Sales Manager at X », « Responsable export - X »
  for (const x of rest) {
    if (used.has(x.i)) continue;
    const parts = x.l.split(/\s+(?:[|·•@–\-]|at|chez|presso)\s+/i).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2 && TITLE_WORDS.test(parts[0])) {
      add('job_title', 'Fonction', parts[0]);
      add('org_name', 'Organisation', parts.slice(1).join(' '));
      used.add(x.i);
    } else if (TITLE_WORDS.test(x.l) && !out.some(p => p.field === 'job_title')) {
      add('job_title', 'Fonction', x.l); used.add(x.i);
    } else if ((ORG_WORDS.test(x.l) || /^[A-Z0-9&' .-]{3,}$/.test(x.l)) && !out.some(p => p.field === 'org_name')) {
      add('org_name', 'Organisation', x.l); used.add(x.i);
    }
  }
  // Organisation devinée depuis le domaine de l'e-mail si rien d'autre.
  const email = out.find(p => p.field === 'email')?.value;
  if (email && !out.some(p => p.field === 'org_name')) {
    const dom = email.split('@')[1];
    if (!/^(gmail|yahoo|hotmail|outlook|live|icloud|me|libero|virgilio|orange|free|sfr|laposte|wanadoo|tiscali|alice|tin|aol|proton|protonmail)\./i.test(dom)) {
      out.push({ field: 'org_name', label: 'Organisation (d’après l’e-mail)', value: titleCase(dom.split('.')[0].replace(/-/g, ' ')), on: false });
    }
  }
  return out;
}

export function isPersonalEmail(e: string): boolean {
  return /@(gmail|yahoo|hotmail|outlook|live|icloud|me|libero|virgilio|orange|free|sfr|laposte|wanadoo|tiscali|alice|tin|aol|proton|protonmail)\./i.test(e);
}
