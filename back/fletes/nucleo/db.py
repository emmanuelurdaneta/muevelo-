"""Acceso a PostgreSQL. Las consultas usan $1, $2… y devuelven diccionarios."""
from contextlib import asynccontextmanager
from pathlib import Path

import psycopg
from psycopg.adapt import Loader
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

ESQUEMA = Path(__file__).with_name('esquema.sql')


class _Numero(Loader):
    """numeric como número común, para que viaje así en el JSON."""

    def load(self, data):
        n = float(bytes(data))
        return int(n) if n.is_integer() else n


class _Fecha(Loader):
    """date como texto AAAA-MM-DD, sin zona horaria."""

    def load(self, data):
        return bytes(data).decode()


async def _preparar(con):
    con.adapters.register_loader('numeric', _Numero)
    con.adapters.register_loader('date', _Fecha)


class Base:
    def __init__(self, url: str, ssl: bool = False):
        opciones = {'autocommit': True, 'row_factory': dict_row, 'cursor_factory': psycopg.AsyncRawCursor}
        if ssl:
            opciones |= {'sslmode': 'verify-full', 'sslrootcert': 'system'}
        self.pool = AsyncConnectionPool(url, min_size=1, max_size=10, kwargs=opciones, configure=_preparar, open=False)

    async def abrir(self):
        await self.pool.open(wait=True)

    async def cerrar(self):
        await self.pool.close()

    async def crear_esquema(self):
        await self.ejecutar(ESQUEMA.read_text('utf-8'))

    @asynccontextmanager
    async def _con(self, c):
        if c is not None:
            yield c
        else:
            async with self.pool.connection() as nueva:
                yield nueva

    async def todos(self, sql: str, *datos, c=None) -> list[dict]:
        async with self._con(c) as con:
            return await (await con.execute(sql, datos or None)).fetchall()

    async def uno(self, sql: str, *datos, c=None) -> dict | None:
        async with self._con(c) as con:
            return await (await con.execute(sql, datos or None)).fetchone()

    async def ejecutar(self, sql: str, *datos, c=None) -> int:
        async with self._con(c) as con:
            return (await con.execute(sql, datos or None)).rowcount

    @asynccontextmanager
    async def tx(self):
        """Todo o nada: si algo falla adentro, no se guarda ningún cambio."""
        async with self.pool.connection() as con, con.transaction():
            yield con
