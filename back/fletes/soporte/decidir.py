"""Bot de soporte: siempre contesta en el momento. Reconoce palabras clave; no usa inteligencia artificial ni servicios pagos.

"decidir" elige qué hacer con un mensaje; las acciones que tocan pedidos están en bot.py. Para sumar inteligencia artificial
alcanza con cambiar este archivo.
"""
import re

from ..mapa.geo import plano

FAQS = [
    ('Cliente', '¿Cómo se calcula el precio?', 'precio, cuesta, cuanto sale, tarifa, caro, cobran', '{tarifas}'),
    ('Cliente', '¿Cómo pago?', 'pago, pagar, efectivo, transferencia, tarjeta, mercado pago', 'Le pagás directo al chofer, en efectivo o por transferencia, según lo que elegiste al pedir. La app no cobra.'),
    ('Cliente', '¿Puedo cambiar un pedido?', 'cambiar, modificar, editar, me equivoque', 'Un pedido creado no se puede modificar. Si el chofer todavía no salió, escribime "cancelar" y hacé uno nuevo.'),
    ('Cliente', 'No encuentra mi dirección', 'direccion, no ubica, no encuentra, barrio, mapa', 'Escribí calle y altura, por ejemplo "Corrientes 1234", y elegila de la lista. Por ahora solo llegamos a direcciones de la Ciudad. Si igual no aparece, elegí el barrio y pedí lo mismo.'),
    ('Chofer', '¿Por qué no me llegan pedidos?', 'no me llegan, no llega, no recibo, no aparecen, sin pedidos', 'Fijate que diga "Disponible" en la pantalla Pedidos y dejá la app abierta. Solo ves los pedidos que entran en tu vehículo.'),
    ('Chofer', '¿Cuándo y cómo cobro?', 'cobro, cobrar, pago, pagan, comision, ganancia', 'El cliente te paga directo al entregar, en efectivo o por transferencia. La comisión actual es del {comision} %.'),
    ('Chofer', '¿Cómo comparto mi ubicación?', 'ubicacion, gps, mapa', 'Abrí el flete en curso y tocá "Activar" debajo del mapa. Se comparte con la app abierta, y el cliente la ve desde que salís hasta que entregás.'),
    ('Chofer', '¿Cómo cambio mi foto?', 'foto, imagen, perfil', 'Entrá a "Mi perfil" y tocá "Subir mi foto" o "Cambiar foto".'),
]
# Opciones del menú: (texto del botón, acción).
MENU = {
    'cliente': [('¿Dónde está mi flete?', 'flete'), ('Cancelar un pedido', 'cancelar'), ('El chofer demora', 'demora'),
                ('Se dañó o falta algo', 'dano'), ('Preguntas frecuentes', 'preguntas'), ('Otro problema', 'otro')],
    'chofer': [('No puedo hacer un flete', 'soltar'), ('El cliente no aparece', 'ausente'), ('Se dañó algo', 'dano'),
               ('Preguntas frecuentes', 'preguntas'), ('Otro problema', 'otro')]}
CASOS = {
    'dano': 'Daño o faltante', 'ausente': 'Cliente ausente', 'demora': 'Demora del chofer', 'cancelar': 'Cancelación en viaje',
    'soltar': 'Chofer no puede seguir', 'urgente': 'Urgente', 'otro': 'Otro problema'}
CLAVES = {
    'urgente': ['accident', 'choque', 'choco', 'chocaron', 'emergencia', 'lastim', 'herid', 'me robaron', 'asalt'],
    'dano': ['se rompio', 'rompieron', 'rompio', 'roto', 'rota', 'danad', 'dano', 'falta una', 'falta un', 'faltan cosas', 'perdieron', 'se perdio'],
    'cancelar': ['cancel', 'anular'],
    'demora': ['demora', 'tarda', 'no llega', 'no vino', 'no viene', 'atras'],
    'soltar': ['no puedo ir', 'no puedo hacer', 'no puedo llegar', 'no puedo seguir', 'cancel', 'se me rompio', 'pinche', 'liberar'],
    'ausente': ['no aparece', 'no atiende', 'no contesta', 'no esta', 'nadie'],
    'flete': ['donde esta', 'estado', 'cuanto falta', 'cuando llega', 'mi flete', 'mi pedido'],
    'otro': ['reclamo', 'denuncia', 'queja', 'persona', 'humano', 'asesor', 'operador'],
    'menu': ['hola', 'buenas', 'buen dia', 'buenos dias', 'ayuda', 'opciones', 'menu'],
}
ORDEN = {'cliente': ['urgente', 'dano', 'cancelar', 'demora', 'flete'], 'chofer': ['urgente', 'soltar', 'dano', 'ausente']}


def _tiene(t: str, k: str) -> bool:
    """Compara desde el inicio de palabra: "cancel" encuentra "cancelar"."""
    return f' {k}' in f' {t}'


def decidir(mensaje: str, faqs: list[dict], rol: str) -> dict:
    """Devuelve {faq}, {accion} o {} si no entendió."""
    t = plano(mensaje)

    def busca(a):
        return any(_tiene(t, k) for k in CLAVES[a])

    if re.fullmatch(r'(muchas |mil )?gracias|(ok|dale|listo|perfecto)( gracias)?', t):
        return {'accion': 'gracias'}
    if exacta := next((f for f in faqs if plano(f['question']) == t), None):
        return {'faq': exacta}
    accion, mejor, puntos = next((a for a in ORDEN[rol] if busca(a)), None), None, 0
    # La frase de un problema gana, salvo que una pregunta frecuente coincida con algo más específico.
    for f in faqs:
        p = sum(len(k) for k in map(plano, f['keywords'].split(',')) if k and _tiene(t, k))
        if p > puntos:
            puntos, mejor = p, f
    if accion and (accion == 'urgente' or not mejor or max(len(k) for k in CLAVES[accion] if _tiene(t, k)) >= puntos):
        return {'accion': accion}
    if mejor:
        return {'faq': mejor}
    return next(({'accion': a} for a in ('otro', 'menu') if busca(a)), {})
