"""Analítica propia: solo cantidades por día, página y tipo de origen. Nada que identifique a una persona."""
import asyncio
import logging
import re
from collections import Counter
from urllib.parse import urlsplit

from ..nucleo.validar import hoy

log = logging.getLogger('fletes.visitas')
PAGINAS = {
    '/': 'Inicio', '/cliente/': 'App del cliente', '/chofer/': 'App del chofer', '/seguir/': 'Viaje compartido',
    '/privacidad': 'Privacidad', '/terminos': 'Términos', '/arrepentimiento': 'Arrepentimiento'}
_ORIGENES = [
    (r'(^|\.)google\.', 'Google'), (r'(^|\.)(bing|duckduckgo|yahoo)\.', 'Otro buscador'), (r'instagram\.', 'Instagram'),
    (r'(facebook|fb)\.', 'Facebook'), (r'whatsapp\.|^wa\.me$', 'WhatsApp')]
_ROBOT = re.compile('bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|headless|lighthouse', re.I)


def origen(ref: str | None, casa: str | None) -> str | None:
    """De dónde llega una visita, en pocas categorías y sin guardar la dirección completa. None: ya estaba en el sitio."""
    try:
        h = urlsplit(ref or '').hostname
    except ValueError:
        h = None
    if not h:
        return 'Directo'
    if h == casa:
        return None
    return next((n for r, n in _ORIGENES if re.search(r, h)), 'Otra web')


def robot(ua: str | None) -> bool:
    return not ua or bool(_ROBOT.search(ua))


class Visitas:
    """Se junta en memoria y se guarda cada tanto, para no escribir en la base con cada visita."""

    def __init__(self, db):
        self.db, self._n = db, Counter()

    def anotar(self, camino: str, req):
        pagina = PAGINAS.get(camino)
        if pagina and req.method == 'GET' and not robot(req.headers.get('user-agent')):
            de = origen(req.headers.get('referer'), req.url.hostname)
            if de:
                self._n[hoy(), pagina, de] += 1

    async def guardar(self):
        if not self._n:
            return
        juntas, self._n = self._n, Counter()
        dias, paginas, origenes = zip(*juntas)
        await self.db.ejecutar("""insert into visits select * from unnest($1::date[],$2::text[],$3::text[],$4::int[])
            on conflict(day,page,source) do update set n=visits.n+excluded.n""", list(dias), list(paginas), list(origenes), list(juntas.values()))

    async def cada_tanto(self):
        while True:
            await asyncio.sleep(30)
            try:
                await self.guardar()
            except Exception as e:
                log.error('Visitas: %r', e)

    async def _total(self, dias: int) -> dict:
        def n(que):
            return f"(select count(*)::int from {que}>(now()-interval '{dias} days'))"

        return await self.db.uno(
            f"""select coalesce(sum(n) filter(where page='Inicio'),0)::int inicio,coalesce(sum(n) filter(where page='App del cliente'),0)::int app,
            coalesce(sum(n) filter(where page='Viaje compartido'),0)::int compartidos,{n("users where role='cliente' and created_at")} cuentas,
            {n('trips where created_at')} pedidos,{n('events where status=5 and at')} entregados from visits where day>$1::date-{dias}""", hoy())

    async def resumen(self) -> dict:
        await self.guardar()
        return {'d7': await self._total(7), 'd30': await self._total(30), 'origenes': await self.db.todos(
            """select source,sum(n)::int n from visits where day>$1::date-30 and page in('Inicio','App del cliente') group by 1 order by 2 desc""", hoy())}
