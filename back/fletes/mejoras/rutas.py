"""Sugerencias de clientes y choferes, y tablero de tickets."""
import re

from ..nucleo.errores import no
from ..nucleo.http import Admin, ClienteOChofer, Cuerpo, S, modulo
from ..nucleo.validar import elegir, identificador, texto
from ..soporte.bot import audiencia

rutas = modulo('Mejoras')
IDEAS = """select i.*,k.id ticket,k.status ticket_status,u.name,u.role from ideas i join users u on u.id=i.user_id
    left join tickets k on k.idea_id=i.id"""
TICKET = {
    'kind': ['Mejora', 'Problema', 'Idea'], 'area': ['Cliente', 'Chofer', 'Backoffice', 'General'],
    'priority': ['Alta', 'Media', 'Baja'], 'status': ['Nuevo', 'En análisis', 'En desarrollo', 'Listo', 'Descartado']}


async def ideas_de(db, u: dict) -> list[dict]:
    """Quien sugiere ve si se aceptó; una descartada le figura como enviada."""

    def estado(i):
        if i['status'] != 'Aceptada' or i['ticket_status'] == 'Descartado':
            return 'Enviada'
        return {'En desarrollo': 'En desarrollo', 'Listo': 'Ya está en la app'}.get(i['ticket_status'], 'Aceptada')

    return [{'id': i['id'], 'body': i['body'], 'created_at': i['created_at'], 'state': estado(i)}
            for i in await db.todos(IDEAS + ' where i.user_id=$1 order by i.id desc limit 50', u['id'])]


@rutas.post('/sugerencias')
async def sugerir(s: S, u: ClienteOChofer, b: Cuerpo):
    s.limites.usar(f'sug{u["id"]}', 20)
    await s.db.ejecutar('insert into ideas(user_id,body) values($1,$2)', u['id'], texto(b.get('body'), 'Sugerencia', 1000))
    return {}


# Aceptar crea el ticket (o reabre el que ya tenía); descartar también descarta su ticket.
@rutas.post('/sugerencias/{id:int}')
async def decidir_sugerencia(s: S, u: Admin, id: int, b: Cuerpo):
    async with s.db.tx() as c:
        i = await s.db.uno('select i.*,u.role from ideas i join users u on u.id=i.user_id where i.id=$1 for update of i', identificador(id, 'Sugerencia'), c=c)
        if not i:
            no(404, 'No encontramos esa sugerencia.')
        estado = elegir(b.get('status'), ['Aceptada', 'Descartada'], 'Decisión')
        nota = texto(b['note'], 'Motivo', 300) if b.get('note') else None
        await s.db.ejecutar('update ideas set status=$2,note=coalesce($3,note),decided_at=now() where id=$1', i['id'], estado, nota, c=c)
        if estado == 'Descartada':
            await s.db.ejecutar("update tickets set status='Descartado',updated_at=now() where idea_id=$1", i['id'], c=c)
        else:
            t = re.sub(r'\s+', ' ', i['body'])
            await s.db.ejecutar("""insert into tickets(title,detail,kind,area,priority,idea_id) values($1,$2,'Mejora',$3,'Media',$4)
                on conflict(idea_id) do update set status=case when tickets.status='Descartado' then 'Nuevo' else tickets.status end,updated_at=now()""",
                                t[:79] + '…' if len(t) > 80 else t, i['body'], audiencia(i), i['id'], c=c)
    return {}


def _ticket(b: dict) -> tuple:
    return (texto(b.get('title'), 'Título', 120), texto(b['detail'], 'Detalle', 3000) if b.get('detail') else '',
            *(elegir(b.get(k), v, 'Ticket') for k, v in TICKET.items()))


@rutas.post('/tickets')
async def crear_ticket(s: S, u: Admin, b: Cuerpo):
    return await s.db.uno('insert into tickets(title,detail,kind,area,priority,status) values($1,$2,$3,$4,$5,$6) returning id', *_ticket(b))


@rutas.post('/tickets/{id:int}')
async def editar_ticket(s: S, u: Admin, id: int, b: Cuerpo):
    return await s.db.uno('update tickets set title=$2,detail=$3,kind=$4,area=$5,priority=$6,status=$7,updated_at=now() where id=$1 returning id',
                          identificador(id, 'Ticket'), *_ticket(b)) or no(404, 'No encontramos ese ticket.')
