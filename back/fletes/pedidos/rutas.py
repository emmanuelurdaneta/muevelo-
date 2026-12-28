"""El flete de punta a punta: cotizar, pedir, aceptar, avanzar, cancelar, calificar y seguir."""
import json
import secrets
from datetime import UTC, datetime

from psycopg.errors import UniqueViolation

from ..choferes.documentos import habilitado
from ..nucleo.claves import llave
from ..nucleo.errores import no
from ..nucleo.http import Admin, Chofer, Cliente, ClienteOAdmin, ClienteOChofer, Cualquiera, Cuerpo, CuerpoConFoto, CuerpoConFotos, Ip, S, modulo
from ..nucleo.validar import elegir, entero, fecha, hoy, identificador, jpeg, texto
from ..soporte.decidir import CASOS
from .armado import faltan_barrios, leer_pedido, paradas_de, trazar
from .consultas import EN_TURNO, FAVORITOS, SIN_BLOQUEO, evento, guardar_foto, mio, viajes, vivo
from .descuentos import con_descuento, descuento
from .precio import cotizar, tarifas
from .simular import camino_simulado, simulando

rutas = modulo('Fletes')
FRANJAS, PAGOS, MIN_FAVORITOS = ['mañana', 'tarde'], ['Efectivo', 'Transferencia'], 3


async def dar(db, c, t: dict, chofer: int, por: int):
    """Reglas para entregar un flete a un chofer."""
    d = await db.uno("select * from users where id=$1 and role='chofer' and active", chofer, c=c)
    if not d:
        no(404, 'No encontramos a ese chofer.')
    if not await habilitado(db, d['id'], c):
        no(409, 'Tu cuenta todavía no está habilitada. Mirá tus documentos.' if por == d['id'] else 'Ese chofer no está habilitado. Revisá sus documentos.')
    if not await db.uno(f"select 1 where {SIN_BLOQUEO('$1::bigint', '$2::bigint')}", t['client_id'], d['id'], c=c):
        no(409, 'El cliente y el chofer están bloqueados entre sí.')
    if d['vehicle'] < t['vehicle']:
        no(409, 'El vehículo de ese chofer es chico para este pedido.')
    await db.ejecutar('update trips set driver_id=$2,status=1 where id=$1', t['id'], d['id'], c=c)
    await evento(db, c, t['id'], 1, por, 'Chofer: ' + d['name'])


@rutas.post('/cotizar')
async def cotizar_pedido(s: S, u: Cliente, b: Cuerpo):
    p = leer_pedido(b)
    g = await trazar(s, b, p, u)
    lugares = {'from': g['from'], 'to': g['to'], 'stops': [x['punto'] for x in p['stops']]}
    if faltan_barrios(p):
        return {'total': None, **lugares}
    q = cotizar(p, await tarifas(s.db), g['km'])
    ruta = g['ruta'] or {}
    return {**con_descuento(q, await descuento(s.db, u, q['total'])), **lugares, 'route': ruta.get('linea'), 'min': ruta.get('min')}


@rutas.post('/pedidos')
async def pedir(s: S, u: Cliente, b: CuerpoConFotos):
    def piso(v):
        return ', ' + texto(v, 'Piso o depto', 40) if v else ''

    p = leer_pedido(b)
    desde = texto(b.get('from_addr'), 'Desde', 120) + piso(b.get('from_unit'))
    hasta = texto(b.get('to_addr'), 'Hasta', 120) + piso(b.get('to_unit'))
    carga, pago = texto(b.get('items'), 'Qué llevamos', 300), elegir(b.get('pay'), PAGOS, 'Pago')
    paradas = [texto(x.get('addr'), f'Dirección de la parada {i}', 120) + piso(x.get('unit')) for i, x in enumerate(paradas_de(b), 1)]
    dia = fecha(b['day'], 'Día') if b.get('day') else None
    franja = elegir(b.get('slot'), FRANJAS, 'Horario') if dia else None
    if dia and dia < hoy():
        no(400, 'El día ya pasó.')
    if u['suspended']:
        no(403, 'Tu cuenta está suspendida. Escribinos desde Ayuda.')
    fotos = b['fotos'] if isinstance(b.get('fotos'), list) else []
    if len(fotos) > 4:
        no(400, 'Podés subir hasta 4 fotos.')
    fotos = [jpeg(x) for x in fotos]
    if b.get('permitido') is not True:
        no(400, 'Confirmá que no llevás cargas prohibidas.')
    precios, g = await tarifas(s.db), await trazar(s, b, p, u)
    if faltan_barrios(p):
        no(400, 'No ubicamos una de las direcciones. Elegila de la lista o indicá el barrio.')
    q = cotizar(p, precios, g['km'])
    detalle = [{'kind': x['kind'], 'zone': x['zone'], 'addr': a, 'lat': (x['punto'] or {}).get('lat'), 'lon': (x['punto'] or {}).get('lon'), 'done_at': None}
               for x, a in zip(p['stops'], paradas)]
    de, a = g['from'] or {}, g['to'] or {}
    async with s.db.tx() as c:
        # Un pedido a la vez: el tope mensual de descuentos se controla con los de todos.
        await s.db.ejecutar('select 1 from users where id=$1 for update', u['id'], c=c)
        await s.db.ejecutar("select pg_advisory_xact_lock(hashtext('descuentos'))", c=c)
        des = await descuento(s.db, u, q['total'], c)
        # Si cambiaron las tarifas mientras completaba el pedido, tiene que ver el precio nuevo antes de confirmar.
        if b.get('total') != q['total'] - des:
            no(409, 'El precio se actualizó. Revisalo y confirmá de nuevo.')
        if (await s.db.uno('select count(*) n from trips where client_id=$1 and status<5 and cancelled_by is null', u['id'], c=c))['n'] >= 5:
            no(409, 'Ya tenés 5 pedidos en curso.')
        datos = {
            'client_id': u['id'], 'vehicle': p['vehicle'], 'from_zone': p['from_zone'], 'from_addr': desde, 'to_zone': p['to_zone'], 'to_addr': hasta,
            'items': carga, 'helper': p['helper'], 'floors': p['floors'], 'pay': pago, 'day': dia, 'slot': franja, 'km': q['km'],
            'lines': json.dumps(q['lines']), 'total': q['total'], 'fee_pct': precios['comision'], 'from_lat': de.get('lat'), 'from_lon': de.get('lon'),
            'to_lat': a.get('lat'), 'to_lon': a.get('lon'), 'route': json.dumps(g['ruta']['linea']) if g['ruta'] else None, 'discount': des,
            'code': f'{secrets.randbelow(10_000):04d}', 'stops': json.dumps(detalle)}
        t = await s.db.uno(
            f"""insert into trips({','.join(datos)},first_until) values({','.join(f'${i}' for i in range(1, len(datos) + 1))},
            case when exists({FAVORITOS('$1::bigint', '$2::smallint')}) then now()+interval '{MIN_FAVORITOS} minutes' end) returning id""", *datos.values(), c=c)
        for d in fotos:
            await guardar_foto(s.db, c, t['id'], 'carga', d)
        await evento(s.db, c, t['id'], 0, u['id'])
        return t


@rutas.post('/pedidos/{id:int}/aceptar')
async def aceptar(s: S, u: Chofer, id: int):
    async with s.db.tx() as c:
        t = await s.db.uno('select * from trips where id=$1 for update', identificador(id, 'Pedido'), c=c)
        if not t or t['status'] != 0 or t['cancelled_by']:
            no(409, 'Ese pedido ya no está disponible.')
        if not await s.db.uno(f"select 1 from trips t where id=$1 and {EN_TURNO('$2')}", t['id'], u['id'], c=c):
            no(409, 'Ese pedido lo ven primero los choferes favoritos del cliente. Probá en unos minutos.')
        if not u['available']:
            no(409, 'Activá la disponibilidad para aceptar pedidos.')
        await dar(s.db, c, t, u['id'], u['id'])
    return {}


@rutas.post('/pedidos/{id:int}/rechazar')
async def rechazar(s: S, u: Chofer, id: int):
    id = identificador(id, 'Pedido')
    await s.db.ejecutar('insert into rejections select id,$2 from trips where id=$1 and status=0 on conflict do nothing', id, u['id'])
    # Si ya no queda ningún favorito por contestar, lo ven los demás sin esperar.
    await s.db.ejecutar(f"""update trips t set first_until=null where id=$1 and status=0 and first_until>now()
        and not exists({FAVORITOS('t.client_id', 't.vehicle')} and not exists(select 1 from rejections r where r.trip_id=t.id and r.driver_id=d.id))""", id)
    return {}


# El chofer marca cada parada del recorrido. "n" es su posición, desde 0.
@rutas.post('/pedidos/{id:int}/parada')
async def marcar_parada(s: S, u: Chofer, id: int, b: Cuerpo):
    async with s.db.tx() as c:
        t = await mio(s.db, id, u, c, bloquear=True)
        n = next((i for i, x in enumerate(t['stops']) if not x.get('done_at')), None)
        if not vivo(t) or t['status'] != 4 or n is None or n != b.get('n'):
            no(409, 'El pedido cambió. Revisá el estado.')
        t['stops'][n]['done_at'] = datetime.now(UTC).isoformat()
        await s.db.ejecutar('update trips set stops=$2 where id=$1', t['id'], json.dumps(t['stops']), c=c)
        await evento(s.db, c, t['id'], None, u['id'], f'Parada {n + 1} lista')
    return {}


# "from" evita que un doble toque adelante dos pasos.
@rutas.post('/pedidos/{id:int}/avanzar')
async def avanzar(s: S, u: Chofer, id: int, b: CuerpoConFoto):
    async with s.db.tx() as c:
        t = await mio(s.db, id, u, c, bloquear=True)
        if not vivo(t) or t['status'] != b.get('from'):
            no(409, 'El pedido cambió. Revisá el estado.')
        # El cliente le dicta el código al chofer cuando llega: confirma que es el flete correcto.
        if t['status'] == 2 and t['code']:
            s.limites.usar(f'cod{t["id"]}', 8)
            if str(b.get('code') or '').strip() != t['code']:
                no(400, 'El código no coincide. Pedíselo al cliente: lo ve en su pedido.')
        try:
            await s.db.ejecutar('update trips set status=status+1 where id=$1', t['id'], c=c)
        except UniqueViolation as e:
            if e.diag.constraint_name == 'one_running':
                no(409, 'Terminá primero el flete que tenés en marcha.')
            raise
        # Al salir con la carga y al entregar se saca una foto. Si no se pudo, queda anotado.
        nota = None
        if t['status'] > 2:
            if b.get('foto'):
                await guardar_foto(s.db, c, t['id'], 'retiro' if t['status'] == 3 else 'entrega', jpeg(b['foto']))
            else:
                nota = 'Sin foto'
        await evento(s.db, c, t['id'], t['status'] + 1, u['id'], nota)
        if t['status'] == 4:
            await s.db.ejecutar('update users set lat=null,lon=null,loc_at=null,moving=null where id=$1', u['id'], c=c)
    if t['status'] == 1 and await simulando(s.db):
        s.aparte(camino_simulado(s, t))
    return {}


@rutas.post('/pedidos/{id:int}/cancelar')
async def cancelar(s: S, u: ClienteOAdmin, id: int, b: Cuerpo):
    async with s.db.tx() as c:
        t = await mio(s.db, id, u, c, bloquear=True)
        if not vivo(t):
            no(409, 'Ese pedido ya terminó.')
        if u['role'] == 'cliente' and t['status'] > 1:
            no(409, 'El chofer ya está en camino. Escribile a soporte por el chat.')
        motivo = texto(b['reason'], 'Motivo', 200) if b.get('reason') else None
        await s.db.ejecutar('update trips set cancelled_by=$2,cancel_reason=$3 where id=$1', t['id'], u['role'], motivo, c=c)
        quien = 'soporte' if u['role'] == 'admin' else 'el cliente'
        await evento(s.db, c, t['id'], None, u['id'], f'Cancelado por {quien}' + (f': {motivo}' if motivo else ''))
    return {}


@rutas.post('/pedidos/{id:int}/asignar')
async def asignar(s: S, u: Admin, id: int, b: Cuerpo):
    async with s.db.tx() as c:
        t = await mio(s.db, id, u, c, bloquear=True)
        if not vivo(t) or t['status'] > 2:
            no(409, 'Ya no se puede cambiar el chofer.')
        await dar(s.db, c, t, identificador(b.get('driver_id'), 'Chofer'), u['id'])
    return {}


@rutas.post('/pedidos/{id:int}/mensajes')
async def mensaje(s: S, u: Cualquiera, id: int, b: Cuerpo):
    t = await mio(s.db, id, u)
    if u['role'] != 'admin':
        s.limites.usar(f'msj{u["id"]}', 90)
        if not vivo(t):
            no(409, 'El chat de este pedido está cerrado.')
    await s.db.ejecutar('insert into messages(trip_id,user_id,body) values($1,$2,$3)', t['id'], u['id'], texto(b.get('body'), 'Mensaje', 500))
    return {}


@rutas.post('/pedidos/{id:int}/calificar')
async def calificar(s: S, u: ClienteOChofer, id: int, b: Cuerpo):
    t, columna = await mio(s.db, id, u), 'stars' if u['role'] == 'cliente' else 'client_stars'
    if t['status'] != 5 or t['cancelled_by'] or t[columna]:
        no(409, 'No se puede calificar este pedido.')
    await s.db.ejecutar(f'update trips set {columna}=$2 where id=$1 and {columna} is null', t['id'], entero(b.get('stars'), 'Calificación', 1, 5))
    # Con promedio menor a 4 (desde 3 calificaciones) el chofer queda suspendido hasta que soporte lo revise; después se cuenta de nuevo.
    if u['role'] == 'cliente':
        await s.db.ejecutar("""update users u set suspended='Promedio menor a 4 estrellas.',available=false where id=$1 and suspended is null
            and(select count(*)>=3 and avg(stars)<4 from trips where driver_id=u.id and stars is not null
                and created_at>coalesce(u.reviewed_at,'-infinity'))""", t['driver_id'])
    return {}


@rutas.post('/pedidos/{id:int}/emergencia')
async def emergencia(s: S, u: ClienteOChofer, id: int):
    t = await mio(s.db, id, u)
    s.limites.usar(f'eme{u["id"]}', 10)
    if not await s.db.uno('select 1 from cases where user_id=$1 and trip_id=$2 and kind=$3 and resolved_at is null', u['id'], t['id'], CASOS['urgente']):
        await s.db.ejecutar('insert into cases(user_id,trip_id,kind,detail) values($1,$2,$3,$4)',
                            u['id'], t['id'], CASOS['urgente'], 'Tocó el botón de emergencia durante el flete.')
        await s.db.ejecutar("""insert into support_messages(user_id,body)
            values($1,'Avisaste una emergencia. Si hay alguien en peligro, llamá al 911. Soporte ya lo ve en su pantalla.')""", u['id'])
    return {}


@rutas.post('/pedidos/{id:int}/bloquear')
async def bloquear(s: S, u: ClienteOChofer, id: int):
    t = await mio(s.db, id, u)
    otro = t['driver_id'] if u['role'] == 'cliente' else t['client_id']
    if not otro:
        no(409, 'Ese pedido no tiene chofer.')
    if vivo(t):
        no(409, 'Vas a poder bloquear cuando termine el flete.')
    await s.db.ejecutar('insert into blocks values($1,$2) on conflict do nothing', u['id'], otro)
    await s.db.ejecutar('delete from favorites where client_id=$1 and driver_id=$2', t['client_id'], t['driver_id'])
    return {}


@rutas.post('/pedidos/{id:int}/favorito')
async def agregar_favorito(s: S, u: Cliente, id: int):
    t = await mio(s.db, id, u)
    if t['status'] != 5 or t['cancelled_by']:
        no(409, 'Vas a poder elegirlo cuando termine el flete.')
    if not await s.db.uno(f"select 1 where {SIN_BLOQUEO('$1::bigint', '$2::bigint')}", u['id'], t['driver_id']):
        no(409, 'No se puede agregar a ese chofer.')
    await s.db.ejecutar('insert into favorites values($1,$2) on conflict do nothing', u['id'], t['driver_id'])
    return {}


@rutas.post('/favoritos/{id:int}/borrar')
async def borrar_favorito(s: S, u: Cliente, id: int):
    await s.db.ejecutar('delete from favorites where client_id=$1 and driver_id=$2', u['id'], identificador(id, 'Chofer'))
    return {}


# Enlace para que otra persona siga el flete. "no" lo apaga, y uno nuevo cambia la dirección.
@rutas.post('/pedidos/{id:int}/compartir')
async def compartir(s: S, u: Cliente, id: int, b: Cuerpo):
    t = await mio(s.db, id, u)
    s.limites.usar(f'com{u["id"]}', 30)
    if not b.get('no') and not vivo(t):
        no(409, 'Ese flete ya terminó.')
    k = None if b.get('no') else t['share_key'] or llave()
    await s.db.ejecutar('update trips set share_key=$2 where id=$1', t['id'], k)
    return {'key': k}


_COMPARTIDO = ('id status cancelled_by from_zone to_zone day slot from_lat from_lon to_lat to_lon route approach '
               'driver_loc driver_photo driver_vehicle driver_plate').split()


# Pública: solo lo necesario para ver llegar el flete. Sin teléfonos, precio, chat ni código. Deja de andar un día después de terminar.
@rutas.post('/seguir')
async def seguir(s: S, ip: Ip, b: Cuerpo):
    s.limites.usar('seg' + ip, 900)
    k, fletes = b.get('key'), []
    if isinstance(k, str) and len(k) == 24 and '\0' not in k:
        fletes = await viajes(s.db, """where t.share_key=$1 and (t.status<5 and t.cancelled_by is null
            or exists(select 1 from events e where e.trip_id=t.id and e.at>now()-interval '1 day'))""", k)
    if not fletes:
        no(404, 'Este enlace ya no está disponible.')
    t = fletes[0]
    return {**{c: t[c] for c in _COMPARTIDO}, 'driver_name': t['driver_name'].split(' ')[0] if t['driver_name'] else None,
            'stops': [{c: x.get(c) for c in ('kind', 'zone', 'lat', 'lon', 'done_at')} for x in t['stops']],
            'events': [{'status': e['status'], 'at': e['at']} for e in t['events']]}
