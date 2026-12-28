"""Ajustes generales: tarifas, incentivos, simulación y suspensión de cuentas."""
import json

from ..nucleo.errores import no
from ..nucleo.http import Admin, Cuerpo, S, modulo
from ..nucleo.validar import entero, identificador, texto
from ..pedidos.precio import TARIFAS

rutas = modulo('Backoffice')


async def _guardar(db, nombre: str, valor):
    await db.ejecutar('insert into settings values($1,$2) on conflict(key) do update set value=excluded.value', nombre, json.dumps(valor))


@rutas.post('/tarifas')
async def cambiar_tarifas(s: S, u: Admin, b: Cuerpo):
    r = {k: entero(b.get(k), 'Tarifa', 0, 100 if k == 'comision' else 10_000_000) for k in TARIFAS}
    await _guardar(s.db, 'tarifas', r)
    return r


@rutas.post('/incentivos')
async def cambiar_incentivos(s: S, u: Admin, b: Cuerpo):
    await _guardar(s.db, 'incentivos', {'activo': b.get('activo') is True, 'porcentaje': entero(b.get('porcentaje'), 'Porcentaje', 0, 100),
                                        'tope': entero(b.get('tope'), 'Tope del mes', 0, 100_000_000)})
    return {}


@rutas.post('/simular')
async def cambiar_simulacion(s: S, u: Admin, b: Cuerpo):
    await _guardar(s.db, 'simular', b.get('on') is True)
    return {}


@rutas.post('/cuentas/{id:int}/suspender')
async def suspender(s: S, u: Admin, id: int, b: Cuerpo):
    motivo = texto(b['motivo'], 'Motivo', 200) if b.get('motivo') else None
    return await s.db.uno("""update users set suspended=$2,available=available and $2::text is null,reviewed_at=now()
        where id=$1 and role<>'admin' returning id""", identificador(id, 'Cuenta'), motivo) or no(404, 'No encontramos esa cuenta.')
