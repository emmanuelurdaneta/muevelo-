"""Cuentas de ejemplo y frenos antes de publicar. Usa TEST_DATABASE_URL y borra por completo esa base."""
import asyncio
import os

import pytest

from fletes.app import preparar_base
from fletes.cuentas.iniciales import LEGALES, datos_de_prueba, falta_para_publicar, primer_admin
from fletes.nucleo.db import Base

URL = os.environ.get('TEST_DATABASE_URL', '')


@pytest.mark.skipif('test' not in URL, reason='falta TEST_DATABASE_URL, con una base cuyo nombre incluya "test"')
def test_no_arranca_publicado_con_cuentas_de_prueba_ni_textos_sin_completar():
    async def probar():
        db = Base(URL)
        await db.abrir()
        await db.ejecutar('drop schema public cascade;create schema public')
        await preparar_base(db)
        await preparar_base(db)  # arrancar dos veces no rompe ni duplica nada
        assert (await db.uno('select count(*) n from faqs'))['n'] == 8
        completos = dict.fromkeys(LEGALES, 'x')
        assert await falta_para_publicar(db, completos) == []
        assert len(await falta_para_publicar(db, {})) == 6
        assert await datos_de_prueba(db) and not await datos_de_prueba(db)
        assert len(await falta_para_publicar(db, completos)) == 4
        assert (await db.uno('select count(*) n from enabled_drivers'))['n'] == 2
        assert not await primer_admin(db, '1100000009', 'clave-larga')
        await db.cerrar()

    asyncio.run(probar())
