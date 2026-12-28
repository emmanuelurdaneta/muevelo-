"""Revisión de los datos que llegan de las apps."""
import base64
import binascii
import math
import re
from datetime import date, datetime
from zoneinfo import ZoneInfo

from .errores import no

BUENOS_AIRES = ZoneInfo('America/Argentina/Buenos_Aires')
MAX_ID = 2**31


def redondear(n: float) -> int:
    """Redondeo común: 0,5 va para arriba (round() de Python lo lleva al par)."""
    return math.floor(n + 0.5)


def hoy() -> str:
    return datetime.now(BUENOS_AIRES).date().isoformat()


def texto(v, nombre: str, maximo: int) -> str:
    if not isinstance(v, str) or not v.strip():
        no(400, f'Falta completar: {nombre}.')
    v = v.strip()
    if len(v) > maximo:
        no(400, f'{nombre}: máximo {maximo} caracteres.')
    if '\0' in v:
        no(400, f'{nombre}: valor no válido.')
    return v


def entero(v, nombre: str, minimo: int, maximo: int) -> int:
    try:
        n = float(v.strip() or 0) if isinstance(v, str) else float(v)
    except (TypeError, ValueError, OverflowError):
        n = math.nan
    if not n.is_integer() or not minimo <= n <= maximo:
        no(400, f'{nombre}: valor no válido.')
    return int(n)


def identificador(v, nombre: str) -> int:
    return entero(v, nombre, 1, MAX_ID)


def elegir(v, opciones, nombre: str):
    if not isinstance(v, str) or v not in opciones:
        no(400, f'{nombre}: valor no válido.')
    return v


def celular(v) -> str:
    """Celular argentino en 10 dígitos: acepta +54 9 11..., 011 15..., 11 1234-5678."""
    d = re.sub(r'[^0-9]', '', str(v or ''))
    if d.startswith('54') and len(d) > 10:
        d = d[2:]
    if d.startswith('9') and len(d) == 11:
        d = d[1:]
    d = d.removeprefix('0')
    if len(d) == 12 and d.startswith('1115'):
        d = '11' + d[4:]
    if len(d) != 10:
        no(400, 'Escribí un celular con código de área, por ejemplo 11 1234 5678.')
    return d


def clave(v) -> str:
    if not isinstance(v, str) or not 8 <= len(v) <= 100:
        no(400, 'La clave tiene que tener al menos 8 caracteres.')
    return v


def fecha(v, nombre: str) -> str:
    try:
        if not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', v or ''):
            raise ValueError
        return date.fromisoformat(v).isoformat()
    except (TypeError, ValueError):
        no(400, f'{nombre}: fecha no válida.')


def jpeg(v, maximo: int = 800_000) -> bytes:
    """Foto JPEG en base64."""
    try:
        d = base64.b64decode(v if isinstance(v, str) else '')
    except (binascii.Error, ValueError):
        d = b''
    if not 100 <= len(d) <= maximo or not d.startswith(b'\xff\xd8\xff'):
        no(400, 'No pudimos usar esa foto. Probá con otra.')
    return d
