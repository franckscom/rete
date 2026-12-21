// Libellés français des valeurs stockées en base.
export const LIFECYCLE: Record<string, string> = {
  a_qualifier: 'À qualifier',
  qualifie: 'Qualifié',
  interesse: 'Intéressé',
  en_discussion: 'En discussion',
  client: 'Client',
  pas_maintenant: 'Pas maintenant',
  sans_suite: 'Sans suite',
  ne_plus_contacter: 'Ne plus contacter',
};

export const ROLES: Record<string, string> = {
  prospect: 'Prospect',
  client: 'Client',
  partenaire: 'Partenaire',
  prescripteur: 'Prescripteur',
  ami: 'Ami',
  fournisseur: 'Fournisseur',
  ancien_client: 'Ancien client',
};

export const FREQUENCY: Record<string, string> = {
  none: 'Aucune',
  monthly: 'Mensuelle',
  quarterly: 'Trimestrielle',
  yearly: 'Annuelle',
};

export const REGISTER: Record<string, string> = {
  vous: 'Vous (FR)',
  tu_fr: 'Tu (FR)',
  lei: 'Lei (IT)',
  tu_it: 'Tu (IT)',
  first_name_en: 'Prénom (EN)',
  formal_en: 'Formel (EN)',
  usted: 'Usted (ES)',
  tu_es: 'Tú (ES)',
  sie: 'Sie (DE)',
  du: 'Du (DE)',
};

export const LANGUAGES: Record<string, string> = {
  fr: 'Français', it: 'Italien', en: 'Anglais', es: 'Espagnol', de: 'Allemand', ru: 'Russe',
  pt: 'Portugais', nl: 'Néerlandais', ar: 'Arabe', zh: 'Chinois', ja: 'Japonais',
};

export const COUNTRIES: Record<string, string> = {
  FR: 'France', IT: 'Italie', ES: 'Espagne', GB: 'Royaume-Uni', IE: 'Irlande', US: 'États-Unis', CA: 'Canada',
  DE: 'Allemagne', AT: 'Autriche', CH: 'Suisse', BE: 'Belgique', LU: 'Luxembourg', NL: 'Pays-Bas',
  PT: 'Portugal', MT: 'Malte', GR: 'Grèce', MC: 'Monaco', SM: 'Saint-Marin', VA: 'Vatican', RU: 'Russie',
  PL: 'Pologne', SE: 'Suède', DK: 'Danemark', NO: 'Norvège', FI: 'Finlande', CZ: 'Tchéquie', HR: 'Croatie',
  SI: 'Slovénie', TN: 'Tunisie', MA: 'Maroc', DZ: 'Algérie', AR: 'Argentine', BR: 'Brésil', MX: 'Mexique',
  AU: 'Australie', JP: 'Japon', CN: 'Chine', IL: 'Israël', AE: 'Émirats arabes unis',
};

/** Langue de contact proposée par défaut selon le pays. */
export const COUNTRY_LANG: Record<string, string> = {
  FR: 'fr', BE: 'fr', LU: 'fr', MC: 'fr', CH: 'fr', TN: 'fr', MA: 'fr', DZ: 'fr', CA: 'fr',
  IT: 'it', SM: 'it', VA: 'it', MT: 'en',
  GB: 'en', IE: 'en', US: 'en', AU: 'en',
  ES: 'es', AR: 'es', MX: 'es', DE: 'de', AT: 'de', RU: 'ru', PT: 'pt', BR: 'pt', NL: 'nl',
};

/** Fuseau horaire déduit du pays (modifiable sur la fiche). */
export const COUNTRY_TZ: Record<string, string> = {
  FR: 'Europe/Paris', IT: 'Europe/Rome', ES: 'Europe/Madrid', GB: 'Europe/London', IE: 'Europe/Dublin',
  DE: 'Europe/Berlin', AT: 'Europe/Vienna', CH: 'Europe/Zurich', BE: 'Europe/Brussels', LU: 'Europe/Luxembourg',
  NL: 'Europe/Amsterdam', PT: 'Europe/Lisbon', MT: 'Europe/Malta', GR: 'Europe/Athens', MC: 'Europe/Monaco',
  SM: 'Europe/San_Marino', VA: 'Europe/Vatican', RU: 'Europe/Moscow', PL: 'Europe/Warsaw', SE: 'Europe/Stockholm',
  DK: 'Europe/Copenhagen', NO: 'Europe/Oslo', FI: 'Europe/Helsinki', CZ: 'Europe/Prague', HR: 'Europe/Zagreb',
  SI: 'Europe/Ljubljana', TN: 'Africa/Tunis', MA: 'Africa/Casablanca', DZ: 'Africa/Algiers',
  US: 'America/New_York', CA: 'America/Toronto', AR: 'America/Argentina/Buenos_Aires', BR: 'America/Sao_Paulo',
  MX: 'America/Mexico_City', AU: 'Australia/Sydney', JP: 'Asia/Tokyo', CN: 'Asia/Shanghai', IL: 'Asia/Jerusalem',
  AE: 'Asia/Dubai',
};

export const ORG_TYPES: Record<string, string> = {
  pme: 'PME', hotel: 'Hôtel', tour_operateur: 'Tour-opérateur', agence_voyages: 'Agence de voyages',
  guide_independant: 'Guide indépendant', institution_culturelle: 'Institution culturelle',
  association: 'Association', universite: 'Université', collectivite: 'Collectivité', autre: 'Autre',
};

export const CHANNELS: Record<string, string> = {
  mail: 'E-mail', telephone: 'Téléphone', whatsapp: 'WhatsApp', linkedin: 'LinkedIn',
  rendez_vous: 'Rendez-vous', salon: 'Salon', autre: 'Autre',
};

export const OUTCOMES: Record<string, string> = {
  aucune: 'Aucune réponse', positive: 'Positive', negative: 'Négative', plus_tard: 'Plus tard',
};

export const LEGAL_BASES: Record<string, string> = {
  consentement: 'Consentement',
  client_existant: 'Client existant',
  interet_legitime_b2b: 'Intérêt légitime B2B',
  relation_personnelle: 'Relation personnelle un à un',
  a_determiner: 'À déterminer',
};

export const LINK_NATURES: Record<string, string> = {
  presente: 'M’a présenté', collegue: 'Collègue de', ami: 'Ami de', conjoint: 'Conjoint de',
  famille: 'Famille de', autre: 'Autre lien',
};

export const CONTACT_KINDS: Record<string, string> = {
  email: 'E-mail', phone: 'Téléphone', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', site: 'Site',
};

export const AUDIENCE_STATUS: Record<string, string> = {
  inclus: 'Inclus',
  exclu_opposition: 'Exclu : opposition',
  exclu_archive: 'Exclu : archivé ou effacé',
  exclu_sans_email: 'Exclu : pas d’e-mail',
  exclu_regle_pays: 'Exclu : règle du pays (consentement requis)',
  exclu_email_perso: 'Exclu : e-mail personnel sans consentement',
  exclu_relation_personnelle: 'Exclu : relation personnelle (un à un seulement)',
  exclu_sans_base_legale: 'Exclu : pas de base légale',
};

export const COMMAND_TYPES: Record<string, string> = {
  decoupage_texte: 'Découpage d’un texte en champs',
  pre_qualification: 'Pré-qualification',
  synthese_relation: 'Synthèse de la relation',
  brouillon_relance: 'Brouillon de relance',
  classement_lot: 'Classement d’un lot',
  doublons_difficiles: 'Doublons difficiles',
};

export const lbl = (map: Record<string, string>, v: string | null | undefined) => (v ? map[v] ?? v : '');
