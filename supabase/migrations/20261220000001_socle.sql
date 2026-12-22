-- Rete · bloc 1 · socle
-- Multi-espaces : chaque table porte workspace_id ; RLS fondée sur l'appartenance.
-- Aucune donnée personnelle dans ce fichier (dépôt public).

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Utilitaires
-- ---------------------------------------------------------------------------
create or replace function public.norm_text(t text)
returns text language sql immutable parallel safe
set search_path = ''
as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, '')))
$$;

create or replace function public.email_hash(e text)
returns text language sql immutable parallel safe
set search_path = ''
as $$
  select encode(extensions.digest(lower(trim(coalesce(e, ''))), 'sha256'), 'hex')
$$;

-- Acteur d'une modification : en-tête x-rete-actor envoyé par l'app (user, import, demo),
-- sinon « claude » quand la requête vient d'une connexion SQL directe (serveur MCP).
create or replace function public.current_actor()
returns text language plpgsql stable
set search_path = ''
as $$
declare h json; a text;
begin
  a := current_setting('app.actor', true);
  if a is not null and a <> '' then return a; end if;
  begin
    h := current_setting('request.headers', true)::json;
  exception when others then h := null;
  end;
  if h is null then return 'claude'; end if;
  a := h ->> 'x-rete-actor';
  if a in ('user', 'import', 'demo') then return a; end if;
  return 'user';
end $$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Espaces de travail
-- ---------------------------------------------------------------------------
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_demo boolean not null default false,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index on public.workspace_members (user_id);

create or replace function public.is_member(ws uuid)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  )
$$;

create or replace function public.is_owner(ws uuid)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = 'owner'
  )
$$;

-- ---------------------------------------------------------------------------
-- Organisation du travail
-- ---------------------------------------------------------------------------
create table public.segments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  group_name text,
  kind text not null default 'static' check (kind in ('static', 'dynamic')),
  filter jsonb,
  default_frequency text not null default 'none'
    check (default_frequency in ('none', 'monthly', 'quarterly', 'yearly')),
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.segments (workspace_id);

create table public.custom_field_defs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  object text not null check (object in ('people', 'organizations')),
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  label text not null,
  type text not null check (type in ('text', 'number', 'date', 'list', 'checkbox', 'link')),
  options text[] not null default '{}',
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, object, key)
);

create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  object text not null check (object in ('people', 'organizations')),
  name text not null,
  mode text not null default 'table' check (mode in ('table', 'kanban')),
  columns text[] not null default '{}',
  sort jsonb not null default '{"field":"full_name","dir":"asc"}'::jsonb,
  filters jsonb not null default '{}'::jsonb,
  kanban_field text,
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.saved_views (workspace_id);

create table public.country_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  country text not null, -- code ISO 3166-1 alpha-2, ou '*' pour la règle par défaut
  b2b_email_optout boolean not null default false, -- e-mail B2B possible sans consentement (intérêt légitime + opposition)
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, country)
);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  file_name text not null,
  source_label text not null,
  legal_basis text not null
    check (legal_basis in ('consentement', 'client_existant', 'interet_legitime_b2b', 'relation_personnelle', 'a_determiner')),
  row_count int not null default 0,
  created_count int not null default 0,
  merged_count int not null default 0,
  skipped_count int not null default 0,
  status text not null default 'en_cours' check (status in ('en_cours', 'termine', 'archive')),
  mapping jsonb,
  report jsonb,
  archived_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.import_batches (workspace_id);

create table public.import_mappings (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_key text not null,
  mapping jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, source_key)
);

create table public.suppression_list (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email_hash text not null,
  reason text not null default 'opposition' check (reason in ('opposition', 'effacement', 'desinscription', 'plainte')),
  created_at timestamptz not null default now(),
  unique (workspace_id, email_hash)
);

-- ---------------------------------------------------------------------------
-- Organisations et personnes
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  type text not null default 'autre' check (type in (
    'pme', 'hotel', 'tour_operateur', 'agence_voyages', 'guide_independant',
    'institution_culturelle', 'association', 'universite', 'collectivite', 'autre')),
  country text,
  city text,
  website text,
  sector text,
  headcount text,
  siren text,
  vat_number text,
  site_languages text[] not null default '{}',
  export_markets text[] not null default '{}',
  segment_ids uuid[] not null default '{}',
  tags text[] not null default '{}',
  notes text,
  custom jsonb not null default '{}'::jsonb,
  do_not_contact_at timestamptz,
  import_batch_id uuid references public.import_batches(id) on delete set null,
  name_norm text not null default '',
  search_text text not null default '',
  created_via text not null default 'manuel' check (created_via in ('manuel', 'import', 'claude', 'demo')),
  created_by uuid default auth.uid(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.organizations (workspace_id, name_norm);
create index organizations_search_trgm on public.organizations using gin (search_text extensions.gin_trgm_ops);
create index on public.organizations using gin (segment_ids);
create index on public.organizations (import_batch_id);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  photo_url text,
  languages text[] not null default '{}',
  contact_language text,
  register text,
  country text,
  city text,
  timezone text,
  -- coordonnées : [{kind: email|phone|whatsapp|linkedin|site, label, value, norm, source, date}]
  contacts jsonb not null default '[]'::jsonb,
  origin text,
  met_on date,
  introduced_by uuid references public.people(id) on delete set null,
  link_strength smallint check (link_strength between 1 and 5),
  checkin_frequency text not null default 'none'
    check (checkin_frequency in ('none', 'monthly', 'quarterly', 'yearly')),
  checkin_manual boolean not null default false,
  checkin_snoozed_until date,
  segment_ids uuid[] not null default '{}',
  roles text[] not null default '{}',
  tags text[] not null default '{}',
  lifecycle text not null default 'a_qualifier' check (lifecycle in (
    'a_qualifier', 'qualifie', 'interesse', 'en_discussion', 'client', 'pas_maintenant', 'sans_suite', 'ne_plus_contacter')),
  lifecycle_resume_on date,
  -- bases légales par canal : {email: {basis, date, proof}, phone: {...}, whatsapp: {...}}
  legal_bases jsonb not null default '{}'::jsonb,
  do_not_contact_at timestamptz,
  do_not_contact_reason text,
  erased_at timestamptz,
  notes text,
  custom jsonb not null default '{}'::jsonb,
  -- calculés par déclencheurs
  full_name text not null default '',
  name_norm text not null default '',
  email_norms text[] not null default '{}',
  phone_norms text[] not null default '{}',
  primary_org_id uuid,
  primary_org_name text,
  primary_job_title text,
  last_interaction_at timestamptz,
  next_task_due date,
  next_task_title text,
  search_text text not null default '',
  import_batch_id uuid references public.import_batches(id) on delete set null,
  created_via text not null default 'manuel' check (created_via in ('manuel', 'import', 'claude', 'demo')),
  created_by uuid default auth.uid(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index people_search_trgm on public.people using gin (search_text extensions.gin_trgm_ops);
create index on public.people using gin (segment_ids);
create index on public.people using gin (email_norms);
create index on public.people using gin (phone_norms);
create index on public.people using gin (roles);
create index on public.people using gin (tags);
create index on public.people (workspace_id, name_norm);
create index on public.people (workspace_id, lifecycle);
create index on public.people (workspace_id, country);
create index on public.people (workspace_id, last_interaction_at);
create index on public.people (workspace_id, updated_at desc);
create index on public.people (import_batch_id);

create table public.person_org_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  job_title text,
  is_decision_maker boolean not null default false,
  started_on date,
  ended_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.person_org_links (person_id);
create index on public.person_org_links (org_id);

create table public.person_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  from_person uuid not null references public.people(id) on delete cascade,
  to_person uuid not null references public.people(id) on delete cascade,
  nature text not null check (nature in ('presente', 'collegue', 'ami', 'conjoint', 'famille', 'autre')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_person <> to_person)
);
create index on public.person_links (from_person);
create index on public.person_links (to_person);

-- ---------------------------------------------------------------------------
-- Activité
-- ---------------------------------------------------------------------------
create table public.interactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  person_id uuid references public.people(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  kind text not null default 'interaction' check (kind in ('interaction', 'note', 'systeme')),
  occurred_at timestamptz not null default now(),
  channel text check (channel in ('mail', 'telephone', 'whatsapp', 'linkedin', 'rendez_vous', 'salon', 'autre')),
  direction text check (direction in ('entrant', 'sortant')),
  summary text,
  template text,
  outcome text check (outcome in ('aucune', 'positive', 'negative', 'plus_tard')),
  created_by uuid default auth.uid(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (person_id is not null or org_id is not null)
);
create index on public.interactions (person_id, occurred_at desc);
create index on public.interactions (org_id, occurred_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  due_on date not null,
  kind text not null default 'relance' check (kind in ('relance', 'nouvelles', 'autre')),
  person_id uuid references public.people(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  notes text,
  done_at timestamptz,
  send_to_regia boolean not null default false,
  created_by uuid default auth.uid(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.tasks (workspace_id, due_on) where done_at is null and archived_at is null;
create index on public.tasks (person_id);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  person_id uuid references public.people(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  name text not null,
  url text not null,
  created_by uuid default auth.uid(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.attachments (person_id);
create index on public.attachments (org_id);

-- ---------------------------------------------------------------------------
-- Couche Claude et traçabilité
-- ---------------------------------------------------------------------------
create table public.commands (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  type text not null check (type in (
    'decoupage_texte', 'pre_qualification', 'synthese_relation', 'brouillon_relance',
    'classement_lot', 'doublons_difficiles')),
  person_id uuid references public.people(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'a_traiter'
    check (status in ('a_traiter', 'en_cours', 'prete', 'verifiee', 'annulee')),
  result jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.commands (workspace_id, status);

create table public.audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  table_name text not null,
  row_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  actor text not null,
  user_id uuid,
  changes jsonb,
  at timestamptz not null default now()
);
create index on public.audit_log (workspace_id, row_id, at desc);

-- ---------------------------------------------------------------------------
-- Déclencheurs : champs calculés
-- ---------------------------------------------------------------------------
create or replace function public.freq_rank(f text)
returns int language sql immutable
set search_path = ''
as $$
  select case f when 'monthly' then 3 when 'quarterly' then 2 when 'yearly' then 1 else 0 end
$$;

create or replace function public.people_compute()
returns trigger language plpgsql
set search_path = ''
as $$
declare
  f text;
begin
  new.full_name := trim(coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, ''));
  new.name_norm := public.norm_text(new.full_name);

  select coalesce(array_agg(distinct lower(trim(c ->> 'value'))), '{}')
    into new.email_norms
    from jsonb_array_elements(coalesce(new.contacts, '[]'::jsonb)) c
   where c ->> 'kind' = 'email' and coalesce(c ->> 'value', '') <> '';

  select coalesce(array_agg(distinct coalesce(nullif(c ->> 'norm', ''),
                                               regexp_replace(c ->> 'value', '[^0-9+]', '', 'g'))), '{}')
    into new.phone_norms
    from jsonb_array_elements(coalesce(new.contacts, '[]'::jsonb)) c
   where c ->> 'kind' in ('phone', 'whatsapp') and coalesce(c ->> 'value', '') <> '';

  new.search_text := public.norm_text(concat_ws(' ',
    new.full_name, new.primary_org_name, new.primary_job_title, new.city,
    array_to_string(new.email_norms, ' '),
    array_to_string(new.phone_norms, ' '),
    array_to_string(new.tags, ' ')));

  -- Fréquence de prise de nouvelles : celle des segments, sauf réglage manuel.
  if not new.checkin_manual then
    select s.default_frequency into f
      from public.segments s
     where s.id = any(new.segment_ids) and s.workspace_id = new.workspace_id and s.archived_at is null
     order by public.freq_rank(s.default_frequency) desc
     limit 1;
    f := coalesce(f, 'none');
    if new.link_strength = 5 and f in ('quarterly', 'yearly') then
      f := 'monthly';
    end if;
    new.checkin_frequency := f;
  end if;

  -- Empreinte d'un e-mail effacé ou opposé : la fiche est bloquée d'office.
  if new.do_not_contact_at is null and exists (
      select 1 from public.suppression_list s
       where s.workspace_id = new.workspace_id
         and s.email_hash = any(select public.email_hash(e) from unnest(new.email_norms) e)) then
    new.do_not_contact_at := now();
    new.do_not_contact_reason := 'Adresse présente dans le registre d''opposition';
    new.lifecycle := 'ne_plus_contacter';
  end if;

  if new.lifecycle = 'ne_plus_contacter' and new.do_not_contact_at is null then
    new.do_not_contact_at := now();
  end if;
  return new;
end $$;

create trigger people_compute before insert or update on public.people
  for each row execute function public.people_compute();

create or replace function public.org_compute()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.name_norm := public.norm_text(new.name);
  new.search_text := public.norm_text(concat_ws(' ', new.name, new.city, new.sector, new.website,
    array_to_string(new.tags, ' ')));
  return new;
end $$;

create trigger org_compute before insert or update on public.organizations
  for each row execute function public.org_compute();

create or replace function public.refresh_person_primary_org(pid uuid)
returns void language sql
set search_path = ''
as $$
  update public.people p set
    primary_org_id = l.org_id,
    primary_org_name = l.name,
    primary_job_title = l.job_title
  from (
    select null::uuid as org_id, null::text as name, null::text as job_title
    where not exists (select 1 from public.person_org_links where person_id = pid and ended_on is null)
    union all
    (select pol.org_id, o.name, pol.job_title
       from public.person_org_links pol join public.organizations o on o.id = pol.org_id
      where pol.person_id = pid and pol.ended_on is null and o.archived_at is null
      order by pol.is_decision_maker desc, pol.started_on desc nulls last, pol.created_at desc
      limit 1)
  ) l
  where p.id = pid
    and (p.primary_org_id is distinct from l.org_id
      or p.primary_org_name is distinct from l.name
      or p.primary_job_title is distinct from l.job_title)
$$;

create or replace function public.links_after()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.refresh_person_primary_org(old.person_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.refresh_person_primary_org(new.person_id); end if;
  return null;
end $$;

create trigger links_after after insert or update or delete on public.person_org_links
  for each row execute function public.links_after();

create or replace function public.org_after_update()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if new.name is distinct from old.name or new.archived_at is distinct from old.archived_at then
    perform public.refresh_person_primary_org(l.person_id)
       from public.person_org_links l where l.org_id = new.id;
  end if;
  return null;
end $$;

create trigger org_after_update after update on public.organizations
  for each row execute function public.org_after_update();

create or replace function public.interactions_after()
returns trigger language plpgsql
set search_path = ''
as $$
declare pid uuid;
begin
  foreach pid in array array_remove(array[
      case when tg_op <> 'INSERT' then old.person_id end,
      case when tg_op <> 'DELETE' then new.person_id end], null) loop
    update public.people p set last_interaction_at = (
      select max(i.occurred_at) from public.interactions i
       where i.person_id = pid and i.kind = 'interaction' and i.archived_at is null)
     where p.id = pid;
  end loop;
  return null;
end $$;

create trigger interactions_after after insert or update or delete on public.interactions
  for each row execute function public.interactions_after();

create or replace function public.tasks_after()
returns trigger language plpgsql
set search_path = ''
as $$
declare pid uuid;
begin
  foreach pid in array array_remove(array[
      case when tg_op <> 'INSERT' then old.person_id end,
      case when tg_op <> 'DELETE' then new.person_id end], null) loop
    update public.people p set (next_task_due, next_task_title) = (
      select t.due_on, t.title from public.tasks t
       where t.person_id = pid and t.done_at is null and t.archived_at is null
       order by t.due_on, t.created_at limit 1)
     where p.id = pid;
  end loop;
  return null;
end $$;

create trigger tasks_after after insert or update or delete on public.tasks
  for each row execute function public.tasks_after();

-- Changement de la fréquence d'un segment : recalcul des personnes concernées.
create or replace function public.segments_after_update()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if new.default_frequency is distinct from old.default_frequency
     or new.archived_at is distinct from old.archived_at then
    update public.people p set segment_ids = p.segment_ids
     where p.workspace_id = new.workspace_id and new.id = any(p.segment_ids) and not p.checkin_manual;
  end if;
  return null;
end $$;

create trigger segments_after_update after update on public.segments
  for each row execute function public.segments_after_update();

-- updated_at
do $$
declare t text;
begin
  foreach t in array array['workspaces', 'segments', 'custom_field_defs', 'saved_views', 'country_rules',
    'import_batches', 'organizations', 'people', 'person_org_links', 'person_links', 'interactions',
    'tasks', 'attachments', 'commands'] loop
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Journal des modifications
-- ---------------------------------------------------------------------------
create or replace function public.audit_row()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare
  diff jsonb := '{}'::jsonb;
  k text;
  o jsonb; n jsonb;
  skip text[] := array['updated_at', 'search_text', 'name_norm', 'email_norms', 'phone_norms', 'full_name',
                       'last_interaction_at', 'next_task_due', 'next_task_title',
                       'primary_org_id', 'primary_org_name', 'primary_job_title'];
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (workspace_id, table_name, row_id, action, actor, user_id, changes)
    values (new.workspace_id, tg_table_name, new.id, 'insert', public.current_actor(), auth.uid(), null);
    return null;
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (workspace_id, table_name, row_id, action, actor, user_id, changes)
    values (old.workspace_id, tg_table_name, old.id, 'delete', public.current_actor(), auth.uid(), null);
    return null;
  end if;
  o := to_jsonb(old); n := to_jsonb(new);
  for k in select jsonb_object_keys(n) loop
    if not (k = any(skip)) and (o -> k) is distinct from (n -> k) then
      diff := diff || jsonb_build_object(k, jsonb_build_object('avant', o -> k, 'apres', n -> k));
    end if;
  end loop;
  if diff <> '{}'::jsonb then
    insert into public.audit_log (workspace_id, table_name, row_id, action, actor, user_id, changes)
    values (new.workspace_id, tg_table_name, new.id, 'update', public.current_actor(), auth.uid(), diff);
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['people', 'organizations', 'person_org_links', 'person_links',
                           'interactions', 'tasks', 'attachments', 'segments', 'commands'] loop
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;

create policy ws_select on public.workspaces for select to authenticated using (public.is_member(id));
create policy ws_update on public.workspaces for update to authenticated
  using (public.is_owner(id)) with check (public.is_owner(id));
create policy wm_select on public.workspace_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_member(workspace_id));

do $$
declare t text;
begin
  foreach t in array array['segments', 'custom_field_defs', 'saved_views', 'country_rules', 'import_batches',
    'import_mappings', 'suppression_list', 'organizations', 'people', 'person_org_links', 'person_links',
    'interactions', 'tasks', 'attachments', 'commands'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy member_select on public.%I for select to authenticated
                    using (public.is_member(workspace_id))', t);
    execute format('create policy member_insert on public.%I for insert to authenticated
                    with check (public.is_member(workspace_id))', t);
    execute format('create policy member_update on public.%I for update to authenticated
                    using (public.is_member(workspace_id)) with check (public.is_member(workspace_id))', t);
  end loop;
end $$;

-- Pas de suppression par l'interface, sauf dans un espace de démonstration
-- et pour les tables techniques (correspondances d'import, liens).
do $$
declare t text;
begin
  foreach t in array array['import_mappings', 'person_org_links', 'person_links', 'saved_views'] loop
    execute format('create policy member_delete on public.%I for delete to authenticated
                    using (public.is_member(workspace_id))', t);
  end loop;
end $$;

alter table public.audit_log enable row level security;
create policy member_select on public.audit_log for select to authenticated using (public.is_member(workspace_id));

-- Le registre d'opposition ne se vide jamais par l'interface : pas de policy delete/update.
drop policy member_update on public.suppression_list;

-- ---------------------------------------------------------------------------
-- Fonctions appelées par l'app
-- ---------------------------------------------------------------------------
create or replace function public.seed_workspace_defaults(ws uuid)
returns void language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_member(ws) and auth.uid() is not null then
    raise exception 'accès refusé';
  end if;
  if exists (select 1 from public.segments where workspace_id = ws) then return; end if;
  insert into public.segments (workspace_id, group_name, name, default_frequency, position) values
    (ws, 'Tourisme', 'Guides touristiques', 'none', 10),
    (ws, 'Tourisme', 'Hôtels', 'none', 11),
    (ws, 'Tourisme', 'Tour-opérateurs', 'none', 12),
    (ws, 'Tourisme', 'Agences de voyages', 'none', 13),
    (ws, 'Tourisme', 'Autres prestataires', 'none', 14),
    (ws, 'Réseau Sicile', 'Amis', 'quarterly', 20),
    (ws, 'Réseau Sicile', 'Anciens collègues', 'yearly', 21),
    (ws, 'FrancksCom', 'PME FR', 'none', 30),
    (ws, 'FrancksCom', 'PME IT export', 'none', 31),
    (ws, 'FrancksCom', 'Culture', 'none', 32),
    (ws, 'FrancksCom', 'Prescripteurs et partenaires', 'quarterly', 33),
    (ws, 'Traduction', 'Anciens clients', 'yearly', 40),
    (ws, 'Université et LEA', 'Université et LEA', 'yearly', 50),
    (ws, 'Institutions', 'Institutions', 'yearly', 60);
  insert into public.country_rules (workspace_id, country, b2b_email_optout, notes) values
    (ws, 'FR', true, 'E-mail B2B sans consentement si le message concerne la profession du destinataire, avec information et opposition simple. Particuliers : consentement préalable.'),
    (ws, 'IT', false, 'Codice privacy, art. 130 : consentement requis pour les e-mails promotionnels, exceptions rares. Par défaut : consentement ou relation client.'),
    (ws, '*', false, 'Règle la plus stricte par défaut : consentement ou relation client.')
  on conflict do nothing;
  insert into public.saved_views (workspace_id, object, name, mode, columns, sort, filters, kanban_field, position) values
    (ws, 'people', 'Tous les contacts', 'table',
     array['full_name', 'primary_org_name', 'segments', 'country', 'contact_language', 'lifecycle', 'link_strength', 'last_interaction_at'],
     '{"field":"full_name","dir":"asc"}', '{}', null, 0),
    (ws, 'people', 'Par cycle de vie', 'kanban',
     array['full_name', 'primary_org_name'], '{"field":"full_name","dir":"asc"}', '{}', 'lifecycle', 1),
    (ws, 'organizations', 'Toutes les organisations', 'table',
     array['name', 'type', 'country', 'city', 'sector'], '{"field":"name","dir":"asc"}', '{}', null, 0);
end $$;

-- Premier passage : crée l'espace personnel et l'espace Démo de l'utilisateur connecté.
-- Les inscriptions publiques sont fermées : seuls les comptes invités depuis le tableau de bord existent.
create or replace function public.bootstrap()
returns setof public.workspaces language plpgsql security definer
set search_path = ''
as $$
declare uid uuid := auth.uid(); w1 uuid; w2 uuid;
begin
  if uid is null then raise exception 'non connecté'; end if;
  if not exists (select 1 from public.workspace_members where user_id = uid) then
    insert into public.workspaces (name, is_demo) values ('Mon espace', false) returning id into w1;
    insert into public.workspaces (name, is_demo) values ('Démo', true) returning id into w2;
    insert into public.workspace_members (workspace_id, user_id, role) values (w1, uid, 'owner'), (w2, uid, 'owner');
    perform public.seed_workspace_defaults(w1);
    perform public.seed_workspace_defaults(w2);
  end if;
  return query select w.* from public.workspaces w
    join public.workspace_members m on m.workspace_id = w.id
   where m.user_id = uid order by w.is_demo, w.created_at;
end $$;

-- Opposition : fiche bloquée, e-mails inscrits au registre (empreinte).
create or replace function public.record_opposition(pid uuid, reason text default null)
returns void language plpgsql security definer
set search_path = ''
as $$
declare p public.people;
begin
  select * into p from public.people where id = pid;
  if p.id is null or not public.is_member(p.workspace_id) then raise exception 'accès refusé'; end if;
  update public.people set
    do_not_contact_at = coalesce(do_not_contact_at, now()),
    do_not_contact_reason = coalesce(reason, do_not_contact_reason, 'Opposition'),
    lifecycle = 'ne_plus_contacter'
   where id = pid;
  insert into public.suppression_list (workspace_id, email_hash, reason)
  select p.workspace_id, public.email_hash(e), 'opposition' from unnest(p.email_norms) e
  on conflict do nothing;
  insert into public.interactions (workspace_id, person_id, kind, summary)
  values (p.workspace_id, pid, 'systeme', 'Opposition enregistrée' || coalesce(' : ' || reason, ''));
end $$;

-- Effacement RGPD : anonymisation, empreinte conservée, journal expurgé. Réservé au propriétaire.
create or replace function public.erase_person(pid uuid)
returns void language plpgsql security definer
set search_path = ''
as $$
declare p public.people;
begin
  select * into p from public.people where id = pid;
  if p.id is null or not public.is_owner(p.workspace_id) then raise exception 'accès refusé'; end if;
  insert into public.suppression_list (workspace_id, email_hash, reason)
  select p.workspace_id, public.email_hash(e), 'effacement' from unnest(p.email_norms) e
  on conflict (workspace_id, email_hash) do update set reason = 'effacement';
  perform set_config('app.actor', 'effacement', true);
  update public.people set
    first_name = 'Personne', last_name = 'effacée', photo_url = null, languages = '{}',
    contact_language = null, register = null, city = null, timezone = null,
    contacts = '[]'::jsonb, origin = null, met_on = null, introduced_by = null, link_strength = null,
    tags = '{}', notes = null, custom = '{}'::jsonb, legal_bases = '{}'::jsonb,
    do_not_contact_at = coalesce(do_not_contact_at, now()), do_not_contact_reason = 'Effacement des données personnelles',
    lifecycle = 'ne_plus_contacter', erased_at = now(), archived_at = coalesce(archived_at, now()),
    checkin_frequency = 'none', checkin_manual = true
   where id = pid;
  update public.interactions set summary = null, template = null where person_id = pid;
  update public.tasks set title = 'Tâche effacée', notes = null, archived_at = coalesce(archived_at, now())
   where person_id = pid;
  delete from public.person_links where from_person = pid or to_person = pid;
  update public.people set introduced_by = null where introduced_by = pid;
  delete from public.attachments where person_id = pid;
  delete from public.commands where person_id = pid;
  update public.audit_log set changes = null where row_id = pid;
  perform set_config('app.actor', '', true);
end $$;

-- Archivage d'un lot d'import : les fiches créées par le lot passent en archive.
create or replace function public.archive_import_batch(bid uuid)
returns int language plpgsql security definer
set search_path = ''
as $$
declare b public.import_batches; n int; m int;
begin
  select * into b from public.import_batches where id = bid;
  if b.id is null or not public.is_member(b.workspace_id) then raise exception 'accès refusé'; end if;
  update public.people set archived_at = now()
   where import_batch_id = bid and created_via = 'import' and archived_at is null;
  get diagnostics n = row_count;
  update public.organizations set archived_at = now()
   where import_batch_id = bid and created_via = 'import' and archived_at is null;
  get diagnostics m = row_count;
  update public.import_batches set status = 'archive', archived_at = now() where id = bid;
  return n + m;
end $$;

-- Prises de nouvelles dues.
create or replace function public.due_checkins(ws uuid, lim int default 50)
returns table (id uuid, full_name text, primary_org_name text, checkin_frequency text,
               last_interaction_at timestamptz, due_on date)
language sql stable security invoker
set search_path = ''
as $$
  select p.id, p.full_name, p.primary_org_name, p.checkin_frequency, p.last_interaction_at, d.due_on
    from public.people p,
    lateral (select (coalesce(p.last_interaction_at, p.created_at) + case p.checkin_frequency
                      when 'monthly' then interval '1 month'
                      when 'quarterly' then interval '3 months'
                      when 'yearly' then interval '1 year' end)::date as due_on) d
   where p.workspace_id = ws and p.checkin_frequency <> 'none'
     and p.archived_at is null and p.do_not_contact_at is null and p.erased_at is null
     and d.due_on <= current_date
     and (p.checkin_snoozed_until is null or p.checkin_snoozed_until <= current_date)
   order by d.due_on
   limit lim
$$;

-- Éligibilité d'une personne à une campagne e-mail (règles par pays). Sert au filtre d'audience.
create or replace function public.email_campaign_status(p public.people)
returns text language plpgsql stable
set search_path = ''
as $$
declare basis text; optout boolean; pro boolean;
begin
  if p.archived_at is not null or p.erased_at is not null then return 'exclu_archive'; end if;
  if p.do_not_contact_at is not null then return 'exclu_opposition'; end if;
  if coalesce(array_length(p.email_norms, 1), 0) = 0 then return 'exclu_sans_email'; end if;
  basis := p.legal_bases -> 'email' ->> 'basis';
  if basis in ('consentement', 'client_existant') then return 'inclus'; end if;
  select r.b2b_email_optout into optout from public.country_rules r
   where r.workspace_id = p.workspace_id and r.country = coalesce(p.country, '*');
  if optout is null then
    select r.b2b_email_optout into optout from public.country_rules r
     where r.workspace_id = p.workspace_id and r.country = '*';
  end if;
  pro := exists (select 1 from jsonb_array_elements(p.contacts) c
                  where c ->> 'kind' = 'email' and coalesce(c ->> 'label', 'pro') = 'pro');
  if basis = 'interet_legitime_b2b' and coalesce(optout, false) and pro then return 'inclus'; end if;
  if basis = 'interet_legitime_b2b' and not coalesce(optout, false) then return 'exclu_regle_pays'; end if;
  if basis = 'interet_legitime_b2b' and not pro then return 'exclu_email_perso'; end if;
  if basis = 'relation_personnelle' then return 'exclu_relation_personnelle'; end if;
  return 'exclu_sans_base_legale';
end $$;

create or replace function public.simulate_audience(ws uuid, seg uuid default null)
returns table (status text, n bigint)
language sql stable security invoker
set search_path = ''
as $$
  select public.email_campaign_status(p) as status, count(*) as n
    from public.people p
   where p.workspace_id = ws and (seg is null or seg = any(p.segment_ids))
   group by 1 order by 2 desc
$$;

-- Réinitialisation de la démo : seule suppression en masse autorisée, et seulement dans un espace de démo.
create or replace function public.clear_demo_workspace(ws uuid)
returns void language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_owner(ws) or not (select is_demo from public.workspaces where id = ws) then
    raise exception 'réservé à un espace de démonstration';
  end if;
  delete from public.commands where workspace_id = ws;
  delete from public.attachments where workspace_id = ws;
  delete from public.tasks where workspace_id = ws;
  delete from public.interactions where workspace_id = ws;
  delete from public.person_links where workspace_id = ws;
  delete from public.person_org_links where workspace_id = ws;
  delete from public.people where workspace_id = ws;
  delete from public.organizations where workspace_id = ws;
  delete from public.import_batches where workspace_id = ws;
  delete from public.import_mappings where workspace_id = ws;
  delete from public.suppression_list where workspace_id = ws;
  delete from public.custom_field_defs where workspace_id = ws;
  delete from public.saved_views where workspace_id = ws;
  delete from public.country_rules where workspace_id = ws;
  delete from public.segments where workspace_id = ws;
  delete from public.audit_log where workspace_id = ws;
  perform public.seed_workspace_defaults(ws);
end $$;

-- Restauration d'une sauvegarde JSON dans un espace vide (ou de démo).
create or replace function public.workspace_is_empty(ws uuid)
returns boolean language sql stable security invoker
set search_path = ''
as $$
  select not exists (select 1 from public.people where workspace_id = ws)
     and not exists (select 1 from public.organizations where workspace_id = ws)
$$;

revoke execute on function public.clear_demo_workspace(uuid) from anon;
revoke execute on function public.erase_person(uuid) from anon;
revoke execute on function public.record_opposition(uuid, text) from anon;
revoke execute on function public.bootstrap() from anon;
revoke execute on function public.archive_import_batch(uuid) from anon;
revoke execute on function public.seed_workspace_defaults(uuid) from anon;
