// Simulación para pruebas: el auto recorre solo el camino, según el estado que marca el chofer.
// No guarda posiciones: la calcula con la hora en que cambió el estado.
import {ZONAS} from './precio.js';
import {recta} from './geo.js';
const punto=(lat,lon,zona)=>lat?[lat,lon]:ZONAS[zona];
export const retiro=t=>punto(t.from_lat,t.from_lon,t.from_zone),entrega=t=>punto(t.to_lat,t.to_lon,t.to_zone);
/** Desde dónde sale el auto simulado: unos 2 km al sudoeste del retiro, siempre lejos del río. */
export const salida=t=>{const[a,b]=retiro(t);return[+(a-.01).toFixed(5),+(b-.018).toFixed(5)]};
const dist=(p,q)=>recta({lat:p[0],lon:p[1]},{lat:q[0],lon:q[1]});
/** Segundos que dura un tramo: 8 por kilómetro, entre 30 y 90. */
export const duracion=linea=>Math.min(90,Math.max(30,8*linea.slice(1).reduce((s,p,i)=>s+dist(linea[i],p),0)));
/** Punto de la línea en la fracción "f" (0 a 1) del largo. */
export function avance(linea,f){const L=linea.slice(1).map((p,i)=>dist(linea[i],p));let falta=Math.min(1,Math.max(0,f))*L.reduce((a,b)=>a+b,0);
  for(let i=0;i<L.length;i++){if(falta<=L[i]&&L[i]>0){const k=falta/L[i],[a,b]=[linea[i],linea[i+1]];return[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k]}falta-=L[i]}
  return linea.at(-1)}
/** Agrega a un flete en marcha la ubicación simulada del chofer. */
export function simular(t,ahora=Date.now()){
  if(t.cancelled_by||t.status<2||t.status>4)return t;
  const ev=t.events.findLast(e=>e.status===t.status),seg=(ahora-new Date(ev?.at??ahora))/1000;
  const linea=t.status===2?t.approach?.linea??[salida(t),retiro(t)]:t.status===3?[retiro(t),retiro(t)]:t.route??[retiro(t),...(t.stops??[]).map(s=>punto(s.lat,s.lon,s.zone)),entrega(t)];
  const f=t.status===3?1:seg/duracion(linea),[lat,lon]=avance(linea,f);
  return{...t,driver_loc:{lat,lon,at:new Date(ahora),moving:f<1,sim:true}}}
