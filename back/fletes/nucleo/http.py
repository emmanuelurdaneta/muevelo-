"""Piezas comunes de las rutas: sesión, permisos, cuerpo del pedido y respuesta."""
import gzip
import json
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.routing import APIRoute

from .claves import sha
from .errores import no
from .servicios import Servicios


def _aparte(v):
    if isinstance(v, datetime):
        return v.astimezone(UTC).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
    raise TypeError(type(v))


def como_json(datos) -> Response:
    return Response(json.dumps(datos, ensure_ascii=False, separators=(',', ':'), default=_aparte), media_type='application/json')


class _Ruta(APIRoute):
    """Ninguna respuesta de la API queda guardada en el camino, y las largas van comprimidas."""

    def get_route_handler(self):
        original = super().get_route_handler()

        async def atender(req: Request) -> Response:
            r = await original(req)
            r.headers['cache-control'] = 'no-store'
            if len(r.body) > 1400 and 'gzip' in req.headers.get('accept-encoding', ''):
                r.body = gzip.compress(r.body, 5)
                r.headers['content-length'] = str(len(r.body))
                r.headers['content-encoding'] = 'gzip'
                r.headers['vary'] = 'accept-encoding'
            return r

        return atender


def modulo(nombre: str) -> APIRouter:
    return APIRouter(prefix='/api', tags=[nombre], route_class=_Ruta)


def servicios(req: Request) -> Servicios:
    return req.app.state.servicios


S = Annotated[Servicios, Depends(servicios)]


def direccion_ip(req: Request, s: S) -> str:
    """Dirección de quien llama. Detrás de un proxy, la que anotó el último proxy propio."""
    saltos = [x.strip() for x in req.headers.get('x-forwarded-for', '').split(',') if x.strip()]
    if s.proxies and len(saltos) >= s.proxies:
        return saltos[-s.proxies]
    return req.client.host if req.client else ''


Ip = Annotated[str, Depends(direccion_ip)]


def llave_de_sesion(req: Request) -> str:
    return req.headers.get('authorization', '').removeprefix('Bearer ')


Llave = Annotated[str, Depends(llave_de_sesion)]


def con_rol(*roles: str):
    async def buscar(s: S, llave: Llave) -> dict:
        u = llave and await s.db.uno(
            'select u.* from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now() and u.active', sha(llave))
        if not u:
            no(401, 'Tenés que ingresar de nuevo.')
        if roles and u['role'] not in roles:
            no(403, 'No tenés permiso.')
        return u

    return Depends(buscar)


# Quién puede usar cada ruta. En la función va antes que el cuerpo: primero se mira el permiso.
Cualquiera = Annotated[dict, con_rol()]
Cliente = Annotated[dict, con_rol('cliente')]
Chofer = Annotated[dict, con_rol('chofer')]
Admin = Annotated[dict, con_rol('admin')]
ClienteOChofer = Annotated[dict, con_rol('cliente', 'chofer')]
ClienteOAdmin = Annotated[dict, con_rol('cliente', 'admin')]


def cuerpo(maximo: int = 20_000):
    async def leer(req: Request) -> dict:
        partes, n = [], 0
        async for p in req.stream():
            n += len(p)
            if n > maximo:
                no(413, 'El pedido es demasiado grande.')
            partes.append(p)
        if not n:
            return {}
        try:
            datos = json.loads(b''.join(partes))
        except (ValueError, RecursionError):
            datos = None
        if not isinstance(datos, dict):
            no(400, 'Datos no válidos.')
        return datos

    return Depends(leer)


Cuerpo = Annotated[dict, cuerpo()]
CuerpoConFoto = Annotated[dict, cuerpo(1_200_000)]
CuerpoConFotos = Annotated[dict, cuerpo(2_400_000)]


def trampa(b: dict):
    """Campo que las personas no ven: si viene completo, lo llenó un programa."""
    if b.get('web'):
        no(400, 'No pudimos enviar el formulario. Probá de nuevo.')
