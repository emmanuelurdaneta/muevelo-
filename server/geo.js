// Direcciones: Georef, del Estado argentino. Recorridos: servidor público de OSRM, sobre datos de OpenStreetMap.
// El servidor de OSRM es para pruebas: pide como máximo una consulta por segundo. Con uso real, OSRM_URL tiene que apuntar a uno propio o contratado.
import {ZONAS} from './precio.js';
/** Kilómetros en línea recta entre dos puntos {lat,lon}. */
export const recta=(a,b)=>Math.hypot((a.lat-b.lat)*111,(a.lon-b.lon)*91.4);
export function crearGeo({georef=process.env.GEOREF_URL||'https://apis.datos.gob.ar/georef/api/v2.0',osrm=process.env.OSRM_URL||'https://router.project-osrm.org',
  agente=process.env.GEO_AGENTE||'fletes-prueba/0.3',pausa=1100}={}){
  const cache=new Map();
  async function pedir(url){const r=await fetch(url,{headers:{'user-agent':agente},signal:AbortSignal.timeout(7000)});
    if(!r.ok&&r.status!==400)throw Error(`${new URL(url).host} respondió ${r.status}`);return r.json()}
  // Solo se guardan respuestas válidas; un error de red se vuelve a intentar la próxima vez.
  async function guardar(k,fn){if(cache.has(k))return cache.get(k);const v=await fn();if(cache.size>2000)cache.delete(cache.keys().next().value);cache.set(k,v);return v}
  let cola=Promise.resolve();
  const turno=fn=>{const r=cola.then(fn);cola=r.catch(()=>{}).then(()=>new Promise(f=>setTimeout(f,pausa)));return r};
  return{
    /** Devuelve {lat,lon,nombre}, o null si no existe o queda lejos del barrio elegido. */
    async ubicar(dir,zona){dir=dir.split(',')[0].trim().toLowerCase();
      if(!/\d/.test(dir))return null;
      const L=await guardar('d'+dir,async()=>((await pedir(`${georef}/direcciones?provincia=02&max=10&direccion=${encodeURIComponent(dir)}`)).direcciones??[])
        .filter(d=>d.ubicacion?.lat&&d.ubicacion?.lon).map(d=>({lat:d.ubicacion.lat,lon:d.ubicacion.lon,nombre:d.nomenclatura.split(',')[0]})));
      const c={lat:ZONAS[zona][0],lon:ZONAS[zona][1]},m=L.toSorted((a,b)=>recta(a,c)-recta(b,c))[0];
      return m&&recta(m,c)<3.5?m:null},
    /** Devuelve {km,min,linea:[[lat,lon],…]}. */
    async ruta(a,b){const f=p=>p.lon.toFixed(5)+','+p.lat.toFixed(5);
      return guardar('r'+f(a)+f(b),()=>turno(async()=>{const r=(await pedir(`${osrm}/route/v1/driving/${f(a)};${f(b)}?overview=full&geometries=geojson`)).routes?.[0];
        return r?{km:r.distance/1000,min:Math.round(r.duration/60),linea:r.geometry.coordinates.map(([x,y])=>[+y.toFixed(5),+x.toFixed(5)])}:null}))}};
}
