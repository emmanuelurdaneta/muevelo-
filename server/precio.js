// Centros aproximados de los 48 barrios de la Ciudad.
export const ZONAS={
  'Agronomía':[-34.592,-58.490],
  'Almagro':[-34.609,-58.421],
  'Balvanera':[-34.610,-58.403],
  'Barracas':[-34.645,-58.383],
  'Belgrano':[-34.562,-58.456],
  'Boedo':[-34.630,-58.418],
  'Caballito':[-34.619,-58.442],
  'Chacarita':[-34.588,-58.454],
  'Coghlan':[-34.562,-58.474],
  'Colegiales':[-34.574,-58.449],
  'Constitución':[-34.627,-58.385],
  'Flores':[-34.632,-58.464],
  'Floresta':[-34.628,-58.483],
  'La Boca':[-34.634,-58.363],
  'Liniers':[-34.643,-58.519],
  'Mataderos':[-34.658,-58.503],
  'Monserrat':[-34.612,-58.381],
  'Monte Castro':[-34.619,-58.506],
  'Nueva Pompeya':[-34.651,-58.418],
  'Núñez':[-34.545,-58.463],
  'Palermo':[-34.580,-58.425],
  'Parque Avellaneda':[-34.648,-58.477],
  'Parque Chacabuco':[-34.637,-58.437],
  'Parque Chas':[-34.585,-58.479],
  'Parque Patricios':[-34.637,-58.401],
  'Paternal':[-34.597,-58.468],
  'Puerto Madero':[-34.611,-58.362],
  'Recoleta':[-34.588,-58.393],
  'Retiro':[-34.591,-58.375],
  'Saavedra':[-34.554,-58.486],
  'San Cristóbal':[-34.624,-58.402],
  'San Nicolás':[-34.604,-58.381],
  'San Telmo':[-34.621,-58.373],
  'Vélez Sarsfield':[-34.632,-58.492],
  'Versalles':[-34.630,-58.521],
  'Villa Crespo':[-34.599,-58.443],
  'Villa del Parque':[-34.605,-58.490],
  'Villa Devoto':[-34.600,-58.514],
  'Villa General Mitre':[-34.610,-58.468],
  'Villa Lugano':[-34.679,-58.475],
  'Villa Luro':[-34.638,-58.502],
  'Villa Ortúzar':[-34.580,-58.468],
  'Villa Pueyrredón':[-34.581,-58.503],
  'Villa Real':[-34.619,-58.526],
  'Villa Riachuelo':[-34.691,-58.470],
  'Villa Santa Rita':[-34.614,-58.483],
  'Villa Soldati':[-34.663,-58.443],
  'Villa Urquiza':[-34.573,-58.488],
};
export const VEHICULOS=['Utilitario','Camión chico'];
// Valores iniciales; se cambian desde el backoffice.
export const TARIFAS={base0:50000,base1:80000,km:2000,incluidos:3,ayudante:30000,piso:10000,parada:0,comision:0};
/** Distancia estimada entre los centros de dos barrios, con un 35 % extra por el recorrido en calles. */
export function distancia(a,b){
  const [p,q]=[ZONAS[a],ZONAS[b]];
  const y=(p[0]-q[0])*111,x=(p[1]-q[1])*91.4;
  return Math.max(1,Math.round(Math.hypot(x,y)*1.35));
}
const entreBarrios=z=>z.slice(1).reduce((s,x,i)=>s+distancia(z[i],x),0);
/** "km" es la distancia real si se ubicaron todas las direcciones; si no, se estima entre barrios. Pasa por las paradas en orden. */
export function cotizar(p,t,km=entreBarrios([p.from_zone,...(p.stops??[]).map(s=>s.zone),p.to_zone])){
  const extra=Math.max(0,km-t.incluidos);
  const lines=[[`${VEHICULOS[p.vehicle]} (hasta ${t.incluidos} km)`,t['base'+p.vehicle]]];
  if(extra)lines.push([`${extra} km extra`,extra*t.km]);
  if(p.helper)lines.push(['Ayudante',t.ayudante]);
  if(p.stops?.length&&t.parada)lines.push([`${p.stops.length} ${p.stops.length>1?'paradas':'parada'}`,p.stops.length*t.parada]);
  if(p.floors)lines.push([`${p.floors} ${p.floors>1?'pisos':'piso'} por escalera`,p.floors*t.piso]);
  return{km,lines,total:Math.round(lines.reduce((s,l)=>s+l[1],0))};
}
