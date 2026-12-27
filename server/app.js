import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,scrypt as _scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import path from 'node:path';
import pg from 'pg';
import {ZONAS,TARIFAS,cotizar} from './precio.js';

pg.types.setTypeParser(20,Number);      // bigint
pg.types.setTypeParser(1700,Number);    // numeric
pg.types.setTypeParser(1082,s=>s);      // date, sin zona horaria
const scrypt=promisify(_scrypt),WEB=path.resolve(import.meta.dirname,'../web');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2'};
const FRANJAS=['mañana','tarde'],PAGOS=['Efectivo','Transferencia'];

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
  const p={from_zone:pick(b.from_zone,Object.keys(ZONAS),'Barrio de retiro'),to_zone:pick(b.to_zone,Object.keys(ZONAS),'Barrio de entrega'),
    vehicle:int(b.vehicle,'Vehículo',0,1),helper:b.helper===true,floors:int(b.floors??0,'Pisos',0,20)};
  return p;
}

export async function createApp(db,{trustProxy=0}={}){
  await db.query(await readFile(path.join(import.meta.dirname,'schema.sql'),'utf8'));
  await db.query(`insert into settings values('tarifas',$1) on conflict do nothing`,[TARIFAS]);
  const one=async(q,a,c=db)=>(await c.query(q,a)).rows[0],all=async(q,a,c=db)=>(await c.query(q,a)).rows;
  const tarifas=async()=>(await one(`select value from settings where key='tarifas'`)).value;
  async function tx(fn){const c=await db.connect();try{await c.query('begin');const r=await fn(c);await c.query('commit');return r}catch(e){await c.query('rollback');throw e}finally{c.release()}}
  const evento=(c,trip,status,user,note=null)=>c.query('insert into events(trip_id,status,user_id,note) values($1,$2,$3,$4)',[trip,status,user,note]);
  const pub=u=>({id:u.id,role:u.role,name:u.name,phone:u.phone,available:u.available,vehicle:u.vehicle,plate:u.plate});

  // Freno simple a los intentos de clave; alcanza para un solo servidor.
  const tries=new Map();
  setInterval(()=>{const t=Date.now();for(const[k,v]of tries)if(v.until<t)tries.delete(k)},60e3).unref();
  function limit(key,max){const t=Date.now(),v=tries.get(key);if(!v||v.until<t){tries.set(key,{n:1,until:t+15*60e3});return}
    if(++v.n>max)no(429,'Demasiados intentos. Probá de nuevo en 15 minutos.')}
  async function login(u){const token=randomBytes(32).toString('base64url');
    await db.query(`delete from sessions where expires_at<now()`);
    await db.query(`insert into sessions values($1,$2,now()+interval '30 days')`,[sha(token),u.id]);return{token,user:pub(u)}}

  const DETALLE=`select t.*,c.name client_name,c.phone client_phone,d.name driver_name,d.phone driver_phone,d.plate driver_plate,d.vehicle driver_vehicle,
    (select coalesce(json_agg(json_build_object('status',e.status,'note',e.note,'at',e.at) order by e.id),'[]') from events e where e.trip_id=t.id) events,
    (select coalesce(json_agg(json_build_object('id',m.id,'name',u.name,'role',u.role,'body',m.body,'at',m.at) order by m.id),'[]') from messages m join users u on u.id=m.user_id where m.trip_id=t.id) messages
    from trips t join users c on c.id=t.client_id left join users d on d.id=t.driver_id`;
  const SUG=`(select json_agg(x order by x.id) from (select s.id,s.body,s.at,a.name,a.role from suggestions s join users a on a.id=s.author_id where s.user_id=u.id order by s.id desc limit 100) x)`;
  const misSug=async u=>(await one(`select coalesce(${SUG},'[]') m from users u where id=$1`,[u.id])).m;
  const vivo=t=>t.status<5&&!t.cancelled_by;
  /** Trae el flete solo si la persona puede verlo. */
  async function mio(id,u,c=db,lock=''){
    const t=await one(`select * from trips where id=$1 ${lock}`,[int(id,'Pedido',1,2**31)],c);
    if(!t||(u.role==='cliente'&&t.client_id!==u.id)||(u.role==='chofer'&&t.driver_id!==u.id))no(404,'No encontramos ese pedido.');
    return t}
  async function estado(u){
    if(u.role==='cliente')return{user:pub(u),suggestions:await misSug(u),trips:await all(DETALLE+' where t.client_id=$1 order by t.id desc limit 30',[u.id])};
    if(u.role==='chofer'){
      // Antes de aceptar se muestran los barrios, no las direcciones ni los datos del cliente.
      const offers=u.available?await all(`select id,from_zone,to_zone,items,vehicle,helper,floors,pay,day,slot,km,total,fee_pct from trips t
        where status=0 and cancelled_by is null and vehicle<=$2 and not exists(select 1 from rejections r where r.trip_id=t.id and r.driver_id=$1) order by day nulls first,id`,[u.id,u.vehicle]):[];
      return{user:pub(u),suggestions:await misSug(u),offers,trips:await all(DETALLE+' where t.driver_id=$1 order by t.id desc limit 50',[u.id]),
        totals:await one(`select count(*) n,coalesce(sum(total*(1-fee_pct/100)),0) net from trips where driver_id=$1 and status=5 and cancelled_by is null`,[u.id])}}
    return{user:pub(u),trips:await all(DETALLE+` where (t.status<5 and t.cancelled_by is null) or t.id in(select id from trips order by id desc limit 200) order by t.id desc`),
      drivers:await all(`select id,name,phone,vehicle,plate,insured_until,active,available from users where role='chofer' order by name`),rates:await tarifas(),
      suggestions:await all(`select u.id,u.name,u.phone,u.role,${SUG} messages from users u join (select user_id,max(id) last from suggestions group by 1 order by 2 desc limit 100) l on l.user_id=u.id order by l.last desc`),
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
  ['POST','/api/cotizar','cliente',async({b})=>cotizar(leerPedido(b),await tarifas())],
  ['POST','/api/pedidos','cliente',async({u,b})=>{
    const p=leerPedido(b),fa=text(b.from_addr,'Dirección de retiro',120),ta=text(b.to_addr,'Dirección de entrega',120),it=text(b.items,'Qué llevamos',300),pay=pick(b.pay,PAGOS,'Pago');
    const day=b.day?fecha(b.day,'Día'):null,slot=day?pick(b.slot,FRANJAS,'Horario'):null;
    if(day&&day<hoy())no(400,'El día ya pasó.');
    const r=await tarifas(),q=cotizar(p,r);
    // Si cambiaron las tarifas mientras completaba el pedido, tiene que ver el precio nuevo antes de confirmar.
    if(b.total!==q.total)no(409,'El precio se actualizó. Revisalo y confirmá de nuevo.');
    return tx(async c=>{
      await c.query('select 1 from users where id=$1 for update',[u.id]);
      if((await one('select count(*) n from trips where client_id=$1 and status<5 and cancelled_by is null',[u.id],c)).n>=5)no(409,'Ya tenés 5 pedidos en curso.');
      const t=await one(`insert into trips(client_id,from_zone,from_addr,to_zone,to_addr,items,vehicle,helper,floors,pay,day,slot,km,lines,total,fee_pct)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,[u.id,p.from_zone,fa,p.to_zone,ta,it,p.vehicle,p.helper,p.floors,pay,day,slot,q.km,JSON.stringify(q.lines),q.total,r.comision],c);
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
    await evento(c,t.id,t.status+1,u.id);return{}})],
  ['POST','/api/pedidos/:id/cancelar',['cliente','admin'],({u,id,b})=>tx(async c=>{
    const t=await mio(id,u,c,'for update');if(!vivo(t))no(409,'Ese pedido ya terminó.');
    if(u.role==='cliente'&&t.status>1)no(409,'El chofer ya está en camino. Escribile a soporte por el chat.');
    const why=b.reason?text(b.reason,'Motivo',200):null;
    await c.query('update trips set cancelled_by=$2,cancel_reason=$3 where id=$1',[t.id,u.role,why]);
    await evento(c,t.id,null,u.id,'Cancelado por '+(u.role==='admin'?'soporte':'el cliente')+(why?': '+why:''));return{}})],
  ['POST','/api/pedidos/:id/calificar','cliente',async({u,id,b})=>{const t=await mio(id,u);
    if(t.status!==5||t.cancelled_by||t.stars)no(409,'No se puede calificar este pedido.');
    await db.query('update trips set stars=$2 where id=$1 and stars is null',[t.id,int(b.stars,'Calificación',1,5)]);return{}}],
  ['POST','/api/pedidos/:id/mensajes','*',async({u,id,b})=>{const t=await mio(id,u);
    if(!vivo(t)&&u.role!=='admin')no(409,'El chat de este pedido está cerrado.');
    await db.query('insert into messages(trip_id,user_id,body) values($1,$2,$3)',[t.id,u.id,text(b.body,'Mensaje',500)]);return{}}],
  ['POST','/api/pedidos/:id/asignar','admin',({u,id,b})=>tx(async c=>{
    const t=await mio(id,u,c,'for update');if(!vivo(t)||t.status>2)no(409,'Ya no se puede cambiar el chofer.');
    await dar(c,t,int(b.driver_id,'Chofer',1,2**31),u.id);return{}})],
  // Soporte responde indicando "user_id"; los demás siempre escriben en su propia conversación.
  ['POST','/api/sugerencias','*',async({u,b})=>{limit('sug'+u.id,u.role==='admin'?1000:40);
    const to=u.role==='admin'?int(b.user_id,'Persona',1,2**31):u.id,body=text(b.body,'Mensaje',1000);
    if(!await one(`select 1 from users where id=$1 and role<>'admin'`,[to]))no(404,'No encontramos a esa persona.');
    await db.query('insert into suggestions(user_id,author_id,body) values($1,$2,$3)',[to,u.id,body]);return{}}],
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

  async function body(req){let n=0;const parts=[];for await(const c of req){if((n+=c.length)>20000)no(413,'El pedido es demasiado grande.');parts.push(c)}
    if(!n)return{};let j;try{j=JSON.parse(Buffer.concat(parts))}catch{no(400,'Datos no válidos.')}return j&&typeof j==='object'&&!Array.isArray(j)?j:no(400,'Datos no válidos.')}
  async function api(req,url){
    const r=R.find(r=>r.m===req.method&&r.re.test(url.pathname));if(!r)no(404,'No existe.');
    const fwd=(req.headers['x-forwarded-for']??'').split(',').map(s=>s.trim()).filter(Boolean);
    const ctx={id:url.pathname.match(r.re)[1],ip:(trustProxy&&fwd.at(-trustProxy))||req.socket.remoteAddress};
    if(r.roles){ctx.token=(req.headers.authorization??'').replace(/^Bearer /,'');
      ctx.u=ctx.token&&await one('select u.* from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now() and u.active',[sha(ctx.token)]);
      if(!ctx.u)no(401,'Tenés que ingresar de nuevo.');if(r.roles!=='*'&&!r.roles.includes(ctx.u.role))no(403,'No tenés permiso.')}
    if(req.method==='POST')ctx.b=await body(req);
    return r.fn(ctx)}

  return http.createServer(async(req,res)=>{
    const send=(code,data,type='application/json; charset=utf-8',h={})=>{res.writeHead(code,{'content-type':type,'x-content-type-options':'nosniff','referrer-policy':'no-referrer',...h});res.end(data)};
    try{
      const url=new URL(req.url,'http://x');
      if(url.pathname==='/salud')return send(200,'{"ok":true}');
      if(url.pathname.startsWith('/api/')){
        // Las apps Android llaman desde otro origen; la sesión viaja en un encabezado, no en cookies.
        res.setHeader('access-control-allow-origin','*');res.setHeader('access-control-allow-headers','authorization,content-type');
        if(req.method==='OPTIONS')return send(204);
        return send(200,JSON.stringify(await api(req,url)),undefined,{'cache-control':'no-store'})}
      if(url.pathname==='/')return send(302,'',undefined,{location:'/cliente/'});
      const file=path.join(WEB,decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':''));
      const type=MIME[path.extname(file)];if(!file.startsWith(WEB+path.sep)||!type)return send(404,'No existe.','text/plain; charset=utf-8');
      send(200,await readFile(file),type,{'cache-control':'no-cache','x-frame-options':'DENY','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'"});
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
