"""Pruebas de las piezas sueltas: no necesitan base ni red. El recorrido completo por la API está en test/, en la raíz."""
import asyncio
import json
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import parse_qs, urlsplit

import pytest

from fletes.cuentas.insignias import insignias
from fletes.mapa.geo import Geo, lindo, sin_piso
from fletes.nucleo.claves import cifrar, coincide
from fletes.nucleo.errores import Falla
from fletes.nucleo.validar import celular, entero, fecha, jpeg, redondear
from fletes.pedidos.precio import TARIFAS, cotizar
from fletes.pedidos.simular import avance, simular
from fletes.sitio.visitas import origen, robot
from fletes.soporte.decidir import FAQS, decidir


@pytest.mark.parametrize('v', ['+54 9 11 1234-5678', '011 15 1234 5678', '1112345678', 1112345678])
def test_normaliza_celulares_argentinos(v):
    assert celular(v) == '1112345678'


@pytest.mark.parametrize('f', [
    lambda: celular('123'), lambda: entero('1.5', 'x', 0, 9), lambda: entero(None, 'x', 0, 9), lambda: entero('nan', 'x', 0, 9),
    lambda: entero(float('inf'), 'x', 0, 9), lambda: fecha('2030-02-30', 'x'), lambda: fecha(20300101, 'x'), lambda: jpeg('x'), lambda: jpeg(['x'])])
def test_rechaza_datos_malos(f):
    with pytest.raises(Falla) as e:
        f()
    assert e.value.codigo == 400


def test_redondea_como_todos():
    assert [redondear(x) for x in (0.5, 1.5, 2.5, 2.4)] == [1, 2, 3, 2]


def test_reconoce_las_claves_del_servidor_anterior():
    # Creada con el servidor de Node: las cuentas que ya existen tienen que poder entrar.
    vieja = '5d7af816a878b8dda522b26308293825:5977028fb842e694c74bc8e3ecf1650c8bb9df1de190e581c78b90991920561d'
    assert asyncio.run(coincide('prueba123', vieja)) and not asyncio.run(coincide('otra', vieja))
    assert asyncio.run(coincide('ñandú 1234', asyncio.run(cifrar('ñandú 1234'))))


def test_precio():
    q = cotizar({'from_zone': 'Caballito', 'to_zone': 'Palermo', 'vehicle': 0, 'helper': True, 'floors': 1}, TARIFAS)
    assert q == {'km': 6, 'total': 96000, 'lines': [['Utilitario (hasta 3 km)', 50000], ['3 km extra', 6000], ['Ayudante', 30000], ['1 piso por escalera', 10000]]}


def test_insignias():
    assert insignias('cliente', {'trips': 1}) == {'insignias': ['Primer flete'], 'falta': 'Te faltan 4 fletes para "Cliente frecuente".'}
    assert insignias('chofer', {'trips': 9, 'stars': 4.9, 'votes': 5}) == {'insignias': ['Chofer destacado', 'Primer flete'], 'falta': 'Te falta 1 flete para "10 fletes".'}
    assert 'Con 1 calificación más' in insignias('chofer', {'votes': 4})['falta']


def test_simulacion():
    assert avance([[0, 0], [0, 1], [0, 2]], 0.75) == [0, 1.5]
    t = {'status': 4, 'events': [{'status': 4, 'at': '1970-01-01T00:00:00+00:00'}], 'route': [[-34.6, -58.4], [-34.6, -58.5]], 'from_zone': 'Flores', 'to_zone': 'Palermo'}

    def a_los(segundos):
        return simular(t, datetime.fromisoformat('1970-01-01T00:00:00+00:00').fromtimestamp(segundos).astimezone())['driver_loc']

    assert abs(a_los(36.568)['lon'] + 58.45) < 0.001
    assert a_los(99)['moving'] is False


def test_bot():
    faqs = [{'id': i, 'question': f[1], 'keywords': f[2], 'answer': f[3]} for i, f in enumerate(FAQS) if f[0] == 'Cliente']
    for txt, accion in [('Muchas gracias!', 'gracias'), ('Hubo un ACCIDENTE', 'urgente'), ('quiero cancelar', 'cancelar'), ('hola', 'menu'), ('un reclamo', 'otro')]:
        assert decidir(txt, faqs, 'cliente') == {'accion': accion}, txt
    assert decidir('¿Cuánto CUESTA un viaje?', faqs, 'cliente')['faq']['id'] == 0
    assert decidir('xyz zzz', faqs, 'cliente') == {}


def test_visitas_sin_datos_personales():
    assert origen('https://www.google.com/x', 'y') == 'Google'
    assert origen('http://y/a', 'y') is None
    assert origen('', 'y') == 'Directo'
    assert robot('Googlebot/2.1') and not robot('Mozilla/5.0 Firefox/140')


def test_textos_de_direcciones():
    assert sin_piso('Corrientes 1234, 3B, timbre 2') == 'Corrientes 1234'
    assert sin_piso('González, Joaquín V. 1200') == 'González, Joaquín V. 1200'
    assert lindo('25 DE MAYO 300, CABA, CABA') == '25 de Mayo 300'


def _f(direccion, x='0', y='0', partido='caba'):
    return {'direccion': direccion, 'cod_partido': partido, 'coordenadas': {'x': x, 'y': y}}


RESPUESTAS = {
    'corri, caba': [_f('CORRIENTES AV., CABA, CABA'), _f('Corrientes, Campana', partido='campana')],
    'cuba 100, caba': [_f('CUBA 100, CABA', '-58.46', '-34.545'), _f('CUBA PJE. 100, CABA', '-58.38', '-34.6')],
    'cub 100, caba': [_f('CUBA 100, CABA', '-58.46', '-34.545'), _f('CUBAS 100, CABA', '-58.5', '-34.6')]}


class _Falso(BaseHTTPRequestHandler):
    caido = False

    def do_GET(self):
        u = urlsplit(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        georef = u.path.startswith('/g/')
        if georef:
            r = {'direcciones': [{'nomenclatura': 'AV RIVADAVIA 100, CABA', 'ubicacion': {'lat': -34.608, 'lon': -58.371}}]}
        elif u.path == '/datos_utiles':
            r = {'barrio': 'Nuñez' if q['x'] == '-58.46' else 'San Nicolas'}
        elif u.path.startswith('/route'):
            r = {'routes': [{'distance': 2500, 'duration': 90, 'geometry': {'coordinates': [[-58.4, -34.6], [-58.41, -34.61]]}}]}
        else:
            r = {'direccionesNormalizadas': RESPUESTAS.get(q['direccion'], [])}
        self.send_response(503 if _Falso.caido and not georef else 200)
        self.end_headers()
        self.wfile.write(json.dumps(r).encode())

    def log_message(self, *_):
        pass


def test_direcciones_barrio_y_respaldo(monkeypatch):
    monkeypatch.setenv('NO_PROXY', '127.0.0.1')
    web = ThreadingHTTPServer(('127.0.0.1', 0), _Falso)
    Thread(target=web.serve_forever, daemon=True).start()
    b = f'http://127.0.0.1:{web.server_port}'

    async def probar():
        g = Geo(usig=b, datos=b, georef=b + '/g', osrm=b, pausa=0)
        assert await g.sugerir('corri') == [{'texto': 'Corrientes Av.', 'completa': False}]
        assert await g.sugerir('co') == []
        assert await g.ubicar('cuba 100, 2A') == {'nombre': 'Cuba 100', 'lat': -34.545, 'lon': -58.46, 'zona': 'Núñez'}
        assert await g.ubicar('cub 100') is None, 'ambigua'
        assert (await g.ubicar('cub 100', 'Núñez'))['nombre'] == 'Cuba 100'
        assert await g.ruta({'lat': -34.6, 'lon': -58.4}, {'lat': -34.61, 'lon': -58.41}) == {'km': 2.5, 'min': 2, 'linea': [[-34.6, -58.4], [-34.61, -58.41]]}
        _Falso.caido = True
        assert await g.ubicar('rivadavia 100') == {'lat': -34.608, 'lon': -58.371, 'nombre': 'Av Rivadavia 100', 'zona': 'Puerto Madero'}
        await g.cerrar()

    asyncio.run(probar())
    web.shutdown()
