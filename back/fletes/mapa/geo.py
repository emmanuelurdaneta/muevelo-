"""Direcciones y barrios: USIG, del Gobierno de la Ciudad. Si no responde: Georef, del Estado argentino.

Recorridos: servidor público de OSRM, sobre datos de OpenStreetMap. Es para pruebas: pide como máximo una consulta
por segundo. Con uso real, OSRM_URL tiene que apuntar a uno propio o contratado.
"""
import asyncio
import logging
import math
import re
import time
import unicodedata
from urllib.parse import quote

import httpx

from ..nucleo.validar import redondear
from .barrios import ZONAS

log = logging.getLogger('fletes.mapa')


def recta(a: dict, b: dict) -> float:
    """Kilómetros en línea recta entre dos puntos {lat,lon}."""
    return math.hypot((a['lat'] - b['lat']) * 111, (a['lon'] - b['lon']) * 91.4)


def plano(s: str) -> str:
    """Minúsculas, sin acentos ni signos: para comparar textos."""
    s = re.sub('[\u0300-\u036f]', '', unicodedata.normalize('NFD', s.lower()))
    return re.sub('[^a-z0-9]+', ' ', s).strip()


BARRIOS = {plano(z): z for z in ZONAS} | {
    'montserrat': 'Monserrat', 'la paternal': 'Paternal', 'boca': 'La Boca', 'villa gral mitre': 'Villa General Mitre'}


def centro(z: str) -> dict:
    return {'lat': ZONAS[z][0], 'lon': ZONAS[z][1]}


def cercano(p: dict) -> str:
    return min(ZONAS, key=lambda z: recta(p, centro(z)))


def sin_piso(d: str) -> str:
    """Saca piso o aclaraciones: "Corrientes 1234, 3B" queda "Corrientes 1234". Respeta comas de la calle: "González, Joaquín V. 1200"."""
    d = re.sub(r'\s+', ' ', d.strip())
    m = re.match(r'(.*?\s[0-9]+)\s*,', d)
    return m[1] if m else d


def lindo(s: str) -> str:
    """ "CORRIENTES AV. 1234, CABA" pasa a "Corrientes Av. 1234"."""
    s = re.sub(r'(,\s*CABA)+$', '', s, flags=re.I).lower()
    s = re.sub(r'(^|[\s.(])([^\W\d_])', lambda m: m[1] + m[2].upper(), s)
    return re.sub(r' (De|Del|La|Las|Los|Y|E)(?= )', lambda m: m[0].lower(), s)


class Geo:
    def __init__(self, usig: str = '', datos: str = '', georef: str = '', osrm: str = '', agente: str = '', pausa: float = 1.1):
        self.usig = usig or 'https://servicios.usig.buenosaires.gob.ar'
        self.datos = datos or 'https://ws.usig.buenosaires.gob.ar'
        self.georef = georef or 'https://apis.datos.gob.ar/georef/api/v2.0'
        self.osrm = osrm or 'https://router.project-osrm.org'
        self.pausa = pausa
        self._web = httpx.AsyncClient(headers={'user-agent': agente or 'fletes-prueba/0.5'}, follow_redirects=True)
        self._memoria: dict = {}
        self._turno = asyncio.Lock()
        self._ultimo = 0.0

    async def cerrar(self):
        await self._web.aclose()

    async def _pedir(self, url: str, segundos: float = 7) -> dict:
        async with asyncio.timeout(segundos):
            r = await self._web.get(url, timeout=segundos)
        if not r.is_success and r.status_code != 400:
            raise RuntimeError(f'{r.url.host} respondió {r.status_code}')
        return r.json()

    async def _guardar(self, k: str, buscar):
        """Solo se guardan respuestas válidas; un error de red se vuelve a intentar la próxima vez."""
        if k in self._memoria:
            return self._memoria[k]
        v = await buscar()
        if len(self._memoria) > 2000:
            self._memoria.pop(next(iter(self._memoria)))
        self._memoria[k] = v
        return v

    async def _buscar(self, d: str) -> list[dict]:
        """Calles y direcciones de la Ciudad que coinciden: [{nombre,lat,lon}], sin lat ni lon si falta la altura."""

        async def pedir():
            r = await self._pedir(f'{self.usig}/normalizar/?geocodificar=true&maxOptions=10&direccion={quote(d + ", caba")}', 4)
            salida = []
            for x in r.get('direccionesNormalizadas') or []:
                if x.get('cod_partido') != 'caba':
                    continue
                c = x.get('coordenadas') or {}
                lat, lon = float(c.get('y') or 0), float(c.get('x') or 0)
                salida.append({'nombre': lindo(x['direccion'])} | ({'lat': lat, 'lon': lon} if lat and lon else {}))
            return salida

        return await self._guardar('u' + plano(d), pedir)

    async def _barrio(self, p: dict) -> str:
        """Barrio oficial de un punto; si el servicio falla, el del centro más cercano."""

        async def pedir():
            r = await self._pedir(f'{self.datos}/datos_utiles?x={p["lon"]}&y={p["lat"]}', 4)
            return BARRIOS.get(plano(r.get('barrio') or '')) or cercano(p)

        try:
            return await self._guardar(f'b{p["lat"]},{p["lon"]}', pedir)
        except Exception:
            return cercano(p)

    async def _en_georef(self, d: str) -> list[dict]:
        async def pedir():
            r = await self._pedir(f'{self.georef}/direcciones?provincia=02&max=10&direccion={quote(d)}')
            return [{'lat': x['ubicacion']['lat'], 'lon': x['ubicacion']['lon'], 'nombre': lindo(x['nomenclatura'].split(',')[0])}
                    for x in r.get('direcciones') or [] if (x.get('ubicacion') or {}).get('lat') and x['ubicacion'].get('lon')]

        return await self._guardar('d' + plano(d), pedir)

    async def sugerir(self, q: str) -> list[dict]:
        """Sugerencias mientras se escribe: [{texto,completa}]. Si no está completa, falta la altura."""
        q = sin_piso(q)
        if len(plano(q)) < 3:
            return []
        vistas = {}
        for d in await self._buscar(q):
            vistas.setdefault(d['nombre'], d)
        return [{'texto': n, 'completa': bool(d.get('lat'))} for n, d in list(vistas.items())[:6]]

    async def ubicar(self, d: str, zona: str | None = None) -> dict | None:
        """Devuelve {lat,lon,nombre,zona}, o None si no existe o hay varias posibles. "zona" es el barrio que eligió la persona, si eligió uno."""
        d = sin_piso(d)
        if len(plano(d)) < 3:
            return None
        try:
            lista = await self._buscar(d)
        except Exception as e:
            log.error('Direcciones: %r', e)
            lista = await self._en_georef(d) if re.search('[0-9]', d) else []
        lista = [x for x in lista if x.get('lat')]
        m = lista[0] if len(lista) == 1 else next((x for x in lista if plano(x['nombre']) == plano(d)), None)
        if not m and zona and lista:
            c = centro(zona)
            x = min(lista, key=lambda x: recta(x, c))
            m = x if recta(x, c) < 3.5 else None
        return {**m, 'zona': await self._barrio(m)} if m else None

    async def ruta(self, *puntos: dict) -> dict | None:
        """Recorrido que pasa por los puntos en orden. Devuelve {km,min,linea:[[lat,lon],…]}."""
        f = ';'.join(f'{p["lon"]:.5f},{p["lat"]:.5f}' for p in puntos)

        async def pedir():
            async with self._turno:
                await asyncio.sleep(max(0, self._ultimo + self.pausa - time.monotonic()))
                try:
                    r = await self._pedir(f'{self.osrm}/route/v1/driving/{f}?overview=full&geometries=geojson')
                finally:
                    self._ultimo = time.monotonic()
            r = (r.get('routes') or [None])[0]
            return r and {'km': r['distance'] / 1000, 'min': redondear(r['duration'] / 60),
                          'linea': [[round(y, 5), round(x, 5)] for x, y in r['geometry']['coordinates']]}

        return await self._guardar('r' + f, pedir)
