import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createApp,primerAdmin,phone,docsDeEjemplo} from '../server/app.js';
import {crearGeo,sinPiso,lindo} from '../server/geo.js';
import http from 'node:http';
import {simular,avance} from '../server/simular.js';
const db=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??'postgres:///fletes_test'});
let app,base,cli,cli2,ch1,ch2,adm;const ids={};
const call=async(token,path,body)=>{
  // El código de retiro lo dicta el cliente; acá se lee de la base.
  if(path.endsWith('/avanzar')&&body.from===2&&!('code'in body))body={...body,code:(await db.query('select code from trips where id=$1',[path.split('/')[3]])).rows[0]?.code};
  const r=await fetch(base+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body&&JSON.stringify(body)});return{code:r.status,...await r.json()}};
const pedido={from_zone:'Caballito',to_zone:'Palermo',from_addr:'Calle 1',to_addr:'Calle 2',items:'Heladera',vehicle:0,helper:true,floors:1,pay:'Efectivo',permitido:true};
const pedir=async(t,x={})=>{const p={...pedido,...x};const q=await call(t,'/api/cotizar',p);return call(t,'/api/pedidos',{...p,total:q.total})};
before(async()=>{
  await db.query('drop schema public cascade;create schema public');
  const P={'corrientes 1234':{lat:-34.6038,lon:-58.3841,nombre:'Corrientes Av. 1234',zona:'San Nicolás'},'santa fe 3200':{lat:-34.5885,lon:-58.4105,nombre:'Santa Fe Av. 3200',zona:'Palermo'}};
  app=await createApp(db,{geo:{sugerir:async()=>[{texto:'Corrientes Av.',completa:false}],ubicar:async d=>P[d.toLowerCase()]??null,ruta:async()=>({km:12.4,min:30,linea:[[-34.6,-58.38],[-34.59,-58.41]]})}});await new Promise(r=>app.listen(0,r));base='http://localhost:'+app.address().port;
  await primerAdmin(db,'1100000000','clave-admin');
  adm=(await call('','/api/ingreso',{role:'admin',phone:'1100000000',password:'clave-admin'})).token;
  for(const[k,v,ph]of[['a',0,'1100000001'],['b',1,'1100000002']])ids[k]=(await call(adm,'/api/choferes',{name:'Chofer '+k,phone:ph,vehicle:v,plate:'aa000aa',password:'clave-chofer'})).id;
  for(const i of Object.values(ids))await docsDeEjemplo(db,i);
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
test('simulación: el auto se mueve según el estado',async()=>{
  assert.deepEqual(avance([[0,0],[0,1],[0,2]],.75),[0,1.5]);const at=new Date(0),t={status:4,events:[{status:4,at}],route:[[-34.6,-58.4],[-34.6,-58.5]],from_zone:'Flores',to_zone:'Palermo'};
  assert.ok(Math.abs(simular(t,36568).driver_loc.lon+58.45)<.001,'a mitad de camino');assert.equal(simular(t,99e3).driver_loc.moving,false);
  assert.equal((await call(ch1,'/api/simular',{on:true})).code,403);await call(adm,'/api/simular',{on:true});
  const{id}=await pedir(cli2);let a=await call(ch1,'/api/aviso');assert.deepEqual(a.offers.find(o=>o.id===id),{id,from_zone:'Caballito',to_zone:'Palermo',day:null,slot:null,neto:a.offers.find(o=>o.id===id).neto});
  await call(ch1,`/api/pedidos/${id}/aceptar`,{});a=await call(ch1,'/api/aviso');assert.deepEqual([a.trip,a.asignados.length,a.simular],[{id,status:1},1,true]);
  const ver=async()=>(await call(cli2,'/api/estado')).trips.find(t=>t.id===id).driver_loc;assert.equal(await ver(),null);
  await call(ch1,`/api/pedidos/${id}/avanzar`,{from:1});assert.equal((await call(ch1,'/api/ubicacion',{lat:1,lon:1})).code,200);let l=await ver();assert.ok(l.sim&&l.moving&&l.lat<-34);
  await call(ch1,`/api/pedidos/${id}/avanzar`,{from:2});l=await ver();assert.deepEqual([l.lat,l.lon,l.moving],[-34.619,-58.442,false]);
  await call(ch1,`/api/pedidos/${id}/avanzar`,{from:3});assert.equal((await ver()).moving,true);await call(ch1,`/api/pedidos/${id}/avanzar`,{from:4});assert.equal(await ver(),null);
  await call(adm,'/api/simular',{on:false});assert.equal((await call(adm,'/api/estado')).simular,false)});
test('validación: documentos, vencimientos, selfie y suspensión',async()=>{
  const jpg=Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(500)]).toString('base64'),luego=new Date(Date.now()+400*864e5).toISOString().slice(0,10);
  const{id}=await call(adm,'/api/choferes',{name:'Nueva',phone:'1100000009',vehicle:1,plate:'x1',password:'clave-chofer'}),t=(await call('','/api/ingreso',{role:'chofer',phone:'1100000009',password:'clave-chofer'})).token;
  assert.equal((await call(t,'/api/disponible',{available:true})).code,403);let S=await call(t,'/api/estado');assert.ok(!S.user.enabled&&S.documentos.length===8&&S.documentos.every(d=>d.state==='Falta'));
  const sub=(kind,x={})=>call(t,'/api/documentos',{kind,data:jpg,expires:luego,...x});
  assert.equal((await sub('licencia_frente',{category:'B1'})).code,400,'camión con licencia de auto');assert.equal((await sub('vtv',{expires:'2020-01-01'})).code,400);assert.equal((await sub('dni',{data:'eA=='})).code,400);
  for(const d of S.documentos)assert.equal((await sub(d.kind,{category:'C1'})).code,200,d.kind);
  const lg=async()=>(await call(adm,'/api/estado')).drivers.find(d=>d.id===id);let R=(await lg()).revisar;assert.equal(R.length,8);
  assert.equal((await call(t,'/api/documentos/'+R[0].id)).code,403,'solo el backoffice ve las imágenes');assert.equal((await call('','/api/documentos/'+R[0].id)).code,401);assert.equal((await call(adm,'/api/documentos/'+R[0].id)).data,jpg);
  assert.equal((await call(adm,'/api/documentos/'+R[0].id,{ok:false})).code,400,'pide motivo');await call(adm,'/api/documentos/'+R[0].id,{ok:false,note:'Borrosa'});assert.equal((await call(adm,'/api/documentos/'+R[0].id)).code,404,'se borra la imagen');
  for(const x of R.slice(1))assert.equal((await call(adm,'/api/documentos/'+x.id,{ok:true})).code,200);S=await call(t,'/api/estado');assert.ok(!S.user.enabled);assert.equal(S.documentos.find(d=>d.state==='Rechazado').note,'Borrosa');
  await sub(R[0].kind);await call(adm,'/api/documentos/'+(await lg()).revisar[0].id,{ok:true});assert.ok((await call(t,'/api/estado')).user.enabled);assert.deepEqual(await call(t,'/api/disponible',{available:true}),{code:200});
  // selfie cada 7 días
  await db.query(`update documents set at=now()-interval '8 days' where user_id=$1`,[id]);assert.equal((await call(t,'/api/disponible',{available:true})).selfie,true);await call(t,'/api/disponible',{available:true,selfie:jpg});R=(await lg()).revisar;assert.equal(R[0].kind,'control');
  await call(adm,'/api/documentos/'+R[0].id,{ok:false,note:'Es otra persona.'});assert.match((await call(t,'/api/estado')).user.suspended,/no coincide/);await call(adm,`/api/cuentas/${id}/suspender`,{});assert.ok((await call(t,'/api/estado')).user.enabled);
  // vencido
  await db.query(`update documents set expires=current_date-2 where user_id=$1 and kind='vtv'`,[id]);S=await call(t,'/api/estado');assert.ok(!S.user.enabled);assert.equal(S.documentos.find(d=>d.kind==='vtv').state,'Vencido');
  assert.equal((await call(adm,`/api/choferes/${id}/ejemplo`,{})).code,404,'solo en pruebas');await call(adm,'/api/choferes/'+id,{name:'Nueva',phone:'1100000009',vehicle:1,plate:'x1',active:false})});
test('seguridad del viaje: carga prohibida, código, emergencia, bloqueo y promedio bajo',async()=>{
  assert.equal((await pedir(cli2,{permitido:false})).code,400);const{id}=await pedir(cli2);await call(ch1,`/api/pedidos/${id}/aceptar`,{});await call(ch1,`/api/pedidos/${id}/avanzar`,{from:1});
  const code=(await call(cli2,'/api/estado')).trips.find(t=>t.id===id).code;assert.match(code,/^\d{4}$/);assert.equal((await call(ch1,'/api/estado')).trips.find(t=>t.id===id).code,null,'el chofer no lo ve');
  assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from:2,code:'x'})).code,400);assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from:2,code})).code,200);
  for(let k=0;k<2;k++)assert.equal((await call(cli2,`/api/pedidos/${id}/emergencia`,{})).code,200);assert.equal((await call(adm,'/api/estado')).support.find(g=>g.name==='Beto').cases.filter(k=>k.kind==='Urgente'&&k.trip_id===id).length,1);
  assert.equal((await call(cli2,`/api/pedidos/${id}/bloquear`,{})).code,409);for(const from of[3,4])await call(ch1,`/api/pedidos/${id}/avanzar`,{from});assert.equal((await call(cli2,`/api/pedidos/${id}/bloquear`,{})).code,200);
  const b=(await pedir(cli2)).id;assert.ok(!(await call(ch1,'/api/estado')).offers.some(o=>o.id===b));assert.equal((await call(ch1,`/api/pedidos/${b}/aceptar`,{})).code,409);assert.equal((await call(adm,`/api/pedidos/${b}/asignar`,{driver_id:ids.a})).code,409);assert.equal((await call(ch2,`/api/pedidos/${b}/aceptar`,{})).code,200);
  await call(adm,`/api/pedidos/${b}/cancelar`,{});await db.query('delete from blocks');
  await db.query(`insert into trips(client_id,driver_id,status,from_zone,from_addr,to_zone,to_addr,items,vehicle,helper,floors,pay,km,lines,total,fee_pct,stars) select client_id,$1,5,from_zone,from_addr,to_zone,to_addr,items,vehicle,helper,floors,pay,km,lines,total,fee_pct,1 from trips,generate_series(1,3) where id=$2`,[ids.b,id]);
  assert.equal((await call(ch2,'/api/estado')).user.suspended,null);const z=(await pedir(cli2)).id;await call(ch2,`/api/pedidos/${z}/aceptar`,{});for(const from of[1,2,3,4])await call(ch2,`/api/pedidos/${z}/avanzar`,{from});await call(cli2,`/api/pedidos/${z}/calificar`,{stars:2});
  assert.match((await call(ch2,'/api/estado')).user.suspended,/menor a 4/);await call(adm,`/api/cuentas/${ids.b}/suspender`,{});await call(ch2,'/api/disponible',{available:true});assert.ok((await call(ch2,'/api/estado')).user.available)});
test('incentivos: descuento del segundo flete, tope, reintegro e insignias',async()=>{
  const c3=(await call('','/api/registro',{name:'Caro',phone:'1100000008',password:'clave-cliente'})).token,q=()=>call(c3,'/api/cotizar',pedido),hacer=async()=>{const{id}=await pedir(c3);assert.equal((await call(ch1,`/api/pedidos/${id}/aceptar`,{})).code,200);for(const from of[1,2,3,4])assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from})).code,200);return id};
  const lleno=(await q()).total;await hacer();assert.equal((await q()).total,lleno*.9);assert.deepEqual((await call(c3,'/api/estado')).user.insignias,['Primer flete']);
  await call(adm,'/api/incentivos',{activo:true,porcentaje:10,tope:100});assert.equal((await q()).total,lleno,'sin tope no hay descuento');await call(adm,'/api/incentivos',{activo:true,porcentaje:10,tope:1e6});
  const[a,b]=await Promise.all([pedir(c3),pedir(c3)]);assert.deepEqual([a.code,b.code].sort(),[200,409],'un solo descuento');await call(c3,`/api/pedidos/${a.id??b.id}/cancelar`,{});
  const id=await hacer(),t=(await call(ch1,'/api/estado'));assert.equal(t.trips.find(t=>t.id===id).discount,lleno*.1);assert.ok(t.reintegro>=lleno*.1);assert.equal((await q()).total,lleno);
  const d=(await call(adm,'/api/estado')).incentivos.deudas.find(d=>d.id===ids.a);assert.equal((await call(adm,`/api/choferes/${ids.a}/reintegrar`,{total:1})).code,409);assert.equal((await call(adm,`/api/choferes/${ids.a}/reintegrar`,{total:d.total})).code,200);assert.equal((await call(ch1,'/api/estado')).reintegro,0)});
test('fotos del flete, enlace para seguirlo y direcciones guardadas',async()=>{
  const f=n=>Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(300,n)]).toString('base64');
  assert.equal((await pedir(cli2,{fotos:[1,2,3,4,5].map(f)})).code,400);assert.equal((await pedir(cli2,{fotos:['x']})).code,400);const{id}=await pedir(cli2,{fotos:[f(1),f(2)]});
  const o=(await call(ch1,'/api/estado')).offers.find(o=>o.id===id);assert.equal(o.photos.length,2);const r=await fetch(`${base}/foto/${o.photos[0].key}.jpg`);assert.equal(Buffer.from(await r.arrayBuffer()).toString('base64'),f(1));
  assert.equal((await call(ch1,`/api/pedidos/${id}/compartir`,{})).code,403);assert.equal((await call(cli,`/api/pedidos/${id}/compartir`,{})).code,404);const{key}=await call(cli2,`/api/pedidos/${id}/compartir`,{});assert.equal((await call(cli2,`/api/pedidos/${id}/compartir`,{})).key,key);
  await call(ch1,`/api/pedidos/${id}/aceptar`,{});for(const from of[1,2])await call(ch1,`/api/pedidos/${id}/avanzar`,{from});assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from:3,foto:'x'})).code,400);assert.equal((await call(ch1,`/api/pedidos/${id}/avanzar`,{from:3,foto:f(3)})).code,200);
  const v=await call('','/api/seguir',{key});assert.equal(v.status,4);assert.equal(v.code,200,'es la respuesta HTTP, no el código de retiro');for(const k of['client_phone','driver_phone','total','messages','client_name','from_addr','to_addr','items','photos','share_key'])assert.ok(!(k in v),k);assert.equal(v.driver_name,'Chofer');
  await call(ch1,`/api/pedidos/${id}/avanzar`,{from:4});const t=(await call(cli2,'/api/estado')).trips.find(t=>t.id===id);assert.deepEqual(t.photos.map(p=>p.stage),['carga','carga','retiro']);assert.equal(t.events.at(-1).note,'Sin foto');assert.ok(!('share_key'in(await call(ch1,'/api/estado')).trips[0]));
  assert.equal((await call('','/api/seguir',{key})).status,5);await db.query(`update events set at=now()-interval '2 days' where trip_id=$1`,[id]);assert.equal((await call('','/api/seguir',{key})).code,404,'vence al día');assert.equal((await call('','/api/seguir',{key:null})).code,404);
  const b=(await pedir(cli2)).id,k2=(await call(cli2,`/api/pedidos/${b}/compartir`,{})).key;await call(cli2,`/api/pedidos/${b}/compartir`,{no:true});assert.equal((await call('','/api/seguir',{key:k2})).code,404,'se puede apagar');await call(cli2,`/api/pedidos/${b}/cancelar`,{});
  const L=async()=>(await call(cli2,'/api/estado')).lugares;await call(cli2,'/api/lugares',{name:'Casa',addr:'Corrientes Av. 1234',unit:'3B'});await call(cli2,'/api/lugares',{name:'Casa',addr:'Santa Fe Av. 3200'});let p=await L();assert.deepEqual(p.map(x=>[x.name,x.addr,x.unit]),[['Casa','Santa Fe Av. 3200','']]);
  await call(cli,`/api/lugares/${p[0].id}/borrar`,{});assert.equal((await L()).length,1);await call(cli2,`/api/lugares/${p[0].id}/borrar`,{});assert.equal((await L()).length,0)});
test('paradas intermedias y chofer favorito',async()=>{
  const stops=[{kind:'Entregar',addr:'Rivadavia 5000',zone:'Caballito',unit:'2A'},{kind:'Retirar',addr:'Boedo 700',zone:'Boedo'}];
  assert.equal((await pedir(cli2,{stops:Array(4).fill(stops[0])})).code,400);assert.equal((await pedir(cli2,{stops:[{...stops[0],kind:'x'}]})).code,400);
  assert.equal((await call(cli2,'/api/cotizar',{...pedido,stops:[{kind:'Entregar',addr:''}]})).total,null);
  const sin=await call(cli2,'/api/cotizar',pedido),con=await call(cli2,'/api/cotizar',{...pedido,stops});assert.ok(con.km>sin.km&&con.total>sin.total);assert.equal(con.stops.length,2);
  const rates=(await call(adm,'/api/estado')).rates;assert.equal(rates.parada,0);await call(adm,'/api/tarifas',{...rates,parada:3000});assert.equal((await call(cli2,'/api/cotizar',{...pedido,stops})).total,con.total+6000);await call(adm,'/api/tarifas',rates);
  const{id}=await pedir(cli2,{stops}),de=async(t,i)=>(await call(t,'/api/estado')).offers.find(o=>o.id===i),o=await de(ch1,id);assert.deepEqual(o.stops.map(s=>[s.kind,s.zone,s.addr]),[['Entregar','Caballito',undefined],['Retirar','Boedo',undefined]],'sin dirección antes de aceptar');assert.equal(o.favorito,false);
  assert.equal((await call(cli2,`/api/pedidos/${id}/favorito`,{})).code,409);await call(ch1,`/api/pedidos/${id}/aceptar`,{});for(const from of[1,2,3])await call(ch1,`/api/pedidos/${id}/avanzar`,{from});
  assert.equal((await call(ch1,`/api/pedidos/${id}/parada`,{n:1})).code,409);assert.equal((await call(ch1,`/api/pedidos/${id}/parada`,{n:0})).code,200);assert.equal((await call(ch1,`/api/pedidos/${id}/parada`,{n:0})).code,409,'doble toque');
  const t=(await call(cli2,'/api/estado')).trips.find(t=>t.id===id);assert.equal(t.stops[0].addr,'Rivadavia 5000, 2A');assert.ok(t.stops[0].done_at&&!t.stops[1].done_at);await call(ch1,`/api/pedidos/${id}/parada`,{n:1});await call(ch1,`/api/pedidos/${id}/avanzar`,{from:4});
  // Favorito: lo ve primero; si no puede, lo ven los demás en el momento.
  const otro=async v=>db.query('update users set available=$2,vehicle=1 where id=$1',[ids.b,v]);await otro(true);assert.equal((await call(cli,`/api/pedidos/${id}/favorito`,{})).code,404);assert.equal((await call(cli2,`/api/pedidos/${id}/favorito`,{})).code,200);assert.equal((await call(cli2,'/api/estado')).favoritos.length,1);
  const a=(await pedir(cli2)).id;assert.equal((await de(ch1,a)).favorito,true);assert.equal(await de(ch2,a),undefined);assert.equal((await call(ch2,'/api/aviso')).offers.some(o=>o.id===a),false);assert.equal((await call(ch2,`/api/pedidos/${a}/aceptar`,{})).code,409);
  assert.ok((await call(cli2,'/api/estado')).trips.find(t=>t.id===a).first_until);await call(ch1,`/api/pedidos/${a}/rechazar`,{});assert.ok(await de(ch2,a));await call(cli2,`/api/pedidos/${a}/cancelar`,{});
  const v=(await pedir(cli2)).id;await db.query(`update trips set first_until=now()-interval '1 second' where id=$1`,[v]);assert.ok(await de(ch2,v),'vence a los minutos');await call(cli2,`/api/pedidos/${v}/cancelar`,{});
  await call(ch1,'/api/disponible',{available:false});const w=(await pedir(cli2)).id;assert.ok(await de(ch2,w),'favorito en pausa');await call(cli2,`/api/pedidos/${w}/cancelar`,{});await call(ch1,'/api/disponible',{available:true});
  await call(cli2,`/api/favoritos/${ids.a}/borrar`,{});assert.equal((await call(cli2,'/api/estado')).favoritos.length,0)});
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
