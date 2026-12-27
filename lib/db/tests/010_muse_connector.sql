begin;
insert into public.households(id) values ('11111111-1111-1111-1111-111111111111'),('11111111-1111-1111-1111-111111111112');
insert into public.users(id,email,household_id) values
('22222222-2222-2222-2222-222222222221','a@invalid.test','11111111-1111-1111-1111-111111111111'),
('22222222-2222-2222-2222-222222222222','b@invalid.test','11111111-1111-1111-1111-111111111111'),
('22222222-2222-2222-2222-222222222223','c@invalid.test','11111111-1111-1111-1111-111111111112');
insert into public.lists(id,household_id,name,type) values
('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111','סופר','supermarket'),
('33333333-3333-3333-3333-333333333332','11111111-1111-1111-1111-111111111111','פארם','pharmacy'),
('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111112','אחר','supermarket');
create temp table keys(owner text, key text);
grant all on keys to anon, authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222221',true);
insert into keys values ('a-old', public.create_muse_key());
insert into keys values ('a', public.create_muse_key());
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
insert into keys values ('b', public.create_muse_key());
do $$ begin
  assert (select count(user_id) from public.muse_connections) = 1, 'only own connection is visible';
  begin
    perform key_hash from public.muse_connections;
    raise exception 'hash readable';
  exception when insufficient_privilege then null; end;
  begin
    perform public.muse_authenticate('x');
    raise exception 'internal helper callable';
  exception when insufficient_privilege then null; end;
end $$;

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$
declare
  a text := (select key from keys where owner='a');
  b text := (select key from keys where owner='b');
  super uuid := '33333333-3333-3333-3333-333333333331';
  response jsonb;
  denied uuid;
begin
  begin
    perform public.create_muse_key();
    raise exception 'anonymous key creation allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.muse_authenticate(a);
    raise exception 'internal helper callable';
  exception when insufficient_privilege then null; end;
  foreach response in array array[to_jsonb('wrong'::text), to_jsonb((select key from keys where owner='a-old')), 'null'] loop
    begin
      perform public.muse_lists(response #>> '{}');
      raise exception 'invalid key accepted';
    exception when invalid_authorization_specification then null; end;
  end loop;

  assert public.muse_lists(a) = jsonb_build_array(jsonb_build_object('id',super,'name','סופר')), 'own supermarket lists only';
  response := public.muse_add_items(a,super,gen_random_uuid(),'[{"name":"חלב","qty":"2","mode":"auto","sectionId":"milk"}]');
  assert response->>'status'='saved' and response#>>'{items,0,created_by_user_id}'='22222222-2222-2222-2222-222222222221';
  response := public.muse_add_items(b,super,gen_random_uuid(),'[{"name":"חלב","mode":"auto","sectionId":"milk"}]');
  assert response->>'status'='conflict', 'partner sees the pending item as a duplicate';
  response := public.muse_add_items(b,super,gen_random_uuid(),'[{"name":"ביצים","mode":"auto","sectionId":"milk"}]');
  assert response#>>'{items,0,created_by_user_id}'='22222222-2222-2222-2222-222222222222';
  assert public.muse_categorization(a,super,' חלב ')->>'normalized_name'='חלב';

  foreach denied in array array['33333333-3333-3333-3333-333333333332','33333333-3333-3333-3333-333333333333']::uuid[] loop
    begin
      perform public.muse_add_items(a,denied,gen_random_uuid(),'[{"name":"לחם","mode":"auto","sectionId":"other"}]');
      raise exception 'pharmacy or foreign list allowed';
    exception when insufficient_privilege then null; end;
  end loop;
  begin
    perform public.muse_add_items(a,super,gen_random_uuid(),'[{"name":"לחם","mode":"manual","sectionId":"other"}]');
    raise exception 'manual category allowed';
  exception when invalid_parameter_value then null; end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222221',true);
do $$ begin
  assert (select last_used_at is not null from public.muse_connections), 'use is recorded';
end $$;
delete from public.muse_connections;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  begin
    perform public.muse_lists((select key from keys where owner='a'));
    raise exception 'revoked key accepted';
  exception when invalid_authorization_specification then null; end;
  perform public.muse_lists((select key from keys where owner='b'));
end $$;
rollback;
