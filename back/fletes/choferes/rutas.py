"""Lo que hace el chofer con su cuenta, y la revisión de choferes desde el backoffice."""
import base64

from psycopg.errors import UniqueViolation

from ..cuentas.rutas import celular_repetido
from ..nucleo.claves import cifrar, llave
from ..nucleo.errores import no
from ..nucleo.http import Admin, Chofer, Cuerpo, CuerpoConFoto, S, cuerpo, modulo
from ..nucleo.validar import celular, clave, elegir, entero, fecha, hoy, identificador, jpeg, texto
from ..pedidos.consultas import EN_TURNO, SIN_BLOQUEO, SIN_RECHAZO
from ..pedidos.simular import simulando
from .documentos import CLASES, CON_FECHA, DIAS_CONTROL, REQUERIDOS, docs_de_ejemplo, habilitado

rutas = modulo('Choferes')


@rutas.post('/foto')
async def subir_foto(s: S, u: Chofer, b: dict = cuerpo(250_000)):
    s.limites.usar(f'foto{u["id"]}', 20)
    await s.db.ejecutar('insert into photos values($1,$2,$3) on conflict(user_id) do update set key=excluded.key,data=excluded.data',
                        u['id'], llave(), jpeg(b.get('data'), 150_000))
    return {}


@rutas.get('/aviso')
async def aviso(s: S, u: Chofer):
    """Lo consulta la app del chofer cuando está en segundo plano: solo lo necesario para avisar."""
    disponible = u['available'] and await habilitado(s.db, u['id'])
    ofertas = await s.db.todos(
        f"""select id,from_zone,to_zone,day,slot,total*(1-fee_pct/100) neto from trips t where status=0 and cancelled_by is null and vehicle<=$2
        and {SIN_RECHAZO('$1')} and {SIN_BLOQUEO('t.client_id', '$1')} and {EN_TURNO('$1')} order by id""", u['id'], u['vehicle']) if disponible else []
    return {
        'available': disponible, 'offers': ofertas,
        'trip': await s.db.uno('select id,status from trips where driver_id=$1 and status between 1 and 4 and cancelled_by is null order by status desc,id limit 1', u['id']),
        'asignados': await s.db.todos('select t.id,from_zone,to_zone from trips t where driver_id=$1 and status=1 and cancelled_by is null order by id', u['id']),
        'simular': await simulando(s.db)}


# Cada tanto pide una selfie antes de conectarse, para que nadie preste su cuenta. Soporte la compara después.
@rutas.post('/disponible')
async def disponible(s: S, u: Chofer, b: CuerpoConFoto):
    activar = b.get('available') is True
    if activar:
        if u['suspended']:
            no(403, 'Tu cuenta está suspendida: ' + u['suspended'])
        if not await habilitado(s.db, u['id']):
            no(403, 'Tu cuenta todavía no está habilitada. Mirá tus documentos en Mi perfil.')
        if not await s.db.uno("""select 1 from documents where user_id=$1 and kind in('control','selfie') and status<>'Rechazado'
                and at>now()-$2*interval '1 day'""", u['id'], DIAS_CONTROL):
            if not b.get('selfie'):
                return {'selfie': True}
            s.limites.usar(f'doc{u["id"]}', 60)
            d = jpeg(b['selfie'])
            async with s.db.tx() as c:
                await s.db.ejecutar("delete from documents where user_id=$1 and kind='control'", u['id'], c=c)
                await s.db.ejecutar("insert into documents(user_id,kind,data) values($1,'control',$2)", u['id'], d, c=c)
    await s.db.ejecutar('update users set available=$2 where id=$1', u['id'], activar)
    return {}


@rutas.post('/documentos')
async def subir_documento(s: S, u: Chofer, b: CuerpoConFoto):
    s.limites.usar(f'doc{u["id"]}', 60)
    tipo, imagen, vence, clase = elegir(b.get('kind'), REQUERIDOS, 'Documento'), jpeg(b.get('data')), None, None
    if tipo in CON_FECHA:
        vence = fecha(b.get('expires'), 'Vencimiento')
        if vence < hoy():
            no(400, 'Ese documento está vencido.')
    if tipo == 'licencia_frente':
        clase, sirven = b.get('category'), CLASES[u['vehicle']]
        if clase not in sirven:
            no(400, f'Para tu vehículo la licencia tiene que ser clase {", ".join(sirven)}.')
    async with s.db.tx() as c:
        await s.db.ejecutar('select 1 from users where id=$1 for update', u['id'], c=c)
        await s.db.ejecutar("delete from documents where user_id=$1 and kind=$2 and status<>'Aprobado'", u['id'], tipo, c=c)
        await s.db.ejecutar('insert into documents(user_id,kind,data,expires,category) values($1,$2,$3,$4,$5)', u['id'], tipo, imagen, vence, clase, c=c)
    return {}


@rutas.get('/documentos/{id:int}')
async def ver_documento(s: S, u: Admin, id: int):
    d = await s.db.uno('select data from documents where id=$1', identificador(id, 'Documento'))
    if not d or not d['data']:
        no(404, 'No encontramos esa imagen.')
    return {'data': base64.b64encode(d['data']).decode()}


# ✓ reemplaza al anterior; ✗ borra la imagen y deja el motivo para que el chofer la vuelva a subir.
@rutas.post('/documentos/{id:int}')
async def revisar_documento(s: S, u: Admin, id: int, b: Cuerpo):
    async with s.db.tx() as c:
        d = await s.db.uno('select id,user_id,kind,status,expires from documents where id=$1 for update', identificador(id, 'Documento'), c=c)
        if not d:
            no(404, 'No encontramos ese documento.')
        if b.get('ok') is True:
            if d['status'] != 'Pendiente':
                no(409, 'Ese documento ya fue revisado.')
            await s.db.ejecutar('delete from documents where user_id=$1 and kind=$2 and id<>$3', d['user_id'], d['kind'], d['id'], c=c)
            await s.db.ejecutar("update documents set status='Aprobado' where id=$1", d['id'], c=c)
            if d['kind'] == 'seguro':
                await s.db.ejecutar('update users set insured_until=$2 where id=$1', d['user_id'], d['expires'], c=c)
        else:
            motivo = texto(b.get('note'), 'Motivo', 200)
            await s.db.ejecutar("update documents set status='Rechazado',note=$2,data=null where id=$1", d['id'], motivo, c=c)
            if d['kind'] == 'control':
                await s.db.ejecutar('update users set suspended=$2,available=false where id=$1',
                                    d['user_id'], 'La selfie de control no coincide. ' + motivo, c=c)
    return {}


# Solo existe en el entorno de prueba: completa y aprueba documentos de ejemplo.
@rutas.post('/choferes/{id:int}/ejemplo')
async def completar_ejemplo(s: S, u: Admin, id: int):
    if not await s.db.uno("select 1 from settings where key='prueba'"):
        no(404, 'No existe.')
    await docs_de_ejemplo(s.db, identificador(id, 'Chofer'))
    return {}


# "total" es lo que el backoffice mostró: si entró otro flete mientras tanto, no lo da por pagado.
@rutas.post('/choferes/{id:int}/reintegrar')
async def reintegrar(s: S, u: Admin, id: int, b: Cuerpo):
    async with s.db.tx() as c:
        fletes = await s.db.todos("""select id,discount from trips where driver_id=$1 and status=5 and cancelled_by is null
            and discount>0 and refunded_at is null for update""", identificador(id, 'Chofer'), c=c)
        if not fletes or sum(t['discount'] for t in fletes) != b.get('total'):
            no(409, 'El monto cambió. Revisalo de nuevo.')
        await s.db.ejecutar('update trips set refunded_at=now() where id=any($1::bigint[])', [t['id'] for t in fletes], c=c)
    return {}


def _datos(b: dict) -> tuple:
    return (texto(b.get('name'), 'Nombre', 80), celular(b.get('phone')), entero(b.get('vehicle'), 'Vehículo', 0, 1),
            texto(b.get('plate'), 'Patente', 12).upper())


@rutas.post('/choferes')
async def crear(s: S, u: Admin, b: Cuerpo):
    d, cifrada = _datos(b), await cifrar(clave(b.get('password')))
    try:
        return await s.db.uno("insert into users(role,name,phone,vehicle,plate,pass) values('chofer',$1,$2,$3,$4,$5) returning id", *d, cifrada)
    except UniqueViolation as e:
        celular_repetido(e)


@rutas.post('/choferes/{id:int}')
async def editar(s: S, u: Admin, id: int, b: Cuerpo):
    d, activo = _datos(b), b.get('active') is True
    cifrada = await cifrar(clave(b['password'])) if b.get('password') else None
    id = identificador(id, 'Chofer')
    try:
        async with s.db.tx() as c:
            x = await s.db.uno("""update users set name=$2,phone=$3,vehicle=$4,plate=$5,active=$6,available=available and $6,pass=coalesce($7,pass)
                where id=$1 and role='chofer' returning id""", id, *d, activo, cifrada, c=c)
            if not x:
                no(404, 'No encontramos a ese chofer.')
            if not activo or cifrada:
                await s.db.ejecutar('delete from sessions where user_id=$1', id, c=c)
            return x
    except UniqueViolation as e:
        celular_repetido(e)
