export type ContactItem = {
  kind: 'email' | 'phone' | 'whatsapp' | 'linkedin' | 'site';
  label?: string; // pro, perso, mobile, fixe…
  value: string;
  norm?: string;
  source?: string;
  date?: string;
};

export type LegalBasis = { basis: string; date?: string; proof?: string };

export type Person = {
  id: string;
  workspace_id: string;
  first_name: string;
  last_name: string;
  photo_url: string | null;
  languages: string[];
  contact_language: string | null;
  register: string | null;
  country: string | null;
  city: string | null;
  timezone: string | null;
  contacts: ContactItem[];
  origin: string | null;
  met_on: string | null;
  introduced_by: string | null;
  link_strength: number | null;
  checkin_frequency: string;
  checkin_manual: boolean;
  checkin_snoozed_until: string | null;
  segment_ids: string[];
  roles: string[];
  tags: string[];
  lifecycle: string;
  lifecycle_resume_on: string | null;
  legal_bases: Record<string, LegalBasis>;
  do_not_contact_at: string | null;
  do_not_contact_reason: string | null;
  erased_at: string | null;
  notes: string | null;
  custom: Record<string, unknown>;
  full_name: string;
  primary_org_id: string | null;
  primary_org_name: string | null;
  primary_job_title: string | null;
  last_interaction_at: string | null;
  next_task_due: string | null;
  next_task_title: string | null;
  import_batch_id: string | null;
  created_via: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Org = {
  id: string;
  workspace_id: string;
  name: string;
  type: string;
  country: string | null;
  city: string | null;
  website: string | null;
  sector: string | null;
  headcount: string | null;
  siren: string | null;
  vat_number: string | null;
  site_languages: string[];
  export_markets: string[];
  segment_ids: string[];
  tags: string[];
  notes: string | null;
  custom: Record<string, unknown>;
  do_not_contact_at: string | null;
  import_batch_id: string | null;
  created_via: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Segment = {
  id: string;
  workspace_id: string;
  name: string;
  group_name: string | null;
  kind: 'static' | 'dynamic';
  filter: Filters | null;
  default_frequency: string;
  position: number;
  archived_at: string | null;
};

export type CustomField = {
  id: string;
  workspace_id: string;
  object: 'people' | 'organizations';
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'list' | 'checkbox' | 'link';
  options: string[];
  position: number;
  archived_at: string | null;
};

export type SavedView = {
  id: string;
  workspace_id: string;
  object: 'people' | 'organizations';
  name: string;
  mode: 'table' | 'kanban';
  columns: string[];
  sort: { field: string; dir: 'asc' | 'desc' };
  filters: Filters;
  kanban_field: string | null;
  position: number;
  archived_at: string | null;
};

export type Filters = {
  segments?: string[];
  countries?: string[];
  languages?: string[];
  roles?: string[];
  lifecycles?: string[];
  strengthMin?: number;
  lastInteraction?: '' | 'never' | 'lt30' | 'lt90' | 'gt90' | 'gt365' | 'gt1095';
  legalBases?: string[];
  tags?: string[];
  types?: string[]; // organisations
  dnc?: '' | 'hide' | 'only';
  archived?: boolean;
  importBatch?: string;
};

export type Interaction = {
  id: string;
  workspace_id: string;
  person_id: string | null;
  org_id: string | null;
  kind: 'interaction' | 'note' | 'systeme';
  occurred_at: string;
  channel: string | null;
  direction: string | null;
  summary: string | null;
  template: string | null;
  outcome: string | null;
  created_at: string;
};

export type Task = {
  id: string;
  workspace_id: string;
  title: string;
  due_on: string;
  kind: string;
  person_id: string | null;
  org_id: string | null;
  notes: string | null;
  done_at: string | null;
  send_to_regia: boolean;
  archived_at: string | null;
  created_at: string;
};

export type Workspace = { id: string; name: string; is_demo: boolean; settings: Record<string, unknown> };
