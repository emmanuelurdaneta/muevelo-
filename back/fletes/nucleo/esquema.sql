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
-- Sugerencias con decisión (reemplaza a la conversación de "suggestions", que queda solo como archivo).
create table if not exists ideas(
  id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade, body text not null,
  status text not null default 'Pendiente' check(status in('Pendiente','Aceptada','Descartada')), note text,
  created_at timestamptz not null default now(), decided_at timestamptz);
create index if not exists ideas_user on ideas(user_id);
alter table tickets add column if not exists idea_id bigint unique references ideas on delete set null;
-- Soporte: chat con el bot. support_step guarda qué problema está contando la persona, si el bot le pidió detalles.
alter table users add column if not exists support_step jsonb;
create table if not exists support_messages(
  id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade,
  author_id bigint references users, body text not null, options jsonb, at timestamptz not null default now()); -- author_id nulo = bot
-- Lo que el bot no puede resolver solo.
create table if not exists cases(
  id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade, trip_id bigint references trips on delete set null,
  kind text not null, detail text not null, resolution text, created_at timestamptz not null default now(), resolved_at timestamptz);
create index if not exists cases_user on cases(user_id);
create index if not exists support_user on support_messages(user_id,id);
create table if not exists faqs(
  id bigint generated always as identity primary key, audience text not null check(audience in('Todos','Cliente','Chofer')),
  question text not null, keywords text not null, answer text not null, active boolean not null default true);
-- Una sola vez: cada mensaje viejo pasa a ser una sugerencia, con la respuesta que haya tenido como nota.
do $$ begin
  if not exists(select 1 from settings where key='ideas_migradas') then
    insert into ideas(id,user_id,body,status,note,created_at) overriding system value
      select s.id,s.user_id,s.body,case when exists(select 1 from tickets t where t.suggestion_id=s.id) then 'Aceptada' else 'Pendiente' end,
        (select r.body from suggestions r where r.user_id=s.user_id and r.author_id<>s.user_id and r.id>s.id
          and not exists(select 1 from suggestions x where x.user_id=s.user_id and x.author_id=s.user_id and x.id>s.id and x.id<r.id) order by r.id limit 1),s.at
      from suggestions s where s.author_id=s.user_id;
    perform setval(pg_get_serial_sequence('ideas','id'),coalesce((select max(id) from ideas),0)+1,false);
    update tickets t set idea_id=suggestion_id where suggestion_id is not null and exists(select 1 from ideas i where i.id=t.suggestion_id)
      and not exists(select 1 from tickets o where o.suggestion_id=t.suggestion_id and o.id<t.id);
    insert into settings values('ideas_migradas','true');
  end if;
end $$;
-- Si el teléfono del chofer detecta que se está moviendo (nulo: no se sabe).
alter table users add column if not exists moving boolean;
-- Validación de choferes. Cada documento se revisa por separado; las imágenes solo se entregan al backoffice.
alter table users add column if not exists suspended text, add column if not exists reviewed_at timestamptz;
create table if not exists documents(
  id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade,
  kind text not null, data bytea, expires date, category text,
  status text not null default 'Pendiente' check(status in('Pendiente','Aprobado','Rechazado')), note text, at timestamptz not null default now());
create index if not exists documents_user on documents(user_id,kind);
-- Un chofer puede trabajar si tiene los 7 documentos aprobados y vigentes, y la licencia alcanza para su vehículo.
create or replace view enabled_drivers as select u.id user_id from users u where u.role='chofer' and u.active and u.suspended is null and (
  select count(distinct d.kind) from documents d where d.user_id=u.id and d.status='Aprobado'
    and d.kind in('dni','selfie','licencia_frente','licencia_dorso','cedula','vtv','seguro')
    and (d.expires is null or d.expires>=(now() at time zone 'America/Argentina/Buenos_Aires')::date)
    and (d.kind<>'licencia_frente' or u.vehicle=0 or d.category in('C1','C2','C3','E1')))=7;
-- Los antecedentes penales no se piden ni se guardan: la Ley 25.326 (art. 7) reserva su tratamiento a autoridades públicas.
delete from documents where kind='antecedentes';
-- Personas que no quieren volver a cruzarse, código de retiro y descuentos.
create table if not exists blocks(user_id bigint references users on delete cascade, blocked_id bigint references users on delete cascade, primary key(user_id,blocked_id));
alter table trips add column if not exists code text, add column if not exists discount integer not null default 0, add column if not exists refunded_at timestamptz;
-- Fotos de un flete: de la carga al pedir, al retirar y al entregar. "key" es una dirección imposible de adivinar, como en photos.
create table if not exists trip_photos(id bigint generated always as identity primary key, trip_id bigint not null references trips on delete cascade,
  stage text not null check(stage in('carga','retiro','entrega')), key text not null unique, data bytea not null, at timestamptz not null default now());
create index if not exists trip_photos_trip on trip_photos(trip_id);
-- Enlace para seguir un flete sin cuenta. Nulo: no se comparte.
alter table trips add column if not exists share_key text unique;
-- Direcciones guardadas por cada cliente.
create table if not exists places(id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade,
  name text not null, addr text not null, unit text not null default '', unique(user_id,name));
-- Paradas entre el retiro y la entrega, en orden: [{kind,zone,addr,lat,lon,done_at}].
alter table trips add column if not exists stops jsonb not null default '[]';
-- Choferes favoritos de cada cliente. Hasta "first_until" el pedido lo ven solo ellos.
create table if not exists favorites(client_id bigint not null references users on delete cascade, driver_id bigint not null references users on delete cascade, primary key(client_id,driver_id));
alter table trips add column if not exists first_until timestamptz;
-- Cuándo aceptó los términos y la privacidad cada persona.
alter table users add column if not exists terms_at timestamptz;
-- Pedidos de arrepentimiento y de baja hechos desde la web, sin ingresar.
create table if not exists requests(id bigint generated always as identity primary key, code text not null unique, kind text not null check(kind in('Arrepentimiento','Baja')),
  phone text not null, trip text, detail text not null default '', created_at timestamptz not null default now(), resolved_at timestamptz);
-- Analítica propia: solo cantidades por día, página y tipo de origen. Nada que identifique a una persona.
create table if not exists visits(day date not null, page text not null, source text not null, n integer not null default 0, primary key(day,page,source));
