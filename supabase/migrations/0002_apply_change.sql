-- apply_change: the only client write path for synced tables (idempotent, versioned).
-- SECURITY DEFINER bypasses RLS, so ownership is enforced inline. All failures share one message.

create function apply_change(p_table text, p_row jsonb, p_base_version int, p_op_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  v_id uuid;
  cur record;
  cols text;
  sets text;
  out jsonb;
  n int;
  server_cols constant text[] := array['id','owner_id','version','created_at','updated_at','last_op_id'];
begin
  if uid is null then raise exception 'apply_change: not authorized'; end if;
  if p_table is null or p_table <> all (array[
    'vehicles','odometer_readings','service_rules','service_events','service_items',
    'shops','part_types','attachments','profiles'
  ]) then
    raise exception 'apply_change: table not allowed';
  end if;
  v_id := (p_row ->> 'id')::uuid;
  if v_id is null or p_op_id is null then raise exception 'apply_change: id and op_id required'; end if;

  -- client-settable columns present in p_row (absent keys keep defaults / current values)
  select string_agg(format('%I', attname), ', '),
         string_agg(format('%1$I = r.%1$I', attname), ', ')
    into cols, sets
    from pg_attribute
   where attrelid = format('public.%I', p_table)::regclass
     and attnum > 0 and not attisdropped
     and attname <> all (server_cols)
     and p_row ? attname::text;

  execute format('select owner_id, version, last_op_id from %I where id = $1 for update', p_table)
    into cur using v_id;
  get diagnostics n = row_count; -- EXECUTE does not set FOUND

  if n = 0 then
    execute format(
      'insert into %1$I (id, owner_id, version, last_op_id%2$s) '
      'select r.id, $2, 1, $3%3$s from jsonb_populate_record(null::%1$I, $1) r',
      p_table,
      coalesce(', ' || cols, ''),
      coalesce(', ' || (select string_agg('r.' || c, ', ') from unnest(string_to_array(cols, ', ')) c), ''))
      using p_row, uid, p_op_id;
  else
    if cur.owner_id <> uid then raise exception 'apply_change: not authorized'; end if;
    if cur.last_op_id is not distinct from p_op_id then
      null; -- retry of an applied op
    elsif cur.version = p_base_version then
      execute format(
        'update %1$I t set %2$sversion = t.version + 1, last_op_id = $2 '
        'from jsonb_populate_record(null::%1$I, $1) r where t.id = $3 and t.owner_id = $4',
        p_table, coalesce(sets || ', ', ''))
        using p_row, p_op_id, v_id, uid;
    else
      execute format('select to_jsonb(t) from %I t where id = $1', p_table) into out using v_id;
      return jsonb_build_object('status', 'conflict', 'server_row', out);
    end if;
  end if;

  execute format('select to_jsonb(t) from %I t where id = $1', p_table) into out using v_id;
  return jsonb_build_object('status', 'applied', 'row', out);
end $$;

revoke all on function apply_change(text, jsonb, int, uuid) from public, anon;
grant execute on function apply_change(text, jsonb, int, uuid) to authenticated;

-- Clients may only read synced tables; writes go through apply_change.
-- push_subscriptions stays client-writable. reminder_deliveries is written by the cron (service role).
revoke insert, update, delete on
  vehicles, odometer_readings, service_rules, service_events, service_items,
  shops, part_types, attachments, profiles, reminder_deliveries
from authenticated, anon;
