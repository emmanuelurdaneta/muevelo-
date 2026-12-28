"""Simulación para pruebas: el auto recorre solo el camino, según el estado que marca el chofer.

No guarda posiciones: la calcula con la hora en que cambió el estado.
"""
import json
from datetime import UTC, datetime

from ..mapa.barrios import ZONAS
from ..mapa.geo import recta


def _punto(lat, lon, zona) -> list[float]:
    return [lat, lon] if lat else list(ZONAS[zona])


def retiro(t: dict) -> list[float]:
    return _punto(t.get('from_lat'), t.get('from_lon'), t['from_zone'])


def entrega(t: dict) -> list[float]:
    return _punto(t.get('to_lat'), t.get('to_lon'), t['to_zone'])


def salida(t: dict) -> list[float]:
    """Desde dónde sale el auto simulado: unos 2 km al sudoeste del retiro, siempre lejos del río."""
    a, b = retiro(t)
    return [round(a - 0.01, 5), round(b - 0.018, 5)]


def _tramos(linea) -> list[float]:
    return [recta({'lat': p[0], 'lon': p[1]}, {'lat': q[0], 'lon': q[1]}) for p, q in zip(linea, linea[1:])]


def duracion(linea) -> float:
    """Segundos que dura un tramo: 8 por kilómetro, entre 30 y 90."""
    return min(90, max(30, 8 * sum(_tramos(linea))))


def avance(linea, f: float):
    """Punto de la línea en la fracción "f" (0 a 1) del largo."""
    largos = _tramos(linea)
    falta = min(1, max(0, f)) * sum(largos)
    for a, b, largo in zip(linea, linea[1:], largos):
        if falta <= largo and largo > 0:
            k = falta / largo
            return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
        falta -= largo
    return linea[-1]


async def simulando(db) -> bool:
    x = await db.uno("select value from settings where key='simular'")
    return bool(x) and x['value'] is True


def simular(t: dict, ahora: datetime | None = None) -> dict:
    """Agrega a un flete en marcha la ubicación simulada del chofer."""
    if t.get('cancelled_by') or not 2 <= t['status'] <= 4:
        return t
    ahora = ahora or datetime.now(UTC)
    cuando = next((e['at'] for e in reversed(t['events']) if e['status'] == t['status']), None)
    segundos = (ahora - datetime.fromisoformat(cuando)).total_seconds() if cuando else 0
    if t['status'] == 2:
        linea = (t.get('approach') or {}).get('linea') or [salida(t), retiro(t)]
    elif t['status'] == 3:
        linea = [retiro(t), retiro(t)]
    else:
        linea = t.get('route') or [retiro(t), *(_punto(s.get('lat'), s.get('lon'), s['zone']) for s in t.get('stops') or []), entrega(t)]
    f = 1 if t['status'] == 3 else segundos / duracion(linea)
    lat, lon = avance(linea, f)
    return {**t, 'driver_loc': {'lat': lat, 'lon': lon, 'at': ahora, 'moving': f < 1, 'sim': True}}


async def camino_simulado(s, t: dict):
    """Busca por calles el camino del auto simulado hasta el retiro. Mientras tanto va en línea recta."""
    a, b = ({'lat': p[0], 'lon': p[1]} for p in (salida(t), retiro(t)))
    r = await s.geo.ruta(a, b)
    if r:
        await s.db.ejecutar('update trips set approach=$2 where id=$1 and status=2', t['id'], json.dumps(r))
