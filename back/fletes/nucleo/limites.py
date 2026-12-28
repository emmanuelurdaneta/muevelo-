"""Freno simple contra abusos. Vive en memoria: alcanza para un solo servidor."""
import time

from .errores import no

VENTANA = 15 * 60


class Limites:
    def __init__(self):
        self._usos: dict[str, list] = {}
        self._limpieza = 0.0

    def usar(self, k: str, maximo: int):
        ahora = time.monotonic()
        if ahora > self._limpieza:
            self._usos = {k: v for k, v in self._usos.items() if v[1] >= ahora}
            self._limpieza = ahora + 60
        v = self._usos.get(k)
        if not v or v[1] < ahora:
            self._usos[k] = [1, ahora + VENTANA]
            return
        v[0] += 1
        if v[0] > maximo:
            no(429, 'Demasiados intentos. Probá de nuevo en 15 minutos.')

    def olvidar(self, k: str):
        self._usos.pop(k, None)
