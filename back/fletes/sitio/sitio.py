"""Páginas públicas, archivos de web/ y lo que necesitan los buscadores."""
import gzip
import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

import brotli

from ..cuentas.iniciales import LEGALES

AQUI = Path(__file__).parent
WEB = AQUI.parents[2] / 'web'
BACKOFFICE = AQUI.parents[2] / 'front' / 'dist'  # lo arma "npm run build" en front/
MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json'}
PUBLICAS = {'inicio': '/', 'privacidad': '/privacidad', 'terminos': '/terminos', 'arrepentimiento': '/arrepentimiento'}


def esc(s) -> str:
    return re.sub('[&<>"\']', lambda m: f'&#{ord(m[0])};', str(s))


@dataclass
class Archivo:
    """Ya comprimido y con su huella, para no mandarlo de nuevo si no cambió."""
    datos: bytes
    tipo: str
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        self.huella = '"' + hashlib.sha256(self.datos).hexdigest()[:20] + '"'
        comprimir = re.search('text|json|svg|xml', self.tipo) and len(self.datos) > 600
        self.br = brotli.compress(self.datos, quality=9) if comprimir else None
        self.gzip = gzip.compress(self.datos) if comprimir else None

    def variante(self, acepta: str) -> tuple[str | None, bytes]:
        if self.br and re.search(r'\bbr\b', acepta):
            return 'br', self.br
        if self.gzip and re.search(r'\bgzip\b', acepta):
            return 'gzip', self.gzip
        return None, self.datos


class Sitio:
    def __init__(self, url: str = '', legales: dict | None = None):
        self.base = url.rstrip('/')
        self.publico = self.base.startswith('https://')
        legales = legales or {}
        self._datos = {k: esc(legales[k]) if legales.get(k) else f'<span class="falta">[Falta: {v}]</span>' for k, v in LEGALES.items()}
        self._datos['URL'] = esc(self.base)
        self._html = {'x-frame-options': 'DENY', 'content-security-policy':
                      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://tile.openstreetmap.org; object-src 'none'; "
                      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'" + ('; upgrade-insecure-requests' if self.publico else '')}
        self._memoria: dict[str, Archivo] = {}
        hoja = (AQUI / 'hoja.html').read_text('utf-8').strip()
        for f in sorted((AQUI / 'paginas').glob('*.html')):
            pagina = self._pagina(hoja, f)
            if f.stem == '404':
                self.no_existe = pagina
            else:
                self._memoria[PUBLICAS[f.stem]] = pagina
        self._buscadores()

    def _poner(self, s: str) -> str:
        return re.sub(r'\{\{([A-Z]+)\}\}', lambda m: self._datos.get(m[1], m[0]), s)

    def _pagina(self, hoja: str, f: Path) -> Archivo:
        s = f.read_text('utf-8')

        def dato(n):
            return re.search(f'<!-- {n}: (.*?) -->', s)[1]

        direccion = esc(self.base + PUBLICAS.get(f.stem, '/404'))
        partes = {
            'titulo': esc(dato('titulo')), 'descripcion': esc(dato('descripcion')), 'direccion': direccion,
            'cuerpo': re.sub('<!--.*?-->\n?', '', s),
            'indice': f'<link rel="canonical" href="{direccion}">' if self.publico and f.stem in PUBLICAS else '<meta name="robots" content="noindex">'}
        completa = re.sub(r'\{\{([a-z]+)\}\}', lambda m: partes[m[1]], hoja)
        return Archivo(self._poner(completa).encode(), MIME['.html'], {**self._html, 'cache-control': 'no-cache'})

    def _buscadores(self):
        siempre = {'cache-control': 'no-cache'}
        robots = f'User-agent: *\nDisallow: /api/\n\nSitemap: {self.base}/sitemap.xml\n' if self.publico else 'User-agent: *\nDisallow: /\n'
        self._memoria['/robots.txt'] = Archivo(robots.encode(), 'text/plain; charset=utf-8', siempre)
        if self.publico:
            lista = '\n'.join(f'<url><loc>{esc(self.base + r)}</loc></url>' for r in PUBLICAS.values())
            mapa = f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{lista}\n</urlset>\n'
            self._memoria['/sitemap.xml'] = Archivo(mapa.encode(), 'application/xml; charset=utf-8', siempre)

    def buscar(self, p: str) -> Archivo | str | None:
        """Archivo o página para una dirección, o el texto de otra dirección si hay que redirigir. None si no existe."""
        if '\0' in p:
            return None
        if p == '/favicon.ico':
            p = '/sitio/favicon.ico'
        if p in self._memoria:
            return self._memoria[p]
        if re.fullmatch('/(cliente|chofer|admin|seguir)', p):
            return p + '/'
        if p != '/' and p.endswith('/') and p[:-1] in self._memoria and p[:-1] in PUBLICAS.values():
            return p[:-1]
        carpeta, resto = (BACKOFFICE, p.removeprefix('/admin/')) if p.startswith('/admin/') else (WEB, p.lstrip('/'))
        f = (carpeta / (resto + ('index.html' if p.endswith('/') else ''))).resolve()
        tipo = MIME.get(f.suffix)
        try:
            if not tipo or not f.is_relative_to(carpeta) or not f.is_file():
                return None
        except OSError:  # nombre demasiado largo
            return None
        datos, extra = f.read_bytes(), {}
        if f.suffix == '.html':
            datos, extra = self._poner(datos.decode()).encode(), {**self._html, 'x-robots-tag': 'noindex'}
        # Lo que no cambia casi nunca se guarda un mes en el navegador; el resto se revalida.
        fijo = f.suffix == '.woff2' or p.startswith(('/comun/leaflet/', '/admin/assets/'))
        a = self._memoria[p] = Archivo(datos, tipo, {**extra, 'cache-control': 'public, max-age=2592000' if fijo else 'no-cache'})
        return a
