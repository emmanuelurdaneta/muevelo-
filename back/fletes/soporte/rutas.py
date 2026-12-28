"""Chat de soporte, casos y preguntas frecuentes."""
from ..nucleo.errores import no
from ..nucleo.http import Admin, ClienteOChofer, Cuerpo, S, modulo
from ..nucleo.validar import elegir, identificador, texto
from .bot import FAQ, Bot, audiencia

rutas = modulo('Soporte')


def CHAT(u: str) -> str:
    """SQL: últimos 200 mensajes de la persona "u"."""
    return f"""(select coalesce(json_agg(x order by x.id),'[]') from (select m.id,m.body,m.at,m.options,coalesce(a.name,'Asistente') "name",
        coalesce(a.role,'bot') "role" from support_messages m left join users a on a.id=m.author_id where m.user_id={u} order by m.id desc limit 200) x)"""


# Llega un texto, o la opción que tocó del último mensaje del bot.
@rutas.post('/soporte')
async def hablar(s: S, u: ClienteOChofer, b: Cuerpo):
    s.limites.usar(f'sop{u["id"]}', 90)
    libre = None if b.get('accion') or b.get('faq') or b.get('menu') else texto(b.get('body'), 'Mensaje', 1000)
    async with s.db.tx() as c:
        pendiente = (await s.db.uno('select support_step from users where id=$1 for update', u['id'], c=c))['support_step']
        bot, faqs = Bot(s.db, c, u), await s.db.todos(FAQ, audiencia(u), c=c)
        if b.get('menu'):
            if not await s.db.uno('select 1 from support_messages where user_id=$1', u['id'], c=c):
                await bot.a_menu()
        elif libre is None:
            ultimo = await s.db.uno('select options from support_messages where user_id=$1 and author_id is null order by id desc limit 1', u['id'], c=c)
            o = next((o for o in (ultimo and ultimo['options']) or []
                      if (o.get('faq') == b['faq'] if b.get('faq') else o.get('a') == b.get('accion') and o.get('trip') == b.get('trip'))), None)
            if not o:
                no(409, 'Esa opción ya no está disponible.')
            await bot.elegida(o, faqs)
        else:
            await bot.escrito(libre, faqs, pendiente)
    return {}


@rutas.post('/soporte/{id:int}')
async def responder(s: S, u: Admin, id: int, b: Cuerpo):
    txt, id = texto(b.get('body'), 'Mensaje', 1000), identificador(id, 'Persona')
    async with s.db.tx() as c:
        if not await s.db.uno("select id from users where id=$1 and role<>'admin'", id, c=c):
            no(404, 'No encontramos a esa persona.')
        if b.get('caso'):
            k = await s.db.uno('update cases set resolution=$3,resolved_at=now() where id=$1 and user_id=$2 and resolved_at is null returning id',
                               identificador(b['caso'], 'Caso'), id, txt, c=c)
            if not k:
                no(409, 'Ese caso ya estaba resuelto.')
            txt = f'Caso {k["id"]} resuelto. {txt}'
        await s.db.ejecutar('insert into support_messages(user_id,author_id,body) values($1,$2,$3)', id, u['id'], txt, c=c)
    return {}


def _faq(b: dict) -> tuple:
    return (elegir(b.get('audience'), ['Todos', 'Cliente', 'Chofer'], 'Para quién'), texto(b.get('question'), 'Pregunta', 120),
            texto(b.get('keywords'), 'Palabras clave', 400), texto(b.get('answer'), 'Respuesta', 1000), b.get('active') is True)


@rutas.post('/respuestas')
async def crear_respuesta(s: S, u: Admin, b: Cuerpo):
    return await s.db.uno('insert into faqs(audience,question,keywords,answer,active) values($1,$2,$3,$4,$5) returning id', *_faq(b))


@rutas.post('/respuestas/{id:int}')
async def editar_respuesta(s: S, u: Admin, id: int, b: Cuerpo):
    return await s.db.uno('update faqs set audience=$2,question=$3,keywords=$4,answer=$5,active=$6 where id=$1 returning id',
                          identificador(id, 'Respuesta'), *_faq(b)) or no(404, 'No encontramos esa respuesta.')
