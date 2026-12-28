"""Consultas de fletes que usan varios módulos. Las funciones en mayúsculas devuelven un pedazo de SQL."""
from ..cuentas.insignias import insignias
from ..cuentas.reputacion import foto, rep
from ..nucleo.claves import llave
from ..nucleo.errores import no
from ..nucleo.validar import identificador
from .simular import simulando, simular


def SIN_BLOQUEO(a: str, b: str) -> str:
    return f'not exists(select 1 from blocks b where (b.user_id={a} and b.blocked_id={b}) or (b.user_id={b} and b.blocked_id={a}))'


def SIN_RECHAZO(chofer: str) -> str:
    return f'not exists(select 1 from rejections r where r.trip_id=t.id and r.driver_id={chofer})'


def EN_TURNO(chofer: str) -> str:
    """Durante los primeros minutos un pedido lo ven solo los choferes favoritos del cliente."""
    return f'(t.first_until is null or t.first_until<now() or exists(select 1 from favorites f where f.client_id=t.client_id and f.driver_id={chofer}))'


def FAVORITOS(cliente: str, vehiculo: str) -> str:
    """Favoritos de un cliente que hoy pueden tomar un pedido suyo."""
    return f"""select f.driver_id from favorites f join users d on d.id=f.driver_id join enabled_drivers e on e.user_id=d.id
        where f.client_id={cliente} and d.active and d.available and d.vehicle>={vehiculo} and {SIN_BLOQUEO('f.client_id', 'd.id')}"""


def FOTOS(flete: str, extra: str = '') -> str:
    return f"(select coalesce(json_agg(json_build_object('stage',p.stage,'key',p.key,'at',p.at) order by p.id),'[]') from trip_photos p where p.trip_id={flete} {extra})"


_DETALLE = f"""{FOTOS('t.id')} photos,t.id,t.client_id,t.driver_id,t.status,t.cancelled_by,t.cancel_reason,t.from_zone,t.from_addr,t.to_zone,t.to_addr,
    t.items,t.vehicle,t.helper,t.floors,t.pay,t.day,t.slot,t.km,t.lines,t.total,t.discount,t.refunded_at,t.fee_pct,t.stars,t.client_stars,t.created_at,t.stops,
    case when t.status=0 and t.cancelled_by is null and t.first_until>now() then t.first_until end first_until,
    t.from_lat,t.from_lon,t.to_lat,t.to_lon,case when t.status<5 and t.cancelled_by is null then t.route end route,
    case when t.status in(1,2) and t.cancelled_by is null then t.approach end approach,
    case when t.status between 2 and 4 and t.cancelled_by is null and d.lat is not null
        then json_build_object('lat',d.lat,'lon',d.lon,'at',d.loc_at,'moving',d.moving) end driver_loc,
    {rep('t.client_id')} client_rep,{rep('t.driver_id')} driver_rep,{foto('t.driver_id')} driver_photo,
    c.name client_name,c.phone client_phone,d.name driver_name,d.phone driver_phone,d.plate driver_plate,d.vehicle driver_vehicle,
    (select coalesce(json_agg(json_build_object('status',e.status,'note',e.note,'at',e.at) order by e.id),'[]') from events e where e.trip_id=t.id) events,
    (select coalesce(json_agg(json_build_object('id',m.id,'name',u.name,'role',u.role,'body',m.body,'at',m.at) order by m.id),'[]')
        from messages m join users u on u.id=m.user_id where m.trip_id=t.id) messages
    from trips t join users c on c.id=t.client_id left join users d on d.id=t.driver_id"""


async def viajes(db, filtro: str, *datos, codigo: str = 'null') -> list[dict]:
    """Fletes con todo su detalle. "codigo" es la expresión que dice quién ve el código de retiro; al chofer nunca se le manda."""
    fletes = await db.todos(f'select {codigo} code,{_DETALLE} {filtro}', *datos)
    for t in fletes:
        t['driver_insignias'] = insignias('chofer', t['driver_rep'])['insignias'] if t['driver_rep'] else []
    return [simular(t) for t in fletes] if await simulando(db) else fletes


def vivo(t: dict) -> bool:
    return t['status'] < 5 and not t['cancelled_by']


async def mio(db, id, u: dict, c=None, bloquear: bool = False) -> dict:
    """Trae el flete solo si la persona puede verlo."""
    t = await db.uno('select * from trips where id=$1' + (' for update' if bloquear else ''), identificador(id, 'Pedido'), c=c)
    if not t or (u['role'] == 'cliente' and t['client_id'] != u['id']) or (u['role'] == 'chofer' and t['driver_id'] != u['id']):
        no(404, 'No encontramos ese pedido.')
    return t


async def evento(db, c, flete: int, estado: int | None, persona: int, nota: str | None = None):
    await db.ejecutar('insert into events(trip_id,status,user_id,note) values($1,$2,$3,$4)', flete, estado, persona, nota, c=c)


async def guardar_foto(db, c, flete: int, etapa: str, imagen: bytes):
    await db.ejecutar('insert into trip_photos(trip_id,stage,key,data) values($1,$2,$3,$4)', flete, etapa, llave(), imagen, c=c)
