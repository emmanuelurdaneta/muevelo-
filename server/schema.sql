create table if not exists users(
  id bigint generated always as identity primary key,
  role text not null check(role in('cliente','chofer','admin')),
  name text not null, phone text not null, pass text not null,
  active boolean not null default true, available boolean not null default false,
  vehicle smallint check(vehicle in(0,1)), plate text, insured_until date,
  created_at timestamptz not null default now(),
  unique(role,phone));
create table if not exists sessions(
  token_hash text primary key, user_id bigint not null references users on delete cascade,
  expires_at timestamptz not null);
create table if not exists settings(key text primary key, value jsonb not null);
create table if not exists trips(
  id bigint generated always as identity (start with 1001) primary key,
  client_id bigint not null references users, driver_id bigint references users,
  status smallint not null default 0 check(status between 0 and 5),
  cancelled_by text, cancel_reason text,
  from_zone text not null, from_addr text not null, to_zone text not null, to_addr text not null,
  items text not null, vehicle smallint not null, helper boolean not null, floors smallint not null,
  pay text not null, day date, slot text,
  km integer not null, lines jsonb not null, total integer not null, fee_pct numeric not null,
  stars smallint check(stars between 1 and 5), created_at timestamptz not null default now(),
  check(status=0 or driver_id is not null or cancelled_by is not null));
create index if not exists trips_client on trips(client_id);
create index if not exists trips_driver on trips(driver_id);
-- Un chofer puede tener varios fletes agendados, pero uno solo en marcha.
create unique index if not exists one_running on trips(driver_id) where status in(2,3,4) and cancelled_by is null;
create table if not exists events(
  id bigint generated always as identity primary key, trip_id bigint not null references trips on delete cascade,
  status smallint, note text, user_id bigint references users, at timestamptz not null default now());
create index if not exists events_trip on events(trip_id);
create table if not exists messages(
  id bigint generated always as identity primary key, trip_id bigint not null references trips on delete cascade,
  user_id bigint not null references users, body text not null, at timestamptz not null default now());
create index if not exists messages_trip on messages(trip_id);
create table if not exists rejections(
  trip_id bigint references trips on delete cascade, driver_id bigint references users on delete cascade,
  primary key(trip_id,driver_id));
-- Sugerencias: una conversación con soporte por persona (user_id), escriba quien escriba (author_id).
create table if not exists suggestions(
  id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade,
  author_id bigint not null references users, body text not null, at timestamptz not null default now());
create index if not exists suggestions_user on suggestions(user_id,id);
-- Tickets: tablero interno de mejoras. suggestion_id es el mensaje que lo originó, si hubo uno.
create table if not exists tickets(
  id bigint generated always as identity primary key, title text not null, detail text not null default '',
  kind text not null, area text not null, priority text not null, status text not null default 'Nuevo',
  suggestion_id bigint references suggestions on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
-- Foto del chofer. "key" es una dirección imposible de adivinar, para poder mostrarla en un <img>.
create table if not exists photos(user_id bigint primary key references users on delete cascade, key text not null unique, data bytea not null);
-- Mapa: puntos y recorrido del flete, y última ubicación del chofer (solo mientras tiene un flete en curso).
alter table trips add column if not exists from_lat float8, add column if not exists from_lon float8, add column if not exists to_lat float8, add column if not exists to_lon float8,
  add column if not exists route jsonb, add column if not exists approach jsonb, add column if not exists client_stars smallint check(client_stars between 1 and 5);
alter table users add column if not exists lat float8, add column if not exists lon float8, add column if not exists loc_at timestamptz;
create or replace view reputation as select u.id user_id,count(t.id) trips,
  avg(case u.role when 'chofer' then t.stars else t.client_stars end)::float8 stars,count(case u.role when 'chofer' then t.stars else t.client_stars end) votes
  from users u left join trips t on t.status=5 and t.cancelled_by is null and((u.role='chofer' and t.driver_id=u.id)or(u.role='cliente' and t.client_id=u.id)) group by u.id;
