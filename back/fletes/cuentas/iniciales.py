"""Primer usuario del backoffice y cuentas de ejemplo."""
from ..choferes.documentos import docs_de_ejemplo
from ..nucleo.claves import cifrar, coincide
from ..nucleo.validar import celular, clave

CLAVE_DE_PRUEBA = 'prueba123'
DE_PRUEBA = ['1100000000', '1100000001', '1100000002', '1100000003']
# Datos que van en los textos legales. Los completa quien publica, en variables de entorno.
LEGALES = {
    'TITULAR': 'nombre o razón social', 'CUIT': 'CUIT', 'DOMICILIO': 'domicilio', 'CONTACTO': 'correo de contacto',
    'VIGENCIA': 'fecha', 'ALOJAMIENTO': 'empresa y país donde está el servidor'}


async def primer_admin(db, tel: str, p: str) -> bool:
    """Crea el primer usuario del backoffice si no hay ninguno."""
    if await db.uno("select 1 from users where role='admin'"):
        return False
    await db.ejecutar("insert into users(role,name,phone,pass) values('admin','Soporte',$1,$2)", celular(tel), await cifrar(clave(p)))
    return True


async def falta_para_publicar(db, legales: dict) -> list[str]:
    """Motivos para no arrancar con una dirección pública: cuentas con claves conocidas o textos legales sin completar."""
    falta = [f'Falta {k} ({v}).' for k, v in LEGALES.items() if not legales.get(k)]
    for u in await db.todos('select phone,pass from users where active and phone=any($1)', DE_PRUEBA):
        if await coincide(CLAVE_DE_PRUEBA, u['pass']):
            falta.append(f'La cuenta de prueba {u["phone"]} está activa con una clave conocida.')
    return falta


async def datos_de_prueba(db) -> bool:
    """Cuentas de ejemplo para probar en una computadora. No crea ninguna si ya hay usuarios."""
    await db.ejecutar("insert into settings values('simular','true'),('prueba','true') on conflict do nothing")
    nuevas = not await db.uno('select 1 from users limit 1')
    if nuevas:
        await db.ejecutar(
            """insert into users(role,name,phone,pass,vehicle,plate,terms_at) values
            ('admin','Soporte','1100000000',$1,null,null,now()),('chofer','Chofer 1','1100000001',$1,0,'AA000AA',now()),
            ('chofer','Chofer 2','1100000002',$1,1,'AA000BB',now()),('cliente','Cliente de prueba','1100000003',$1,null,null,now())""",
            await cifrar(CLAVE_DE_PRUEBA))
    for u in await db.todos("""select id from users u where role='chofer' and phone in('1100000001','1100000002')
            and not exists(select 1 from documents d where d.user_id=u.id)"""):
        await docs_de_ejemplo(db, u['id'])
    return nuevas
