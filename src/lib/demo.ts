// Données fictives : 200 contacts répartis dans tous les segments, en FR, IT et EN.
// Domaines en .example (réservés, jamais attribués), numéros dans des plages de fiction.
import { sbAs, sb, check } from './supabase';
import { uuid, normText } from './norm';
import type { Segment } from './types';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const FR_FIRST = ['Camille', 'Julien', 'Claire', 'Antoine', 'Sophie', 'Mathieu', 'Élodie', 'Nicolas', 'Laure', 'Thomas', 'Hélène', 'Pierre', 'Margaux', 'Guillaume', 'Inès', 'Benoît', 'Céline', 'Romain', 'Aurélie', 'François'];
const FR_LAST = ['Martin', 'Bernard', 'Dubois', 'Lefèvre', 'Moreau', 'Laurent', 'Garnier', 'Rousseau', 'Faure', 'Mercier', 'Blanc', 'Guérin', 'Chevalier', 'Fournier', 'Girard', 'Bonnet', 'Lambert', 'Fontaine', 'Rivière', 'Caron'];
const IT_FIRST = ['Giulia', 'Marco', 'Francesca', 'Salvatore', 'Chiara', 'Giuseppe', 'Rosalia', 'Davide', 'Federica', 'Antonino', 'Martina', 'Vincenzo', 'Alessia', 'Carmelo', 'Serena', 'Luca', 'Agata', 'Gaetano', 'Valentina', 'Calogero'];
const IT_LAST = ['Russo', 'Lombardo', 'Messina', 'Greco', 'Bonanno', 'Caruso', 'La Rosa', 'Vitale', 'Amato', 'Ferrara', 'Puglisi', 'Costa', 'Di Stefano', 'Marino', 'Rizzo', 'Sciortino', 'Barbagallo', 'Palazzolo', 'Gallo', 'Cusumano'];
const EN_FIRST = ['Emily', 'James', 'Olivia', 'Daniel', 'Charlotte', 'Henry', 'Grace', 'Oliver', 'Hannah', 'William'];
const EN_LAST = ['Smith', 'Taylor', 'Brown', 'Wilson', 'Evans', 'Walker', 'Hughes', 'Clarke', 'Wright', 'Turner'];

type OrgSpec = { name: string; type: string; country: string; city: string; seg: string; sector?: string };
const ORGS: OrgSpec[] = [
  { name: 'Hotel Villa Aranci', type: 'hotel', country: 'IT', city: 'Taormina', seg: 'Hôtels' },
  { name: 'Grand Hotel Mondello Mare', type: 'hotel', country: 'IT', city: 'Palermo', seg: 'Hôtels' },
  { name: 'Albergo Le Saline', type: 'hotel', country: 'IT', city: 'Trapani', seg: 'Hôtels' },
  { name: 'Hôtel des Capitouls', type: 'hotel', country: 'FR', city: 'Toulouse', seg: 'Hôtels' },
  { name: 'Baglio Ortigia Resort', type: 'hotel', country: 'IT', city: 'Siracusa', seg: 'Hôtels' },
  { name: 'Sicilia Autentica Tours', type: 'tour_operateur', country: 'IT', city: 'Catania', seg: 'Tour-opérateurs' },
  { name: 'Méditerranée Découverte', type: 'tour_operateur', country: 'FR', city: 'Lyon', seg: 'Tour-opérateurs' },
  { name: 'Grand Tour Travel', type: 'tour_operateur', country: 'GB', city: 'London', seg: 'Tour-opérateurs' },
  { name: 'Viaggi Trinacria', type: 'agence_voyages', country: 'IT', city: 'Palermo', seg: 'Agences de voyages' },
  { name: 'Voyages Garonne', type: 'agence_voyages', country: 'FR', city: 'Toulouse', seg: 'Agences de voyages' },
  { name: 'Agence Horizons Sud', type: 'agence_voyages', country: 'FR', city: 'Montpellier', seg: 'Agences de voyages' },
  { name: 'Guide Etna Experience', type: 'guide_independant', country: 'IT', city: 'Nicolosi', seg: 'Guides touristiques' },
  { name: 'Barques des Îles Éoliennes', type: 'autre', country: 'IT', city: 'Lipari', seg: 'Autres prestataires' },
  { name: 'Ateliers Occitans', type: 'pme', country: 'FR', city: 'Toulouse', seg: 'PME FR', sector: 'Artisanat' },
  { name: 'Brasserie du Canal', type: 'pme', country: 'FR', city: 'Ramonville', seg: 'PME FR', sector: 'Boissons' },
  { name: 'Lumens Optique', type: 'pme', country: 'FR', city: 'Blagnac', seg: 'PME FR', sector: 'Industrie' },
  { name: 'Oleificio Monti Iblei', type: 'pme', country: 'IT', city: 'Ragusa', seg: 'PME IT export', sector: 'Huile d’olive' },
  { name: 'Ceramiche Caltagirone', type: 'pme', country: 'IT', city: 'Caltagirone', seg: 'PME IT export', sector: 'Céramique' },
  { name: 'Pastificio Valle del Belice', type: 'pme', country: 'IT', city: 'Partanna', seg: 'PME IT export', sector: 'Agroalimentaire' },
  { name: 'Museo dei Pupi', type: 'institution_culturelle', country: 'IT', city: 'Palermo', seg: 'Culture' },
  { name: 'Fondazione Teatro Antico', type: 'institution_culturelle', country: 'IT', city: 'Siracusa', seg: 'Culture' },
  { name: 'Université Jean-Jaurès (fictive)', type: 'universite', country: 'FR', city: 'Toulouse', seg: 'Université et LEA' },
  { name: 'Office de tourisme Garonne', type: 'collectivite', country: 'FR', city: 'Toulouse', seg: 'Institutions' },
  { name: 'Cabinet Traductions Sud', type: 'pme', country: 'FR', city: 'Albi', seg: 'Anciens clients', sector: 'Traduction' },
  { name: 'Réseau Entreprendre Demo', type: 'association', country: 'FR', city: 'Toulouse', seg: 'Prescripteurs et partenaires' },
];
const PEOPLE_ONLY_SEGS = ['Amis', 'Anciens collègues', 'Guides touristiques', 'Prescripteurs et partenaires'];
const TITLES: Record<string, string[]> = {
  hotel: ['Directrice', 'Directeur', 'Responsable commercial', 'Revenue manager', 'Concierge'],
  tour_operateur: ['Product manager', 'Responsable groupes', 'Gérant', 'Booking manager'],
  agence_voyages: ['Conseillère voyages', 'Gérante', 'Responsable groupes'],
  guide_independant: ['Guide', 'Guide naturaliste'],
  pme: ['Dirigeante', 'Dirigeant', 'Responsable export', 'Responsable marketing', 'Chargée de communication'],
  institution_culturelle: ['Directrice', 'Responsable des publics', 'Chargé de mécénat'],
  universite: ['Maîtresse de conférences', 'Responsable des relations internationales'],
  collectivite: ['Chargée de mission', 'Directeur'],
  association: ['Chargé de mission', 'Présidente'],
  autre: ['Gérant', 'Responsable'],
};
const CONTEXTS = ['Salon TTG Rimini', 'BIT Milano, stand Sicilia', 'Visite guidée à Monreale', 'Afterwork CCI Toulouse', 'Recommandé par un ami', 'Conférence à l’université', 'Voyage de groupe à Syracuse', 'LinkedIn', 'Mariage à Palerme', 'Ancien collègue à Taormina'];
const SUMMARIES = ['Appel de prise de contact, intéressé par une visite de groupe au printemps.', 'Échange rapide sur WhatsApp, envoie ses disponibilités.', 'Rendez-vous au salon : veut un devis pour 3 circuits.', 'Mail de remerciement après la visite.', 'Pas disponible avant septembre, rappeler après l’été.', 'A transmis mon contact à sa collègue.', 'Café à Palerme, nouvelles de la famille.', 'Questions sur la traduction de leur site en français.'];

export async function seedDemo(ws: string, onProgress?: (m: string) => void) {
  const r = rng(20261220);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const c = sbAs('demo');
  onProgress?.('Réinitialisation');
  check(await sb.rpc('clear_demo_workspace', { ws }));
  const segs = check(await c.from('segments').select('*').eq('workspace_id', ws)) as Segment[];
  const segId = (n: string) => segs.find(s => s.name === n)!.id;

  // Champ personnalisé, segment dynamique et vue d'exemple.
  check(await c.from('custom_field_defs').insert([
    { workspace_id: ws, object: 'people', key: 'salon', label: 'Salon de rencontre', type: 'list', options: ['TTG Rimini', 'BIT Milano', 'ITB Berlin', 'IFTM Top Resa'], position: 0 },
    { workspace_id: ws, object: 'organizations', key: 'chambres', label: 'Nombre de chambres', type: 'number', options: [], position: 0 },
  ]));
  check(await c.from('segments').insert({ workspace_id: ws, name: 'Italiens à qualifier', group_name: 'Listes dynamiques', kind: 'dynamic', filter: { countries: ['IT'], lifecycles: ['a_qualifier'] }, position: 90 }));

  onProgress?.('Organisations');
  const orgs = ORGS.map(o => ({
    id: uuid(), workspace_id: ws, name: o.name, type: o.type, country: o.country, city: o.city, sector: o.sector ?? null,
    website: `https://www.${normText(o.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.example`, segment_ids: [segId(o.seg)],
    site_languages: o.country === 'IT' ? ['it', 'en'] : o.country === 'GB' ? ['en'] : ['fr'], created_via: 'demo',
    custom: o.type === 'hotel' ? { chambres: 20 + Math.floor(r() * 120) } : {},
  }));
  check(await c.from('organizations').insert(orgs));

  onProgress?.('Personnes');
  const now = Date.now();
  const day = 86400000;
  const people: Record<string, unknown>[] = [];
  const links: Record<string, unknown>[] = [];
  const used = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const withOrg = i < 150;
    const o = withOrg ? ORGS[i % ORGS.length] : null;
    const org = withOrg ? orgs[i % ORGS.length] : null;
    const country = o ? o.country : pick(['IT', 'IT', 'FR', 'FR', 'GB']);
    const lang = country === 'IT' ? 'it' : country === 'GB' ? 'en' : 'fr';
    let first = '', last = '';
    do {
      first = lang === 'it' ? pick(IT_FIRST) : lang === 'en' ? pick(EN_FIRST) : pick(FR_FIRST);
      last = lang === 'it' ? pick(IT_LAST) : lang === 'en' ? pick(EN_LAST) : pick(FR_LAST);
    } while (used.has(first + last));
    used.add(first + last);
    const segName = o ? o.seg : PEOPLE_ONLY_SEGS[i % PEOPLE_ONLY_SEGS.length];
    const segIds = [segId(segName)];
    if (i % 17 === 0) segIds.push(segId('Prescripteurs et partenaires'));
    const slug = normText(`${first}.${last}`).replace(/[^a-z.]+/g, '');
    const email = org ? `${slug}@${String(org.website).replace('https://www.', '')}` : `${slug}@mail.example`;
    const phone = lang === 'it' ? `+39320000${String(1000 + i).slice(-4)}` : lang === 'en' ? `+447700900${String(100 + i).slice(-3)}` : `+33639980${String(100 + i).slice(-3)}`;
    const created = new Date(now - (30 + Math.floor(r() * 900)) * day).toISOString();
    const isFriend = segName === 'Amis' || segName === 'Anciens collègues';
    const basis = isFriend ? 'relation_personnelle'
      : i % 5 === 0 ? 'consentement' : i % 7 === 0 ? 'client_existant' : i % 11 === 0 ? undefined : 'interet_legitime_b2b';
    const lc = isFriend ? 'a_qualifier' : pick(['a_qualifier', 'a_qualifier', 'qualifie', 'interesse', 'en_discussion', 'client', 'pas_maintenant', 'sans_suite']);
    const id = uuid();
    people.push({
      id, workspace_id: ws, first_name: first, last_name: last, country, city: o?.city ?? (country === 'IT' ? pick(['Palermo', 'Catania', 'Messina']) : country === 'GB' ? 'London' : 'Toulouse'),
      contact_language: lang, register: lang === 'it' ? (isFriend ? 'tu_it' : 'lei') : lang === 'en' ? 'first_name_en' : isFriend ? 'tu_fr' : 'vous',
      languages: lang === 'fr' ? ['fr'] : [lang, ...(r() > 0.5 ? ['fr'] : []), ...(r() > 0.4 ? ['en'] : [])].filter((x, k, a) => a.indexOf(x) === k),
      timezone: country === 'IT' ? 'Europe/Rome' : country === 'GB' ? 'Europe/London' : 'Europe/Paris',
      contacts: [
        { kind: 'email', label: org ? 'pro' : 'perso', value: email, source: 'données de démonstration', date: created.slice(0, 10) },
        { kind: 'phone', label: 'mobile', value: phone, norm: phone, source: 'données de démonstration', date: created.slice(0, 10) },
        ...(r() > 0.6 ? [{ kind: 'linkedin', value: `https://www.linkedin.example/in/${slug.replace('.', '-')}`, source: 'données de démonstration', date: created.slice(0, 10) }] : []),
      ],
      origin: pick(CONTEXTS), met_on: created.slice(0, 10), link_strength: isFriend ? 3 + Math.floor(r() * 3) : 1 + Math.floor(r() * 4),
      segment_ids: segIds, roles: isFriend ? ['ami'] : lc === 'client' ? ['client'] : segName.includes('Prescripteurs') ? ['prescripteur'] : ['prospect'],
      tags: r() > 0.7 ? [pick(['groupes', 'gastronomie', 'nature', 'patrimoine', 'premium'])] : [],
      lifecycle: lc, lifecycle_resume_on: lc === 'pas_maintenant' ? new Date(now + 60 * day).toISOString().slice(0, 10) : null,
      legal_bases: basis ? { email: { basis, date: created.slice(0, 10), proof: basis === 'consentement' ? 'Formulaire du salon (démo)' : undefined } } : {},
      custom: r() > 0.6 ? { salon: pick(['TTG Rimini', 'BIT Milano', 'ITB Berlin', 'IFTM Top Resa']) } : {},
      notes: i % 9 === 0 ? 'Préfère être contacté le matin. Aime parler de la saison à venir.' : null,
      created_via: 'demo', created_at: created,
    });
    if (org) links.push({ workspace_id: ws, person_id: id, org_id: org.id, job_title: pick(TITLES[o!.type] ?? ['Responsable']), is_decision_maker: r() > 0.6 });
  }
  check(await c.from('people').insert(people));
  check(await c.from('person_org_links').insert(links));

  onProgress?.('Historique et relances');
  const inter: Record<string, unknown>[] = [];
  const tasks: Record<string, unknown>[] = [];
  people.forEach((p, i) => {
    const n = i % 4 === 3 ? 0 : 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      // Les amis (i % 4 === 1 parmi les sans organisation) ont des échanges anciens : prises de nouvelles dues.
      const ageDays = i >= 150 && i % 2 === 0 ? 120 + Math.floor(r() * 400) : Math.floor(r() * 300);
      inter.push({ workspace_id: ws, person_id: p.id, kind: 'interaction', occurred_at: new Date(now - ageDays * day).toISOString(), channel: pick(['mail', 'telephone', 'whatsapp', 'rendez_vous', 'linkedin', 'salon']), direction: r() > 0.4 ? 'sortant' : 'entrant', summary: pick(SUMMARIES), outcome: pick([null, 'positive', 'aucune', 'plus_tard', 'negative']) });
    }
    if (i % 6 === 0) tasks.push({ workspace_id: ws, person_id: p.id, title: `Relancer ${p.first_name}`, due_on: new Date(now - (1 + Math.floor(r() * 10)) * day).toISOString().slice(0, 10) });
    else if (i % 6 === 1) tasks.push({ workspace_id: ws, person_id: p.id, title: `Envoyer la proposition à ${p.first_name}`, due_on: new Date(now).toISOString().slice(0, 10) });
    else if (i % 6 === 2 && i < 120) tasks.push({ workspace_id: ws, person_id: p.id, title: `Rappeler ${p.first_name}`, due_on: new Date(now + (2 + Math.floor(r() * 20)) * day).toISOString().slice(0, 10) });
  });
  for (let i = 0; i < inter.length; i += 500) check(await c.from('interactions').insert(inter.slice(i, i + 500)));
  check(await c.from('tasks').insert(tasks.map(t => ({ ...t, due_on: new Date(String(t.due_on) + 'T12:00:00').toLocaleDateString('sv-SE') }))));

  // Recommandations : quelques contacts présentés par un ami.
  const intro = people.slice(150).filter((_, k) => k % 3 === 0);
  const plinks = intro.map((f, k) => ({ workspace_id: ws, from_person: f.id, to_person: people[k * 7].id, nature: 'presente' }));
  check(await c.from('person_links').insert(plinks));
  for (const [k, f] of intro.entries()) check(await c.from('people').update({ introduced_by: f.id }).eq('id', people[k * 7].id as string));

  // Une opposition et une commande prête à vérifier, pour montrer les écrans.
  check(await c.rpc('record_opposition', { pid: people[42].id, reason: 'Démo : a demandé de ne plus être contacté' }));
  check(await c.from('commands').insert({ workspace_id: ws, type: 'synthese_relation', person_id: people[3].id, status: 'prete', result: { synthese: 'Démo : relation suivie depuis le salon, intérêt pour les circuits de groupe.' } }));
  onProgress?.('Terminé');
  return { people: people.length, orgs: orgs.length, interactions: inter.length, tasks: tasks.length };
}

/** CSV de test pour l'import : n lignes, environ 10 % de doublons volontaires (même e-mail, même téléphone, nom proche). */
export function testCsv(n = 5000): string {
  const r = rng(777);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const head = ['Prénom', 'Nom', 'E-mail', 'Téléphone', 'Entreprise', 'Fonction', 'Ville', 'Pays', 'Étiquettes'];
  const lines = [head.join(';')];
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) {
    if (i > 50 && r() < 0.1) {
      const src = rows[Math.floor(r() * rows.length)];
      const kind = Math.floor(r() * 3);
      const dup = [...src];
      if (kind === 0) { dup[3] = ''; dup[6] = ''; } // même e-mail
      else if (kind === 1) { dup[2] = ''; dup[3] = src[3].replace('+39 ', '0039').replace('+33 ', '+33'); } // même téléphone, écrit autrement
      else { dup[2] = ''; dup[3] = ''; dup[1] = src[1].toUpperCase(); } // nom identique même entreprise
      rows.push(dup);
      continue;
    }
    const it = r() > 0.45;
    const first = it ? pick(IT_FIRST) : pick(FR_FIRST);
    // Noms composés et villes variées : les seuls doublons du fichier sont les doublons voulus (ou presque).
    const last = it ? `${pick(IT_LAST)}${r() < 0.7 ? ' ' + pick(IT_LAST) : ''}` : `${pick(FR_LAST)}${r() < 0.7 ? '-' + pick(FR_LAST) : ''}`;
    const org = `${pick(it ? ['Hotel', 'Agenzia', 'Viaggi', 'Tour'] : ['Hôtel', 'Agence', 'Voyages', 'Maison'])} ${pick(['Aurora', 'Belvedere', 'Les Pins', 'Mare Blu', 'Garonne', 'Etna', 'Corallo', 'Capitole', 'Zagara', 'Ortigia'])} ${i % 400}`;
    const slug = normText(`${first}.${last}.${i}`).replace(/[^a-z0-9.]+/g, '');
    rows.push([first, last, `${slug}@test-import.example`, it ? `+39 320 000 ${String(i).padStart(4, '0')}` : `+33 6 39 98 ${String(i % 100).padStart(2, '0')} ${String(Math.floor(i / 100) % 100).padStart(2, '0')}`,
      org, pick(['Directeur', 'Responsable groupes', 'Guide', 'Gérante', 'Booking']), it ? pick(['Palermo', 'Catania', 'Siracusa', 'Trapani', 'Ragusa', 'Noto', 'Cefalù', 'Agrigento']) : pick(['Toulouse', 'Albi', 'Nîmes', 'Montpellier', 'Carcassonne', 'Perpignan', 'Rodez', 'Castres']), it ? 'Italia' : 'France', pick(['', 'groupes', 'premium'])]);
  }
  for (const r2 of rows) lines.push(r2.map(c => /[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(';'));
  return lines.join('\n');
}
