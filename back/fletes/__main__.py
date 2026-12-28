"""Arranque: python -m fletes. Las variables están explicadas en .env.example."""
import asyncio
import logging
import os
import sys

import uvicorn

from .app import crear_app, preparar_base
from .cuentas.iniciales import LEGALES, datos_de_prueba, falta_para_publicar, primer_admin
from .mapa.geo import Geo
from .nucleo.db import Base

log = logging.getLogger('fletes')


async def principal():
    e = os.environ
    if not e.get('DATABASE_URL'):
        sys.exit('Falta DATABASE_URL. Mirá .env.example.')
    url, prueba, proxies = e.get('PUBLIC_URL', '').strip(), e.get('DATOS_DE_PRUEBA') == 'true', int(e.get('TRUST_PROXY') or 0)
    legales, publico = {k: e.get(k, '').strip() for k in LEGALES}, url.startswith('https://')
    if publico and prueba:
        sys.exit('DATOS_DE_PRUEBA crea cuentas con claves conocidas: no se puede usar con PUBLIC_URL.')
    db = Base(e['DATABASE_URL'], ssl=e.get('DATABASE_SSL') == 'true')
    geo = Geo(usig=e.get('USIG_URL', ''), datos=e.get('USIG_DATOS_URL', ''), georef=e.get('GEOREF_URL', ''), osrm=e.get('OSRM_URL', ''),
              agente=e.get('GEO_AGENTE', ''))
    try:
        await db.abrir()
        await preparar_base(db)
        if publico:
            if falta := await falta_para_publicar(db, legales):
                sys.exit('Antes de publicar:\n- ' + '\n- '.join(falta))
            if not proxies:
                log.warning('TRUST_PROXY está en 0: si hay un proxy delante, no se puede forzar https ni frenar abusos por dirección.')
        if e.get('ADMIN_PHONE') and e.get('ADMIN_PASSWORD') and await primer_admin(db, e['ADMIN_PHONE'], e['ADMIN_PASSWORD']):
            log.info('Usuario del backoffice creado.')
        if prueba and await datos_de_prueba(db):
            log.info('Cuentas de prueba creadas.')
        puerto = int(e.get('PORT') or 3000)
        # proxy_headers apagado: la dirección de quien llama se lee según TRUST_PROXY.
        servidor = uvicorn.Server(uvicorn.Config(crear_app(db, geo, url, legales, proxies), host='0.0.0.0', port=puerto, proxy_headers=False,
                                                 server_header=False, access_log=False, timeout_graceful_shutdown=5))
        log.info('Servidor listo en el puerto %s', puerto)
        await servidor.serve()
    finally:
        await geo.cerrar()
        await db.cerrar()


logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
logging.getLogger('httpx').setLevel(logging.WARNING)  # si no, anota las direcciones de los clientes
asyncio.run(principal())
