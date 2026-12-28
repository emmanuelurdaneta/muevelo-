"""Cuánto sale un flete."""
import math

from ..mapa.barrios import ZONAS
from ..nucleo.validar import redondear

VEHICULOS = ['Utilitario', 'Camión chico']
# Valores iniciales; se cambian desde el backoffice.
TARIFAS = {'base0': 50000, 'base1': 80000, 'km': 2000, 'incluidos': 3, 'ayudante': 30000, 'piso': 10000, 'parada': 0, 'comision': 0}


async def tarifas(db) -> dict:
    return TARIFAS | (await db.uno("select value from settings where key='tarifas'"))['value']


def distancia(a: str, b: str) -> int:
    """Distancia estimada entre los centros de dos barrios, con un 35 % extra por el recorrido en calles."""
    p, q = ZONAS[a], ZONAS[b]
    return max(1, redondear(math.hypot((p[0] - q[0]) * 111, (p[1] - q[1]) * 91.4) * 1.35))


def cotizar(p: dict, t: dict, km: int | None = None) -> dict:
    """ "km" es la distancia real si se ubicaron todas las direcciones; si no, se estima entre barrios. Pasa por las paradas en orden."""
    paradas = p.get('stops') or []
    if km is None:
        z = [p['from_zone'], *(s['zone'] for s in paradas), p['to_zone']]
        km = sum(distancia(a, b) for a, b in zip(z, z[1:]))
    extra = max(0, km - t['incluidos'])
    lineas = [[f'{VEHICULOS[p["vehicle"]]} (hasta {t["incluidos"]} km)', t[f'base{p["vehicle"]}']]]
    if extra:
        lineas.append([f'{extra} km extra', extra * t['km']])
    if p['helper']:
        lineas.append(['Ayudante', t['ayudante']])
    if paradas and t['parada']:
        lineas.append([f'{len(paradas)} {"paradas" if len(paradas) > 1 else "parada"}', len(paradas) * t['parada']])
    if p['floors']:
        lineas.append([f'{p["floors"]} {"pisos" if p["floors"] > 1 else "piso"} por escalera', p['floors'] * t['piso']])
    return {'km': km, 'lines': lineas, 'total': sum(x[1] for x in lineas)}
