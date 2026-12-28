"""Bot: cada acción contesta algo y, si puede, resuelve el problema en el momento."""
import json
from datetime import UTC, datetime

from ..nucleo.validar import redondear
from ..pedidos.consultas import evento, mio
from ..pedidos.precio import tarifas
from .decidir import CASOS, MENU, decidir

FAQ = "select id,question,keywords,answer from faqs where active and audience in('Todos',$1) order by id"


def audiencia(u: dict) -> str:
    return 'Chofer' if u['role'] == 'chofer' else 'Cliente'


def op(texto: str, accion: str, flete: int | None = None) -> dict:
    return {'t': texto, 'a': accion} | ({'trip': flete} if flete else {})


VOLVER = op('Ver opciones', 'menu')


def _plata(n: int) -> str:
    return '$' + f'{n:,}'.replace(',', '.')


async def completar(db, txt: str) -> str:
    """Completa los datos que una respuesta puede llevar entre llaves."""
    r = await tarifas(db)
    return txt.replace('{comision}', str(r['comision'])).replace(
        '{tarifas}', f'Utilitario desde {_plata(r["base0"])} y camión chico desde {_plata(r["base1"])}, con {r["incluidos"]} km incluidos. '
        f'Cada km extra suma {_plata(r["km"])}, el ayudante {_plata(r["ayudante"])} y cada piso por escalera {_plata(r["piso"])}. '
        'Ves el total antes de confirmar.')


class Bot:
    """Conversación con una persona, dentro de una transacción. Las acciones son los métodos que empiezan con "a_"."""

    def __init__(self, db, c, u: dict):
        self.db, self.c, self.u = db, c, u
        self.menu = [op(t, a) for t, a in MENU[u['role']]]

    async def hacer(self, accion: str, flete: int | None = None):
        await getattr(self, 'a_' + accion)(flete)

    async def decir(self, txt: str, opciones: list | None = None):
        await self.db.ejecutar('insert into support_messages(user_id,body,options) values($1,$2,$3)',
                               self.u['id'], txt, json.dumps([VOLVER] if opciones is None else opciones), c=self.c)

    async def dijo(self, txt: str):
        """Anota lo que escribió o eligió la persona."""
        await self.db.ejecutar('insert into support_messages(user_id,author_id,body) values($1,$1,$2)', self.u['id'], txt, c=self.c)

    async def paso(self, p: dict | None):
        await self.db.ejecutar('update users set support_step=$2 where id=$1', self.u['id'], json.dumps(p) if p else None, c=self.c)

    async def caso(self, tipo: str, flete: int | None, detalle: str) -> int:
        """Registra un caso, o le suma el detalle al que ya estaba abierto por lo mismo."""
        y = await self.db.uno('select id from cases where user_id=$1 and kind=$2 and trip_id is not distinct from $3 and resolved_at is null',
                              self.u['id'], tipo, flete, c=self.c)
        if y:
            await self.db.ejecutar("update cases set detail=left(detail||E'\\n'||$2,4000) where id=$1", y['id'], detalle, c=self.c)
            return y['id']
        return (await self.db.uno('insert into cases(user_id,trip_id,kind,detail) values($1,$2,$3,$4) returning id',
                                  self.u['id'], flete, tipo, detalle, c=self.c))['id']

    async def _fletes(self, *estados: int) -> list[dict]:
        columna = 'driver_id' if self.u['role'] == 'chofer' else 'client_id'
        return await self.db.todos(
            f"""select t.*,d.name driver_name,d.loc_at,d.lat,k.name client_name from trips t left join users d on d.id=t.driver_id
            join users k on k.id=t.client_id where t.{columna}=$1 and t.cancelled_by is null and t.status=any($2)
            order by t.status desc,t.id desc limit 5""", self.u['id'], list(estados), c=self.c)

    async def _elegir(self, fletes: list[dict], accion: str, flete: int | None, vacio: str) -> dict | None:
        """Pide elegir un flete si hay varios; con uno solo sigue directo. None: ya contestó y no hay que seguir."""
        if not fletes:
            await self.decir(vacio, self.menu)
            return None
        t = next((x for x in fletes if x['id'] == flete), None) if flete else fletes[0] if len(fletes) == 1 else None
        if not t:
            await self.decir('¿Cuál de estos?', [*(op('Pedido ' + self._nombre(x), accion, x['id']) for x in fletes), VOLVER])
        return t

    @staticmethod
    def _nombre(t: dict) -> str:
        return f'{t["id"]}, {t["from_zone"]} a {t["to_zone"]}'

    async def _contar(self, tipo: str, t: dict | None, txt: str):
        """Pide detalles: lo próximo que escriba la persona queda en un caso."""
        await self.paso({'kind': CASOS[tipo], 'trip': t and t['id']})
        await self.decir(txt, [op('No, volver', 'menu')])

    async def _liberar(self, t: dict, nota: str):
        """Devuelve el flete a la lista de pedidos nuevos, sin el chofer que lo tenía."""
        await self.db.ejecutar('update trips set status=0,driver_id=null,approach=null where id=$1', t['id'], c=self.c)
        await self.db.ejecutar('insert into rejections values($1,$2) on conflict do nothing', t['id'], t['driver_id'], c=self.c)
        await evento(self.db, self.c, t['id'], 0, self.u['id'], nota)

    async def _bloquear(self, flete: int | None, *estados: int) -> dict | None:
        """Trae el flete para cambiarlo, si sigue en uno de esos estados. Si no, avisa."""
        t = await mio(self.db, flete, self.u, self.c, bloquear=True) if flete else None
        if t and not t['cancelled_by'] and t['status'] in estados:
            return t
        await self.decir('Ese pedido cambió mientras hablábamos. Elegí de nuevo.', self.menu)

    async def a_menu(self, _=None):
        await self.decir('¿En qué te ayudo? Elegí una opción o escribime.', self.menu)

    async def a_gracias(self, _=None):
        await self.decir('¡De nada! Si necesitás algo más, escribime.')

    async def a_preguntas(self, _=None):
        faqs = await self.db.todos(FAQ, audiencia(self.u), c=self.c)
        await self.decir('Estas son las más comunes:', [*({'t': f['question'], 'faq': f['id']} for f in faqs), VOLVER])

    async def a_flete(self, flete=None):
        t = await self._elegir(await self._fletes(0, 1, 2, 3, 4), 'flete', flete, 'No tenés fletes en curso.')
        if not t:
            return
        n, quien, st = t['id'], t['driver_name'], t['status']
        donde = [f'Tu pedido {n} está buscando chofer.', f'{quien} aceptó tu pedido {n} y todavía no salió.',
                 f'{quien} va en camino a retirar tu pedido {n}.', f'{quien} está cargando tu pedido {n}.',
                 f'{quien} está llevando tu pedido {n} a la entrega.'][st]
        await self.decir(donde + ' Abrilo en "Mis pedidos" para ver el mapa y el teléfono.', [
            *([op('Demora mucho', 'demora', n)] if st in (1, 2) else []), *([op('Cancelar este pedido', 'cancelar', n)] if st < 2 else []), VOLVER])

    async def a_cancelar(self, flete=None):
        t = await self._elegir(await self._fletes(0, 1, 2, 3, 4), 'cancelar', flete, 'No tenés pedidos para cancelar.')
        if t and t['status'] < 2:
            await self.decir(f'¿Cancelo el pedido {self._nombre(t)}? No tiene costo.', [op('Sí, cancelar', 'cancelar_si', t['id']), op('No, volver', 'menu')])
        elif t:
            await self._contar('cancelar', t, f'{t["driver_name"]} ya está con tu pedido, así que no puedo cancelarlo solo. '
                               'Llamalo desde el pedido para frenarlo ahora. Si querés dejarlo registrado, contame el motivo.')

    async def a_cancelar_si(self, flete=None):
        if t := await self._bloquear(flete, 0, 1):
            await self.db.ejecutar("update trips set cancelled_by='cliente',cancel_reason='Cancelado desde el chat' where id=$1", t['id'], c=self.c)
            await evento(self.db, self.c, t['id'], None, self.u['id'], 'Cancelado por el cliente desde el chat')
            await self.decir(f'Listo, cancelé el pedido {t["id"]}.')

    async def a_demora(self, flete=None):
        t = await self._elegir(await self._fletes(0, 1, 2), 'demora', flete, 'No tenés ningún flete esperando al chofer.')
        if not t:
            return
        n, quien = t['id'], t['driver_name']
        cancelar = op('Cancelar este pedido', 'cancelar', n)
        if t['status'] == 0:
            await self.decir(f'El pedido {n} todavía no tiene chofer. Sigue visible para todos los disponibles. Podés esperar o cancelarlo sin costo.', [cancelar, VOLVER])
        elif t['status'] == 1:
            await self.decir(f'{quien} aceptó el pedido {n} y todavía no salió. Podés llamarlo desde el pedido, o busco otro chofer ahora.',
                             [op('Buscar otro chofer', 'otro_chofer', n), cancelar, VOLVER])
        else:
            donde = 'No está compartiendo su ubicación; llamalo desde el pedido.'
            if t['lat'] and t['loc_at']:
                minutos = max(1, redondear((datetime.now(UTC) - t['loc_at']).total_seconds() / 60))
                donde = f'Su última ubicación es de hace {minutos} min y la ves en el mapa del pedido.'
            await self._contar('demora', t, f'{quien} ya salió hacia el retiro. {donde} Si no responde, contame qué pasa y lo registro.')

    async def a_otro_chofer(self, flete=None):
        if t := await self._bloquear(flete, 1):
            await self._liberar(t, 'El cliente pidió otro chofer')
            await self.decir(f'Listo. Tu pedido {t["id"]} ya está visible para los demás choferes, con el mismo precio.',
                             [op('¿Dónde está mi flete?', 'flete', t['id']), VOLVER])

    async def a_soltar(self, flete=None):
        t = await self._elegir(await self._fletes(1, 2, 3, 4), 'soltar', flete, 'No tenés fletes en curso.')
        if t and t['status'] < 3:
            await self.decir(f'¿Libero el pedido {self._nombre(t)}? Otro chofer lo va a poder tomar y vos no lo vas a ver más.',
                             [op('Sí, liberar', 'soltar_si', t['id']), op('No, volver', 'menu')])
        elif t:
            await self._contar('soltar', t, f'Ya tenés la carga del pedido {t["id"]}, así que no puedo pasarlo a otro chofer. '
                               f'Avisale a {t["client_name"]} desde el pedido y contame qué pasó para registrarlo.')

    async def a_soltar_si(self, flete=None):
        if t := await self._bloquear(flete, 1, 2):
            await self._liberar(t, 'El chofer liberó el flete')
            await self.decir(f'Listo, liberé el pedido {t["id"]}. Ya lo pueden tomar otros choferes.')

    async def a_ausente(self, flete=None):
        if t := await self._elegir(await self._fletes(1, 2, 3, 4), 'ausente', flete, 'No tenés fletes en curso.'):
            soltar = ' También podés liberar el flete con "No puedo hacer un flete".' if t['status'] < 3 else ''
            await self._contar('ausente', t, f'Llamá a {t["client_name"]} y escribile por WhatsApp desde el pedido. Esperá unos 15 minutos. '
                               f'Si sigue sin aparecer, contame qué pasó y lo registro.{soltar}')

    async def a_dano(self, flete=None):
        if t := await self._elegir(await self._fletes(1, 2, 3, 4, 5), 'dano', flete, 'No encontré fletes tuyos.'):
            await self._contar('dano', t, f'Es sobre el pedido {self._nombre(t)}. Sacale fotos a lo dañado y guardalas. '
                               'Ahora contame qué pasó y qué falta o se rompió, y lo registro.')

    async def a_otro(self, _=None):
        await self._contar('otro', None, 'Contame el problema en un mensaje, con todos los datos que puedas, y lo registro ahora.')

    async def a_registrar(self, _=None):
        m = await self.db.uno("""select body from support_messages where user_id=$1 and author_id=$1 and body<>'Registrar un caso'
            order by id desc limit 1""", self.u['id'], c=self.c)
        if not m:
            return await self.a_otro()
        await self._registrado(await self.caso(CASOS['otro'], None, m['body']))

    async def _registrado(self, n: int):
        await self.decir(f'Listo, lo registré como caso {n}. No hace falta que esperes acá: cuando se resuelva, lo vas a ver en este chat.')

    async def elegida(self, o: dict, faqs: list[dict]):
        """La persona tocó una opción del último mensaje."""
        await self.dijo(o['t'])
        await self.paso(None)
        if o.get('faq'):
            f = next((f for f in faqs if f['id'] == o['faq']), None)
            await (self.decir(await completar(self.db, f['answer'])) if f else self.a_menu())
        else:
            await self.hacer(o['a'], o.get('trip'))

    async def escrito(self, txt: str, faqs: list[dict], pendiente: dict | None):
        """La persona escribió. "pendiente" es el problema que estaba contando, si el bot le había pedido detalles."""
        await self.dijo(txt)
        d = decidir(txt, faqs, self.u['role'])
        await self.paso(None)
        if d.get('accion') == 'urgente':
            n = await self.caso(CASOS['urgente'], None, txt)
            await self.decir(f'Si hay alguien en peligro, llamá ya al 911. Registré lo que pasó como caso urgente {n}. Podés seguir contándome acá.',
                             [op('Contar más', 'otro'), VOLVER])
        elif pendiente and d.get('accion') != 'menu':
            await self._registrado(await self.caso(pendiente['kind'], pendiente['trip'], txt))
        elif d.get('faq'):
            await self.decir(await completar(self.db, d['faq']['answer']))
        elif d.get('accion'):
            await self.hacer(d['accion'])
        else:
            await self.decir('No entendí bien. ¿Es alguna de estas cosas? Si no, registro tu mensaje como un caso.',
                             [op('Registrar un caso', 'registrar'), *(x for x in self.menu if x['a'] != 'otro')])
