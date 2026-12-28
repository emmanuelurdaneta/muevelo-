"""Documentos que se piden a cada chofer. Las reglas para estar habilitado están en la vista enabled_drivers de esquema.sql."""
from datetime import datetime, timedelta
from pathlib import Path

from ..nucleo.validar import BUENOS_AIRES, hoy

DOCS = {
    'dni': 'DNI', 'selfie': 'Selfie', 'licencia_frente': 'Licencia, frente', 'licencia_dorso': 'Licencia, dorso',
    'cedula': 'Cédula del vehículo', 'vtv': 'VTV', 'seguro': 'Seguro que cubra carga', 'control': 'Selfie de control'}
REQUERIDOS = [k for k in DOCS if k != 'control']
CON_FECHA = ['licencia_frente', 'vtv', 'seguro']
# Clases de licencia que sirven para cada vehículo. Fuente: argentina.gob.ar, clases y subclases.
CLASES = [['B1', 'B2', 'C1', 'C2', 'C3', 'E1'], ['C1', 'C2', 'C3', 'E1']]
DIAS_CONTROL, DIAS_AVISO = 7, 30
# Imagen gris para las cuentas de prueba.
EJEMPLO = Path(__file__).with_name('ejemplo.jpg')


async def habilitado(db, id: int, c=None) -> bool:
    return bool(await db.uno('select 1 from enabled_drivers where user_id=$1', id, c=c))


def legajo(docs: list[dict]) -> list[dict]:
    """Estado de cada documento de un chofer. "docs" viene del más nuevo al más viejo."""
    hoy_, aviso = hoy(), (datetime.now(BUENOS_AIRES) + timedelta(days=DIAS_AVISO)).date().isoformat()
    salida = []
    for tipo in REQUERIDOS:
        suyos = [d for d in docs if d['kind'] == tipo]
        ok = next((d for d in suyos if d['status'] == 'Aprobado'), None)
        vence = ok and ok['expires']
        rechazado = suyos[0] if suyos and suyos[0]['status'] == 'Rechazado' else None
        if any(d['status'] == 'Pendiente' for d in suyos):
            estado = 'En revisión'
        elif rechazado:
            estado = 'Rechazado'
        elif vence and vence < hoy_:
            estado = 'Vencido'
        elif vence and vence <= aviso:
            estado = 'Por vencer'
        else:
            estado = 'Aprobado' if ok else 'Falta'
        salida.append({'kind': tipo, 'name': DOCS[tipo], 'state': estado, 'expires': vence,
                       'note': rechazado and rechazado['note'], 'fecha': tipo in CON_FECHA})
    return salida


async def docs_de_ejemplo(db, id: int):
    """Documentos de ejemplo aprobados, por un año. Solo para pruebas."""
    u = await db.uno("select vehicle from users where id=$1 and role='chofer'", id)
    if not u or u['vehicle'] is None:
        return
    async with db.tx() as c:
        await db.ejecutar('delete from documents where user_id=$1', id, c=c)
        for k in REQUERIDOS:
            await db.ejecutar(
                """insert into documents(user_id,kind,data,expires,category,status,note)
                values($1,$2,$3,case when $4::boolean then current_date+365 end,$5,'Aprobado','Documento de ejemplo')""",
                id, k, EJEMPLO.read_bytes(), k in CON_FECHA, CLASES[u['vehicle']][0] if k == 'licencia_frente' else None, c=c)
        await db.ejecutar('update users set insured_until=current_date+365 where id=$1', id, c=c)
