begin;
insert into public.households(id) values ('11111111-1111-1111-1111-111111111111'),('11111111-1111-1111-1111-111111111112');
insert into public.users(id,email,household_id) values
('22222222-2222-2222-2222-222222222221','a@invalid.test','11111111-1111-1111-1111-111111111111'),
('22222222-2222-2222-2222-222222222223','c@invalid.test','11111111-1111-1111-1111-111111111112');
insert into public.lists(id,household_id,name,type) values
('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111','סופר','supermarket'),
('33333333-3333-3333-3333-333333333332','11111111-1111-1111-1111-111111111111','פארם','pharmacy'),
('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111112','אחר','supermarket');
insert into public.items(id,list_id,name,qty,section_id,ticked,order_index,created_by_user_id) values
('44444444-4444-4444-4444-444444444441','33333333-3333-3333-3333-333333333331','חלב',null,'milk',false,0,'22222222-2222-2222-2222-222222222221'),
('44444444-4444-4444-4444-444444444442','33333333-3333-3333-3333-333333333331','ביצים','6','milk',false,1,'22222222-2222-2222-2222-222222222221'),
('44444444-4444-4444-4444-444444444443','33333333-3333-3333-3333-333333333332','אקמול',null,'other',false,0,'22222222-2222-2222-2222-222222222221'),
('44444444-4444-4444-4444-444444444444','33333333-3333-3333-3333-333333333333','לחם',null,'baking',true,0,'22222222-2222-2222-2222-222222222223');
create temp table keys(key text);
grant all on keys to anon, authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222221',true);
insert into keys values (public.create_muse_key());

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$
declare
  k text := (select key from keys);
  super uuid := '33333333-3333-3333-3333-333333333331';
  current jsonb;
  response jsonb;
  denied uuid;
  outside jsonb;
begin
  current := public.muse_items(k, super);
  assert jsonb_array_length(current)=2 and current#>>'{0,name}'='חלב' and current#>>'{1,qty}'='6';
  foreach denied in array array['33333333-3333-3333-3333-333333333332','33333333-3333-3333-3333-333333333333']::uuid[] loop
    begin
      perform public.muse_items(k, denied);
      raise exception 'read outside scope';
    exception when insufficient_privilege then null; end;
    begin
      perform public.muse_finish_shopping(k, denied);
      raise exception 'finish outside scope';
    exception when insufficient_privilege then null; end;
  end loop;
  begin
    perform public.muse_items('wrong', super);
    raise exception 'invalid key accepted';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.muse_lock_item(current->0);
    raise exception 'internal helper callable';
  exception when insufficient_privilege then null; end;

  -- Only the fields that were sent change.
  response := public.muse_update_items(k, jsonb_build_array((current->1) - 'name' - 'bought' || '{"qty":"12"}'));
  assert response#>>'{updated,0,before,qty}'='6' and response#>>'{updated,0,after,qty}'='12'
    and response#>>'{updated,0,after,name}'='ביצים' and response#>'{updated,0,after,bought}'='false';
  response := public.muse_update_items(k, jsonb_build_array(jsonb_build_object('id',response#>>'{updated,0,id}','version',response#>>'{updated,0,version}','bought',true,'qty',null)));
  assert response#>'{updated,0,after,bought}'='true' and response#>'{updated,0,after,qty}'='null', 'the returned version allows a follow-up edit';

  -- A stale version changes nothing, while the rest of the batch applies.
  response := public.muse_remove_items(k, current);
  assert response#>>'{removed,0,name}'='חלב' and jsonb_array_length(response->'removed')=1;
  assert response#>>'{skipped,0,reason}'='CHANGED';

  outside := (select jsonb_agg(jsonb_build_object('id',id,'version','2026-01-01T00:00:00Z','bought',true))
    from unnest(array['44444444-4444-4444-4444-444444444443','44444444-4444-4444-4444-444444444444','44444444-4444-4444-4444-444444444449']) id);
  response := public.muse_remove_items(k, outside);
  assert jsonb_array_length(response->'removed')=0 and response#>>'{skipped,0,reason}'='NOT_FOUND' and response#>>'{skipped,1,reason}'='NOT_FOUND';
  response := public.muse_update_items(k, outside);
  assert jsonb_array_length(response->'updated')=0 and jsonb_array_length(response->'skipped')=3;
  begin
    perform public.muse_update_items(k, '[{"id":"44444444-4444-4444-4444-444444444442","name":" "}]');
    raise exception 'blank name accepted';
  exception when invalid_parameter_value then null; end;

  response := public.muse_finish_shopping(k, super);
  assert jsonb_array_length(response)=1 and response#>>'{0,name}'='ביצים';
  assert public.muse_items(k, super)='[]' and public.muse_finish_shopping(k, super)='[]';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.items)=2, 'other lists are untouched';
  assert (select count(*) from public.list_snapshots)=1, 'one archived trip';
end $$;
rollback;
