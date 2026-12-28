"""Servidor para las pruebas de contrato (test/). Recibe sus opciones en OPCIONES, elige un puerto libre y lo escribe al arrancar."""
import asyncio
import json
import os
import socket

import uvicorn

from fletes.app import crear_app, preparar_base
from fletes.mapa.geo import Geo
from fletes.nucleo.db import Base


class GeoFijo:
    """Conoce dos direcciones y siempre da el mismo recorrido."""
    PUNTOS = {
        'corrientes 1234': {'lat': -34.6038, 'lon': -58.3841, 'nombre': 'Corrientes Av. 1234', 'zona': 'San Nicolás'},
        'santa fe 3200': {'lat': -34.5885, 'lon': -58.4105, 'nombre': 'Santa Fe Av. 3200', 'zona': 'Palermo'}}

    async def sugerir(self, q):
        return [{'texto': 'Corrientes Av.', 'completa': False}]

    async def ubicar(self, d, zona=None):
        return self.PUNTOS.get(d.lower())

    async def ruta(self, *puntos):
        return {'km': 12.4, 'min': 30, 'linea': [[-34.6, -58.38], [-34.59, -58.41]]}


async def principal():
    o = json.loads(os.environ.get('OPCIONES') or '{}')
    db = Base(os.environ['TEST_DATABASE_URL'])
    await db.abrir()
    await preparar_base(db)
    app = crear_app(db, GeoFijo() if o.get('geoFijo') else Geo(), o.get('url', ''), o.get('legales'), o.get('proxies', 0))
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    s.listen(100)  # desde acá acepta conexiones, aunque todavía no conteste
    print(json.dumps({'puerto': s.getsockname()[1]}), flush=True)
    await uvicorn.Server(uvicorn.Config(app, proxy_headers=False, server_header=False, log_level='warning')).serve([s])
    await db.cerrar()


asyncio.run(principal())
