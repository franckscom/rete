-- Rete · bloc 1 · actions en lot et restauration

-- Actions en lot sur des personnes ou des organisations.
create or replace function public.bulk_update(tbl text, ids uuid[], action text, val text default null)
returns int language plpgsql security invoker
set search_path = ''
as $$
declare n int;
begin
  if tbl not in ('people', 'organizations') then raise exception 'table inconnue'; end if;
  if action = 'add_segment' then
    execute format('update public.%I set segment_ids = array_append(segment_ids, $2::uuid)
                     where id = any($1) and not ($2::uuid = any(segment_ids))', tbl) using ids, val;
  elsif action = 'remove_segment' then
    execute format('update public.%I set segment_ids = array_remove(segment_ids, $2::uuid) where id = any($1)', tbl)
      using ids, val;
  elsif action = 'add_tag' then
    execute format('update public.%I set tags = array_append(tags, $2) where id = any($1) and not ($2 = any(tags))', tbl)
      using ids, val;
  elsif action = 'remove_tag' then
    execute format('update public.%I set tags = array_remove(tags, $2) where id = any($1)', tbl) using ids, val;
  elsif action = 'set_lifecycle' and tbl = 'people' then
    update public.people set lifecycle = val where id = any(ids) and erased_at is null;
  elsif action = 'archive' then
    execute format('update public.%I set archived_at = now() where id = any($1) and archived_at is null', tbl) using ids;
  elsif action = 'unarchive' then
    execute format('update public.%I set archived_at = null where id = any($1)', tbl) using ids;
  else
    raise exception 'action inconnue : %', action;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.bulk_update(text, uuid[], text, text) from anon;

-- Restauration : vide la configuration par défaut d'un espace sans aucune fiche.
create or replace function public.prepare_restore(ws uuid)
returns void language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_owner(ws) then raise exception 'accès refusé'; end if;
  if exists (select 1 from public.people where workspace_id = ws)
     or exists (select 1 from public.organizations where workspace_id = ws) then
    raise exception 'La restauration se fait dans un espace vide (ou dans la démo réinitialisée).';
  end if;
  delete from public.saved_views where workspace_id = ws;
  delete from public.custom_field_defs where workspace_id = ws;
  delete from public.country_rules where workspace_id = ws;
  delete from public.segments where workspace_id = ws;
  delete from public.import_mappings where workspace_id = ws;
  delete from public.import_batches where workspace_id = ws;
end $$;
revoke execute on function public.prepare_restore(uuid) from anon;

-- Valeurs distinctes d'un champ (colonnes du kanban, listes de filtres).
create or replace function public.distinct_values(ws uuid, field text)
returns table (value text, n bigint) language plpgsql stable security invoker
set search_path = ''
as $$
begin
  if field not in ('country', 'contact_language', 'city', 'register') then raise exception 'champ non autorisé'; end if;
  return query execute format(
    'select %1$I::text, count(*) from public.people where workspace_id = $1 and archived_at is null
      group by 1 order by 2 desc limit 40', field) using ws;
end $$;

create or replace function public.distinct_tags(ws uuid)
returns table (value text, n bigint) language sql stable security invoker
set search_path = ''
as $$
  select t, count(*) from public.people p, unnest(p.tags) t
   where p.workspace_id = ws and p.archived_at is null group by 1 order by 2 desc limit 200
$$;

-- Alerte de conservation : prospects sans interaction depuis 3 ans.
create or replace function public.retention_alerts(ws uuid)
returns bigint language sql stable security invoker
set search_path = ''
as $$
  select count(*) from public.people p
   where p.workspace_id = ws and p.archived_at is null and p.erased_at is null
     and 'prospect' = any(p.roles)
     and coalesce(p.last_interaction_at, p.created_at) < now() - interval '3 years'
$$;
