-- Extends the Muse key from "list names and add" to managing the household's
-- supermarket items. Existing keys gain these abilities.
create or replace function public.muse_items(p_key text, p_list_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.muse_authenticate(p_key);
  if not exists (select from public.lists l join public.users u on u.household_id = l.household_id
    where l.id = p_list_id and l.type = 'supermarket' and u.id = auth.uid()) then
    raise exception 'List unavailable' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'qty', qty, 'bought', ticked,
    'section_id', section_id, 'version', updated_at) order by order_index, created_at, id), '[]')
    from public.items where list_id = p_list_id);
end;
$$;

-- Internal. Locks an item the caller may manage. Raises P0002 when there is none
-- and 40001 when it changed since the caller read it.
create or replace function public.muse_lock_item(p_ref jsonb) returns public.items
language plpgsql security definer set search_path = '' as $$
declare
  v_item public.items%rowtype;
begin
  select i.* into v_item from public.items i
    join public.lists l on l.id = i.list_id
    join public.users u on u.household_id = l.household_id
    where i.id = (p_ref->>'id')::uuid and l.type = 'supermarket' and u.id = auth.uid()
    for update of i;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if (p_ref->>'version')::timestamptz is distinct from v_item.updated_at then
    raise exception 'CHANGED' using errcode = '40001';
  end if;
  return v_item;
end;
$$;

create or replace function public.muse_update_items(p_key text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  old public.items%rowtype;
  saved public.items%rowtype;
  updated jsonb := '[]';
  skipped jsonb := '[]';
begin
  perform public.muse_authenticate(p_key);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Invalid batch' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p_items) loop
    if (r ? 'name' and (coalesce(public.normalize_grocery_name(r->>'name'), '') = '' or length(r->>'name') > 500))
      or length(r->>'qty') > 200 or (r ? 'bought' and jsonb_typeof(r->'bought') <> 'boolean') then
      raise exception 'Invalid item' using errcode = '22023';
    end if;
    begin
      old := public.muse_lock_item(r);
    exception when no_data_found or serialization_failure then
      skipped := skipped || jsonb_build_array(jsonb_build_object('id', r->>'id', 'reason', sqlerrm));
      continue;
    end;
    update public.items set
      name = case when r ? 'name' then r->>'name' else name end,
      qty = case when r ? 'qty' then nullif(r->>'qty', '') else qty end,
      ticked = case when r ? 'bought' then (r->>'bought')::boolean else ticked end,
      updated_at = clock_timestamp()
      where id = old.id returning * into saved;
    updated := updated || jsonb_build_array(jsonb_build_object('id', saved.id, 'version', saved.updated_at,
      'before', jsonb_build_object('name', old.name, 'qty', old.qty, 'bought', old.ticked),
      'after', jsonb_build_object('name', saved.name, 'qty', saved.qty, 'bought', saved.ticked)));
  end loop;
  return jsonb_build_object('updated', updated, 'skipped', skipped);
end;
$$;

create or replace function public.muse_remove_items(p_key text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  old public.items%rowtype;
  removed jsonb := '[]';
  skipped jsonb := '[]';
begin
  perform public.muse_authenticate(p_key);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Invalid batch' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p_items) loop
    begin
      old := public.muse_lock_item(r);
    exception when no_data_found or serialization_failure then
      skipped := skipped || jsonb_build_array(jsonb_build_object('id', r->>'id', 'reason', sqlerrm));
      continue;
    end;
    delete from public.items where id = old.id;
    removed := removed || jsonb_build_array(jsonb_build_object('name', old.name, 'qty', old.qty, 'bought', old.ticked));
  end loop;
  return jsonb_build_object('removed', removed, 'skipped', skipped);
end;
$$;

-- Same result as the app's "finished shopping": archive the bought items, then clear them.
create or replace function public.muse_finish_shopping(p_key text, p_list_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  bought jsonb;
begin
  perform public.muse_authenticate(p_key);
  perform 1 from public.lists l join public.users u on u.household_id = l.household_id
    where l.id = p_list_id and l.type = 'supermarket' and u.id = auth.uid() for update of l;
  if not found then raise exception 'List unavailable' using errcode = '42501'; end if;
  with gone as (delete from public.items where list_id = p_list_id and ticked returning *)
    select coalesce(jsonb_agg(to_jsonb(gone) order by order_index, id), '[]') into bought from gone;
  if jsonb_array_length(bought) > 0 then
    insert into public.list_snapshots(list_id, items_snapshot) values (p_list_id, bought);
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('name', value->'name', 'qty', value->'qty', 'bought', true)), '[]')
    from jsonb_array_elements(bought));
end;
$$;

revoke all on function public.muse_lock_item(jsonb) from public, anon, authenticated;
revoke all on function public.muse_items(text,uuid) from public, authenticated;
revoke all on function public.muse_update_items(text,jsonb) from public, authenticated;
revoke all on function public.muse_remove_items(text,jsonb) from public, authenticated;
revoke all on function public.muse_finish_shopping(text,uuid) from public, authenticated;
grant execute on function public.muse_items(text,uuid) to anon;
grant execute on function public.muse_update_items(text,jsonb) to anon;
grant execute on function public.muse_remove_items(text,jsonb) to anon;
grant execute on function public.muse_finish_shopping(text,uuid) to anon;
