// Lo que tiene que estar bien antes de publicar: páginas, enlaces, https, buscadores, antispam y secretos.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import pg from 'pg';
import {createApp,faltaParaPublicar,datosDePrueba} from '../server/app.js';
import {origen,robot} from '../server/sitio.js';
if(!/test/.test(process.env.TEST_DATABASE_URL??''))throw Error('Definí TEST_DATABASE_URL con una base cuyo nombre incluya "test".');
const db=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL}),URLP='https://fletes.example',HTML={accept:'text/html','user-agent':'Mozilla/5.0 Firefox/140'};
const L={TITULAR:'Ana & Cía',CUIT:'20-1',DOMICILIO:'Calle 1',CONTACTO:'a@b.example',VIGENCIA:'hoy',ALOJAMIENTO:'Acá'};let casa,pub,A,B;
/** Pedido sin seguir redirecciones, con los encabezados tal cual. */
const ir=(base,p,h=HTML,method='GET',body)=>new Promise((ok,mal)=>{const r=http.request(base+p,{method,headers:h},s=>{const D=[];s.on('data',d=>D.push(d));s.on('end',()=>ok({code:s.statusCode,h:s.headers,t:Buffer.concat(D).toString()}))});r.on('error',mal);r.end(body)});
const abrir=async o=>{const s=await createApp(db,o);await new Promise(r=>s.listen(0,r));return[s,'http://localhost:'+s.address().port]};
before(async()=>{await db.query('drop schema public cascade;create schema public');[casa,A]=await abrir({});[pub,B]=await abrir({url:URLP+'/',legales:L,trustProxy:1})});
after(async()=>{for(const s of[casa,pub]){s.closeAllConnections();await new Promise(r=>s.close(r))}await new Promise(r=>setTimeout(r,200));await db.end()});
const S={...HTML,'x-forwarded-proto':'https'},PAG=['/','/privacidad','/terminos','/arrepentimiento'];

test('cada página pública tiene título, descripción, imagen para compartir y un solo h1',async()=>{const vistos=new Set();
  for(const p of PAG){const r=await ir(B,p,S);assert.equal(r.code,200);const t=/<title>(.+?)<\/title>/.exec(r.t)[1];assert.ok(t.length<=65&&!vistos.has(t),t);vistos.add(t);
    assert.match(r.t,/<meta name="description" content=".{30,160}">/);assert.ok(r.t.includes(`<link rel="canonical" href="${URLP+p}">`));assert.ok(r.t.includes(`content="${URLP}/sitio/compartir.jpg"`));assert.equal(r.t.match(/<h1/g).length,1);assert.ok(!/\{\{|class="falta"/.test(r.t),'sin datos por completar');assert.ok(!r.h['x-robots-tag'])}
  assert.equal((await ir(B,'/',S)).t.match(/class="principal"/g).length,1,'un botón claro');assert.ok((await ir(A,'/privacidad')).t.includes('[Falta: CUIT]'));assert.ok((await ir(B,'/privacidad',S)).t.includes('Ana &#38; Cía'),'escapa los datos')});
test('ningún enlace, imagen ni archivo está roto',async()=>{const ver=['/','/cliente/','/chofer/','/admin/','/seguir/'],hechos=new Set();
  while(ver.length){const p=ver.pop();if(hechos.has(p))continue;hechos.add(p);const r=await ir(B,p,S);assert.equal(r.code,200,p);
    if(!/html|css|javascript|manifest/.test(r.h['content-type'])||p.includes('leaflet'))continue; // Leaflet nombra íconos que no usamos
    const de=new URL(p,'http://x');
    const re=/html/.test(r.h['content-type'])?/(?:href|src)="([^"$]+)"/g:/css/.test(r.h['content-type'])?/url\(([^)"']+)\)/g:/manifest/.test(r.h['content-type'])?/"src":"([^"]+)"/g:/from '(\.[^']+)'/g;
    for(const[,x]of r.t.matchAll(re)){const u=new URL(x.replace(URLP,'http://x'),de);if(u.host==='x'&&!x.startsWith('#')&&!x.startsWith('data:'))ver.push(u.pathname);if(u.host==='x'&&u.hash&&u.pathname==='/privacidad')assert.ok((await ir(B,'/privacidad',S)).t.includes(`id="${u.hash.slice(1)}"`))}}
  assert.ok(hechos.size>20,'recorrió '+hechos.size)});
test('todas las imágenes tienen texto alternativo',async()=>{for(const d of['server/paginas','web'])for(const f of await readdir(path.join(import.meta.dirname,'..',d),{recursive:true}))if(/\.(html|js)$/.test(f)&&!f.includes('leaflet'))
  for(const[x]of(await readFile(path.join(import.meta.dirname,'..',d,f),'utf8')).matchAll(/<img [^>]*>/g))assert.match(x,/ alt="/,f)});
test('404 propia, sin salir de web/',async()=>{for(const p of['/nada','/a/b/c','/..%2fserver%2fapp.js','/%2e%2e/server/app.js','/%00','/sitio']){const r=await ir(A,p);assert.equal(r.code,404,p);assert.match(r.t,/No encontramos esa página/)}
  assert.match((await ir(A,'/nada.js',{accept:'*/*'})).h['content-type'],/plain/);assert.equal((await ir(A,'/%E0%A4%A')).code,404);assert.equal((await ir(A,'/cliente')).h.location,'/cliente/');assert.equal((await ir(A,'/terminos/')).h.location,'/terminos');assert.equal((await ir(A,'/',HTML,'POST')).code,405)});
test('buscadores: solo lo público, y nada mientras no se publica',async()=>{
  assert.match((await ir(A,'/robots.txt')).t,/Disallow: \/\n/);assert.equal((await ir(A,'/sitemap.xml')).code,404);assert.match((await ir(A,'/')).t,/noindex/);
  const m=(await ir(B,'/sitemap.xml',S)).t;assert.deepEqual([...m.matchAll(/<loc>(.+?)</g)].map(x=>x[1]),PAG.map(p=>URLP+p));assert.ok((await ir(B,'/robots.txt',S)).t.includes(`Sitemap: ${URLP}/sitemap.xml`));
  for(const p of['/admin/','/seguir/','/chofer/','/cliente/'])assert.equal((await ir(B,p,S)).h['x-robots-tag'],'noindex',p)});
test('fuerza https solo con dirección pública',async()=>{const h={...HTML,'x-forwarded-proto':'http'};
  const r=await ir(B,'/terminos?a=1',h);assert.equal(r.code,301);assert.equal(r.h.location,URLP+'/terminos?a=1');assert.equal((await ir(B,'/api/ingreso',{...h,'content-type':'application/json'},'POST','{}')).code,403);assert.equal((await ir(B,'/salud',h)).code,200);
  assert.match((await ir(B,'/',S)).h['strict-transport-security'],/max-age/);assert.equal((await ir(A,'/',h)).code,200);assert.ok(!(await ir(A,'/')).h['strict-transport-security'])});
test('comprime y no manda de nuevo lo que no cambió',async()=>{const r=await ir(A,'/comun/leaflet/leaflet.js',{'accept-encoding':'gzip, br'});assert.equal(r.h['content-encoding'],'br');assert.match(r.h['cache-control'],/max-age=2592000/);
  const s=await ir(A,'/comun/ui.js',{'accept-encoding':'gzip','if-none-match':(await ir(A,'/comun/ui.js')).h.etag});assert.equal(s.code,304);assert.equal(s.t,'')});
const post=async(p,b)=>{const r=await fetch(A+p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});return{code:r.status,...await r.json()}};
test('antispam, aceptación de términos y arrepentimiento',async()=>{const x={name:'Ana',phone:'1155550001',password:'clave1234'};
  assert.equal((await post('/api/registro',{...x,web:'http://spam'})).code,400);const r=await post('/api/registro',{...x,acepta:true});assert.equal(r.code,200);const est=t=>fetch(A+'/api/estado',{headers:{authorization:'Bearer '+t}}).then(r=>r.json());assert.equal((await est(r.token)).user.terms,true);
  const s=await post('/api/registro',{...x,phone:'1155550002'});assert.equal((await est(s.token)).user.terms,false);await fetch(A+'/api/aceptar',{method:'POST',body:'{}',headers:{authorization:'Bearer '+s.token}});assert.equal((await est(s.token)).user.terms,true);
  const a={kind:'Arrepentimiento',phone:'11 5555 0001',pedido:'1001'};assert.match((await post('/api/arrepentimiento',a)).codigo,/^A-[0-9A-F]{8}$/);for(const m of[{kind:'x'},{phone:'1'},{web:'x'}])assert.equal((await post('/api/arrepentimiento',{...a,...m})).code,400);
  for(let i=0;i<9;i++)await post('/api/arrepentimiento',a);assert.equal((await post('/api/arrepentimiento',a)).code,429)});
test('analítica sin datos personales',async()=>{assert.equal(origen('https://www.google.com/x','y'),'Google');assert.equal(origen('http://y/a','y'),null);assert.equal(origen('','y'),'Directo');assert.ok(robot('Googlebot/2.1')&&!robot('Mozilla/5.0 Firefox/140'));
  const n=async()=>{casa.emit('close');await new Promise(r=>setTimeout(r,150));return(await db.query(`select page,source,n from visits where source='Google'`)).rows};await ir(A,'/',{...HTML,referer:'https://www.google.com/'});await ir(A,'/',{...HTML,'user-agent':'Googlebot',referer:'https://www.google.com/'});
  assert.deepEqual(await n(),[{page:'Inicio',source:'Google',n:1}]);assert.deepEqual((await db.query(`select column_name from information_schema.columns where table_name='visits' order by 1`)).rows.map(x=>x.column_name),['day','n','page','source'])});
test('no arranca publicado con cuentas de prueba ni textos sin completar',async()=>{assert.deepEqual(await faltaParaPublicar(db,L),[]);assert.equal((await faltaParaPublicar(db,{})).length,6);
  await db.query('truncate users cascade');await datosDePrueba(db);assert.equal((await faltaParaPublicar(db,L)).length,4)});
test('no hay secretos en lo que llega al navegador',async()=>{const raiz=path.join(import.meta.dirname,'../web');for(const f of await readdir(raiz,{recursive:true}))if(/\.(js|html|css|webmanifest)$/.test(f)&&!f.includes('leaflet')){const t=await readFile(path.join(raiz,f),'utf8');
  assert.ok(!/postgres:\/\/|BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|AIza[\w-]{30}|sk[-_](live|ant)|prueba123|solo-local|process\.env/.test(t),f)}});
