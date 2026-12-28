import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomInt,scrypt as _scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import pg from 'pg';
import {ZONAS,TARIFAS,cotizar} from './precio.js';
import {crearGeo,recta} from './geo.js';
import {simular,salida,retiro} from './simular.js';
import {DOCS,REQUERIDOS,CON_FECHA,CLASES,DIAS_CONTROL,DIAS_AVISO,EJEMPLO} from './validar.js';
import {INCENTIVOS,insignias} from './premios.js';
import {crearSitio,origen,robot,LEGALES} from './sitio.js';
import {FAQS,MENU,CASOS,decidir} from './bot.js';

pg.types.setTypeParser(20,Number);      // bigint
pg.types.setTypeParser(1700,Number);    // numeric
pg.types.setTypeParser(1082,s=>s);      // date, sin zona horaria
const scrypt=promisify(_scrypt);
const PAGINAS={'/':'Inicio','/cliente/':'App del cliente','/chofer/':'App del chofer','/seguir/':'Viaje compartido','/privacidad':'Privacidad','/terminos':'Términos','/arrepentimiento':'Arrepentimiento'};
const PARADAS=3,TIPOS=['Retirar','Entregar'],MIN_FAVORITOS=3;
const FRANJAS=['mañana','tarde'],PAGOS=['Efectivo','Transferencia'];
const TICKET={kind:['Mejora','Problema','Idea'],area:['Cliente','Chofer','Backoffice','General'],priority:['Alta','Media','Baja'],status:['Nuevo','En análisis','En desarrollo','Listo','Descartado']};

class Falla extends Error{constructor(code,msg){super(msg);this.code=code}}
const no=(code,msg)=>{throw new Falla(code,msg)};
const sha=s=>createHash('sha256').update(s).digest('hex');
export async function hashPass(p){const salt=randomBytes(16);return salt.toString('hex')+':'+(await scrypt(p,salt,32)).toString('hex')}
async function checkPass(p,h){const[s,k]=h.split(':');return timingSafeEqual(await scrypt(p,Buffer.from(s,'hex'),32),Buffer.from(k,'hex'))}

const text=(v,name,max,min=1)=>{if(typeof v!=='string'||v.trim().length<min)no(400,`Falta completar: ${name}.`);v=v.trim();if(v.length>max)no(400,`${name}: máximo ${max} caracteres.`);return v};
const int=(v,name,lo,hi)=>{v=Number(v);if(!Number.isInteger(v)||v<lo||v>hi)no(400,`${name}: valor no válido.`);return v};
const pick=(v,list,name)=>list.includes(v)?v:no(400,`${name}: valor no válido.`);
/** Celular argentino en 10 dígitos: acepta +54 9 11..., 011 15..., 11 1234-5678. */
export function phone(v){
  let d=String(v??'').replace(/\D/g,'');
  if(d.startsWith('54')&&d.length>10)d=d.slice(2);
  if(d.startsWith('9')&&d.length===11)d=d.slice(1);
  if(d.startsWith('0'))d=d.slice(1);
  if(d.length===12&&d.startsWith('1115'))d='11'+d.slice(4);
  return d.length===10?d:no(400,'Escribí un celular con código de área, por ejemplo 11 1234 5678.');
}
const pass=v=>typeof v==='string'&&v.length>=8&&v.length<=100?v:no(400,'La clave tiene que tener al menos 8 caracteres.');
const hoy=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Argentina/Buenos_Aires'});
const fecha=(v,name)=>{if(!/^\d{4}-\d\d-\d\d$/.test(v??'')||Number.isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)no(400,`${name}: fecha no válida.`);return v};

/** Foto JPEG en base64, de hasta 800 KB. */
const imagen=v=>{const d=Buffer.from(String(v??''),'base64');if(d.length<100||d.length>800e3||d[0]!==0xff||d[1]!==0xd8||d[2]!==0xff)no(400,'No pudimos usar esa foto. Probá con otra.');return d};
const conDescuento=(q,d)=>({...q,lines:d?[...q.lines,['Descuento por tu segundo flete',-d]]:q.lines,total:q.total-d});
function leerPedido(b){
  // El barrio sale de la dirección; solo llega elegido a mano si no se la pudo ubicar.
  const barrio=(v,n)=>v?pick(v,Object.keys(ZONAS),n):null;
  const p={from_zone:barrio(b.from_zone,'Barrio de retiro'),to_zone:barrio(b.to_zone,'Barrio de entrega'),
    vehicle:int(b.vehicle,'Vehículo',0,1),helper:b.helper===true,floors:int(b.floors??0,'Pisos',0,20),
    stops:(Array.isArray(b.stops)?b.stops:[]).map((s,i)=>({kind:pick(s?.kind,TIPOS,'Parada '+(i+1)),zone:barrio(s.zone,'Barrio de la parada '+(i+1))}))};
  if(p.stops.length>PARADAS)no(400,`Podés sumar hasta ${PARADAS} paradas.`);
  return p;
}

export async function createApp(db,{trustProxy=0,geo=crearGeo(),url='',legales={}}={}){
  const sitio=await crearSitio({url,legales});
  await db.query(await readFile(path.join(import.meta.dirname,'schema.sql'),'utf8'));
  await db.query(`insert into settings values('tarifas',$1) on conflict do nothing`,[TARIFAS]);
  if(!(await db.query('select 1 from settings where key=$1',['faqs_iniciales'])).rowCount){
    for(const f of FAQS)await db.query('insert into faqs(audience,question,keywords,answer) values($1,$2,$3,$4)',f);
    await db.query(`insert into settings values('faqs_iniciales','true')`)}
  const one=async(q,a,c=db)=>(await c.query(q,a)).rows[0],all=async(q,a,c=db)=>(await c.query(q,a)).rows;
  const tarifas=async()=>({...TARIFAS,...(await one(`select value from settings where key='tarifas'`)).value});
  async function tx(fn){const c=await db.connect();try{await c.query('begin');const r=await fn(c);await c.query('commit');return r}catch(e){await c.query('rollback');throw e}finally{c.release()}}
  const evento=(c,trip,status,user,note=null)=>c.query('insert into events(trip_id,status,user_id,note) values($1,$2,$3,$4)',[trip,status,user,note]);
  const pub=u=>({id:u.id,role:u.role,name:u.name,phone:u.phone,available:u.available,vehicle:u.vehicle,plate:u.plate});
  const REP=u=>`(select json_build_object('trips',r.trips,'stars',r.stars,'votes',r.votes) from reputation r where r.user_id=${u})`,FOTO=u=>`(select key from photos where user_id=${u})`;
  const yo=async u=>{const x=await one(`select ${REP('$1')} rep,${FOTO('$1')} photo`,[u.id]);return{...pub(u),...x,suspended:u.suspended,terms:!!u.terms_at,...insignias(u.role,x.rep??{})}};
  const incentivos=async()=>({...INCENTIVOS,...(await one(`select value from settings where key='incentivos'`))?.value});
  const habilitado=async(id,c=db)=>!!await one('select 1 from enabled_drivers where user_id=$1',[id],c);
  /** Estado de cada documento de un chofer: aprobado, en revisión, por vencer, vencido, rechazado o falta. */
  function legajo(L){const aviso=new Date(Date.now()+DIAS_AVISO*864e5).toLocaleDateString('en-CA',{timeZone:'America/Argentina/Buenos_Aires'});
    return REQUERIDOS.map(kind=>{const X=L.filter(d=>d.kind===kind),ok=X.find(d=>d.status==='Aprobado'),p=X.find(d=>d.status==='Pendiente'),r=X[0]?.status==='Rechazado'?X[0]:null;
      const vencido=ok?.expires&&ok.expires<hoy(),pronto=ok?.expires&&!vencido&&ok.expires<=aviso;
      return{kind,name:DOCS[kind],state:p?'En revisión':r?'Rechazado':vencido?'Vencido':pronto?'Por vencer':ok?'Aprobado':'Falta',expires:ok?.expires??null,note:r?.note??null,fecha:CON_FECHA.includes(kind)}})}
  const MES=`created_at>=date_trunc('month',now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires'`;
  /** Descuento del segundo flete: una sola vez por cliente y hasta agotar el tope del mes. */
  async function descuento(u,total,c=db){const i=await incentivos();if(!i.activo||!i.porcentaje)return 0;
    const x=await one(`select count(*) filter(where client_id=$1 and status=5) hechos,count(*) filter(where client_id=$1 and discount>0) usados,coalesce(sum(discount) filter(where ${MES}),0) mes from trips where cancelled_by is null`,[u.id],c);
    const d=Math.round(total*i.porcentaje/100);return+x.hechos===1&&+x.usados===0&&+x.mes+d<=i.tope?d:0}

  // Freno simple a los intentos de clave; alcanza para un solo servidor.
  const tries=new Map();
  setInterval(()=>{const t=Date.now();for(const[k,v]of tries)if(v.until<t)tries.delete(k)},60e3).unref();
  function limit(key,max){const t=Date.now(),v=tries.get(key);if(!v||v.until<t){tries.set(key,{n:1,until:t+15*60e3});return}
    if(++v.n>max)no(429,'Demasiados intentos. Probá de nuevo en 15 minutos.')}
  async function login(u){const token=randomBytes(32).toString('base64url');
    await db.query(`delete from sessions where expires_at<now()`);
    await db.query(`insert into sessions values($1,$2,now()+interval '30 days')`,[sha(token),u.id]);return{token,user:pub(u)}}

  const SIN_BLOQUEO=(a,b)=>`not exists(select 1 from blocks b where (b.user_id=${a} and b.blocked_id=${b}) or (b.user_id=${b} and b.blocked_id=${a}))`;
  /** Durante los primeros minutos un pedido lo ven solo los choferes favoritos del cliente. */
  const EN_TURNO=d=>`(t.first_until is null or t.first_until<now() or exists(select 1 from favorites f where f.client_id=t.client_id and f.driver_id=${d}))`;
  /** Favoritos de un cliente que hoy pueden tomar un pedido suyo. */
  const FAVORITOS=(cliente,vehiculo)=>`select f.driver_id from favorites f join users d on d.id=f.driver_id join enabled_drivers e on e.user_id=d.id where f.client_id=${cliente} and d.active and d.available and d.vehicle>=${vehiculo} and ${SIN_BLOQUEO('f.client_id','d.id')}`;
  const enPrueba=async()=>!!await one(`select 1 from settings where key='prueba'`);
  const simulando=async()=>(await one(`select value from settings where key='simular'`))?.value===true;
  const DETALLE=`select t.id,t.client_id,t.driver_id,t.status,t.cancelled_by,t.cancel_reason,t.from_zone,t.from_addr,t.to_zone,t.to_addr,t.items,t.vehicle,t.helper,t.floors,t.pay,t.day,t.slot,t.km,t.lines,t.total,t.discount,t.refunded_at,t.fee_pct,t.stars,t.client_stars,t.created_at,
    t.stops,case when t.status=0 and t.cancelled_by is null and t.first_until>now() then t.first_until end first_until,t.from_lat,t.from_lon,t.to_lat,t.to_lon,case when t.status<5 and t.cancelled_by is null then t.route end route,case when t.status in(1,2) and t.cancelled_by is null then t.approach end approach,
    case when t.status between 2 and 4 and t.cancelled_by is null and d.lat is not null then json_build_object('lat',d.lat,'lon',d.lon,'at',d.loc_at,'moving',d.moving) end driver_loc,
    ${REP('t.client_id')} client_rep,${REP('t.driver_id')} driver_rep,${FOTO('t.driver_id')} driver_photo,c.name client_name,c.phone client_phone,d.name driver_name,d.phone driver_phone,d.plate driver_plate,d.vehicle driver_vehicle,
    (select coalesce(json_agg(json_build_object('status',e.status,'note',e.note,'at',e.at) order by e.id),'[]') from events e where e.trip_id=t.id) events,
    (select coalesce(json_agg(json_build_object('id',m.id,'name',u.name,'role',u.role,'body',m.body,'at',m.at) order by m.id),'[]') from messages m join users u on u.id=m.user_id where m.trip_id=t.id) messages
    from trips t join users c on c.id=t.client_id left join users d on d.id=t.driver_id`;
  /** "codigo" es la expresión que dice quién ve el código de retiro; al chofer nunca se le manda. */
  const FOTOS=(t,extra='')=>`(select coalesce(json_agg(json_build_object('stage',p.stage,'key',p.key,'at',p.at) order by p.id),'[]') from trip_photos p where p.trip_id=${t} ${extra})`;
  const guardarFoto=(c,trip,stage,d)=>c.query('insert into trip_photos(trip_id,stage,key,data) values($1,$2,$3,$4)',[trip,stage,randomBytes(18).toString('base64url'),d]);
  const viajes=async(q,a,codigo='null')=>{const L=(await all(DETALLE.replace('select t.id,',`select ${codigo} code,${FOTOS('t.id')} photos,t.id,`)+q,a)).map(t=>({...t,driver_insignias:t.driver_rep?insignias('chofer',t.driver_rep).insignias:[]}));return await simulando()?L.map(t=>simular(t)):L};
  const CHAT=`(select coalesce(json_agg(x order by x.id),'[]') from (select m.id,m.body,m.at,m.options,coalesce(a.name,'Asistente') "name",coalesce(a.role,'bot') "role" from support_messages m left join users a on a.id=m.author_id where m.user_id=u.id order by m.id desc limit 200) x)`;
  const IDEAS=`select i.*,k.id ticket,k.status ticket_status,u.name,u.role from ideas i join users u on u.id=i.user_id left join tickets k on k.idea_id=i.id`;
  const FAQ=`select id,question,keywords,answer from faqs where active and audience in('Todos',$1) order by id`,publico=u=>u.role==='chofer'?'Chofer':'Cliente';
  const faq=b=>[pick(b.audience,['Todos','Cliente','Chofer'],'Para quién'),text(b.question,'Pregunta',120),text(b.keywords,'Palabras clave',400),text(b.answer,'Respuesta',1000),b.active===true];
  const ticket=b=>[text(b.title,'Título',120),b.detail?text(b.detail,'Detalle',3000):'',...['kind','area','priority','status'].map(k=>pick(b[k],TICKET[k],'Ticket'))],enCamino=new Set();
  // Quien sugiere ve si se aceptó; una descartada le figura como enviada.
  const ayuda=async u=>({ideas:(await all(IDEAS+' where i.user_id=$1 order by i.id desc limit 50',[u.id])).map(({id,body,status,ticket_status,created_at})=>({id,body,created_at,state:status!=='Aceptada'||ticket_status==='Descartado'?'Enviada':{'En desarrollo':'En desarrollo',Listo:'Ya está en la app'}[ticket_status]??'Aceptada'})),
    support:{messages:(await one(`select ${CHAT} m from users u where id=$1`,[u.id])).m}});
  /** Completa los datos que una respuesta puede llevar entre llaves. */
  async function completar(txt){
    const r=await tarifas(),$=n=>'$'+n.toLocaleString('es-AR');
    return txt.replaceAll('{comision}',r.comision).replaceAll('{tarifas}',()=>`Utilitario desde ${$(r.base0)} y camión chico desde ${$(r.base1)}, con ${r.incluidos} km incluidos. Cada km extra suma ${$(r.km)}, el ayudante ${$(r.ayudante)} y cada piso por escalera ${$(r.piso)}. Ves el total antes de confirmar.`)}

  /* ---- Bot: cada acción contesta algo y, si puede, resuelve el problema en el momento. ---- */
  const op=(t,a,trip)=>trip?{t,a,trip}:{t,a},VOLVER=op('Ver opciones','menu');
  function bot(c,u){
    const decir=(txt,opts=[VOLVER])=>c.query('insert into support_messages(user_id,body,options) values($1,$2,$3)',[u.id,txt,JSON.stringify(opts)]);
    const paso=p=>c.query('update users set support_step=$2 where id=$1',[u.id,p?JSON.stringify(p):null]);
    const fletes=(...st)=>all(`select t.*,d.name driver_name,d.loc_at,d.lat,k.name client_name from trips t left join users d on d.id=t.driver_id join users k on k.id=t.client_id
      where t.${u.role==='chofer'?'driver_id':'client_id'}=$1 and t.cancelled_by is null and t.status=any($2) order by t.status desc,t.id desc limit 5`,[u.id,st],c);
    const nom=t=>`${t.id}, ${t.from_zone} a ${t.to_zone}`,menu=MENU[u.role].map(([t,a])=>op(t,a));
    async function caso(kind,trip,detail){const y=await one('select id from cases where user_id=$1 and kind=$2 and trip_id is not distinct from $3 and resolved_at is null',[u.id,kind,trip??null],c);
      if(y){await c.query(`update cases set detail=left(detail||E'\\n'||$2,4000) where id=$1`,[y.id,detail]);return y.id}
      return(await one('insert into cases(user_id,trip_id,kind,detail) values($1,$2,$3,$4) returning id',[u.id,trip??null,kind,detail],c)).id}
    /** Pide elegir un flete si hay varios; con uno solo sigue directo. */
    async function elegir(L,a,trip,vacio,seguir){if(!L.length)return decir(vacio,menu);const t=trip?L.find(x=>x.id===trip):L.length===1?L[0]:null;
      return t?seguir(t):decir('¿Cuál de estos?',[...L.map(x=>op('Pedido '+nom(x),a,x.id)),VOLVER])}
    const contar=async(kind,t,txt)=>{await paso({kind:CASOS[kind],trip:t?.id??null});return decir(txt,[op('No, volver','menu')])};
    /** Devuelve el flete a la lista de pedidos nuevos, sin el chofer que lo tenía. */
    async function liberar(t,nota){await c.query('update trips set status=0,driver_id=null,approach=null where id=$1',[t.id]);await c.query('insert into rejections values($1,$2) on conflict do nothing',[t.id,t.driver_id]);await evento(c,t.id,0,u.id,nota)}
    const bloquear=async(id,...st)=>{const t=id&&await mio(id,u,c,'for update');return t&&!t.cancelled_by&&st.includes(t.status)?t:null},cambio=()=>decir('Ese pedido cambió mientras hablábamos. Elegí de nuevo.',menu);
    const A={
      menu:()=>decir('¿En qué te ayudo? Elegí una opción o escribime.',menu),
      gracias:()=>decir('¡De nada! Si necesitás algo más, escribime.'),
      preguntas:async()=>decir('Estas son las más comunes:',[...(await all(FAQ,[publico(u)],c)).map(f=>({t:f.question,faq:f.id})),VOLVER]),
      flete:async trip=>elegir(await fletes(0,1,2,3,4),'flete',trip,'No tenés fletes en curso.',t=>decir([`Tu pedido ${t.id} está buscando chofer.`,`${t.driver_name} aceptó tu pedido ${t.id} y todavía no salió.`,`${t.driver_name} va en camino a retirar tu pedido ${t.id}.`,`${t.driver_name} está cargando tu pedido ${t.id}.`,`${t.driver_name} está llevando tu pedido ${t.id} a la entrega.`][t.status]+' Abrilo en "Mis pedidos" para ver el mapa y el teléfono.',[...t.status===1||t.status===2?[op('Demora mucho','demora',t.id)]:[],...t.status<2?[op('Cancelar este pedido','cancelar',t.id)]:[],VOLVER])),
      cancelar:async trip=>elegir(await fletes(0,1,2,3,4),'cancelar',trip,'No tenés pedidos para cancelar.',t=>t.status<2?decir(`¿Cancelo el pedido ${nom(t)}? No tiene costo.`,[op('Sí, cancelar','cancelar_si',t.id),op('No, volver','menu')])
        :contar('cancelar',t,`${t.driver_name} ya está con tu pedido, así que no puedo cancelarlo solo. Llamalo desde el pedido para frenarlo ahora. Si querés dejarlo registrado, contame el motivo.`)),
      cancelar_si:async trip=>{const t=await bloquear(trip,0,1);if(!t)return cambio();await c.query(`update trips set cancelled_by='cliente',cancel_reason='Cancelado desde el chat' where id=$1`,[t.id]);await evento(c,t.id,null,u.id,'Cancelado por el cliente desde el chat');return decir(`Listo, cancelé el pedido ${t.id}.`)},
      demora:async trip=>elegir(await fletes(0,1,2),'demora',trip,'No tenés ningún flete esperando al chofer.',t=>t.status===0?decir(`El pedido ${t.id} todavía no tiene chofer. Sigue visible para todos los disponibles. Podés esperar o cancelarlo sin costo.`,[op('Cancelar este pedido','cancelar',t.id),VOLVER])
        :t.status===1?decir(`${t.driver_name} aceptó el pedido ${t.id} y todavía no salió. Podés llamarlo desde el pedido, o busco otro chofer ahora.`,[op('Buscar otro chofer','otro_chofer',t.id),op('Cancelar este pedido','cancelar',t.id),VOLVER])
        :contar('demora',t,`${t.driver_name} ya salió hacia el retiro. ${t.lat&&t.loc_at?`Su última ubicación es de hace ${Math.max(1,Math.round((Date.now()-t.loc_at)/60e3))} min y la ves en el mapa del pedido.`:'No está compartiendo su ubicación; llamalo desde el pedido.'} Si no responde, contame qué pasa y lo registro.`)),
      otro_chofer:async trip=>{const t=await bloquear(trip,1);if(!t)return cambio();await liberar(t,'El cliente pidió otro chofer');return decir(`Listo. Tu pedido ${t.id} ya está visible para los demás choferes, con el mismo precio.`,[op('¿Dónde está mi flete?','flete',t.id),VOLVER])},
      soltar:async trip=>elegir(await fletes(1,2,3,4),'soltar',trip,'No tenés fletes en curso.',t=>t.status<3?decir(`¿Libero el pedido ${nom(t)}? Otro chofer lo va a poder tomar y vos no lo vas a ver más.`,[op('Sí, liberar','soltar_si',t.id),op('No, volver','menu')])
        :contar('soltar',t,`Ya tenés la carga del pedido ${t.id}, así que no puedo pasarlo a otro chofer. Avisale a ${t.client_name} desde el pedido y contame qué pasó para registrarlo.`)),
      soltar_si:async trip=>{const t=await bloquear(trip,1,2);if(!t)return cambio();await liberar(t,'El chofer liberó el flete');return decir(`Listo, liberé el pedido ${t.id}. Ya lo pueden tomar otros choferes.`)},
      ausente:async trip=>elegir(await fletes(1,2,3,4),'ausente',trip,'No tenés fletes en curso.',t=>contar('ausente',t,`Llamá a ${t.client_name} y escribile por WhatsApp desde el pedido. Esperá unos 15 minutos. Si sigue sin aparecer, contame qué pasó y lo registro.${t.status<3?' También podés liberar el flete con "No puedo hacer un flete".':''}`)),
      dano:async trip=>elegir(await fletes(1,2,3,4,5),'dano',trip,'No encontré fletes tuyos.',t=>contar('dano',t,`Es sobre el pedido ${nom(t)}. Sacale fotos a lo dañado y guardalas. Ahora contame qué pasó y qué falta o se rompió, y lo registro.`)),
      otro:()=>contar('otro',null,'Contame el problema en un mensaje, con todos los datos que puedas, y lo registro ahora.'),
      registrar:async()=>{const m=await one('select body from support_messages where user_id=$1 and author_id=$1 and body<>all($2) order by id desc limit 1',[u.id,['Registrar un caso']],c);if(!m)return A.otro();const n=await caso(CASOS.otro,null,m.body);return decir(`Listo, lo registré como caso ${n}. No hace falta que esperes acá: cuando se resuelva, lo vas a ver en este chat.`)}};
    return{decir,paso,caso,A};
  }
  const vivo=t=>t.status<5&&!t.cancelled_by;
  /** Trae el flete solo si la persona puede verlo. */
  async function mio(id,u,c=db,lock=''){
    const t=await one(`select * from trips where id=$1 ${lock}`,[int(id,'Pedido',1,2**31)],c);
    if(!t||(u.role==='cliente'&&t.client_id!==u.id)||(u.role==='chofer'&&t.driver_id!==u.id))no(404,'No encontramos ese pedido.');
    return t}
  async function estado(u){
    if(u.role==='cliente')return{user:await yo(u),...await ayuda(u),lugares:await all('select id,name,addr,unit from places where user_id=$1 order by name',[u.id]),favoritos:await all(`select d.id,d.name,${FOTO('d.id')} photo,${REP('d.id')} rep from favorites f join users d on d.id=f.driver_id where f.client_id=$1 and d.active order by d.name`,[u.id]),trips:await viajes(' where t.client_id=$1 order by t.id desc limit 30',[u.id],'t.share_key,case when t.status between 1 and 2 and t.cancelled_by is null then t.code end')};
    if(u.role==='chofer'){
      // Antes de aceptar se muestran los barrios, no las direcciones ni los datos del cliente.
      const ok=await habilitado(u.id),L=await all('select kind,expires,status,note from documents where user_id=$1 order by id desc',[u.id]);
      const offers=u.available&&ok?await all(`select id,from_zone,to_zone,items,vehicle,helper,floors,pay,day,slot,km,total,fee_pct,${REP('t.client_id')} client_rep,stops,exists(select 1 from favorites f where f.client_id=t.client_id and f.driver_id=$1) favorito,${FOTOS('t.id',"and p.stage='carga'")} photos from trips t
        where status=0 and cancelled_by is null and vehicle<=$2 and not exists(select 1 from rejections r where r.trip_id=t.id and r.driver_id=$1) and ${SIN_BLOQUEO('t.client_id','$1')} and ${EN_TURNO('$1')} order by day nulls first,id`,[u.id,u.vehicle]):[];
      return{user:{...await yo(u),available:u.available&&ok,enabled:ok},documentos:legajo(L),clases:CLASES[u.vehicle],
        reintegro:+(await one(`select coalesce(sum(discount),0) n from trips where driver_id=$1 and status=5 and cancelled_by is null and refunded_at is null`,[u.id])).n,...await ayuda(u),offers:offers.map(o=>({...o,stops:o.stops.map(s=>({kind:s.kind,zone:s.zone,c:ZONAS[s.zone]})),from_c:ZONAS[o.from_zone],to_c:ZONAS[o.to_zone]})),trips:await viajes(' where t.driver_id=$1 order by t.id desc limit 50',[u.id]),
        totals:await one(`select count(*) n,coalesce(sum(total*(1-fee_pct/100)),0) net from trips where driver_id=$1 and status=5 and cancelled_by is null`,[u.id])}}
    const docs=(await all('select id,user_id,kind,expires,category,status,note,at from documents order by id desc')).map(x=>({...x,name:DOCS[x.kind]}));
    return{user:pub(u),prueba:await enPrueba(),incentivos:{...await incentivos(),mes:+(await one(`select coalesce(sum(discount),0) n from trips where cancelled_by is null and ${MES}`)).n,
        deudas:await all(`select d.id,d.name,d.phone,count(*)::int n,sum(t.discount)::int total from trips t join users d on d.id=t.driver_id where t.status=5 and t.cancelled_by is null and t.discount>0 and t.refunded_at is null group by d.id order by total desc`)},simular:await simulando(),trips:await viajes(` where (t.status<5 and t.cancelled_by is null) or t.id in(select id from trips order by id desc limit 200) order by t.id desc`,undefined,'t.code'),
      drivers:(await all(`select id,name,phone,vehicle,plate,insured_until,active,available,suspended,exists(select 1 from enabled_drivers e where e.user_id=users.id) enabled,${REP('users.id')} rep,${FOTO('users.id')} photo from users where role='chofer' order by name`)).map(d=>{const L=docs.filter(x=>x.user_id===d.id);
        return{...d,available:d.available&&d.enabled,...insignias('chofer',d.rep??{}),documentos:legajo(L),revisar:L.filter(x=>x.status==='Pendiente').reverse(),aprobados:L.filter(x=>x.status==='Aprobado'&&x.kind!=='control').reverse()}}),
      suspendidos:await all(`select id,name,phone,suspended from users where role='cliente' and suspended is not null order by name`),rates:await tarifas(),
      ideas:await all(IDEAS+` order by i.status='Pendiente' desc,i.id desc limit 400`),
      support:await all(`select u.id,u.name,u.phone,u.role,${CHAT} messages,(select coalesce(json_agg(k order by k.id desc),'[]') from cases k where k.user_id=u.id) cases,(select count(*) from cases k where k.user_id=u.id and resolved_at is null) abiertos
        from users u join (select user_id,max(id) last from support_messages group by 1 order by 2 desc limit 200) l on l.user_id=u.id order by exists(select 1 from cases k where k.user_id=u.id and resolved_at is null) desc,l.last desc`),
      faqs:await all('select * from faqs order by id'),analitica:await analitica(),
      solicitudes:await all('select * from requests order by resolved_at is null desc,id desc limit 200'),
      tickets:await all(`select k.*,u.name from_name,u.role from_role,i.body idea from tickets k left join ideas i on i.id=k.idea_id left join users u on u.id=i.user_id order by k.id desc limit 500`),
      totals:await one(`select count(*) n,coalesce(sum(total),0) billed from trips where status=5 and cancelled_by is null`)}}

  const datosChofer=b=>({name:text(b.name,'Nombre',80),phone:phone(b.phone),vehicle:int(b.vehicle,'Vehículo',0,1),plate:text(b.plate,'Patente',12).toUpperCase()});
  /** Busca por calles el camino del auto simulado hasta el retiro. Mientras tanto va en línea recta. */
  function caminoSimulado(t){const[a,b]=[salida(t),retiro(t)].map(([lat,lon])=>({lat,lon}));
    geo.ruta(a,b).then(r=>r&&db.query('update trips set approach=$2 where id=$1 and status=2',[t.id,JSON.stringify(r)])).catch(e=>console.error('Mapa:',e.message))}
  const repetido=e=>{if(e.code==='23505'&&e.constraint==='users_role_phone_key')no(409,'Ya hay una cuenta con ese celular.');throw e};
  /** Reglas para entregar un flete a un chofer. */
  async function dar(c,t,driver,by){
    const d=await one(`select * from users where id=$1 and role='chofer' and active`,[driver],c);
    if(!d)no(404,'No encontramos a ese chofer.');
    if(!await habilitado(d.id,c))no(409,by===d.id?'Tu cuenta todavía no está habilitada. Mirá tus documentos.':'Ese chofer no está habilitado. Revisá sus documentos.');
    if(!await one(`select 1 where ${SIN_BLOQUEO('$1::bigint','$2::bigint')}`,[t.client_id,d.id],c))no(409,'El cliente y el chofer están bloqueados entre sí.');
    if(d.vehicle<t.vehicle)no(409,'El vehículo de ese chofer es chico para este pedido.');
    await c.query('update trips set driver_id=$2,status=1 where id=$1',[t.id,d.id]);
    await evento(c,t.id,1,by,'Chofer: '+d.name)}

  /** Ubica las direcciones y las paradas, completa sus barrios en "p" y busca el recorrido. Si algo falla, el pedido sigue y el precio se estima entre barrios. */
  async function trazar(b,p,u){const r={from:null,to:null,ruta:null,km:undefined};
    const dir=k=>typeof b[k]==='string'&&b[k].trim()&&b[k].length<=120;const paradas=p.stops.map((s,i)=>({s,addr:b.stops[i].addr})).filter(x=>typeof x.addr==='string'&&x.addr.trim()&&x.addr.length<=120);if(!dir('from_addr')&&!dir('to_addr')&&!paradas.length)return r;
    limit('geo'+u.id,150);
    try{r.from=dir('from_addr')?await geo.ubicar(b.from_addr,p.from_zone):null;r.to=dir('to_addr')?await geo.ubicar(b.to_addr,p.to_zone):null;
      for(const k of['from','to'])if(r[k]?.zona)p[k+'_zone']=r[k].zona;
      for(const{s,addr}of paradas){const x=await geo.ubicar(addr,s.zone);if(x){s.punto=x;if(x.zona)s.zone=x.zona}}
      const P=[r.from,...p.stops.map(s=>s.punto),r.to];
      if(P.every(Boolean)){r.km=Math.max(1,Math.round(P.slice(1).reduce((n,x,i)=>n+recta(P[i],x),0)*1.35));r.ruta=await geo.ruta(...P);if(r.ruta)r.km=Math.max(1,Math.round(r.ruta.km))}
    }catch(e){console.error('Mapa:',e.message)}
    return r}

  /** Campo que las personas no ven: si viene completo, lo llenó un programa. */
  const trampa=b=>{if(b.web)no(400,'No pudimos enviar el formulario. Probá de nuevo.')};
  // Se junta en memoria y se guarda cada tanto, para no escribir en la base con cada visita.
  let visitas=new Map();
  const contar=(page,source)=>{const k=hoy()+'|'+page+'|'+source;visitas.set(k,(visitas.get(k)??0)+1)};
  async function guardarVisitas(){const L=[...visitas].map(([k,n])=>[...k.split('|'),n]);visitas=new Map();if(!L.length)return;
    await db.query('insert into visits select * from unnest($1::date[],$2::text[],$3::text[],$4::int[]) on conflict(day,page,source) do update set n=visits.n+excluded.n',[0,1,2,3].map(i=>L.map(x=>x[i])))}
  const reloj=setInterval(()=>guardarVisitas().catch(e=>console.error('Visitas:',e.message)),30e3).unref();
  async function analitica(){await guardarVisitas();const N=t=>`(select count(*)::int from ${t})`,D=dias=>`(now()-interval '${dias} days')`;
    const total=dias=>one(`select coalesce(sum(n) filter(where page='Inicio'),0)::int inicio,coalesce(sum(n) filter(where page='App del cliente'),0)::int app,coalesce(sum(n) filter(where page='Viaje compartido'),0)::int compartidos,
      ${N(`users where role='cliente' and created_at>${D(dias)}`)} cuentas,${N(`trips where created_at>${D(dias)}`)} pedidos,${N(`events where status=5 and at>${D(dias)}`)} entregados from visits where day>$1::date-${dias}`,[hoy()]);
    return{d7:await total(7),d30:await total(30),origenes:await all(`select source,sum(n)::int n from visits where day>$1::date-30 and page in('Inicio','App del cliente') group by 1 order by 2 desc`,[hoy()])}}

  // [método, ruta, roles (null = pública), función]
  const R=[
  ['GET','/api/zonas',null,async()=>({zones:Object.keys(ZONAS),today:hoy()})],
  ['POST','/api/registro',null,async({b,ip})=>{trampa(b);limit('reg'+ip,20);
    const n=text(b.name,'Nombre',80),ph=phone(b.phone),h=await hashPass(pass(b.password));
    return login(await one(`insert into users(role,name,phone,pass,terms_at) values('cliente',$1,$2,$3,case when $4 then now() end) returning *`,[n,ph,h,b.acepta===true]).catch(repetido))}],
  ['POST','/api/ingreso',null,async({b,ip})=>{const role=pick(b.role,['cliente','chofer','admin'],'Cuenta'),ph=phone(b.phone);
    limit('ip'+ip,60);limit(role+ph,10);
    const u=await one('select * from users where role=$1 and phone=$2 and active',[role,ph]);
    if(!u||!await checkPass(String(b.password??'').slice(0,100),u.pass))no(401,'El celular o la clave no coinciden.');
    tries.delete(role+ph);return login(u)}],
  ['POST','/api/aceptar','*',async({u})=>{await db.query('update users set terms_at=coalesce(terms_at,now()) where id=$1',[u.id]);return{}}],
  // Arrepentimiento y baja: sin ingresar, con un código en el momento (resolución publicada en el Boletín Oficial el 4/9/2025).
  ['POST','/api/arrepentimiento',null,async({b,ip})=>{trampa(b);limit('arr'+ip,10);const kind=pick(b.kind,['Arrepentimiento','Baja'],'Qué necesitás'),ph=phone(b.phone);
    const x=[kind,ph,b.pedido?text(b.pedido,'Número de pedido',10):null,b.detail?text(b.detail,'Comentario',500):''],codigo=kind[0]+'-'+randomBytes(4).toString('hex').toUpperCase();
    await db.query('insert into requests(kind,phone,trip,detail,code) values($1,$2,$3,$4,$5)',[...x,codigo]);return{codigo}}],
  ['POST','/api/arrepentimiento/:id/resolver','admin',async({id})=>{await db.query('update requests set resolved_at=now() where id=$1 and resolved_at is null',[int(id,'Pedido',1,2**31)]);return{}}],
  ['POST','/api/salir','*',async({token})=>{await db.query('delete from sessions where token_hash=$1',[sha(token)]);return{}}],
  ['GET','/api/estado','*',({u})=>estado(u)],
  ['POST','/api/clave','*',async({u,b,token})=>{limit('clave'+u.id,10);
    if(!await checkPass(String(b.current??'').slice(0,100),u.pass))no(401,'La clave actual no coincide.');
    await db.query('update users set pass=$2 where id=$1',[u.id,await hashPass(pass(b.password))]);
    await db.query('delete from sessions where user_id=$1 and token_hash<>$2',[u.id,sha(token)]);return{}}],
  ['POST','/api/direcciones','cliente',async({b,u})=>{limit('dir'+u.id,400);return{sugerencias:await geo.sugerir(text(b.q,'Dirección',120)).catch(e=>{console.error('Direcciones:',e.message);return[]})}}],
  ['POST','/api/cotizar','cliente',async({b,u})=>{const p=leerPedido(b),g=await trazar(b,p,u);const lugares={from:g.from,to:g.to,stops:p.stops.map(s=>s.punto??null)};if(!p.from_zone||!p.to_zone||p.stops.some(s=>!s.zone))return{total:null,...lugares};
    const q=cotizar(p,await tarifas(),g.km);return{...conDescuento(q,await descuento(u,q.total)),...lugares,route:g.ruta?.linea??null,min:g.ruta?.min??null}}],
  ['POST','/api/pedidos','cliente',async({u,b})=>{
    const p=leerPedido(b),piso=v=>v?', '+text(v,'Piso o depto',40):'',fa=text(b.from_addr,'Desde',120)+piso(b.from_unit),ta=text(b.to_addr,'Hasta',120)+piso(b.to_unit),it=text(b.items,'Qué llevamos',300),pay=pick(b.pay,PAGOS,'Pago');
    const paradas=p.stops.map((_,i)=>text(b.stops[i].addr,'Dirección de la parada '+(i+1),120)+piso(b.stops[i].unit)),day=b.day?fecha(b.day,'Día'):null,slot=day?pick(b.slot,FRANJAS,'Horario'):null;
    if(day&&day<hoy())no(400,'El día ya pasó.');
    if(u.suspended)no(403,'Tu cuenta está suspendida. Escribinos desde Ayuda.');
    const fotos=(Array.isArray(b.fotos)?b.fotos:[]).map(x=>imagen(x));if(fotos.length>4)no(400,'Podés subir hasta 4 fotos.');
    if(b.permitido!==true)no(400,'Confirmá que no llevás cargas prohibidas.');
    const r=await tarifas(),g=await trazar(b,p,u);if(!p.from_zone||!p.to_zone||p.stops.some(s=>!s.zone))no(400,'No ubicamos una de las direcciones. Elegila de la lista o indicá el barrio.');
    const q=cotizar(p,r,g.km);
    // Si cambiaron las tarifas mientras completaba el pedido, tiene que ver el precio nuevo antes de confirmar.
    return tx(async c=>{
      // Un pedido a la vez: el tope mensual de descuentos se controla con los de todos.
      await c.query('select 1 from users where id=$1 for update',[u.id]);await c.query(`select pg_advisory_xact_lock(hashtext('descuentos'))`);
      const des=await descuento(u,q.total,c);if(b.total!==q.total-des)no(409,'El precio se actualizó. Revisalo y confirmá de nuevo.');
      if((await one('select count(*) n from trips where client_id=$1 and status<5 and cancelled_by is null',[u.id],c)).n>=5)no(409,'Ya tenés 5 pedidos en curso.');
      const t=await one(`insert into trips(client_id,from_zone,from_addr,to_zone,to_addr,items,vehicle,helper,floors,pay,day,slot,km,lines,total,fee_pct,from_lat,from_lon,to_lat,to_lon,route,discount,code,stops,first_until)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,case when exists(${FAVORITOS('$1::bigint','$7::smallint')}) then now()+interval '${MIN_FAVORITOS} minutes' end) returning id`,[u.id,p.from_zone,fa,p.to_zone,ta,it,p.vehicle,p.helper,p.floors,pay,day,slot,q.km,JSON.stringify(q.lines),q.total,r.comision,g.from?.lat,g.from?.lon,g.to?.lat,g.to?.lon,g.ruta?JSON.stringify(g.ruta.linea):null,des,String(randomInt(1e4)).padStart(4,'0'),
          JSON.stringify(p.stops.map((s,i)=>({kind:s.kind,zone:s.zone,addr:paradas[i],lat:s.punto?.lat??null,lon:s.punto?.lon??null,done_at:null})))],c);
      for(const d of fotos)await guardarFoto(c,t.id,'carga',d);
      await evento(c,t.id,0,u.id);return t})}],
  ['POST','/api/pedidos/:id/aceptar','chofer',({u,id})=>tx(async c=>{
    const t=await one('select * from trips where id=$1 for update',[int(id,'Pedido',1,2**31)],c);
    if(!t||t.status!==0||t.cancelled_by)no(409,'Ese pedido ya no está disponible.');
    if(!await one(`select 1 from trips t where id=$1 and ${EN_TURNO('$2')}`,[t.id,u.id],c))no(409,'Ese pedido lo ven primero los choferes favoritos del cliente. Probá en unos minutos.');
    if(!u.available)no(409,'Activá la disponibilidad para aceptar pedidos.');
    await dar(c,t,u.id,u.id);return{}})],
  ['POST','/api/pedidos/:id/rechazar','chofer',async({u,id})=>{await db.query('insert into rejections select id,$2 from trips where id=$1 and status=0 on conflict do nothing',[int(id,'Pedido',1,2**31),u.id]);
    // Si ya no queda ningún favorito por contestar, lo ven los demás sin esperar.
    await db.query(`update trips t set first_until=null where id=$1 and status=0 and first_until>now() and not exists(${FAVORITOS('t.client_id','t.vehicle')} and not exists(select 1 from rejections r where r.trip_id=t.id and r.driver_id=d.id))`,[int(id,'Pedido',1,2**31)]);return{}}],
  // El chofer marca cada parada del recorrido. "n" es su posición, desde 0.
  ['POST','/api/pedidos/:id/parada','chofer',({u,id,b})=>tx(async c=>{const t=await mio(id,u,c,'for update'),n=t.stops.findIndex(s=>!s.done_at);
    if(!vivo(t)||t.status!==4||n<0||n!==b.n)no(409,'El pedido cambió. Revisá el estado.');
    t.stops[n].done_at=new Date().toISOString();await c.query('update trips set stops=$2 where id=$1',[t.id,JSON.stringify(t.stops)]);await evento(c,t.id,null,u.id,`Parada ${n+1} lista`);return{}})],
  // "from" evita que un doble toque adelante dos pasos.
  ['POST','/api/pedidos/:id/avanzar','chofer',({u,id,b})=>tx(async c=>{
    const t=await mio(id,u,c,'for update');if(!vivo(t)||t.status!==b.from)no(409,'El pedido cambió. Revisá el estado.');
    // El cliente le dicta el código al chofer cuando llega: confirma que es el flete correcto.
    if(t.status===2&&t.code){limit('cod'+t.id,8);if(String(b.code??'').trim()!==t.code)no(400,'El código no coincide. Pedíselo al cliente: lo ve en su pedido.')}
    await c.query('update trips set status=status+1 where id=$1',[t.id]).catch(e=>{if(e.constraint==='one_running')no(409,'Terminá primero el flete que tenés en marcha.');throw e});
    // Al salir con la carga y al entregar se saca una foto. Si no se pudo, queda anotado.
    let nota=null;if(t.status>2){if(b.foto)await guardarFoto(c,t.id,t.status===3?'retiro':'entrega',imagen(b.foto));else nota='Sin foto'}
    await evento(c,t.id,t.status+1,u.id,nota);if(t.status===4)await c.query('update users set lat=null,lon=null,loc_at=null,moving=null where id=$1',[u.id]);
    if(t.status===1&&await simulando())caminoSimulado(t);return{}})],
  ['POST','/api/pedidos/:id/cancelar',['cliente','admin'],({u,id,b})=>tx(async c=>{
    const t=await mio(id,u,c,'for update');if(!vivo(t))no(409,'Ese pedido ya terminó.');
    if(u.role==='cliente'&&t.status>1)no(409,'El chofer ya está en camino. Escribile a soporte por el chat.');
    const why=b.reason?text(b.reason,'Motivo',200):null;
    await c.query('update trips set cancelled_by=$2,cancel_reason=$3 where id=$1',[t.id,u.role,why]);
    await evento(c,t.id,null,u.id,'Cancelado por '+(u.role==='admin'?'soporte':'el cliente')+(why?': '+why:''));return{}})],
  // Enlace para que otra persona siga el flete. "no" lo apaga, y uno nuevo cambia la dirección.
  ['POST','/api/pedidos/:id/compartir','cliente',async({u,id,b})=>{const t=await mio(id,u);limit('com'+u.id,30);if(!b.no&&!vivo(t))no(409,'Ese flete ya terminó.');
    const key=b.no?null:t.share_key??randomBytes(18).toString('base64url');await db.query('update trips set share_key=$2 where id=$1',[t.id,key]);return{key}}],
  // Pública: solo lo necesario para ver llegar el flete. Sin teléfonos, precio, chat ni código. Deja de andar un día después de terminar.
  ['POST','/api/seguir',null,async({b,ip})=>{limit('seg'+ip,900);const t=typeof b.key==='string'&&b.key.length===24&&(await viajes(` where t.share_key=$1 and (t.status<5 and t.cancelled_by is null or exists(select 1 from events e where e.trip_id=t.id and e.at>now()-interval '1 day'))`,[b.key]))[0];
    if(!t)no(404,'Este enlace ya no está disponible.');
    const{id,status,cancelled_by,from_zone,to_zone,day,slot,from_lat,from_lon,to_lat,to_lon,route,approach,driver_loc,driver_photo,driver_vehicle,driver_plate,events}=t,stops=t.stops.map(({kind,zone,lat,lon,done_at})=>({kind,zone,lat,lon,done_at}));
    return{id,status,stops,cancelled_by,from_zone,to_zone,day,slot,from_lat,from_lon,to_lat,to_lon,route,approach,driver_loc,driver_photo,driver_vehicle,driver_plate,driver_name:t.driver_name?.split(' ')[0]??null,events:events.map(e=>({status:e.status,at:e.at}))}}],
  ['POST','/api/lugares','cliente',async({u,b})=>{limit('lug'+u.id,60);const v=[u.id,text(b.name,'Nombre',30),text(b.addr,'Dirección',120),b.unit?text(b.unit,'Piso o depto',40):''];
    if(+(await one('select count(*) n from places where user_id=$1 and name<>$2',[u.id,v[1]])).n>=12)no(409,'Podés guardar hasta 12 direcciones.');
    await db.query('insert into places(user_id,name,addr,unit) values($1,$2,$3,$4) on conflict(user_id,name) do update set addr=excluded.addr,unit=excluded.unit',v);return{}}],
  ['POST','/api/lugares/:id/borrar','cliente',async({u,id})=>{await db.query('delete from places where id=$1 and user_id=$2',[int(id,'Dirección',1,2**31),u.id]);return{}}],
  ['POST','/api/pedidos/:id/emergencia',['cliente','chofer'],async({u,id})=>{const t=await mio(id,u);limit('eme'+u.id,10);
    if(!await one('select 1 from cases where user_id=$1 and trip_id=$2 and kind=$3 and resolved_at is null',[u.id,t.id,CASOS.urgente])){
      await db.query('insert into cases(user_id,trip_id,kind,detail) values($1,$2,$3,$4)',[u.id,t.id,CASOS.urgente,'Tocó el botón de emergencia durante el flete.']);
      await db.query(`insert into support_messages(user_id,body) values($1,'Avisaste una emergencia. Si hay alguien en peligro, llamá al 911. Soporte ya lo ve en su pantalla.')`,[u.id])}return{}}],
  ['POST','/api/pedidos/:id/bloquear',['cliente','chofer'],async({u,id})=>{const t=await mio(id,u),otro=u.role==='cliente'?t.driver_id:t.client_id;if(!otro)no(409,'Ese pedido no tiene chofer.');
    if(vivo(t))no(409,'Vas a poder bloquear cuando termine el flete.');await db.query('insert into blocks values($1,$2) on conflict do nothing',[u.id,otro]);
    await db.query('delete from favorites where client_id=$1 and driver_id=$2',[t.client_id,t.driver_id]);return{}}],
  ['POST','/api/pedidos/:id/favorito','cliente',async({u,id})=>{const t=await mio(id,u);if(t.status!==5||t.cancelled_by)no(409,'Vas a poder elegirlo cuando termine el flete.');
    if(!await one(`select 1 where ${SIN_BLOQUEO('$1::bigint','$2::bigint')}`,[u.id,t.driver_id]))no(409,'No se puede agregar a ese chofer.');
    await db.query('insert into favorites values($1,$2) on conflict do nothing',[u.id,t.driver_id]);return{}}],
  ['POST','/api/favoritos/:id/borrar','cliente',async({u,id})=>{await db.query('delete from favorites where client_id=$1 and driver_id=$2',[u.id,int(id,'Chofer',1,2**31)]);return{}}],
  ['POST','/api/pedidos/:id/calificar',['cliente','chofer'],async({u,id,b})=>{const t=await mio(id,u),col=u.role==='cliente'?'stars':'client_stars';
    if(t.status!==5||t.cancelled_by||t[col])no(409,'No se puede calificar este pedido.');
    await db.query(`update trips set ${col}=$2 where id=$1 and ${col} is null`,[t.id,int(b.stars,'Calificación',1,5)]);
    // Con promedio menor a 4 (desde 3 calificaciones) el chofer queda suspendido hasta que soporte lo revise; después se cuenta de nuevo.
    if(u.role==='cliente')await db.query(`update users u set suspended='Promedio menor a 4 estrellas.',available=false where id=$1 and suspended is null
      and(select count(*)>=3 and avg(stars)<4 from trips where driver_id=u.id and stars is not null and created_at>coalesce(u.reviewed_at,'-infinity'))`,[t.driver_id]);
    return{}}],
  ['POST','/api/pedidos/:id/mensajes','*',async({u,id,b})=>{const t=await mio(id,u);if(u.role!=='admin')limit('msj'+u.id,90);
    if(!vivo(t)&&u.role!=='admin')no(409,'El chat de este pedido está cerrado.');
    await db.query('insert into messages(trip_id,user_id,body) values($1,$2,$3)',[t.id,u.id,text(b.body,'Mensaje',500)]);return{}}],
  ['POST','/api/pedidos/:id/asignar','admin',({u,id,b})=>tx(async c=>{
    const t=await mio(id,u,c,'for update');if(!vivo(t)||t.status>2)no(409,'Ya no se puede cambiar el chofer.');
    await dar(c,t,int(b.driver_id,'Chofer',1,2**31),u.id);return{}})],
  ['POST','/api/sugerencias',['cliente','chofer'],async({u,b})=>{limit('sug'+u.id,20);await db.query('insert into ideas(user_id,body) values($1,$2)',[u.id,text(b.body,'Sugerencia',1000)]);return{}}],
  // Aceptar crea el ticket (o reabre el que ya tenía); descartar también descarta su ticket.
  ['POST','/api/sugerencias/:id','admin',({id,b})=>tx(async c=>{
    const i=await one('select i.*,u.role from ideas i join users u on u.id=i.user_id where i.id=$1 for update of i',[int(id,'Sugerencia',1,2**31)],c);if(!i)no(404,'No encontramos esa sugerencia.');
    const st=pick(b.status,['Aceptada','Descartada'],'Decisión'),note=b.note?text(b.note,'Motivo',300):null;
    await c.query('update ideas set status=$2,note=coalesce($3,note),decided_at=now() where id=$1',[i.id,st,note]);
    if(st==='Descartada')await c.query(`update tickets set status='Descartado',updated_at=now() where idea_id=$1`,[i.id]);
    else{const t=i.body.replace(/\s+/g,' ');await c.query(`insert into tickets(title,detail,kind,area,priority,idea_id) values($1,$2,'Mejora',$3,'Media',$4)
      on conflict(idea_id) do update set status=case when tickets.status='Descartado' then 'Nuevo' else tickets.status end,updated_at=now()`,[t.length>80?t.slice(0,79)+'…':t,i.body,publico(i),i.id])}
    return{}})],
  // Chat de soporte. Llega un texto, o la opción que tocó del último mensaje del bot.
  ['POST','/api/soporte',['cliente','chofer'],({u,b})=>{limit('sop'+u.id,90);const libre=b.accion||b.faq||b.menu?null:text(b.body,'Mensaje',1000);
    return tx(async c=>{
      const{support_step:p}=await one('select support_step from users where id=$1 for update',[u.id],c),{decir,paso,caso,A}=bot(c,u);
      const dijo=t=>c.query('insert into support_messages(user_id,author_id,body) values($1,$1,$2)',[u.id,t]),faqs=await all(FAQ,[publico(u)],c);
      if(b.menu){if(!await one('select 1 from support_messages where user_id=$1',[u.id],c))await A.menu();return{}}
      if(libre===null){const o=(await one('select options from support_messages where user_id=$1 and author_id is null order by id desc limit 1',[u.id],c))?.options?.find(o=>b.faq?o.faq===b.faq:o.a===b.accion&&(o.trip??null)===(b.trip??null));
        if(!o)no(409,'Esa opción ya no está disponible.');
        await dijo(o.t);await paso(null);
        if(o.faq){const f=faqs.find(f=>f.id===o.faq);await(f?decir(await completar(f.answer)):A.menu())}else await A[o.a](o.trip);return{}}
      await dijo(libre);const d=decidir(libre,faqs,u.role);
      if(d.accion==='urgente'){const n=await caso(CASOS.urgente,null,libre);await paso(null);await decir(`Si hay alguien en peligro, llamá ya al 911. Registré lo que pasó como caso urgente ${n}. Podés seguir contándome acá.`,[op('Contar más','otro'),VOLVER]);return{}}
      if(p&&d.accion!=='menu'){const n=await caso(p.kind,p.trip,libre);await paso(null);await decir(`Listo, lo registré como caso ${n}. No hace falta que esperes acá: cuando se resuelva, lo vas a ver en este chat.`);return{}}
      await paso(null);
      if(d.faq)await decir(await completar(d.faq.answer));else if(d.accion)await A[d.accion]();
      else await decir('No entendí bien. ¿Es alguna de estas cosas? Si no, registro tu mensaje como un caso.',[op('Registrar un caso','registrar'),...MENU[u.role].filter(([,a])=>a!=='otro').map(([t,a])=>op(t,a))]);
      return{}})}],
  ['POST','/api/soporte/:id','admin',({u,id,b})=>tx(async c=>{const body=text(b.body,'Mensaje',1000);
    if(!await one(`select id from users where id=$1 and role<>'admin'`,[int(id,'Persona',1,2**31)],c))no(404,'No encontramos a esa persona.');
    let k=null;if(b.caso){k=await one('update cases set resolution=$3,resolved_at=now() where id=$1 and user_id=$2 and resolved_at is null returning id',[int(b.caso,'Caso',1,2**31),id,body],c);if(!k)no(409,'Ese caso ya estaba resuelto.')}
    await c.query('insert into support_messages(user_id,author_id,body) values($1,$2,$3)',[id,u.id,k?`Caso ${k.id} resuelto. ${body}`:body]);return{}})],
  ['POST','/api/respuestas','admin',async({b})=>one('insert into faqs(audience,question,keywords,answer,active) values($1,$2,$3,$4,$5) returning id',faq(b))],
  ['POST','/api/respuestas/:id','admin',async({id,b})=>await one('update faqs set audience=$2,question=$3,keywords=$4,answer=$5,active=$6 where id=$1 returning id',[int(id,'Respuesta',1,2**31),...faq(b)])??no(404,'No encontramos esa respuesta.')],
  ['POST','/api/tickets','admin',async({b})=>one('insert into tickets(title,detail,kind,area,priority,status) values($1,$2,$3,$4,$5,$6) returning id',ticket(b))],
  ['POST','/api/tickets/:id','admin',async({id,b})=>await one('update tickets set title=$2,detail=$3,kind=$4,area=$5,priority=$6,status=$7,updated_at=now() where id=$1 returning id',[int(id,'Ticket',1,2**31),...ticket(b)])??no(404,'No encontramos ese ticket.')],
  ['POST','/api/foto','chofer',async({u,b})=>{limit('foto'+u.id,20);const d=Buffer.from(String(b.data??''),'base64');
    if(d.length<100||d.length>150e3||d[0]!==0xff||d[1]!==0xd8||d[2]!==0xff)no(400,'No pudimos usar esa foto. Probá con otra.');
    await db.query('insert into photos values($1,$2,$3) on conflict(user_id) do update set key=excluded.key,data=excluded.data',[u.id,randomBytes(18).toString('base64url'),d]);return{}}],
  // La ubicación se guarda solo si el chofer tiene un flete en curso.
  ['POST','/api/ubicacion','chofer',async({u,b})=>{const lat=Number(b.lat),lon=Number(b.lon);if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180))no(400,'Ubicación no válida.');
    const t=await one(`select id,status,from_lat,from_lon,approach from trips where driver_id=$1 and status between 1 and 4 and cancelled_by is null order by status desc,day nulls first,id limit 1`,[u.id]);
    if(!t||await simulando())return{};
    await db.query('update users set lat=$2,lon=$3,loc_at=now(),moving=$4 where id=$1',[u.id,lat,lon,typeof b.moving==='boolean'?b.moving:null]);
    // Camino hasta el retiro: se recalcula solo si se alejó 400 m del que ya tiene.
    if(t.status<3&&t.from_lat&&!enCamino.has(u.id)&&!(t.approach?.linea.some(([y,x])=>recta({lat:y,lon:x},{lat,lon})<.4))){enCamino.add(u.id);
      geo.ruta({lat,lon},{lat:t.from_lat,lon:t.from_lon}).then(r=>r&&db.query('update trips set approach=$2 where id=$1 and driver_id=$3',[t.id,JSON.stringify(r),u.id])).catch(e=>console.error('Mapa:',e.message)).finally(()=>setTimeout(()=>enCamino.delete(u.id),20e3).unref())}
    return{}}],
  // Lo consulta la app del chofer cuando está en segundo plano: solo lo necesario para avisar.
  ['GET','/api/aviso','chofer',async({u})=>{const on=u.available&&await habilitado(u.id);return{available:on,
    offers:on?await all(`select id,from_zone,to_zone,day,slot,total*(1-fee_pct/100) neto from trips t where status=0 and cancelled_by is null and vehicle<=$2
      and not exists(select 1 from rejections r where r.trip_id=t.id and r.driver_id=$1) and ${SIN_BLOQUEO('t.client_id','$1')} and ${EN_TURNO('$1')} order by id`,[u.id,u.vehicle]):[],
    trip:await one('select id,status from trips where driver_id=$1 and status between 1 and 4 and cancelled_by is null order by status desc,id limit 1',[u.id])??null,
    asignados:(await all(`select t.id,from_zone,to_zone from trips t where driver_id=$1 and status=1 and cancelled_by is null order by id`,[u.id])),simular:await simulando()}}],
  ['POST','/api/simular','admin',async({b})=>{await db.query(`insert into settings values('simular',$1) on conflict(key) do update set value=excluded.value`,[JSON.stringify(b.on===true)]);return{}}],
  // Cada tanto pide una selfie antes de conectarse, para que nadie preste su cuenta. Soporte la compara después.
  ['POST','/api/disponible','chofer',async({u,b})=>{const on=b.available===true;
    if(on){if(u.suspended)no(403,'Tu cuenta está suspendida: '+u.suspended);if(!await habilitado(u.id))no(403,'Tu cuenta todavía no está habilitada. Mirá tus documentos en Mi perfil.');
      if(!await one(`select 1 from documents where user_id=$1 and kind in('control','selfie') and status<>'Rechazado' and at>now()-$2*interval '1 day'`,[u.id,DIAS_CONTROL])){
        if(!b.selfie)return{selfie:true};limit('doc'+u.id,60);const d=imagen(b.selfie);
        await db.query(`delete from documents where user_id=$1 and kind='control'`,[u.id]);await db.query(`insert into documents(user_id,kind,data) values($1,'control',$2)`,[u.id,d])}}
    await db.query('update users set available=$2 where id=$1',[u.id,on]);return{}}],
  ['POST','/api/documentos','chofer',async({u,b})=>{limit('doc'+u.id,60);const k=pick(b.kind,REQUERIDOS,'Documento'),d=imagen(b.data);let vence=null,cat=null;
    if(CON_FECHA.includes(k)){vence=fecha(b.expires,'Vencimiento');if(vence<hoy())no(400,'Ese documento está vencido.')}
    if(k==='licencia_frente')cat=CLASES[u.vehicle].includes(b.category)?b.category:no(400,`Para tu vehículo la licencia tiene que ser clase ${CLASES[u.vehicle].join(', ')}.`);
    return tx(async c=>{await c.query('select 1 from users where id=$1 for update',[u.id]);await c.query(`delete from documents where user_id=$1 and kind=$2 and status<>'Aprobado'`,[u.id,k]);
      await c.query('insert into documents(user_id,kind,data,expires,category) values($1,$2,$3,$4,$5)',[u.id,k,d,vence,cat]);return{}})}],
  ['GET','/api/documentos/:id','admin',async({id})=>{const d=await one('select data from documents where id=$1',[int(id,'Documento',1,2**31)]);if(!d?.data)no(404,'No encontramos esa imagen.');return{data:d.data.toString('base64')}}],
  // ✓ reemplaza al anterior; ✗ borra la imagen y deja el motivo para que el chofer la vuelva a subir.
  ['POST','/api/documentos/:id','admin',async({id,b})=>tx(async c=>{const d=await one('select * from documents where id=$1 for update',[int(id,'Documento',1,2**31)],c);if(!d)no(404,'No encontramos ese documento.');
    if(b.ok===true){if(d.status!=='Pendiente')no(409,'Ese documento ya fue revisado.');
      await c.query('delete from documents where user_id=$1 and kind=$2 and id<>$3',[d.user_id,d.kind,d.id]);await c.query(`update documents set status='Aprobado' where id=$1`,[d.id]);
      if(d.kind==='seguro')await c.query('update users set insured_until=$2 where id=$1',[d.user_id,d.expires])}
    else{const why=text(b.note,'Motivo',200);await c.query(`update documents set status='Rechazado',note=$2,data=null where id=$1`,[d.id,why]);
      if(d.kind==='control')await c.query('update users set suspended=$2,available=false where id=$1',[d.user_id,'La selfie de control no coincide. '+why])}
    return{}})],
  // Solo existe en el entorno de prueba: completa y aprueba documentos de ejemplo.
  ['POST','/api/choferes/:id/ejemplo','admin',async({id})=>{if(!await enPrueba())no(404,'No existe.');await docsDeEjemplo(db,int(id,'Chofer',1,2**31));return{}}],
  ['POST','/api/cuentas/:id/suspender','admin',async({id,b})=>{const why=b.motivo?text(b.motivo,'Motivo',200):null;
    return await one(`update users set suspended=$2,available=available and $2::text is null,reviewed_at=now() where id=$1 and role<>'admin' returning id`,[int(id,'Cuenta',1,2**31),why])??no(404,'No encontramos esa cuenta.')}],
  ['POST','/api/incentivos','admin',async({b})=>{const v={activo:b.activo===true,porcentaje:int(b.porcentaje,'Porcentaje',0,100),tope:int(b.tope,'Tope del mes',0,1e8)};
    await db.query(`insert into settings values('incentivos',$1) on conflict(key) do update set value=excluded.value`,[v]);return{}}],
  // "total" es lo que el backoffice mostró: si entró otro flete mientras tanto, no lo da por pagado.
  ['POST','/api/choferes/:id/reintegrar','admin',({id,b})=>tx(async c=>{const L=await all('select id,discount from trips where driver_id=$1 and status=5 and cancelled_by is null and discount>0 and refunded_at is null for update',[int(id,'Chofer',1,2**31)],c);
    if(!L.length||L.reduce((s,t)=>s+t.discount,0)!==b.total)no(409,'El monto cambió. Revisalo de nuevo.');await c.query('update trips set refunded_at=now() where id=any($1::bigint[])',[L.map(t=>t.id)]);return{}})],
  ['POST','/api/choferes','admin',async({b})=>{const d=datosChofer(b),h=await hashPass(pass(b.password));
    return one(`insert into users(role,name,phone,vehicle,plate,pass) values('chofer',$1,$2,$3,$4,$5) returning id`,[...Object.values(d),h]).catch(repetido)}],
  ['POST','/api/choferes/:id','admin',async({id,b})=>{const d=datosChofer(b),active=b.active===true,h=b.password?await hashPass(pass(b.password)):null;id=int(id,'Chofer',1,2**31);
    return tx(async c=>{
      const x=await one(`update users set name=$2,phone=$3,vehicle=$4,plate=$5,active=$6,available=available and $6,pass=coalesce($7,pass) where id=$1 and role='chofer' returning id`,[id,...Object.values(d),active,h],c).catch(repetido);
      if(!x)no(404,'No encontramos a ese chofer.');
      if(!active||h)await c.query('delete from sessions where user_id=$1',[id]);return x})}],
  ['POST','/api/tarifas','admin',async({b})=>{const r={};for(const k of Object.keys(TARIFAS))r[k]=int(b[k],'Tarifa',0,k==='comision'?100:1e7);
    await db.query(`update settings set value=$1 where key='tarifas'`,[r]);return r}],
  ].map(([m,p,roles,fn])=>({m,re:new RegExp('^'+p.replace(':id','(\\d+)')+'$'),roles:typeof roles==='string'&&roles!=='*'?[roles]:roles,fn}));

  async function body(req,max=20000){let n=0;const parts=[];for await(const c of req){if((n+=c.length)>max)no(413,'El pedido es demasiado grande.');parts.push(c)}
    if(!n)return{};let j;try{j=JSON.parse(Buffer.concat(parts))}catch{no(400,'Datos no válidos.')}return j&&typeof j==='object'&&!Array.isArray(j)?j:no(400,'Datos no válidos.')}
  async function api(req,url){
    const r=R.find(r=>r.m===req.method&&r.re.test(url.pathname));if(!r)no(404,'No existe.');
    const fwd=(req.headers['x-forwarded-for']??'').split(',').map(s=>s.trim()).filter(Boolean);
    const ctx={id:url.pathname.match(r.re)[1],ip:(trustProxy&&fwd.at(-trustProxy))||req.socket.remoteAddress};
    if(r.roles){ctx.token=(req.headers.authorization??'').replace(/^Bearer /,'');
      ctx.u=ctx.token&&await one('select u.* from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now() and u.active',[sha(ctx.token)]);
      if(!ctx.u)no(401,'Tenés que ingresar de nuevo.');if(r.roles!=='*'&&!r.roles.includes(ctx.u.role))no(403,'No tenés permiso.')}
    if(req.method==='POST')ctx.b=await body(req,url.pathname==='/api/foto'?250000:/^\/api\/(documentos|disponible|pedidos\/\d+\/avanzar)$/.test(url.pathname)?1.2e6:url.pathname==='/api/pedidos'?2.4e6:undefined);
    return r.fn(ctx)}

  const web=http.createServer(async(req,res)=>{
    const send=(code,data='',type='application/json; charset=utf-8',h={})=>{
      if(type.startsWith('application/json')&&data.length>1400&&/\bgzip\b/.test(req.headers['accept-encoding']??'')){data=gzipSync(data,{level:5});h={...h,'content-encoding':'gzip',vary:'accept-encoding'}}
      res.writeHead(code,{'content-type':type,...(sitio.publico&&{'strict-transport-security':'max-age=15552000'}),'permissions-policy':'camera=(self), geolocation=(self), microphone=()','x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin',...h});res.end(data)};
    try{
      const url=new URL(req.url,'http://x');
      if(url.pathname==='/salud')return send(200,'{"ok":true}');
      // Con dirección pública todo va por https; el proxy avisa cómo llegó el pedido.
      if(sitio.publico&&trustProxy&&(req.headers['x-forwarded-proto']??'').split(',').at(-trustProxy)?.trim()==='http')
        return['GET','HEAD'].includes(req.method)?send(301,'','text/plain; charset=utf-8',{location:sitio.base+url.pathname+url.search}):send(403,'{"error":"Usá la dirección con https."}');
      if(url.pathname.startsWith('/api/')){
        // Las apps Android llaman desde otro origen; la sesión viaja en un encabezado, no en cookies.
        res.setHeader('access-control-allow-origin','*');res.setHeader('access-control-allow-headers','authorization,content-type');
        if(req.method==='OPTIONS')return send(204);
        return send(200,JSON.stringify(await api(req,url)),undefined,{'cache-control':'no-store'})}
      const foto=url.pathname.match(/^\/foto\/([\w-]{24})\.jpg$/);
      if(foto){const f=await one('select data from photos where key=$1 union all select data from trip_photos where key=$1',[foto[1]]);return f?send(200,f.data,'image/jpeg',{'cache-control':'private, max-age=86400','x-robots-tag':'noindex'}):send(404,'No existe.','text/plain; charset=utf-8')}
      if(!['GET','HEAD'].includes(req.method))return send(405,'No existe.','text/plain; charset=utf-8',{allow:'GET, HEAD'});
      const p=decodeURIComponent(url.pathname),a=p.includes('\0')?null:await sitio.buscar(p);
      if(a?.ir)return send(301,'','text/plain; charset=utf-8',{location:a.ir+url.search});
      if(!a){if(!(req.headers.accept??'').includes('text/html'))return send(404,'No existe.','text/plain; charset=utf-8');const n=sitio.noExiste();return send(404,n.data,n.type,n.extra)}
      const pagina=PAGINAS[p],de=pagina&&req.method==='GET'&&!robot(req.headers['user-agent'])&&origen(req.headers.referer,req.headers.host?.split(':')[0]);if(de)contar(pagina,de);
      const h={...a.extra,etag:a.etag,vary:'accept-encoding'};if(req.headers['if-none-match']===a.etag)return send(304,'',a.type,h);
      const[enc,data]=sitio.variante(a,req.headers['accept-encoding']);send(200,data,a.type,{...h,...(enc&&{'content-encoding':enc})});
    }catch(e){
      if(e instanceof Falla)return send(e.code,JSON.stringify({error:e.message}));
      if(e instanceof URIError)return send(404,'No existe.','text/plain; charset=utf-8');
      console.error(e);if(!res.headersSent)send(500,JSON.stringify({error:'Algo falló de nuestro lado. Probá de nuevo.'}))}
  });
  web.on('close',()=>{clearInterval(reloj);guardarVisitas().catch(()=>{})});return web;
}
/** Crea el primer usuario del backoffice si no hay ninguno. */
export async function primerAdmin(db,ph,pw){
  if((await db.query(`select 1 from users where role='admin'`)).rowCount)return false;
  await db.query(`insert into users(role,name,phone,pass) values('admin','Soporte',$1,$2)`,[phone(ph),await hashPass(pass(pw))]);return true}
/** Motivos para no arrancar con una dirección pública: cuentas con claves conocidas o textos legales sin completar. */
export async function faltaParaPublicar(db,legales){const F=Object.entries(LEGALES).filter(([k])=>!legales[k]).map(([k,v])=>`Falta ${k} (${v}).`);
  for(const u of(await db.query(`select phone,pass from users where active and phone in('1100000000','1100000001','1100000002','1100000003')`)).rows)if(await checkPass('prueba123',u.pass))F.push(`La cuenta de prueba ${u.phone} está activa con una clave conocida.`);
  return F}
/** Documentos de ejemplo aprobados, por un año. Solo para pruebas. */
export async function docsDeEjemplo(db,id){const v=(await db.query(`select vehicle from users where id=$1 and role='chofer'`,[id])).rows[0]?.vehicle;if(v==null)return;
  await db.query('delete from documents where user_id=$1',[id]);
  for(const k of REQUERIDOS)await db.query(`insert into documents(user_id,kind,data,expires,category,status,note) values($1,$2,$3,case when $4::boolean then current_date+365 end,$5,'Aprobado','Documento de ejemplo')`,[id,k,EJEMPLO,CON_FECHA.includes(k),k==='licencia_frente'?CLASES[v][0]:null]);
  await db.query('update users set insured_until=current_date+365 where id=$1',[id])}
/** Cuentas de ejemplo para probar en una computadora. No hace nada si ya hay usuarios. */
export async function datosDePrueba(db){
  await db.query(`insert into settings values('simular','true'),('prueba','true') on conflict do nothing`);
  const ejemplos=async()=>{for(const u of(await db.query(`select id from users u where role='chofer' and phone in('1100000001','1100000002') and not exists(select 1 from documents d where d.user_id=u.id)`)).rows)await docsDeEjemplo(db,u.id)};
  if((await db.query('select 1 from users limit 1')).rowCount){await ejemplos();return false}
  const h=await hashPass('prueba123');
  await db.query(`insert into users(role,name,phone,pass,vehicle,plate,terms_at) values
    ('admin','Soporte','1100000000',$1,null,null,now()),('chofer','Chofer 1','1100000001',$1,0,'AA000AA',now()),
    ('chofer','Chofer 2','1100000002',$1,1,'AA000BB',now()),('cliente','Cliente de prueba','1100000003',$1,null,null,now())`,[h]);
  await ejemplos();return true}
