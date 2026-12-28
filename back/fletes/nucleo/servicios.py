"""Lo que comparten todos los módulos mientras el servidor está prendido."""
import asyncio
import logging
from dataclasses import dataclass, field

from .db import Base
from .limites import Limites

log = logging.getLogger('fletes')


@dataclass
class Servicios:
    db: Base
    geo: object
    sitio: object
    visitas: object
    limites: Limites = field(default_factory=Limites)
    proxies: int = 0
    _tareas: set = field(default_factory=set)

    def aparte(self, trabajo):
        """Hace algo sin que la persona espere. Si falla, queda en el registro."""

        async def correr():
            try:
                await trabajo
            except Exception as e:
                log.error('Tarea aparte: %r', e)

        t = asyncio.create_task(correr())
        self._tareas.add(t)
        t.add_done_callback(self._tareas.discard)

    async def cerrar(self):
        for t in list(self._tareas):
            t.cancel()
        await asyncio.gather(*self._tareas, return_exceptions=True)
