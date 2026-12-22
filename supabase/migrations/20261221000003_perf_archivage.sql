-- Archivage d'un gros lot : ne recalcule l'organisation principale que des fiches encore actives.
create or replace function public.org_after_update()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if new.name is distinct from old.name or new.archived_at is distinct from old.archived_at then
    perform public.refresh_person_primary_org(l.person_id)
       from public.person_org_links l
       join public.people p on p.id = l.person_id and p.archived_at is null
      where l.org_id = new.id;
  end if;
  return null;
end $$;

-- Index sur les clés étrangères qui n'en avaient pas (suppressions en cascade et « set null » rapides).
create index if not exists people_introduced_by_idx on public.people (introduced_by) where introduced_by is not null;
create index if not exists person_org_links_ws_idx on public.person_org_links (workspace_id);
create index if not exists person_links_ws_idx on public.person_links (workspace_id);
create index if not exists interactions_ws_idx on public.interactions (workspace_id);
create index if not exists tasks_org_idx on public.tasks (org_id) where org_id is not null;
create index if not exists attachments_ws_idx on public.attachments (workspace_id);
create index if not exists commands_person_idx on public.commands (person_id) where person_id is not null;
create index if not exists commands_org_idx on public.commands (org_id) where org_id is not null;

-- Opérations de masse (vider la démo) : les champs calculés des fiches supprimées ne sont pas recalculés.
create or replace function public.links_after()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if current_setting('rete.bulk', true) = 'on' then return null; end if;
  if tg_op in ('UPDATE', 'DELETE') then perform public.refresh_person_primary_org(old.person_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.refresh_person_primary_org(new.person_id); end if;
  return null;
end $$;

create or replace function public.clear_demo_workspace(ws uuid)
returns void language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_owner(ws) or not (select is_demo from public.workspaces where id = ws) then
    raise exception 'réservé à un espace de démonstration';
  end if;
  perform set_config('rete.bulk', 'on', true);
  delete from public.commands where workspace_id = ws;
  delete from public.attachments where workspace_id = ws;
  delete from public.tasks where workspace_id = ws;
  delete from public.interactions where workspace_id = ws;
  delete from public.person_links where workspace_id = ws;
  delete from public.person_org_links where workspace_id = ws;
  update public.people set introduced_by = null where workspace_id = ws and introduced_by is not null;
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
  perform set_config('rete.bulk', 'off', true);
  perform public.seed_workspace_defaults(ws);
end $$;
revoke execute on function public.clear_demo_workspace(uuid) from anon;
