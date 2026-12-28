// Páginas públicas, archivos de web/ y lo que necesitan los buscadores.
import {readFile,readdir} from 'node:fs/promises';
import {brotliCompressSync,gzipSync,constants} from 'node:zlib';
import {createHash} from 'node:crypto';
import path from 'node:path';
const WEB=path.resolve(import.meta.dirname,'../web'),PAG=path.join(import.meta.dirname,'paginas');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon','.webmanifest':'application/manifest+json'};
/** Datos que van en los textos legales. Los completa quien publica, en variables de entorno. */
export const LEGALES={TITULAR:'nombre o razón social',CUIT:'CUIT',DOMICILIO:'domicilio',CONTACTO:'correo de contacto',VIGENCIA:'fecha',ALOJAMIENTO:'empresa y país donde está el servidor'};
const PUBLICAS=['inicio','privacidad','terminos','arrepentimiento'],ruta=p=>p==='inicio'?'/':'/'+p;
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
/** De dónde llega una visita, en pocas categorías y sin guardar la dirección completa. */
export function origen(ref,host){let h;try{h=new URL(ref).hostname}catch{return'Directo'}if(h===host)return null;
  return[[/(^|\.)google\./,'Google'],[/(^|\.)(bing|duckduckgo|yahoo)\./,'Otro buscador'],[/instagram\./,'Instagram'],[/(facebook|fb)\./,'Facebook'],[/whatsapp\.|^wa\.me$/,'WhatsApp']].find(([r])=>r.test(h))?.[1]??'Otra web'}
export const robot=ua=>!ua||/bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|headless|lighthouse/i.test(ua);
export async function crearSitio({url='',legales={}}={}){
  const base=url.replace(/\/+$/,''),publico=base.startsWith('https://'),datos=Object.fromEntries(Object.entries(LEGALES).map(([k,v])=>[k,legales[k]?esc(legales[k]):`<span class="falta">[Falta: ${v}]</span>`]));
  const poner=s=>s.replaceAll('{{URL}}',esc(base)).replace(/\{\{([A-Z]+)\}\}/g,(m,k)=>datos[k]??m);
  const cache=new Map();
  /** Guarda un archivo ya comprimido y con su huella, para no mandarlo de nuevo si no cambió. */
  function preparar(k,data,type,extra={}){data=Buffer.from(data);const texto=/text|json|svg|xml/.test(type);
    const a={data,type,extra,etag:'"'+createHash('sha256').update(data).digest('base64url').slice(0,20)+'"',...(texto&&data.length>600&&{br:brotliCompressSync(data,{params:{[constants.BROTLI_PARAM_QUALITY]:9}}),gzip:gzipSync(data)})};cache.set(k,a);return a}
  const pie=`<footer class="pie"><div class="ancho"><nav aria-label="Legales y accesos"><a href="/arrepentimiento">Botón de arrepentimiento</a><a href="/arrepentimiento">Botón de baja</a><a href="/privacidad">Privacidad</a><a href="/terminos">Términos</a><a href="/chofer/">Soy chofer</a></nav></div></footer>`;
  const hoja=(cuerpo,{titulo,descripcion,p,indexar})=>`<!DOCTYPE html>
<html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0b3b8c"><title>${esc(titulo)}</title><meta name="description" content="${esc(descripcion)}">${indexar?`<link rel="canonical" href="${esc(base+p)}">`:'<meta name="robots" content="noindex">'}
<meta property="og:type" content="website"><meta property="og:site_name" content="Fletes"><meta property="og:locale" content="es_AR"><meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(descripcion)}"><meta property="og:url" content="${esc(base+p)}"><meta property="og:image" content="${esc(base)}/sitio/compartir.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Fletes en la Ciudad de Buenos Aires"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/comun/icono.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/sitio/icono-180.png"><link rel="manifest" href="/sitio/app.webmanifest"><link rel="preload" href="/comun/barlow-condensed-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/comun/estilo.css"><link rel="stylesheet" href="/sitio/sitio.css"></head>
<body><a class="salto" href="#contenido">Ir al contenido</a><header class="top"><div class="ancho"><a class="marca" href="/"><img src="/comun/icono.svg" alt="" width="36" height="36">Fletes</a><a href="/cliente/">Ingresar</a></div></header><main id="contenido">${cuerpo}</main>${pie}<script type="module" src="/sitio/sitio.js"></script></body></html>`;
  const HTML={'x-frame-options':'DENY','content-security-policy':`default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://tile.openstreetmap.org; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'${publico?'; upgrade-insecure-requests':''}`};
  for(const f of await readdir(PAG)){const k=f.slice(0,-5),s=await readFile(path.join(PAG,f),'utf8'),dato=n=>new RegExp(`<!-- ${n}: (.*?) -->`).exec(s)[1],indexar=publico&&PUBLICAS.includes(k);
    preparar(k==='404'?'404':ruta(k),poner(hoja(s.replace(/<!--.*?-->\n?/g,''),{titulo:dato('titulo'),descripcion:dato('descripcion'),p:ruta(k),indexar})),MIME['.html'],{...HTML,'cache-control':'no-cache'})}
  preparar('/robots.txt',publico?`User-agent: *\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`:'User-agent: *\nDisallow: /\n','text/plain; charset=utf-8',{'cache-control':'no-cache'});
  if(publico)preparar('/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PUBLICAS.map(p=>`<url><loc>${esc(base+ruta(p))}</loc></url>`).join('\n')}\n</urlset>\n`,'application/xml; charset=utf-8',{'cache-control':'no-cache'});
  // Lo que no cambia casi nunca se guarda un mes en el navegador; el resto se revalida.
  const fijo=p=>/\.woff2$|^\/comun\/leaflet\//.test(p);
  /** Archivo o página para una dirección, o {ir} si hay que redirigir. null si no existe. */
  async function buscar(p){
    if(cache.has(p)&&p!=='404')return cache.get(p);
    if(p==='/favicon.ico')p='/sitio/favicon.ico';
    if(cache.has(p)&&p!=='404')return cache.get(p);
    if(/^\/(cliente|chofer|admin|seguir)$/.test(p))return{ir:p+'/'};
    if(PUBLICAS.some(x=>ruta(x)+'/'===p&&p!=='//'))return{ir:p.slice(0,-1)};
    const file=path.join(WEB,p+(p.endsWith('/')?'index.html':'')),type=MIME[path.extname(file)];if(!file.startsWith(WEB+path.sep)||!type)return null;
    let data;try{data=await readFile(file)}catch(e){if(['ENOENT','ENOTDIR','EISDIR','ERR_INVALID_ARG_VALUE'].includes(e.code))return null;throw e}
    const html=type===MIME['.html'];if(html)data=poner(data.toString());
    return preparar(p,data,type,{...(html&&{...HTML,'x-robots-tag':'noindex'}),'cache-control':fijo(p)?'public, max-age=2592000':'no-cache'})}
  const variante=(a,acepta='')=>a.br&&/\bbr\b/.test(acepta)?['br',a.br]:a.gzip&&/\bgzip\b/.test(acepta)?['gzip',a.gzip]:[null,a.data];
  return{base,publico,buscar,variante,noExiste:()=>cache.get('404')}}
