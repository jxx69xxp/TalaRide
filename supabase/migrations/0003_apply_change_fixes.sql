-- Fixes: applied_ops for idempotent retries after later ops; profiles hardening.
-- ponytail: applied_ops grows unbounded; prune rows older than 90 days if it matters
create table applied_ops (
  op_id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  table_name text not null,
  row_id uuid not null,
  applied_at timestamptz not null default now()
);
alter table applied_ops enable row level security;
revoke all on applied_ops from public, anon, authenticated;

alter table profiles add constraint profiles_id_is_owner check (id = owner_id);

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
    'shops','part_types','attachments','profiles'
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
