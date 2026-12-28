// Insignias y descuentos. Las insignias salen de los fletes entregados y las estrellas; no se guardan.
export const INCENTIVOS={activo:true,porcentaje:10,tope:50000};
const plural=(n,s)=>`${n} ${n===1?s:s+'s'}`;
/** Devuelve {insignias:[…], falta:'Te faltan 3 fletes para…'}. */
export function insignias(rol,{trips=0,stars=0,votes=0}){
  const M=rol==='chofer'?[[1,'Primer flete'],[10,'10 fletes'],[50,'50 fletes'],[100,'100 fletes']]:[[1,'Primer flete'],[5,'Cliente frecuente'],[20,'Cliente fiel']];
  const I=M.filter(([n])=>trips>=n).map(m=>m[1]),s=M.find(([n])=>trips<n),falta=[];
  if(rol==='chofer'&&votes>=5&&stars>=4.8)I.unshift('Chofer destacado');
  if(s)falta.push(`Te ${s[0]-trips>1?'faltan':'falta'} ${plural(s[0]-trips,'flete')} para "${s[1]}".`);
  if(rol==='chofer'&&!I.includes('Chofer destacado'))falta.push(votes<5?`Con ${plural(5-votes,'calificación').replace('calificacións','calificaciones')} más y un promedio de 4,8 sos "Chofer destacado".`:'Con un promedio de 4,8 sos "Chofer destacado".');
  return{insignias:I,falta:falta.join(' ')}}
