"""Descuento del segundo flete."""
from ..nucleo.validar import redondear

INCENTIVOS = {'activo': True, 'porcentaje': 10, 'tope': 50000}
_BA = "'America/Argentina/Buenos_Aires'"
ESTE_MES = f"created_at>=date_trunc('month',now() at time zone {_BA}) at time zone {_BA}"


async def incentivos(db) -> dict:
    x = await db.uno("select value from settings where key='incentivos'")
    return INCENTIVOS | (x['value'] if x else {})


async def descuento(db, u: dict, total: int, c=None) -> int:
    """Una sola vez por cliente y hasta agotar el tope del mes."""
    i = await incentivos(db)
    if not i['activo'] or not i['porcentaje']:
        return 0
    x = await db.uno(f"""select count(*) filter(where client_id=$1 and status=5) hechos,count(*) filter(where client_id=$1 and discount>0) usados,
        coalesce(sum(discount) filter(where {ESTE_MES}),0) mes from trips where cancelled_by is null""", u['id'], c=c)
    d = redondear(total * i['porcentaje'] / 100)
    return d if x['hechos'] == 1 and not x['usados'] and x['mes'] + d <= i['tope'] else 0


def con_descuento(q: dict, d: int) -> dict:
    lineas = [*q['lines'], ['Descuento por tu segundo flete', -d]] if d else q['lines']
    return {**q, 'lines': lineas, 'total': q['total'] - d}
