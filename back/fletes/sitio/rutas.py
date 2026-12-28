"""Todo lo que no es la API: páginas, archivos y fotos."""
from fastapi import APIRouter, Request, Response
from fastapi.responses import PlainTextResponse
from starlette.concurrency import run_in_threadpool

from ..nucleo.errores import no
from ..nucleo.http import S

rutas = APIRouter(include_in_schema=False)


@rutas.get('/salud')
async def salud():
    return {'ok': True}


@rutas.get('/foto/{llave}.jpg')
async def ver_foto(s: S, llave: str):
    f = await s.db.uno('select data from photos where key=$1 union all select data from trip_photos where key=$1', llave) if len(llave) == 24 and '\0' not in llave else None
    if not f:
        return PlainTextResponse('No existe.', 404)
    return Response(f['data'], media_type='image/jpeg', headers={'cache-control': 'private, max-age=86400', 'x-robots-tag': 'noindex'})


@rutas.api_route('/{resto:path}', methods=['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])
async def pagina(s: S, req: Request):
    p = req.scope['path']
    if p.startswith('/api/'):
        no(404, 'No existe.')
    if req.method not in ('GET', 'HEAD'):
        return PlainTextResponse('No existe.', 405, {'allow': 'GET, HEAD'})
    a = await run_in_threadpool(s.sitio.buscar, p)
    if isinstance(a, str):
        return Response(status_code=301, headers={'location': a + (f'?{req.url.query}' if req.url.query else '')})
    if not a:
        if 'text/html' not in req.headers.get('accept', ''):
            return PlainTextResponse('No existe.', 404)
        n = s.sitio.no_existe
        return Response(n.datos, 404, n.extra, n.tipo)
    s.visitas.anotar(p, req)
    h = {**a.extra, 'etag': a.huella, 'vary': 'accept-encoding'}
    if req.headers.get('if-none-match') == a.huella:
        return Response(status_code=304, headers=h)
    codificado, datos = a.variante(req.headers.get('accept-encoding', ''))
    return Response(datos, 200, h | ({'content-encoding': codificado} if codificado else {}), a.tipo)
