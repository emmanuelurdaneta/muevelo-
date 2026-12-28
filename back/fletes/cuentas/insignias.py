"""Insignias: salen de los fletes entregados y las estrellas; no se guardan."""

METAS = {
    'chofer': [(1, 'Primer flete'), (10, '10 fletes'), (50, '50 fletes'), (100, '100 fletes')],
    'cliente': [(1, 'Primer flete'), (5, 'Cliente frecuente'), (20, 'Cliente fiel')]}


def insignias(rol: str, rep: dict | None) -> dict:
    """Devuelve {insignias:[…], falta:'Te faltan 3 fletes para…'}."""
    rep = rep or {}
    fletes, estrellas, votos = rep.get('trips') or 0, rep.get('stars') or 0, rep.get('votes') or 0
    metas = METAS['chofer' if rol == 'chofer' else 'cliente']
    ganadas, falta = [n for minimo, n in metas if fletes >= minimo], []
    destacado = rol == 'chofer' and votos >= 5 and estrellas >= 4.8
    if destacado:
        ganadas.insert(0, 'Chofer destacado')
    if sigue := next((m for m in metas if fletes < m[0]), None):
        n = sigue[0] - fletes
        falta.append(f'Te {"faltan" if n > 1 else "falta"} {n} {"fletes" if n > 1 else "flete"} para "{sigue[1]}".')
    if rol == 'chofer' and not destacado:
        n = 5 - votos
        antes = f'Con {n} {"calificaciones" if n > 1 else "calificación"} más y un' if n > 0 else 'Con un'
        falta.append(f'{antes} promedio de 4,8 sos "Chofer destacado".')
    return {'insignias': ganadas, 'falta': ' '.join(falta)}
