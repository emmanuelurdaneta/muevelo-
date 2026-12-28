"""Arma el servidor: junta los módulos y lo que vale para todas las respuestas."""
import asyncio
import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

from .backoffice import estado
from .backoffice import rutas as backoffice
from .choferes import rutas as choferes
from .cuentas import rutas as cuentas
from .mapa import rutas as mapa
from .mejoras import rutas as mejoras
from .nucleo.errores import Falla
from .nucleo.servicios import Servicios
from .pedidos import rutas as pedidos
from .pedidos.precio import TARIFAS
from .sitio import rutas as sitio
from .sitio.sitio import Sitio
from .sitio.visitas import Visitas
from .soporte import rutas as soporte
from .soporte.decidir import FAQS

log = logging.getLogger('fletes')
MODULOS = [cuentas, estado, pedidos, mapa, choferes, soporte, mejoras, backoffice, sitio]  # "sitio" va último: atiende todo lo que quede


async def preparar_base(db):
    """Aplica el esquema y los valores iniciales. Se puede correr en cada arranque."""
    await db.crear_esquema()
    await db.ejecutar("insert into settings values('tarifas',$1) on conflict do nothing", json.dumps(TARIFAS))
    async with db.tx() as c:
        if await db.ejecutar("insert into settings values('faqs_iniciales','true') on conflict do nothing", c=c):
            for f in FAQS:
                await db.ejecutar('insert into faqs(audience,question,keywords,answer) values($1,$2,$3,$4)', *f, c=c)


def crear_app(db, geo, url: str = '', legales: dict | None = None, proxies: int = 0) -> FastAPI:
    """ "db" tiene que estar abierta y preparada; quien llama la cierra después."""
    web, visitas = Sitio(url, legales), Visitas(db)
    s = Servicios(db=db, geo=geo, sitio=web, visitas=visitas, proxies=proxies)

    @asynccontextmanager
    async def vida(_):
        reloj = asyncio.create_task(visitas.cada_tanto())
        yield
        reloj.cancel()
        await s.cerrar()
        await visitas.guardar()

    app = FastAPI(title='Fletes', lifespan=vida, redirect_slashes=False, redoc_url=None,
                  docs_url=None if web.publico else '/api/docs', openapi_url=None if web.publico else '/api/openapi.json')
    app.state.servicios = s
    for m in MODULOS:
        app.include_router(m.rutas)

    @app.exception_handler(Falla)
    async def falla(_, e: Falla):
        return JSONResponse({'error': e.mensaje}, e.codigo)

    @app.middleware('http')
    async def para_todas(req: Request, seguir):
        camino, api = req.scope['path'], req.scope['path'].startswith('/api/')
        if web.publico and proxies and camino != '/salud' and _llego_por(req, proxies) == 'http':
            # Con dirección pública todo va por https; el proxy avisa cómo llegó el pedido.
            if req.method in ('GET', 'HEAD'):
                destino = web.base + req.scope['raw_path'].decode('latin-1') + (f'?{req.url.query}' if req.url.query else '')
                r = Response(status_code=301, headers={'location': destino})
            else:
                r = JSONResponse({'error': 'Usá la dirección con https.'}, 403)
        elif api and req.method == 'OPTIONS':
            r = Response(status_code=204)
        else:
            try:
                r = await seguir(req)
            except Exception:
                log.exception('Error en %s %s', req.method, camino)
                r = JSONResponse({'error': 'Algo falló de nuestro lado. Probá de nuevo.'}, 500)
        if api:
            # Las apps Android llaman desde otro origen; la sesión viaja en un encabezado, no en cookies.
            r.headers['access-control-allow-origin'] = '*'
            r.headers['access-control-allow-headers'] = 'authorization,content-type'
        if web.publico:
            r.headers['strict-transport-security'] = 'max-age=15552000'
        r.headers['permissions-policy'] = 'camera=(self), geolocation=(self), microphone=()'
        r.headers['x-content-type-options'] = 'nosniff'
        r.headers['referrer-policy'] = 'strict-origin-when-cross-origin'
        return r

    return app


def _llego_por(req: Request, proxies: int) -> str:
    saltos = req.headers.get('x-forwarded-proto', '').split(',')
    return saltos[-proxies].strip() if len(saltos) >= proxies else ''
