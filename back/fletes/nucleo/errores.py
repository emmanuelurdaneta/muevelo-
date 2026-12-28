from typing import NoReturn


class Falla(Exception):
    """Error que se le muestra a la persona, con su código HTTP."""

    def __init__(self, codigo: int, mensaje: str):
        super().__init__(mensaje)
        self.codigo, self.mensaje = codigo, mensaje


def no(codigo: int, mensaje: str) -> NoReturn:
    raise Falla(codigo, mensaje)
