create table if not exists public.muse_connections (
  user_id uuid primary key references public.users(id) on delete cascade,
  key_hash bytea not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.muse_connections enable row level security;
revoke all on public.muse_connections from public, anon, authenticated;
grant select (user_id, created_at, last_used_at), delete on public.muse_connections to authenticated;
drop policy if exists "users see their own muse connection" on public.muse_connections;
create policy "users see their own muse connection" on public.muse_connections
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "users disconnect their own muse" on public.muse_connections;
create policy "users disconnect their own muse" on public.muse_connections
  for delete to authenticated using (user_id = auth.uid());

-- Returns the raw key once. Only its hash is stored. A new key replaces the old one.
create or replace function public.create_muse_key() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'muse_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not exists (select from public.users where id = auth.uid()) then
    raise exception 'User unavailable' using errcode = '42501';
  end if;
  insert into public.muse_connections(user_id, key_hash) values (auth.uid(), sha256(convert_to(v_key, 'UTF8')))
    on conflict (user_id) do update
      set key_hash = excluded.key_hash, created_at = now(), last_used_at = null;
  return v_key;
end;
$$;

-- Internal. Resolves a key to its owner and acts as that user for the rest of the
-- transaction, so the existing household checks and item attribution keep applying.
create or replace function public.muse_authenticate(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  update public.muse_connections set last_used_at = now()
    where key_hash = sha256(convert_to(p_key, 'UTF8')) returning user_id into v_user;
  if v_user is null then raise exception 'Invalid key' using errcode = '28000'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
end;
$$;

create or replace function public.muse_lists(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.muse_authenticate(p_key);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.created_at, l.id), '[]')
    from public.lists l join public.users u on u.household_id = l.household_id
    where u.id = auth.uid() and l.type = 'supermarket');
end;
$$;

create or replace function public.muse_categorization(p_key text, p_list_id uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.muse_authenticate(p_key);
  return public.get_supermarket_categorization(p_list_id, p_name);
end;
$$;

create or replace function public.muse_add_items(p_key text, p_list_id uuid, p_operation_id uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.muse_authenticate(p_key);
  -- Manual mode would overwrite the household's remembered categories.
  if jsonb_path_exists(p_rows, '$[*] ? (@.mode != "auto")') then
    raise exception 'Invalid item' using errcode = '22023';
  end if;
  return public.import_grocery_items(p_list_id, p_operation_id, p_rows);
end;
$$;

revoke all on function public.create_muse_key() from public, anon;
grant execute on function public.create_muse_key() to authenticated;
revoke all on function public.muse_authenticate(text) from public, anon, authenticated;
revoke all on function public.muse_lists(text) from public, authenticated;
revoke all on function public.muse_categorization(text,uuid,text) from public, authenticated;
revoke all on function public.muse_add_items(text,uuid,uuid,jsonb) from public, authenticated;
grant execute on function public.muse_lists(text) to anon;
grant execute on function public.muse_categorization(text,uuid,text) to anon;
grant execute on function public.muse_add_items(text,uuid,uuid,jsonb) to anon;
