"""Estrellas, foto y datos propios de una persona."""
from .insignias import insignias


def rep(u: str) -> str:
    """SQL: fletes y estrellas de la persona "u"."""
    return f"(select json_build_object('trips',r.trips,'stars',r.stars,'votes',r.votes) from reputation r where r.user_id={u})"


def foto(u: str) -> str:
    """SQL: llave de la foto de la persona "u"."""
    return f'(select key from photos where user_id={u})'


def publico(u: dict) -> dict:
    return {k: u[k] for k in ('id', 'role', 'name', 'phone', 'available', 'vehicle', 'plate')}


async def yo(db, u: dict) -> dict:
    x = await db.uno(f'select {rep("$1")} rep,{foto("$1")} photo', u['id'])
    return {**publico(u), **x, 'suspended': u['suspended'], 'terms': bool(u['terms_at']), **insignias(u['role'], x['rep'])}
