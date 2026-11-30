-- Garage redesign: vehicle body type (motorcycles), pre-trip (BLOWBAGETS) checks.
-- Vehicle photos need no schema change: attachments already allow parent_type 'vehicle'.

create type body_type as enum ('car', 'suv', 'pickup', 'motorcycle');
alter table vehicles add column body_type body_type; -- null = car

create table pre_trip_checks (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  vehicle_id uuid not null,
  checked_on date not null,
  items jsonb not null default '{}'::jsonb check (jsonb_typeof(items) = 'object'),
  notes text not null default ''
);
create trigger pre_trip_checks_updated_at before update on pre_trip_checks for each row execute function set_updated_at();
create index pre_trip_checks_owner_updated_idx on pre_trip_checks (owner_id, updated_at);
alter table pre_trip_checks enable row level security;
create policy pre_trip_checks_select on pre_trip_checks for select to authenticated using (owner_id = auth.uid());
create policy pre_trip_checks_insert on pre_trip_checks for insert to authenticated with check (owner_id = auth.uid());
create policy pre_trip_checks_update on pre_trip_checks for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy pre_trip_checks_delete on pre_trip_checks for delete to authenticated using (owner_id = auth.uid());
-- Clients only read; writes go through apply_change (as for the other synced tables).
revoke insert, update, delete on pre_trip_checks from authenticated, anon;

create or replace function apply_change(p_table text, p_row jsonb, p_base_version int, p_op_id uuid)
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
  server_cols text[] := array['id','owner_id','version','created_at','updated_at','last_op_id'];
  prior record;
begin
  if uid is null then raise exception 'apply_change: not authorized'; end if;
  if p_table is null or p_table <> all (array[
    'vehicles','odometer_readings','service_rules','service_events','service_items',
    'shops','part_types','attachments','profiles','pre_trip_checks'
  ]) then
    raise exception 'apply_change: table not allowed';
  end if;
  if p_table = 'profiles' then server_cols := server_cols || 'email'::text; end if;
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
    -- profiles are created only by the auth trigger
    if p_table = 'profiles' then raise exception 'apply_change: not authorized'; end if;
    execute format(
      'insert into %1$I (id, owner_id, version, last_op_id%2$s) '
      'select r.id, $2, 1, $3%3$s from jsonb_populate_record(null::%1$I, $1) r',
      p_table,
      coalesce(', ' || cols, ''),
      coalesce(', ' || (select string_agg('r.' || c, ', ') from unnest(string_to_array(cols, ', ')) c), ''))
      using p_row, uid, p_op_id;
    insert into applied_ops (op_id, owner_id, table_name, row_id) values (p_op_id, uid, p_table, v_id);
  else
    if cur.owner_id <> uid then raise exception 'apply_change: not authorized'; end if;
    select * into prior from applied_ops where op_id = p_op_id and owner_id = uid;
    if found then
      if prior.table_name <> p_table or prior.row_id <> v_id then raise exception 'apply_change: op_id reused'; end if;
      null; -- retry of an applied op (any age)
    elsif cur.last_op_id is not distinct from p_op_id then
      null;
    elsif cur.version = p_base_version then
      execute format(
        'update %1$I t set %2$sversion = t.version + 1, last_op_id = $2 '
        'from jsonb_populate_record(null::%1$I, $1) r where t.id = $3 and t.owner_id = $4',
        p_table, coalesce(sets || ', ', ''))
        using p_row, p_op_id, v_id, uid;
      insert into applied_ops (op_id, owner_id, table_name, row_id) values (p_op_id, uid, p_table, v_id);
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
