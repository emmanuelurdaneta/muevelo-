import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createApp,primerAdmin,phone} from '../server/app.js';
const db=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??'postgres:///fletes_test'});
let app,base,cli,cli2,ch1,ch2,adm;const ids={};
const call=async(token,path,body)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body&&JSON.stringify(body)});return{code:r.status,...await r.json()}};
const pedido={from_zone:'Caballito',to_zone:'Palermo',from_addr:'Calle 1',to_addr:'Calle 2',items:'Heladera',vehicle:0,helper:true,floors:1,pay:'Efectivo'};
const pedir=async(t,x={})=>{const p={...pedido,...x};const q=await call(t,'/api/cotizar',p);return call(t,'/api/pedidos',{...p,total:q.total})};
before(async()=>{
  await db.query('drop schema public cascade;create schema public');
  const P={'corrientes 1234':{lat:-34.6038,lon:-58.3841,nombre:'AV CORRIENTES 1234'},'santa fe 3200':{lat:-34.5885,lon:-58.4105,nombre:'AV SANTA FE 3200'}};
  app=await createApp(db,{geo:{ubicar:async d=>P[d.toLowerCase()]??null,ruta:async()=>({km:12.4,min:30,linea:[[-34.6,-58.38],[-34.59,-58.41]]})}});await new Promise(r=>app.listen(0,r));base='http://localhost:'+app.address().port;
  await primerAdmin(db,'1100000000','clave-admin');
  adm=(await call('','/api/ingreso',{role:'admin',phone:'1100000000',password:'clave-admin'})).token;
  for(const[k,v,ph]of[['a',0,'1100000001'],['b',1,'1100000002']])ids[k]=(await call(adm,'/api/choferes',{name:'Chofer '+k,phone:ph,vehicle:v,plate:'aa000aa',password:'clave-chofer'})).id;
  const ing=async ph=>{const t=(await call('','/api/ingreso',{role:'chofer',phone:ph,password:'clave-chofer'})).token;await call(t,'/api/disponible',{available:true});return t};
  ch1=await ing('1100000001');ch2=await ing('1100000002');
  cli=(await call('','/api/registro',{name:'Ana',phone:'1100000003',password:'clave-cliente'})).token;
  cli2=(await call('','/api/registro',{name:'Beto',phone:'1100000004',password:'clave-cliente'})).token});
after(async()=>{app.closeAllConnections();app.close();await db.end()});

test('normaliza celulares argentinos',()=>{for(const p of['+54 9 11 1234-5678','011 15 1234 5678','1112345678'])assert.equal(phone(p),'1112345678');assert.throws(()=>phone('123'))});
test('flete completo',async()=>{
  const {id,code}=await pedir(cli);assert.equal(code,200);
  const o=(await call(ch1,'/api/estado')).offers.find(x=>x.id===id);assert.equal(o.total,96000);assert.ok(!('from_addr'in o)&&!('client_phone'in o));
  assert.equal((await call(ch1,`/api/pedidos/${id}/aceptar`,{})).code,200);
  assert.equal((await call(ch2,`/api/pedidos/${id}/aceptar`,{})).code,409);
  assert.equal((await call(ch2,`/api/pedidos/${id}/mensajes`,{body:'x'})).code,404);
  for(const[t,b]of[[cli,'hola'],[ch1,'voy'],[adm,'ok']])assert.equal((await call(t,`/api/pedidos/${id}/mensajes`,{body:b})).code,200);
  assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from:1})).code,200);
  assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from:1})).code,409,'doble toque');
  assert.equal((await call(cli,`/api/pedidos/${id}/cancelar`,{})).code,409);
  for(const from of[2,3,4])assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from})).code,200);
  assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from:5})).code,409);
  assert.equal((await call(cli,`/api/pedidos/${id}/calificar`,{stars:5})).code,200);
  assert.equal((await call(cli,`/api/pedidos/${id}/calificar`,{stars:1})).code,409);
  const t=(await call(cli,'/api/estado')).trips[0];assert.equal(t.status,5);assert.equal(t.messages.length,3);assert.equal(t.events.length,6);
  const s=await call(ch1,'/api/estado');assert.deepEqual(s.totals,{n:1,net:96000})});
test('dos choferes aceptan a la vez y gana uno',async()=>{const{id}=await pedir(cli);
  const r=await Promise.all([ch1,ch2].map(t=>call(t,`/api/pedidos/${id}/aceptar`,{})));assert.deepEqual(r.map(x=>x.code).sort(),[200,409]);
  assert.equal((await call(cli,`/api/pedidos/${id}/cancelar`,{})).code,200)});
test('un solo flete en marcha por chofer',async()=>{const a=(await pedir(cli)).id,b=(await pedir(cli)).id;
  for(const i of[a,b])assert.equal((await call(ch1,`/api/pedidos/${i}/aceptar`,{})).code,200);
  assert.equal((await call(ch1,`/api/pedidos/${a}/avanzar`,{from:1})).code,200);assert.equal((await call(ch1,`/api/pedidos/${b}/avanzar`,{from:1})).code,409);
  assert.equal((await call(adm,`/api/pedidos/${a}/asignar`,{driver_id:ids.b})).code,200,'soporte reasigna');
  assert.equal((await call(ch1,`/api/pedidos/${b}/avanzar`,{from:1})).code,200);
  for(const i of[a,b])assert.equal((await call(adm,`/api/pedidos/${i}/cancelar`,{reason:'prueba'})).code,200)});
test('vehículo, rechazo y permisos',async()=>{const{id}=await pedir(cli,{vehicle:1});
  assert.ok(!(await call(ch1,'/api/estado')).offers.some(o=>o.id===id));assert.equal((await call(ch1,`/api/pedidos/${id}/aceptar`,{})).code,409);
  await call(ch2,`/api/pedidos/${id}/rechazar`,{});assert.ok(!(await call(ch2,'/api/estado')).offers.some(o=>o.id===id));
  assert.equal((await call(cli2,`/api/pedidos/${id}/cancelar`,{})).code,404);assert.equal((await call(cli2,'/api/estado')).trips.length,0);
  for(const p of['tarifas','choferes'])assert.equal((await call(cli,'/api/'+p,{})).code,403);
  assert.equal((await call('x','/api/estado')).code,401)});
test('sugerencias: cada uno ve la suya y soporte responde',async()=>{
  for(const[t,b]of[[cli,'Falta mi barrio'],[ch1,'Botón más grande']])assert.equal((await call(t,'/api/sugerencias',{body:b,user_id:1})).code,200);
  const L=(await call(adm,'/api/estado')).suggestions;assert.deepEqual(L.map(x=>x.role),['chofer','cliente']);
  assert.equal((await call(adm,'/api/sugerencias',{user_id:L[1].id,body:'Gracias'})).code,200);
  assert.deepEqual((await call(cli,'/api/estado')).suggestions.map(m=>[m.role,m.body]),[['cliente','Falta mi barrio'],['admin','Gracias']]);
  assert.equal((await call(ch1,'/api/estado')).suggestions.length,1);assert.equal((await call(cli2,'/api/estado')).suggestions.length,0);
  assert.equal((await call(cli,'/api/sugerencias',{body:' '})).code,400);assert.equal((await call(adm,'/api/sugerencias',{user_id:1,body:'x'})).code,404)});
test('mapa: precio por recorrido real y ubicación del chofer',async()=>{
  const p={from_zone:'San Nicolás',to_zone:'Palermo',from_addr:'Corrientes 1234',to_addr:'Santa Fe 3200'};
  const q=await call(cli,'/api/cotizar',{...pedido,...p});assert.equal(q.km,12);assert.equal(q.route.length,2);
  assert.equal((await call(ch1,'/api/ubicacion',{lat:-34.6,lon:-58.4})).code,200);assert.equal((await db.query('select lat from users where id=$1',[ids.a])).rows[0].lat,null,'sin flete no se guarda');
  const{id}=await pedir(cli,p);const o=(await call(ch1,'/api/estado')).offers.find(x=>x.id===id);assert.ok(o.from_c&&!('from_lat'in o)&&o.client_rep);
  await call(ch1,`/api/pedidos/${id}/aceptar`,{});await call(ch1,'/api/ubicacion',{lat:-34.62,lon:-58.44});
  const ver=async()=>(await call(cli,'/api/estado')).trips.find(t=>t.id===id);assert.equal((await ver()).driver_loc,null,'antes de salir no se comparte');
  await call(ch1,`/api/pedidos/${id}/avanzar`,{from:1});const t=await ver();assert.equal(t.driver_loc.lat,-34.62);assert.equal(t.approach.linea.length,2);assert.equal(t.route.length,2);
  for(const from of[2,3,4])await call(ch1,`/api/pedidos/${id}/avanzar`,{from});assert.equal((await db.query('select lat from users where id=$1',[ids.a])).rows[0].lat,null);
  assert.equal((await call(ch1,`/api/pedidos/${id}/calificar`,{stars:4})).code,200);assert.equal((await call(ch1,`/api/pedidos/${id}/calificar`,{stars:1})).code,409);
  assert.deepEqual((await call(cli,'/api/estado')).user.rep,{trips:2,stars:4,votes:1});assert.deepEqual((await call(ch1,'/api/estado')).user.rep,{trips:2,stars:5,votes:1})});
test('foto del chofer',async()=>{
  assert.equal((await call(ch1,'/api/foto',{data:Buffer.from('<svg>'.repeat(50)).toString('base64')})).code,400);assert.equal((await call(cli,'/api/foto',{data:''})).code,403);
  const jpg=Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(90000)]);assert.equal((await call(ch1,'/api/foto',{data:jpg.toString('base64')})).code,200);
  const k=(await call(ch1,'/api/estado')).user.photo,r=await fetch(`${base}/foto/${k}.jpg`);assert.equal(r.headers.get('content-type'),'image/jpeg');assert.equal((await r.arrayBuffer()).byteLength,90003);
  assert.equal((await fetch(`${base}/foto/${'a'.repeat(24)}.jpg`)).status,404)});
test('tickets desde una sugerencia',async()=>{
  const s=(await call(adm,'/api/estado')).suggestions.find(x=>x.role==='cliente').messages[0].id,t={title:'Sumar barrios',detail:'',kind:'Mejora',area:'Cliente',priority:'Alta',status:'Nuevo'};
  assert.equal((await call(cli,'/api/tickets',t)).code,403);const{id}=await call(adm,'/api/tickets',{...t,suggestion_id:s});
  assert.equal((await call(adm,'/api/tickets/'+id,{...t,status:'Listo'})).code,200);assert.equal((await call(adm,'/api/tickets/'+id,{...t,status:'x'})).code,400);assert.equal((await call(adm,'/api/tickets/999',t)).code,404);
  const k=(await call(adm,'/api/estado')).tickets[0];assert.deepEqual([k.status,k.from_name,k.suggestion_id],['Listo','Ana',s])});
test('precio cambiado, fecha pasada y límite de pedidos',async()=>{
  assert.equal((await call(cli2,'/api/pedidos',{...pedido,total:1})).code,409);
  assert.equal((await pedir(cli2,{day:'2020-01-01',slot:'tarde'})).code,400);assert.equal((await pedir(cli2,{day:'2030-02-30',slot:'tarde'})).code,400);
  const r=await Promise.all(Array.from({length:7},()=>pedir(cli2,{day:'2099-01-01',slot:'tarde'})));assert.equal(r.filter(x=>x.code===200).length,5)});
test('baja de chofer cierra su sesión y frena claves',async()=>{
  assert.equal((await call(adm,'/api/choferes/'+ids.a,{name:'Chofer a',phone:'1100000001',vehicle:0,plate:'AA',active:false})).code,200);
  assert.equal((await call(ch1,'/api/estado')).code,401);
  let c;for(let i=0;i<11;i++)c=(await call('','/api/ingreso',{role:'admin',phone:'1100000000',password:'mala-clave'})).code;assert.equal(c,429)});
test('no sirve archivos de afuera',async()=>{for(const p of['/..%2fpackage.json','/%2e%2e/server/app.js','/%'])assert.equal((await fetch(base+p)).status,404)});
