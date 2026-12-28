"""Claves y códigos al azar."""
import asyncio
import hashlib
import hmac
import secrets


def _scrypt(p: str, sal: bytes) -> bytes:
    return hashlib.scrypt(p.encode('utf-8', 'surrogatepass'), salt=sal, n=16384, r=8, p=1, dklen=32)


async def cifrar(p: str) -> str:
    sal = secrets.token_bytes(16)
    return sal.hex() + ':' + (await asyncio.to_thread(_scrypt, p, sal)).hex()


async def coincide(p, guardada: str) -> bool:
    sal, k = guardada.split(':')
    p = p if isinstance(p, str) else ''
    return hmac.compare_digest(await asyncio.to_thread(_scrypt, p[:100], bytes.fromhex(sal)), bytes.fromhex(k))


def sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def llave() -> str:
    """24 letras imposibles de adivinar, para la dirección de una foto o de un enlace."""
    return secrets.token_urlsafe(18)
