"""Registro, ingreso, clave y pedidos de arrepentimiento o baja."""
import secrets

from psycopg.errors import UniqueViolation

from ..mapa.barrios import ZONAS
from ..nucleo.claves import cifrar, coincide, sha
from ..nucleo.errores import no
from ..nucleo.http import Admin, Cualquiera, Cuerpo, Ip, Llave, S, modulo, trampa
from ..nucleo.validar import celular, clave, elegir, hoy, identificador, texto
from .reputacion import publico

rutas = modulo('Cuentas')


def celular_repetido(e: UniqueViolation):
    if e.diag.constraint_name == 'users_role_phone_key':
        no(409, 'Ya hay una cuenta con ese celular.')
    raise e


async def abrir_sesion(db, u: dict) -> dict:
    llave = secrets.token_urlsafe(32)
    await db.ejecutar('delete from sessions where expires_at<now()')
    await db.ejecutar("insert into sessions values($1,$2,now()+interval '30 days')", sha(llave), u['id'])
    return {'token': llave, 'user': publico(u)}


@rutas.get('/zonas')
async def zonas():
    return {'zones': list(ZONAS), 'today': hoy()}


@rutas.post('/registro')
async def registro(s: S, ip: Ip, b: Cuerpo):
    trampa(b)
    s.limites.usar('reg' + ip, 20)
    nombre, tel = texto(b.get('name'), 'Nombre', 80), celular(b.get('phone'))
    cifrada = await cifrar(clave(b.get('password')))
    try:
        u = await s.db.uno(
            "insert into users(role,name,phone,pass,terms_at) values('cliente',$1,$2,$3,case when $4 then now() end) returning *",
            nombre, tel, cifrada, b.get('acepta') is True)
    except UniqueViolation as e:
        celular_repetido(e)
    return await abrir_sesion(s.db, u)


@rutas.post('/ingreso')
async def ingreso(s: S, ip: Ip, b: Cuerpo):
    rol, tel = elegir(b.get('role'), ['cliente', 'chofer', 'admin'], 'Cuenta'), celular(b.get('phone'))
    s.limites.usar('ip' + ip, 60)
    s.limites.usar(rol + tel, 10)
    u = await s.db.uno('select * from users where role=$1 and phone=$2 and active', rol, tel)
    if not u or not await coincide(b.get('password'), u['pass']):
        no(401, 'El celular o la clave no coinciden.')
    s.limites.olvidar(rol + tel)
    return await abrir_sesion(s.db, u)


@rutas.post('/aceptar')
async def aceptar_terminos(s: S, u: Cualquiera):
    await s.db.ejecutar('update users set terms_at=coalesce(terms_at,now()) where id=$1', u['id'])
    return {}


@rutas.post('/salir')
async def salir(s: S, u: Cualquiera, llave: Llave):
    await s.db.ejecutar('delete from sessions where token_hash=$1', sha(llave))
    return {}


@rutas.post('/clave')
async def cambiar_clave(s: S, u: Cualquiera, llave: Llave, b: Cuerpo):
    s.limites.usar(f'clave{u["id"]}', 10)
    if not await coincide(b.get('current'), u['pass']):
        no(401, 'La clave actual no coincide.')
    await s.db.ejecutar('update users set pass=$2 where id=$1', u['id'], await cifrar(clave(b.get('password'))))
    await s.db.ejecutar('delete from sessions where user_id=$1 and token_hash<>$2', u['id'], sha(llave))
    return {}


# Arrepentimiento y baja: sin ingresar, con un código en el momento (resolución publicada en el Boletín Oficial el 4/9/2025).
@rutas.post('/arrepentimiento')
async def arrepentimiento(s: S, ip: Ip, b: Cuerpo):
    trampa(b)
    s.limites.usar('arr' + ip, 10)
    tipo, tel = elegir(b.get('kind'), ['Arrepentimiento', 'Baja'], 'Qué necesitás'), celular(b.get('phone'))
    pedido = texto(b['pedido'], 'Número de pedido', 10) if b.get('pedido') else None
    detalle = texto(b['detail'], 'Comentario', 500) if b.get('detail') else ''
    codigo = f'{tipo[0]}-{secrets.token_hex(4).upper()}'
    await s.db.ejecutar('insert into requests(kind,phone,trip,detail,code) values($1,$2,$3,$4,$5)', tipo, tel, pedido, detalle, codigo)
    return {'codigo': codigo}


@rutas.post('/arrepentimiento/{id:int}/resolver')
async def resolver_arrepentimiento(s: S, u: Admin, id: int):
    await s.db.ejecutar('update requests set resolved_at=now() where id=$1 and resolved_at is null', identificador(id, 'Pedido'))
    return {}
