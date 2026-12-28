import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createApp,primerAdmin,phone} from '../server/app.js';
import {crearGeo,sinPiso,lindo} from '../server/geo.js';
import http from 'node:http';
const db=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??'postgres:///fletes_test'});
let app,base,cli,cli2,ch1,ch2,adm;const ids={};
const call=async(token,path,body)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body&&JSON.stringify(body)});return{code:r.status,...await r.json()}};
const pedido={from_zone:'Caballito',to_zone:'Palermo',from_addr:'Calle 1',to_addr:'Calle 2',items:'Heladera',vehicle:0,helper:true,floors:1,pay:'Efectivo'};
const pedir=async(t,x={})=>{const p={...pedido,...x};const q=await call(t,'/api/cotizar',p);return call(t,'/api/pedidos',{...p,total:q.total})};
before(async()=>{
  await db.query('drop schema public cascade;create schema public');
  const P={'corrientes 1234':{lat:-34.6038,lon:-58.3841,nombre:'Corrientes Av. 1234',zona:'San Nicolás'},'santa fe 3200':{lat:-34.5885,lon:-58.4105,nombre:'Santa Fe Av. 3200',zona:'Palermo'}};
  app=await createApp(db,{geo:{sugerir:async()=>[{texto:'Corrientes Av.',completa:false}],ubicar:async d=>P[d.toLowerCase()]??null,ruta:async()=>({km:12.4,min:30,linea:[[-34.6,-58.38],[-34.59,-58.41]]})}});await new Promise(r=>app.listen(0,r));base='http://localhost:'+app.address().port;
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
test('sugerencias: aceptar crea un ticket y descartar lo cierra',async()=>{
  for(const[t,b]of[[cli,'Falta mi barrio'],[ch1,'Botón más grande']])assert.equal((await call(t,'/api/sugerencias',{body:b})).code,200);
  let E=await call(adm,'/api/estado');const[x,y]=['Falta mi barrio','Botón más grande'].map(b=>E.ideas.find(i=>i.body===b).id);
  assert.equal((await call(cli,'/api/sugerencias/'+x,{status:'Aceptada'})).code,403);
  for(let k=0;k<2;k++)assert.equal((await call(adm,'/api/sugerencias/'+x,{status:'Aceptada'})).code,200);
  assert.equal((await call(adm,'/api/sugerencias/'+y,{status:'Descartada',note:'Ya existe'})).code,200);
  E=await call(adm,'/api/estado');assert.deepEqual(E.tickets.map(t=>[t.title,t.area,t.status,t.from_name]),[['Falta mi barrio','Cliente','Nuevo','Ana']]);
  const m=(await call(ch1,'/api/estado')).ideas;assert.deepEqual(m.map(i=>[i.state,'note'in i,'status'in i]),[['Enviada',false,false]]);assert.equal((await call(cli,'/api/estado')).ideas[0].state,'Aceptada');assert.equal((await call(cli2,'/api/estado')).ideas.length,0);
  await call(adm,'/api/sugerencias/'+x,{status:'Descartada'});assert.equal((await call(adm,'/api/estado')).tickets[0].status,'Descartado');
  await call(adm,'/api/sugerencias/'+x,{status:'Aceptada'});assert.equal((await call(adm,'/api/estado')).tickets[0].status,'Nuevo');
  assert.equal((await call(adm,'/api/sugerencias/999',{status:'Aceptada'})).code,404)});
test('soporte: el bot resuelve en el momento',async()=>{
  const di=async(t,b)=>{const r=await call(t,'/api/soporte',typeof b==='string'?{body:b}:b);assert.equal(r.code,200,r.error);const m=(await call(t,'/api/estado')).support.messages.at(-1);assert.equal(m.role,'bot','siempre contesta el bot');return m};
  for(const t of(await call(cli,'/api/estado')).trips)if(!t.cancelled_by&&t.status<5)await call(adm,`/api/pedidos/${t.id}/cancelar`,{});
  assert.match((await di(cli,{menu:true})).body,/En qué te ayudo/);assert.match((await di(cli,'¿Cuánto CUESTA un viaje?')).body,/50\.000/);assert.match((await di(cli,'donde está mi flete')).body,/No tenés fletes/);assert.match((await di(ch2,'cuándo cobro?')).body,/0 %/);
  // cancelar con confirmación
  let{id}=await pedir(cli);let m=await di(cli,'quiero cancelar');assert.match(m.body,new RegExp('¿Cancelo el pedido '+id));
  assert.equal((await call(cli,'/api/soporte',{accion:'cancelar_si',trip:1})).code,409,'solo opciones ofrecidas');
  assert.match((await di(cli,{accion:'cancelar_si',trip:id})).body,/cancelé/);assert.equal((await call(cli,'/api/estado')).trips[0].cancelled_by,'cliente');
  // el cliente pide otro chofer
  id=(await pedir(cli)).id;await call(ch1,`/api/pedidos/${id}/aceptar`,{});m=await di(cli,'el chofer no viene');assert.ok(m.options.some(o=>o.a==='otro_chofer'));await di(cli,{accion:'otro_chofer',trip:id});
  assert.equal((await call(cli,'/api/estado')).trips[0].driver_name,null);assert.ok(!(await call(ch1,'/api/estado')).offers.some(o=>o.id===id));
  // el chofer lo libera
  await call(ch2,`/api/pedidos/${id}/aceptar`,{});await call(ch2,`/api/pedidos/${id}/avanzar`,{from:1});await di(ch2,'no puedo ir');await di(ch2,{accion:'soltar_si',trip:id});assert.equal((await call(cli,'/api/estado')).trips[0].status,0);
  // con la carga arriba no se puede soltar: queda un caso
  await call(adm,`/api/pedidos/${id}/asignar`,{driver_id:ids.a});for(const from of[1,2])await call(ch1,`/api/pedidos/${id}/avanzar`,{from});assert.match((await di(ch1,'no puedo seguir')).body,/no puedo pasarlo/);assert.match((await di(ch1,'Pinché una rueda')).body,/caso 1/);
  assert.match((await di(cli,'Tuve un accidente')).body,/911/);assert.match((await di(cli,'xyz zzz')).body,/No entendí/);assert.match((await di(cli,{accion:'registrar'})).body,/caso 3/);
  const g=(await call(adm,'/api/estado')).support;assert.deepEqual(g.find(x=>x.name==='Ana').cases.map(k=>[k.kind,k.detail]),[['Otro problema','xyz zzz'],['Urgente','Tuve un accidente']]);
  const a=g.find(x=>x.name==='Chofer a');assert.equal(a.cases[0].trip_id,id);assert.equal((await call(cli,'/api/soporte/'+a.id,{body:'x'})).code,403);
  assert.equal((await call(adm,'/api/soporte/'+a.id,{body:'Fue la grúa',caso:1})).code,200);assert.equal((await call(adm,'/api/soporte/'+a.id,{body:'x',caso:1})).code,409);assert.match((await call(ch1,'/api/estado')).support.messages.at(-1).body,/Caso 1 resuelto/);
  assert.match((await di(ch1,'hola')).body,/ayudo/);await call(adm,`/api/pedidos/${id}/cancelar`,{});
  const f={audience:'Todos',question:'¿Llevan mascotas?',keywords:'mascota, perro',answer:'Sí.',active:true},q=await call(adm,'/api/respuestas',f);assert.equal((await di(cli,'llevo mi perro')).body,'Sí.');
  await call(adm,'/api/respuestas/'+q.id,{...f,active:false});assert.match((await di(cli,'llevo mi perro')).body,/No entendí/)});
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
test('direcciones: sugerencias, barrio automático y respaldo',async()=>{
  assert.equal(sinPiso('Corrientes 1234, 3B, timbre 2'),'Corrientes 1234');assert.equal(sinPiso('González, Joaquín V. 1200'),'González, Joaquín V. 1200');assert.equal(lindo('25 DE MAYO 300, CABA, CABA'),'25 de Mayo 300');
  let caido=false;const f=(direccion,x,y,cod_partido='caba')=>({direccion,cod_partido,...(x&&{coordenadas:{x,y}})});
  const s=http.createServer((q,r)=>{const u=new URL(q.url,'http://x'),d=u.searchParams.get('direccion');if(caido&&!u.pathname.startsWith('/g/')){r.statusCode=503;return r.end('{}')}
    r.end(JSON.stringify(u.pathname==='/datos_utiles'?{barrio:u.searchParams.get('x')==='-58.46'?'Nuñez':'San Nicolas'}:u.pathname.startsWith('/g/')?{direcciones:[{nomenclatura:'AV RIVADAVIA 100, CABA',ubicacion:{lat:-34.608,lon:-58.371}}]}
      :{direccionesNormalizadas:d==='corri, caba'?[f('CORRIENTES AV., CABA, CABA'),f('Corrientes, Campana',0,0,'campana')]:d==='cuba 100, caba'?[f('CUBA 100, CABA','-58.46','-34.545'),f('CUBA PJE. 100, CABA','-58.38','-34.6')]:d==='cub 100, caba'?[f('CUBA 100, CABA','-58.46','-34.545'),f('CUBAS 100, CABA','-58.5','-34.6')]:[]}))}).listen(0);
  await new Promise(r=>s.once('listening',r));const b='http://localhost:'+s.address().port,g=crearGeo({usig:b,datos:b,georef:b+'/g',osrm:b,pausa:0});
  assert.deepEqual(await g.sugerir('corri'),[{texto:'Corrientes Av.',completa:false}]);assert.deepEqual(await g.sugerir('co'),[]);
  assert.deepEqual(await g.ubicar('cuba 100, 2A'),{nombre:'Cuba 100',lat:-34.545,lon:-58.46,zona:'Núñez'});assert.equal(await g.ubicar('cub 100'),null,'ambigua');assert.equal((await g.ubicar('cub 100','Núñez')).nombre,'Cuba 100');
  caido=true;assert.deepEqual(await g.ubicar('rivadavia 100'),{lat:-34.608,lon:-58.371,nombre:'Av Rivadavia 100',zona:'Puerto Madero'});s.closeAllConnections();s.close();
  // sin barrio: lo completa la dirección, o se pide
  const p={...pedido,from_zone:null,to_zone:null,from_addr:'Corrientes 1234',to_addr:'Santa Fe 3200',from_unit:'3B'},q=await call(cli2,'/api/cotizar',p);assert.equal(q.km,12);assert.equal(q.from.zona,'San Nicolás');
  assert.equal((await call(cli2,'/api/cotizar',{...p,to_addr:''})).total,null);assert.equal((await call(cli2,'/api/pedidos',{...p,to_addr:'Nada 1',total:1})).code,400);
  assert.equal((await call(cli2,'/api/direcciones',{q:'corri'})).sugerencias.length,1);assert.equal((await call(ch1,'/api/direcciones',{q:'corri'})).code,403);
  const{id}=await call(cli2,'/api/pedidos',{...p,total:q.total}),t=(await call(cli2,'/api/estado')).trips.find(t=>t.id===id);assert.deepEqual([t.from_addr,t.from_zone,t.to_addr,t.to_zone],['Corrientes 1234, 3B','San Nicolás','Santa Fe 3200','Palermo']);
  await call(cli2,`/api/pedidos/${id}/cancelar`,{})});
test('foto del chofer',async()=>{
  assert.equal((await call(ch1,'/api/foto',{data:Buffer.from('<svg>'.repeat(50)).toString('base64')})).code,400);assert.equal((await call(cli,'/api/foto',{data:''})).code,403);
  const jpg=Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(90000)]);assert.equal((await call(ch1,'/api/foto',{data:jpg.toString('base64')})).code,200);
  const k=(await call(ch1,'/api/estado')).user.photo,r=await fetch(`${base}/foto/${k}.jpg`);assert.equal(r.headers.get('content-type'),'image/jpeg');assert.equal((await r.arrayBuffer()).byteLength,90003);
  assert.equal((await fetch(`${base}/foto/${'a'.repeat(24)}.jpg`)).status,404)});
test('tickets',async()=>{
  const t={title:'Sumar barrios',detail:'',kind:'Mejora',area:'Cliente',priority:'Alta',status:'Nuevo'};
  assert.equal((await call(cli,'/api/tickets',t)).code,403);const{id}=await call(adm,'/api/tickets',t);
  assert.equal((await call(adm,'/api/tickets/'+id,{...t,status:'Listo'})).code,200);assert.equal((await call(adm,'/api/tickets/'+id,{...t,status:'x'})).code,400);assert.equal((await call(adm,'/api/tickets/999',t)).code,404);
  assert.equal((await call(adm,'/api/estado')).tickets[0].status,'Listo')});
test('precio cambiado, fecha pasada y límite de pedidos',async()=>{
  assert.equal((await call(cli2,'/api/pedidos',{...pedido,total:1})).code,409);
  assert.equal((await pedir(cli2,{day:'2020-01-01',slot:'tarde'})).code,400);assert.equal((await pedir(cli2,{day:'2030-02-30',slot:'tarde'})).code,400);
  const r=await Promise.all(Array.from({length:7},()=>pedir(cli2,{day:'2099-01-01',slot:'tarde'})));assert.equal(r.filter(x=>x.code===200).length,5)});
test('baja de chofer cierra su sesión y frena claves',async()=>{
  assert.equal((await call(adm,'/api/choferes/'+ids.a,{name:'Chofer a',phone:'1100000001',vehicle:0,plate:'AA',active:false})).code,200);
  assert.equal((await call(ch1,'/api/estado')).code,401);
  let c;for(let i=0;i<11;i++)c=(await call('','/api/ingreso',{role:'admin',phone:'1100000000',password:'mala-clave'})).code;assert.equal(c,429)});
test('no sirve archivos de afuera',async()=>{for(const p of['/..%2fpackage.json','/%2e%2e/server/app.js','/%'])assert.equal((await fetch(base+p)).status,404)});
