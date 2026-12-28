// Direcciones y barrios: USIG, del Gobierno de la Ciudad. Si no responde: Georef, del Estado argentino.
// Recorridos: servidor público de OSRM, sobre datos de OpenStreetMap. Es para pruebas: pide como máximo una consulta por segundo.
// Con uso real, OSRM_URL tiene que apuntar a uno propio o contratado.
import {ZONAS} from './precio.js';
/** Kilómetros en línea recta entre dos puntos {lat,lon}. */
export const recta=(a,b)=>Math.hypot((a.lat-b.lat)*111,(a.lon-b.lon)*91.4);
const plano=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const BARRIOS=new Map([...Object.keys(ZONAS).map(z=>[plano(z),z]),['montserrat','Monserrat'],['la paternal','Paternal'],['boca','La Boca'],['villa gral mitre','Villa General Mitre']]);
const centro=z=>({lat:ZONAS[z][0],lon:ZONAS[z][1]}),cercano=p=>Object.keys(ZONAS).reduce((a,z)=>recta(p,centro(z))<recta(p,centro(a))?z:a);
/** Saca piso, departamento o aclaraciones: "Corrientes 1234, 3B" queda "Corrientes 1234". Respeta comas de la calle: "González, Joaquín V. 1200". */
export const sinPiso=d=>{d=d.trim().replace(/\s+/g,' ');return/^(.*?\s\d+)\s*,/.exec(d)?.[1]??d};
/** "CORRIENTES AV. 1234, CABA" pasa a "Corrientes Av. 1234". */
export const lindo=s=>s.replace(/(,\s*CABA)+$/i,'').toLowerCase().replace(/(^|[\s.(])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()).replace(/ (De|Del|La|Las|Los|Y|E)(?= )/g,m=>m.toLowerCase());
export function crearGeo({usig=process.env.USIG_URL||'https://servicios.usig.buenosaires.gob.ar',datos=process.env.USIG_DATOS_URL||'https://ws.usig.buenosaires.gob.ar',
  georef=process.env.GEOREF_URL||'https://apis.datos.gob.ar/georef/api/v2.0',osrm=process.env.OSRM_URL||'https://router.project-osrm.org',agente=process.env.GEO_AGENTE||'fletes-prueba/0.5',pausa=1100}={}){
  const cache=new Map();
  async function pedir(url,ms=7000){const r=await fetch(url,{headers:{'user-agent':agente},signal:AbortSignal.timeout(ms)});
    if(!r.ok&&r.status!==400)throw Error(`${new URL(url).host} respondió ${r.status}`);return r.json()}
  // Solo se guardan respuestas válidas; un error de red se vuelve a intentar la próxima vez.
  async function guardar(k,fn){if(cache.has(k))return cache.get(k);const v=await fn();if(cache.size>2000)cache.delete(cache.keys().next().value);cache.set(k,v);return v}
  let cola=Promise.resolve();
  const turno=fn=>{const r=cola.then(fn);cola=r.catch(()=>{}).then(()=>new Promise(f=>setTimeout(f,pausa)));return r};
  /** Calles y direcciones de la Ciudad que coinciden: [{nombre,lat,lon}], sin lat ni lon si falta la altura. */
  const buscar=dir=>guardar('u'+plano(dir),async()=>((await pedir(`${usig}/normalizar/?geocodificar=true&maxOptions=10&direccion=${encodeURIComponent(dir+', caba')}`,4000)).direccionesNormalizadas??[])
    .filter(d=>d.cod_partido==='caba').map(d=>({nombre:lindo(d.direccion),...(+d.coordenadas?.y&&+d.coordenadas?.x&&{lat:+d.coordenadas.y,lon:+d.coordenadas.x})})));
  /** Barrio oficial de un punto; si el servicio falla, el del centro más cercano. */
  const barrio=p=>guardar('b'+p.lat+','+p.lon,async()=>BARRIOS.get(plano((await pedir(`${datos}/datos_utiles?x=${p.lon}&y=${p.lat}`,4000)).barrio??''))??cercano(p)).catch(()=>cercano(p));
  const enGeoref=dir=>guardar('d'+plano(dir),async()=>((await pedir(`${georef}/direcciones?provincia=02&max=10&direccion=${encodeURIComponent(dir)}`)).direcciones??[])
    .filter(d=>d.ubicacion?.lat&&d.ubicacion?.lon).map(d=>({lat:d.ubicacion.lat,lon:d.ubicacion.lon,nombre:lindo(d.nomenclatura.split(',')[0])})));
  return{
    /** Sugerencias mientras se escribe: [{texto,completa}]. Si no está completa, falta la altura. */
    async sugerir(q){q=sinPiso(q);if(plano(q).length<3)return[];
      const vistas=new Set();return(await buscar(q)).filter(d=>!vistas.has(d.nombre)&&vistas.add(d.nombre)).slice(0,6).map(d=>({texto:d.nombre,completa:!!d.lat}))},
    /** Devuelve {lat,lon,nombre,zona}, o null si no existe o hay varias posibles. "zona" es el barrio que eligió la persona, si eligió uno. */
    async ubicar(dir,zona){dir=sinPiso(dir);if(plano(dir).length<3)return null;
      let L;try{L=await buscar(dir)}catch(e){console.error('Direcciones:',e.message);L=/\d/.test(dir)?await enGeoref(dir):[]}
      L=L.filter(d=>d.lat);let m=L.length===1?L[0]:L.find(d=>plano(d.nombre)===plano(dir));
      if(!m&&zona){const c=centro(zona),x=L.toSorted((a,b)=>recta(a,c)-recta(b,c))[0];if(x&&recta(x,c)<3.5)m=x}
      return m?{...m,zona:await barrio(m)}:null},
    /** Recorrido que pasa por los puntos en orden. Devuelve {km,min,linea:[[lat,lon],…]}. */
    async ruta(...puntos){const f=puntos.map(p=>p.lon.toFixed(5)+','+p.lat.toFixed(5)).join(';');
      return guardar('r'+f,()=>turno(async()=>{const r=(await pedir(`${osrm}/route/v1/driving/${f}?overview=full&geometries=geojson`)).routes?.[0];
        return r?{km:r.distance/1000,min:Math.round(r.duration/60),linea:r.geometry.coordinates.map(([x,y])=>[+y.toFixed(5),+x.toFixed(5)])}:null}))}};
}
