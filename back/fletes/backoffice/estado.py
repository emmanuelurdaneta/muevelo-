"""Todo lo que muestra cada pantalla, en una sola consulta: /api/estado."""
from ..choferes.documentos import CLASES, DOCS, habilitado, legajo
from ..cuentas.insignias import insignias
from ..cuentas.reputacion import foto, publico, rep, yo
from ..mapa.barrios import ZONAS
from ..mejoras.rutas import IDEAS, ideas_de
from ..nucleo.http import Cualquiera, S, como_json, modulo
from ..pedidos.consultas import EN_TURNO, FOTOS, SIN_BLOQUEO, SIN_RECHAZO, viajes
from ..pedidos.descuentos import ESTE_MES, incentivos
from ..pedidos.precio import tarifas
from ..pedidos.simular import simulando
from ..soporte.rutas import CHAT

rutas = modulo('Estado')


async def _ayuda(db, u: dict) -> dict:
    m = await db.uno(f'select {CHAT("u.id")} m from users u where id=$1', u['id'])
    return {'ideas': await ideas_de(db, u), 'support': {'messages': m['m']}}


async def _cliente(s, u: dict) -> dict:
    db = s.db
    return {
        'user': await yo(db, u), **await _ayuda(db, u),
        'lugares': await db.todos('select id,name,addr,unit from places where user_id=$1 order by name', u['id']),
        'favoritos': await db.todos(f"""select d.id,d.name,{foto('d.id')} photo,{rep('d.id')} rep from favorites f join users d on d.id=f.driver_id
            where f.client_id=$1 and d.active order by d.name""", u['id']),
        'trips': await viajes(db, 'where t.client_id=$1 order by t.id desc limit 30', u['id'],
                              codigo='t.share_key,case when t.status between 1 and 2 and t.cancelled_by is null then t.code end')}


async def _chofer(s, u: dict) -> dict:
    db = s.db
    ok, docs = await habilitado(db, u['id']), await db.todos('select kind,expires,status,note from documents where user_id=$1 order by id desc', u['id'])
    # Antes de aceptar se muestran los barrios, no las direcciones ni los datos del cliente.
    ofertas = await db.todos(
        f"""select id,from_zone,to_zone,items,vehicle,helper,floors,pay,day,slot,km,total,fee_pct,{rep('t.client_id')} client_rep,stops,
        exists(select 1 from favorites f where f.client_id=t.client_id and f.driver_id=$1) favorito,{FOTOS('t.id', "and p.stage='carga'")} photos
        from trips t where status=0 and cancelled_by is null and vehicle<=$2 and {SIN_RECHAZO('$1')} and {SIN_BLOQUEO('t.client_id', '$1')}
        and {EN_TURNO('$1')} order by day nulls first,id""", u['id'], u['vehicle']) if u['available'] and ok else []
    for o in ofertas:
        o['stops'] = [{'kind': x['kind'], 'zone': x['zone'], 'c': ZONAS.get(x['zone'])} for x in o['stops']]
        o['from_c'], o['to_c'] = ZONAS.get(o['from_zone']), ZONAS.get(o['to_zone'])
    return {
        'user': {**await yo(db, u), 'available': u['available'] and ok, 'enabled': ok}, 'documentos': legajo(docs), 'clases': CLASES[u['vehicle']],
        'reintegro': (await db.uno("""select coalesce(sum(discount),0) n from trips where driver_id=$1 and status=5 and cancelled_by is null
            and refunded_at is null""", u['id']))['n'],
        **await _ayuda(db, u), 'offers': ofertas, 'trips': await viajes(db, 'where t.driver_id=$1 order by t.id desc limit 50', u['id']),
        'totals': await db.uno("""select count(*) n,coalesce(sum(total*(1-fee_pct/100)),0) net from trips
            where driver_id=$1 and status=5 and cancelled_by is null""", u['id'])}


async def _choferes(db) -> list[dict]:
    docs: dict[int, list] = {}
    for d in await db.todos('select id,user_id,kind,expires,category,status,note,at from documents order by id desc'):
        docs.setdefault(d['user_id'], []).append(d | {'name': DOCS.get(d['kind'], d['kind'])})
    salida = []
    for d in await db.todos(f"""select id,name,phone,vehicle,plate,insured_until,active,available,suspended,
            exists(select 1 from enabled_drivers e where e.user_id=users.id) enabled,{rep('users.id')} rep,{foto('users.id')} photo
            from users where role='chofer' order by name"""):
        suyos = docs.get(d['id'], [])
        salida.append({**d, 'available': d['available'] and d['enabled'], **insignias('chofer', d['rep']), 'documentos': legajo(suyos),
                       'revisar': [x for x in reversed(suyos) if x['status'] == 'Pendiente'],
                       'aprobados': [x for x in reversed(suyos) if x['status'] == 'Aprobado' and x['kind'] != 'control']})
    return salida


async def _admin(s, u: dict) -> dict:
    db = s.db
    return {
        'user': publico(u), 'prueba': bool(await db.uno("select 1 from settings where key='prueba'")), 'simular': await simulando(db),
        'incentivos': {
            **await incentivos(db), 'mes': (await db.uno(f'select coalesce(sum(discount),0) n from trips where cancelled_by is null and {ESTE_MES}'))['n'],
            'deudas': await db.todos("""select d.id,d.name,d.phone,count(*)::int n,sum(t.discount)::int total from trips t join users d on d.id=t.driver_id
                where t.status=5 and t.cancelled_by is null and t.discount>0 and t.refunded_at is null group by d.id order by total desc""")},
        'trips': await viajes(db, """where (t.status<5 and t.cancelled_by is null) or t.id in(select id from trips order by id desc limit 200)
            order by t.id desc""", codigo='t.code'),
        'drivers': await _choferes(db), 'rates': await tarifas(db),
        'suspendidos': await db.todos("select id,name,phone,suspended from users where role='cliente' and suspended is not null order by name"),
        'ideas': await db.todos(IDEAS + " order by i.status='Pendiente' desc,i.id desc limit 400"),
        'support': await db.todos(f"""select u.id,u.name,u.phone,u.role,{CHAT('u.id')} messages,
            (select coalesce(json_agg(k order by k.id desc),'[]') from cases k where k.user_id=u.id) cases,
            (select count(*) from cases k where k.user_id=u.id and resolved_at is null) abiertos
            from users u join (select user_id,max(id) last from support_messages group by 1 order by 2 desc limit 200) l on l.user_id=u.id
            order by exists(select 1 from cases k where k.user_id=u.id and resolved_at is null) desc,l.last desc"""),
        'faqs': await db.todos('select * from faqs order by id'), 'analitica': await s.visitas.resumen(),
        'solicitudes': await db.todos('select * from requests order by resolved_at is null desc,id desc limit 200'),
        'tickets': await db.todos("""select k.*,u.name from_name,u.role from_role,i.body idea from tickets k left join ideas i on i.id=k.idea_id
            left join users u on u.id=i.user_id order by k.id desc limit 500"""),
        'totals': await db.uno('select count(*) n,coalesce(sum(total),0) billed from trips where status=5 and cancelled_by is null')}


@rutas.get('/estado')
async def estado(s: S, u: Cualquiera):
    return como_json(await {'cliente': _cliente, 'chofer': _chofer, 'admin': _admin}[u['role']](s, u))
