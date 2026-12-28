"""Lee un pedido, ubica sus direcciones y busca el recorrido."""
import logging

from ..mapa.barrios import ZONAS
from ..mapa.geo import recta
from ..nucleo.errores import no
from ..nucleo.validar import elegir, entero, redondear

log = logging.getLogger('fletes.pedidos')
PARADAS, TIPOS = 3, ['Retirar', 'Entregar']


def paradas_de(b: dict) -> list[dict]:
    lista = b.get('stops')
    return [x if isinstance(x, dict) else {} for x in lista] if isinstance(lista, list) else []


def leer_pedido(b: dict) -> dict:
    # El barrio sale de la dirección; solo llega elegido a mano si no se la pudo ubicar.
    def barrio(v, nombre):
        return elegir(v, ZONAS, nombre) if v else None

    paradas = paradas_de(b)
    if len(paradas) > PARADAS:
        no(400, f'Podés sumar hasta {PARADAS} paradas.')
    return {
        'from_zone': barrio(b.get('from_zone'), 'Barrio de retiro'), 'to_zone': barrio(b.get('to_zone'), 'Barrio de entrega'),
        'vehicle': entero(b.get('vehicle'), 'Vehículo', 0, 1), 'helper': b.get('helper') is True,
        'floors': entero(0 if b.get('floors') is None else b['floors'], 'Pisos', 0, 20),
        'stops': [{'kind': elegir(x.get('kind'), TIPOS, f'Parada {i}'), 'zone': barrio(x.get('zone'), f'Barrio de la parada {i}'), 'punto': None}
                  for i, x in enumerate(paradas, 1)]}


def faltan_barrios(p: dict) -> bool:
    return not p['from_zone'] or not p['to_zone'] or any(not x['zone'] for x in p['stops'])


async def trazar(s, b: dict, p: dict, u: dict) -> dict:
    """Ubica las direcciones y las paradas, completa sus barrios en "p" y busca el recorrido.

    Si algo falla, el pedido sigue y el precio se estima entre barrios.
    """
    r = {'from': None, 'to': None, 'ruta': None, 'km': None}

    def direccion(v):
        return v if isinstance(v, str) and v.strip() and len(v) <= 120 else None

    desde, hasta = direccion(b.get('from_addr')), direccion(b.get('to_addr'))
    paradas = [(x, a) for x, orig in zip(p['stops'], paradas_de(b)) if (a := direccion(orig.get('addr')))]
    if not (desde or hasta or paradas):
        return r
    s.limites.usar(f'geo{u["id"]}', 150)
    try:
        r['from'] = await s.geo.ubicar(desde, p['from_zone']) if desde else None
        r['to'] = await s.geo.ubicar(hasta, p['to_zone']) if hasta else None
        for k in ('from', 'to'):
            if r[k] and r[k].get('zona'):
                p[k + '_zone'] = r[k]['zona']
        for x, a in paradas:
            x['punto'] = await s.geo.ubicar(a, x['zone'])
            if x['punto'] and x['punto'].get('zona'):
                x['zone'] = x['punto']['zona']
        puntos = [r['from'], *(x['punto'] for x in p['stops']), r['to']]
        if all(puntos):
            r['km'] = max(1, redondear(sum(recta(a, z) for a, z in zip(puntos, puntos[1:])) * 1.35))
            r['ruta'] = await s.geo.ruta(*puntos)
            if r['ruta']:
                r['km'] = max(1, redondear(r['ruta']['km']))
    except Exception as e:
        log.error('Mapa: %r', e)
    return r
