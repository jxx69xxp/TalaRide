-- TalaRide schema. Synced tables carry the sync columns; RLS is owner_id = auth.uid().
-- FK choice: NO foreign keys between synced tables (vehicle_id, event_id, part_type_id, ...),
-- so out-of-order outbox applies (one RPC call each) never fail on a missing parent.
-- FKs to auth.users are kept. Orphans are handled by the client/read side.

create type powertrain as enum ('gas', 'diesel', 'hybrid', 'phev', 'ev');
create type distance_unit as enum ('km', 'mi');
create type rule_kind as enum ('replace', 'inspect');
create type service_category as enum ('maintenance', 'repair');
create type part_condition as enum ('oem', 'aftermarket', 'used', 'refurbished');
create type delivery_channel as enum ('push', 'email');

-- Synced tables share: id, owner_id, created_at, updated_at, version, deleted_at, last_op_id.
create table profiles (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  email text not null default '',
  timezone text not null default 'Asia/Manila',
  currency text not null default 'PHP',
  default_unit distance_unit not null default 'km',
  notify_email boolean not null default true,
  lead_days int not null default 7,
  lead_distance_km int not null default 500
);

create table vehicles (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  nickname text not null default '',
  brand text not null default '',
  model text not null default '',
  year int,
  variant text not null default '',
  powertrain powertrain not null,
  plate text not null default '',
  vin text not null default '',
  unit distance_unit not null default 'km'
);

create table odometer_readings (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  vehicle_id uuid not null,
  read_on date not null,
  value_km int not null,
  source text not null default 'manual' check (source in ('manual', 'service')),
  flagged_lower boolean not null default false
);

create table part_types (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  name text not null
);
-- Partial: soft-deleted tombstones must not block recreating a name.
create unique index part_types_owner_name_key on part_types (owner_id, lower(name)) where deleted_at is null;

create table service_rules (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  vehicle_id uuid not null,
  part_type_id uuid not null,
  name text not null default '',
  kind rule_kind not null default 'replace',
  interval_months int,
  interval_distance_km int,
  baseline_on date,
  baseline_odometer_km int,
  snoozed_until date,
  active boolean not null default true
);

create table shops (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  name text not null default '',
  phone text not null default '',
  messenger_url text not null default '',
  address text not null default '',
  lat double precision,
  lng double precision,
  google_place_id text,
  notes text not null default ''
);

create table service_events (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  vehicle_id uuid not null,
  date date not null,
  odometer_km int not null,
  category service_category not null default 'maintenance',
  shop_id uuid,
  labor_cost numeric(12,2) not null default 0,
  parts_cost numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  notes text not null default ''
);

create table service_items (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  event_id uuid not null,
  part_type_id uuid not null,
  rule_id uuid,
  description text not null default '',
  part_replaced boolean not null default false,
  part_brand text not null default '',
  part_number text not null default '',
  part_condition part_condition, -- null = unspecified (client '' maps to null)
  cost numeric(12,2) not null default 0,
  warranty_months int,
  warranty_distance_km int
);

create table attachments (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 0,
  deleted_at timestamptz,
  last_op_id uuid,
  parent_type text not null check (parent_type in ('vehicle', 'service_event', 'service_item')),
  parent_id uuid not null,
  storage_path text not null,
  mime text not null default '',
  size_bytes int not null default 0
);

-- Not synced.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text not null default '',
  last_success_at timestamptz
);

create table reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  rule_id uuid not null,
  due_key text not null,
  channel delivery_channel not null,
  sent_at timestamptz not null default now()
);
create unique index reminder_deliveries_key on reminder_deliveries (rule_id, due_key, channel);

create function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Per-table: updated_at trigger, pull index, RLS + owner policies, grants.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','vehicles','odometer_readings','part_types','service_rules',
    'service_events','service_items','shops','attachments','push_subscriptions','reminder_deliveries'
  ] loop
    if t not in ('push_subscriptions', 'reminder_deliveries') then
      execute format('create trigger %I before update on %I for each row execute function set_updated_at()', t || '_updated_at', t);
      execute format('create index %I on %I (owner_id, updated_at)', t || '_owner_updated_idx', t);
    end if;
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select to authenticated using (owner_id = auth.uid())', t || '_select', t);
    execute format('create policy %I on %I for insert to authenticated with check (owner_id = auth.uid())', t || '_insert', t);
    execute format('create policy %I on %I for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t || '_update', t);
    execute format('create policy %I on %I for delete to authenticated using (owner_id = auth.uid())', t || '_delete', t);
  end loop;
end $$;

-- Profile row on signup: id = owner_id = auth user id.
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, owner_id, email) values (new.id, new.id, coalesce(new.email, ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Private storage bucket; objects live at {owner_id}/{attachment_id}.
insert into storage.buckets (id, name, public) values ('attachments', 'attachments', false)
on conflict (id) do nothing;

create policy attachments_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy attachments_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy attachments_obj_update on storage.objects for update to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy attachments_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
