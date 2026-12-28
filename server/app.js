import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,scrypt as _scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import path from 'node:path';
import pg from 'pg';
import {ZONAS,TARIFAS,cotizar} from './precio.js';
import {crearGeo,recta} from './geo.js';
import {FAQS,MENU,CASOS,decidir} from './bot.js';

pg.types.setTypeParser(20,Number);      // bigint
pg.types.setTypeParser(1700,Number);    // numeric
pg.types.setTypeParser(1082,s=>s);      // date, sin zona horaria
const scrypt=promisify(_scrypt),WEB=path.resolve(import.meta.dirname,'../web');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2'};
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

function leerPedido(b){
  // El barrio sale de la dirección; solo llega elegido a mano si no se la pudo ubicar.
  const barrio=(v,n)=>v?pick(v,Object.keys(ZONAS),n):null;
  const p={from_zone:barrio(b.from_zone,'Barrio de retiro'),to_zone:barrio(b.to_zone,'Barrio de entrega'),
    vehicle:int(b.vehicle,'Vehículo',0,1),helper:b.helper===true,floors:int(b.floors??0,'Pisos',0,20)};
  return p;
}

export async function createApp(db,{trustProxy=0,geo=crearGeo()}={}){
  await db.query(await readFile(path.join(import.meta.dirname,'schema.sql'),'utf8'));
  await db.query(`insert into settings values('tarifas',$1) on conflict do nothing`,[TARIFAS]);
  if(!(await db.query('select 1 from settings where key=$1',['faqs_iniciales'])).rowCount){
    for(const f of FAQS)await db.query('insert into faqs(audience,question,keywords,answer) values($1,$2,$3,$4)',f);
    await db.query(`insert into settings values('faqs_iniciales','true')`)}
  const one=async(q,a,c=db)=>(await c.query(q,a)).rows[0],all=async(q,a,c=db)=>(await c.query(q,a)).rows;
  const tarifas=async()=>(await one(`select value from settings where key='tarifas'`)).value;
  async function tx(fn){const c=await db.connect();try{await c.query('begin');const r=await fn(c);await c.query('commit');return r}catch(e){await c.query('rollback');throw e}finally{c.release()}}
  const evento=(c,trip,status,user,note=null)=>c.query('insert into events(trip_id,status,user_id,note) values($1,$2,$3,$4)',[trip,status,user,note]);
  const pub=u=>({id:u.id,role:u.role,name:u.name,phone:u.phone,available:u.available,vehicle:u.vehicle,plate:u.plate});
  const REP=u=>`(select json_build_object('trips',r.trips,'stars',r.stars,'votes',r.votes) from reputation r where r.user_id=${u})`,FOTO=u=>`(select key from photos where user_id=${u})`;
  const yo=async u=>({...pub(u),...await one(`select ${REP('$1')} rep,${FOTO('$1')} photo`,[u.id])});

  // Freno simple a los intentos de clave; alcanza para un solo servidor.
  const tries=new Map();
  setInterval(()=>{const t=Date.now();for(const[k,v]of tries)if(v.until<t)tries.delete(k)},60e3).unref();
  function limit(key,max){const t=Date.now(),v=tries.get(key);if(!v||v.until<t){tries.set(key,{n:1,until:t+15*60e3});return}
    if(++v.n>max)no(429,'Demasiados intentos. Probá de nuevo en 15 minutos.')}
  async function login(u){const token=randomBytes(32).toString('base64url');
    await db.query(`delete from sessions where expires_at<now()`);
    await db.query(`insert into sessions values($1,$2,now()+interval '30 days')`,[sha(token),u.id]);return{token,user:pub(u)}}

  const DETALLE=`select t.id,t.client_id,t.driver_id,t.status,t.cancelled_by,t.cancel_reason,t.from_zone,t.from_addr,t.to_zone,t.to_addr,t.items,t.vehicle,t.helper,t.floors,t.pay,t.day,t.slot,t.km,t.lines,t.total,t.fee_pct,t.stars,t.client_stars,t.created_at,
    t.from_lat,t.from_lon,t.to_lat,t.to_lon,case when t.status<5 and t.cancelled_by is null then t.route end route,case when t.status in(1,2) and t.cancelled_by is null then t.approach end approach,
    case when t.status between 2 and 4 and t.cancelled_by is null and d.lat is not null then json_build_object('lat',d.lat,'lon',d.lon,'at',d.loc_at) end driver_loc,
    ${REP('t.client_id')} client_rep,${REP('t.driver_id')} driver_rep,${FOTO('t.driver_id')} driver_photo,c.name client_name,c.phone client_phone,d.name driver_name,d.phone driver_phone,d.plate driver_plate,d.vehicle driver_vehicle,
    (select coalesce(json_agg(json_build_object('status',e.status,'note',e.note,'at',e.at) order by e.id),'[]') from events e where e.trip_id=t.id) events,
    (select coalesce(json_agg(json_build_object('id',m.id,'name',u.name,'role',u.role,'body',m.body,'at',m.at) order by m.id),'[]') from messages m join users u on u.id=m.user_id where m.trip_id=t.id) messages
    from trips t join users c on c.id=t.client_id left join users d on d.id=t.driver_id`;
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
    if(u.role==='cliente')return{user:await yo(u),...await ayuda(u),trips:await all(DETALLE+' where t.client_id=$1 order by t.id desc limit 30',[u.id])};
    if(u.role==='chofer'){
      // Antes de aceptar se muestran los barrios, no las direcciones ni los datos del cliente.
      const offers=u.available?await all(`select id,from_zone,to_zone,items,vehicle,helper,floors,pay,day,slot,km,total,fee_pct,${REP('t.client_id')} client_rep from trips t
        where status=0 and cancelled_by is null and vehicle<=$2 and not exists(select 1 from rejections r where r.trip_id=t.id and r.driver_id=$1) order by day nulls first,id`,[u.id,u.vehicle]):[];
      return{user:await yo(u),...await ayuda(u),offers:offers.map(o=>({...o,from_c:ZONAS[o.from_zone],to_c:ZONAS[o.to_zone]})),trips:await all(DETALLE+' where t.driver_id=$1 order by t.id desc limit 50',[u.id]),
        totals:await one(`select count(*) n,coalesce(sum(total*(1-fee_pct/100)),0) net from trips where driver_id=$1 and status=5 and cancelled_by is null`,[u.id])}}
    return{user:pub(u),trips:await all(DETALLE+` where (t.status<5 and t.cancelled_by is null) or t.id in(select id from trips order by id desc limit 200) order by t.id desc`),
      drivers:await all(`select id,name,phone,vehicle,plate,insured_until,active,available,${REP('users.id')} rep,${FOTO('users.id')} photo from users where role='chofer' order by name`),rates:await tarifas(),
      ideas:await all(IDEAS+` order by i.status='Pendiente' desc,i.id desc limit 400`),
      support:await all(`select u.id,u.name,u.phone,u.role,${CHAT} messages,(select coalesce(json_agg(k order by k.id desc),'[]') from cases k where k.user_id=u.id) cases,(select count(*) from cases k where k.user_id=u.id and resolved_at is null) abiertos
        from users u join (select user_id,max(id) last from support_messages group by 1 order by 2 desc limit 200) l on l.user_id=u.id order by exists(select 1 from cases k where k.user_id=u.id and resolved_at is null) desc,l.last desc`),
      faqs:await all('select * from faqs order by id'),
      tickets:await all(`select k.*,u.name from_name,u.role from_role,i.body idea from tickets k left join ideas i on i.id=k.idea_id left join users u on u.id=i.user_id order by k.id desc limit 500`),
      totals:await one(`select count(*) n,coalesce(sum(total),0) billed from trips where status=5 and cancelled_by is null`)}}

  const datosChofer=b=>({name:text(b.name,'Nombre',80),phone:phone(b.phone),vehicle:int(b.vehicle,'Vehículo',0,1),plate:text(b.plate,'Patente',12).toUpperCase(),insured_until:b.insured_until?fecha(b.insured_until,'Seguro'):null});
  const repetido=e=>{if(e.code==='23505'&&e.constraint==='users_role_phone_key')no(409,'Ya hay una cuenta con ese celular.');throw e};
  /** Reglas para entregar un flete a un chofer. */
  async function dar(c,t,driver,by){
    const d=await one(`select * from users where id=$1 and role='chofer' and active`,[driver],c);
    if(!d)no(404,'No encontramos a ese chofer.');
    if(d.vehicle<t.vehicle)no(409,'El vehículo de ese chofer es chico para este pedido.');
    await c.query('update trips set driver_id=$2,status=1 where id=$1',[t.id,d.id]);
    await evento(c,t.id,1,by,'Chofer: '+d.name)}

  /** Ubica las dos direcciones, completa sus barrios en "p" y busca el recorrido. Si algo falla, el pedido sigue y el precio se estima entre barrios. */
  async function trazar(b,p,u){const r={from:null,to:null,ruta:null,km:undefined};
    const dir=k=>typeof b[k]==='string'&&b[k].trim()&&b[k].length<=120;if(!dir('from_addr')&&!dir('to_addr'))return r;
    limit('geo'+u.id,150);
    try{r.from=dir('from_addr')?await geo.ubicar(b.from_addr,p.from_zone):null;r.to=dir('to_addr')?await geo.ubicar(b.to_addr,p.to_zone):null;
      for(const k of['from','to'])if(r[k]?.zona)p[k+'_zone']=r[k].zona;
      if(r.from&&r.to){r.km=Math.max(1,Math.round(recta(r.from,r.to)*1.35));r.ruta=await geo.ruta(r.from,r.to);if(r.ruta)r.km=Math.max(1,Math.round(r.ruta.km))}
    }catch(e){console.error('Mapa:',e.message)}
    return r}

  // [método, ruta, roles (null = pública), función]
  const R=[
  ['GET','/api/zonas',null,async()=>({zones:Object.keys(ZONAS),today:hoy()})],
  ['POST','/api/registro',null,async({b,ip})=>{limit('reg'+ip,20);
    const n=text(b.name,'Nombre',80),ph=phone(b.phone),h=await hashPass(pass(b.password));
    return login(await one(`insert into users(role,name,phone,pass) values('cliente',$1,$2,$3) returning *`,[n,ph,h]).catch(repetido))}],
  ['POST','/api/ingreso',null,async({b,ip})=>{const role=pick(b.role,['cliente','chofer','admin'],'Cuenta'),ph=phone(b.phone);
    limit('ip'+ip,60);limit(role+ph,10);
    const u=await one('select * from users where role=$1 and phone=$2 and active',[role,ph]);
    if(!u||!await checkPass(String(b.password??'').slice(0,100),u.pass))no(401,'El celular o la clave no coinciden.');
    tries.delete(role+ph);return login(u)}],
  ['POST','/api/salir','*',async({token})=>{await db.query('delete from sessions where token_hash=$1',[sha(token)]);return{}}],
  ['GET','/api/estado','*',({u})=>estado(u)],
  ['POST','/api/clave','*',async({u,b,token})=>{limit('clave'+u.id,10);
    if(!await checkPass(String(b.current??'').slice(0,100),u.pass))no(401,'La clave actual no coincide.');
    await db.query('update users set pass=$2 where id=$1',[u.id,await hashPass(pass(b.password))]);
    await db.query('delete from sessions where user_id=$1 and token_hash<>$2',[u.id,sha(token)]);return{}}],
  ['POST','/api/direcciones','cliente',async({b,u})=>{limit('dir'+u.id,400);return{sugerencias:await geo.sugerir(text(b.q,'Dirección',120)).catch(e=>{console.error('Direcciones:',e.message);return[]})}}],
  ['POST','/api/cotizar','cliente',async({b,u})=>{const p=leerPedido(b),g=await trazar(b,p,u);return{...(p.from_zone&&p.to_zone?cotizar(p,await tarifas(),g.km):{total:null}),from:g.from,to:g.to,route:g.ruta?.linea??null,min:g.ruta?.min??null}}],
  ['POST','/api/pedidos','cliente',async({u,b})=>{
    const p=leerPedido(b),piso=v=>v?', '+text(v,'Piso o depto',40):'',fa=text(b.from_addr,'Desde',120)+piso(b.from_unit),ta=text(b.to_addr,'Hasta',120)+piso(b.to_unit),it=text(b.items,'Qué llevamos',300),pay=pick(b.pay,PAGOS,'Pago');
    const day=b.day?fecha(b.day,'Día'):null,slot=day?pick(b.slot,FRANJAS,'Horario'):null;
    if(day&&day<hoy())no(400,'El día ya pasó.');
    const r=await tarifas(),g=await trazar(b,p,u);if(!p.from_zone||!p.to_zone)no(400,'No ubicamos una de las direcciones. Elegila de la lista o indicá el barrio.');
    const q=cotizar(p,r,g.km);
    // Si cambiaron las tarifas mientras completaba el pedido, tiene que ver el precio nuevo antes de confirmar.
    if(b.total!==q.total)no(409,'El precio se actualizó. Revisalo y confirmá de nuevo.');
    return tx(async c=>{
      await c.query('select 1 from users where id=$1 for update',[u.id]);
      if((await one('select count(*) n from trips where client_id=$1 and status<5 and cancelled_by is null',[u.id],c)).n>=5)no(409,'Ya tenés 5 pedidos en curso.');
      const t=await one(`insert into trips(client_id,from_zone,from_addr,to_zone,to_addr,items,vehicle,helper,floors,pay,day,slot,km,lines,total,fee_pct,from_lat,from_lon,to_lat,to_lon,route)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) returning id`,[u.id,p.from_zone,fa,p.to_zone,ta,it,p.vehicle,p.helper,p.floors,pay,day,slot,q.km,JSON.stringify(q.lines),q.total,r.comision,g.from?.lat,g.from?.lon,g.to?.lat,g.to?.lon,g.ruta?JSON.stringify(g.ruta.linea):null],c);
      await evento(c,t.id,0,u.id);return t})}],
  ['POST','/api/pedidos/:id/aceptar','chofer',({u,id})=>tx(async c=>{
    const t=await one('select * from trips where id=$1 for update',[int(id,'Pedido',1,2**31)],c);
    if(!t||t.status!==0||t.cancelled_by)no(409,'Ese pedido ya no está disponible.');
    if(!u.available)no(409,'Activá la disponibilidad para aceptar pedidos.');
    await dar(c,t,u.id,u.id);return{}})],
  ['POST','/api/pedidos/:id/rechazar','chofer',async({u,id})=>{await db.query('insert into rejections select id,$2 from trips where id=$1 and status=0 on conflict do nothing',[int(id,'Pedido',1,2**31),u.id]);return{}}],
  // "from" evita que un doble toque adelante dos pasos.
  ['POST','/api/pedidos/:id/avanzar','chofer',({u,id,b})=>tx(async c=>{
    const t=await mio(id,u,c,'for update');if(!vivo(t)||t.status!==b.from)no(409,'El pedido cambió. Revisá el estado.');
    await c.query('update trips set status=status+1 where id=$1',[t.id]).catch(e=>{if(e.constraint==='one_running')no(409,'Terminá primero el flete que tenés en marcha.');throw e});
    await evento(c,t.id,t.status+1,u.id);if(t.status===4)await c.query('update users set lat=null,lon=null,loc_at=null where id=$1',[u.id]);return{}})],
  ['POST','/api/pedidos/:id/cancelar',['cliente','admin'],({u,id,b})=>tx(async c=>{
    const t=await mio(id,u,c,'for update');if(!vivo(t))no(409,'Ese pedido ya terminó.');
    if(u.role==='cliente'&&t.status>1)no(409,'El chofer ya está en camino. Escribile a soporte por el chat.');
    const why=b.reason?text(b.reason,'Motivo',200):null;
    await c.query('update trips set cancelled_by=$2,cancel_reason=$3 where id=$1',[t.id,u.role,why]);
    await evento(c,t.id,null,u.id,'Cancelado por '+(u.role==='admin'?'soporte':'el cliente')+(why?': '+why:''));return{}})],
  ['POST','/api/pedidos/:id/calificar',['cliente','chofer'],async({u,id,b})=>{const t=await mio(id,u),col=u.role==='cliente'?'stars':'client_stars';
    if(t.status!==5||t.cancelled_by||t[col])no(409,'No se puede calificar este pedido.');
    await db.query(`update trips set ${col}=$2 where id=$1 and ${col} is null`,[t.id,int(b.stars,'Calificación',1,5)]);return{}}],
  ['POST','/api/pedidos/:id/mensajes','*',async({u,id,b})=>{const t=await mio(id,u);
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
    if(!t)return{};
    await db.query('update users set lat=$2,lon=$3,loc_at=now() where id=$1',[u.id,lat,lon]);
    // Camino hasta el retiro: se recalcula solo si se alejó 400 m del que ya tiene.
    if(t.status<3&&t.from_lat&&!enCamino.has(u.id)&&!(t.approach?.linea.some(([y,x])=>recta({lat:y,lon:x},{lat,lon})<.4))){enCamino.add(u.id);
      geo.ruta({lat,lon},{lat:t.from_lat,lon:t.from_lon}).then(r=>r&&db.query('update trips set approach=$2 where id=$1 and driver_id=$3',[t.id,JSON.stringify(r),u.id])).catch(e=>console.error('Mapa:',e.message)).finally(()=>setTimeout(()=>enCamino.delete(u.id),20e3).unref())}
    return{}}],
  ['POST','/api/disponible','chofer',async({u,b})=>{await db.query('update users set available=$2 where id=$1',[u.id,b.available===true]);return{}}],
  ['POST','/api/choferes','admin',async({b})=>{const d=datosChofer(b),h=await hashPass(pass(b.password));
    return one(`insert into users(role,name,phone,vehicle,plate,insured_until,pass) values('chofer',$1,$2,$3,$4,$5,$6) returning id`,[...Object.values(d),h]).catch(repetido)}],
  ['POST','/api/choferes/:id','admin',async({id,b})=>{const d=datosChofer(b),active=b.active===true,h=b.password?await hashPass(pass(b.password)):null;id=int(id,'Chofer',1,2**31);
    return tx(async c=>{
      const x=await one(`update users set name=$2,phone=$3,vehicle=$4,plate=$5,insured_until=$6,active=$7,available=available and $7,pass=coalesce($8,pass) where id=$1 and role='chofer' returning id`,[id,...Object.values(d),active,h],c).catch(repetido);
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
    if(req.method==='POST')ctx.b=await body(req,url.pathname==='/api/foto'?250000:undefined);
    return r.fn(ctx)}

  return http.createServer(async(req,res)=>{
    const send=(code,data,type='application/json; charset=utf-8',h={})=>{res.writeHead(code,{'content-type':type,'x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin',...h});res.end(data)};
    try{
      const url=new URL(req.url,'http://x');
      if(url.pathname==='/salud')return send(200,'{"ok":true}');
      if(url.pathname.startsWith('/api/')){
        // Las apps Android llaman desde otro origen; la sesión viaja en un encabezado, no en cookies.
        res.setHeader('access-control-allow-origin','*');res.setHeader('access-control-allow-headers','authorization,content-type');
        if(req.method==='OPTIONS')return send(204);
        return send(200,JSON.stringify(await api(req,url)),undefined,{'cache-control':'no-store'})}
      const foto=url.pathname.match(/^\/foto\/([\w-]{24})\.jpg$/);
      if(foto){const f=await one('select data from photos where key=$1',[foto[1]]);return f?send(200,f.data,'image/jpeg',{'cache-control':'private, max-age=86400'}):send(404,'No existe.','text/plain; charset=utf-8')}
      if(url.pathname==='/')return send(302,'',undefined,{location:'/cliente/'});
      const file=path.join(WEB,decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':''));
      const type=MIME[path.extname(file)];if(!file.startsWith(WEB+path.sep)||!type)return send(404,'No existe.','text/plain; charset=utf-8');
      send(200,await readFile(file),type,{'cache-control':'no-cache','x-frame-options':'DENY','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://tile.openstreetmap.org; base-uri 'none'; form-action 'self'"});
    }catch(e){
      if(e instanceof Falla)return send(e.code,JSON.stringify({error:e.message}));
      if(e.code==='ENOENT'||e instanceof URIError)return send(404,'No existe.','text/plain; charset=utf-8');
      console.error(e);if(!res.headersSent)send(500,JSON.stringify({error:'Algo falló de nuestro lado. Probá de nuevo.'}))}
  });
}
/** Crea el primer usuario del backoffice si no hay ninguno. */
export async function primerAdmin(db,ph,pw){
  if((await db.query(`select 1 from users where role='admin'`)).rowCount)return false;
  await db.query(`insert into users(role,name,phone,pass) values('admin','Soporte',$1,$2)`,[phone(ph),await hashPass(pass(pw))]);return true}
/** Cuentas de ejemplo para probar en una computadora. No hace nada si ya hay usuarios. */
export async function datosDePrueba(db){
  if((await db.query('select 1 from users limit 1')).rowCount)return false;
  const h=await hashPass('prueba123');
  await db.query(`insert into users(role,name,phone,pass,vehicle,plate) values
    ('admin','Soporte','1100000000',$1,null,null),('chofer','Chofer 1','1100000001',$1,0,'AA000AA'),
    ('chofer','Chofer 2','1100000002',$1,1,'AA000BB'),('cliente','Cliente de prueba','1100000003',$1,null,null)`,[h]);
  return true}
