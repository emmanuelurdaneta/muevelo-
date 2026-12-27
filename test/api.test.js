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
  app=await createApp(db);await new Promise(r=>app.listen(0,r));base='http://localhost:'+app.address().port;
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
test('precio cambiado, fecha pasada y límite de pedidos',async()=>{
  assert.equal((await call(cli2,'/api/pedidos',{...pedido,total:1})).code,409);
  assert.equal((await pedir(cli2,{day:'2020-01-01',slot:'tarde'})).code,400);assert.equal((await pedir(cli2,{day:'2030-02-30',slot:'tarde'})).code,400);
  const r=await Promise.all(Array.from({length:7},()=>pedir(cli2,{day:'2099-01-01',slot:'tarde'})));assert.equal(r.filter(x=>x.code===200).length,5)});
test('baja de chofer cierra su sesión y frena claves',async()=>{
  assert.equal((await call(adm,'/api/choferes/'+ids.a,{name:'Chofer a',phone:'1100000001',vehicle:0,plate:'AA',active:false})).code,200);
  assert.equal((await call(ch1,'/api/estado')).code,401);
  let c;for(let i=0;i<11;i++)c=(await call('','/api/ingreso',{role:'admin',phone:'1100000000',password:'mala-clave'})).code;assert.equal(c,429)});
test('no sirve archivos de afuera',async()=>{for(const p of['/..%2fpackage.json','/%2e%2e/server/app.js','/%'])assert.equal((await fetch(base+p)).status,404)});
