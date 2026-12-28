"""Direcciones de la Ciudad, lugares guardados y ubicación del chofer."""
import asyncio
import json
import logging

from ..nucleo.errores import no
from ..nucleo.http import Chofer, Cliente, Cuerpo, S, modulo
from ..nucleo.validar import identificador, texto
from ..pedidos.simular import simulando
from .geo import recta

rutas = modulo('Mapa')
log = logging.getLogger('fletes.mapa')
_en_camino: set[int] = set()


@rutas.post('/direcciones')
async def direcciones(s: S, u: Cliente, b: Cuerpo):
    s.limites.usar(f'dir{u["id"]}', 400)
    q = texto(b.get('q'), 'Dirección', 120)
    try:
        return {'sugerencias': await s.geo.sugerir(q)}
    except Exception as e:
        log.error('Direcciones: %r', e)
        return {'sugerencias': []}


@rutas.post('/lugares')
async def guardar_lugar(s: S, u: Cliente, b: Cuerpo):
    s.limites.usar(f'lug{u["id"]}', 60)
    nombre, direccion = texto(b.get('name'), 'Nombre', 30), texto(b.get('addr'), 'Dirección', 120)
    piso = texto(b['unit'], 'Piso o depto', 40) if b.get('unit') else ''
    if (await s.db.uno('select count(*) n from places where user_id=$1 and name<>$2', u['id'], nombre))['n'] >= 12:
        no(409, 'Podés guardar hasta 12 direcciones.')
    await s.db.ejecutar("""insert into places(user_id,name,addr,unit) values($1,$2,$3,$4)
        on conflict(user_id,name) do update set addr=excluded.addr,unit=excluded.unit""", u['id'], nombre, direccion, piso)
    return {}


@rutas.post('/lugares/{id:int}/borrar')
async def borrar_lugar(s: S, u: Cliente, id: int):
    await s.db.ejecutar('delete from places where id=$1 and user_id=$2', identificador(id, 'Dirección'), u['id'])
    return {}


async def _camino_al_retiro(s, chofer: int, flete: dict, desde: dict):
    try:
        r = await s.geo.ruta(desde, {'lat': flete['from_lat'], 'lon': flete['from_lon']})
        if r:
            await s.db.ejecutar('update trips set approach=$2 where id=$1 and driver_id=$3', flete['id'], json.dumps(r), chofer)
        await asyncio.sleep(20)
    finally:
        _en_camino.discard(chofer)


# La ubicación se guarda solo si el chofer tiene un flete en curso.
@rutas.post('/ubicacion')
async def ubicacion(s: S, u: Chofer, b: Cuerpo):
    try:
        aca = {'lat': float(b.get('lat')), 'lon': float(b.get('lon'))}
    except (TypeError, ValueError):
        aca = {'lat': 999, 'lon': 999}
    if not (abs(aca['lat']) <= 90 and abs(aca['lon']) <= 180):
        no(400, 'Ubicación no válida.')
    t = await s.db.uno("""select id,status,from_lat,from_lon,approach from trips where driver_id=$1 and status between 1 and 4 and cancelled_by is null
        order by status desc,day nulls first,id limit 1""", u['id'])
    if not t or await simulando(s.db):
        return {}
    moviendo = b.get('moving') if isinstance(b.get('moving'), bool) else None
    await s.db.ejecutar('update users set lat=$2,lon=$3,loc_at=now(),moving=$4 where id=$1', u['id'], aca['lat'], aca['lon'], moviendo)
    # Camino hasta el retiro: se recalcula solo si se alejó 400 m del que ya tiene.
    cerca = any(recta({'lat': y, 'lon': x}, aca) < 0.4 for y, x in (t['approach'] or {}).get('linea', []))
    if t['status'] < 3 and t['from_lat'] and u['id'] not in _en_camino and not cerca:
        _en_camino.add(u['id'])
        s.aparte(_camino_al_retiro(s, u['id'], t, aca))
    return {}
