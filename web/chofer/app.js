import {$,html,put,app,money,vivo,estado,cuando,extras,ruta,contacto,chat,VEHICULOS,sonar,fama,foto,calificar,aviso,pagar,dia,progreso,emergencia,bloquear,sacarFoto,fotos} from '../comun/ui.js';
import {crearMapa,deFlete,auto} from '../comun/mapa.js';
const SIG=['','Salir hacia el retiro','Llegué, empezar a cargar','Carga lista, salir','Marcar como entregado'];
const mapa=crearMapa();let sel=null,tab='pedidos',zona=null;
const neto=t=>t.total*(1-t.fee_pct/100);

/* App instalada: permisos, y avisos aunque esté abierta otra app (ver android/nativo). En la web no existe. */
const cel={hay:!!window.Capacitor?.isNativePlatform?.(),p:null,ultimo:'',probo:false,luego:sessionStorage.getItem('permisos-luego')==='1'};
const nativo=(m,x={})=>Capacitor.nativePromise('SegundoPlano',m,x);
const PERMISOS=[['ubicacion','Ubicación','Para verte en el mapa y que el cliente te siga.'],['actividad','Actividad física','Para saber si el auto está en movimiento.'],
  ['notificaciones','Notificaciones','Para avisarte cuando entra un viaje.'],['encima','Mostrar sobre otras apps','Para ver el viaje nuevo aunque uses otra app.']];
const faltan=()=>cel.p?PERMISOS.filter(([k])=>!cel.p[k]):[];
async function permisos(c){if(!cel.hay)return;try{const{desdeAviso,...p}=await nativo('estado');if(p.ubicacion&&!cel.p?.ubicacion&&localStorage.getItem('gps')===null){gps.on=true;localStorage.setItem('gps','1')}cel.p=p;if(desdeAviso){sel=null;tab='pedidos'}c.pintar()}catch(e){console.error(e)}}
/** Vigila en segundo plano mientras está conectado o con un flete. */
function vigilar(c){if(!cel.hay||!cel.p||document.hidden)return;const si=c.S.user.available||c.S.trips.some(vivo),x=si?{...c.acceso,compartir:gps.on}:null,k=JSON.stringify([x,cel.p]);
  if(k===cel.ultimo)return;cel.ultimo=k;(x?nativo('iniciar',x):nativo('detener')).catch(e=>{cel.ultimo='';aviso(e.message)})}
const tarjetaPermisos=()=>{const F=faltan();if(!F.length||cel.luego)return'';
  return html`<div class="card"><h2>Activá los permisos</h2><p>Así te avisamos los viajes aunque estés usando otra app.</p>
    ${PERMISOS.map(([k,n,d])=>html`<div class="row"><span><b>${n}</b><br><span class="mut">${d}</span></span>${cel.p[k]?html`<span class="tag">Activado</span>`:html`<button data-act="permiso" data-k="${k}">Activar</button>`}</div>`)}
    ${cel.probo&&!cel.p.encima&&html`<div class="box"><b>¿Android no te deja activar "Mostrar sobre otras apps"?</b><span>Pasa con las apps que no vienen de la tienda. Abrí los ajustes de la app, tocá los tres puntos de arriba, elegí "Permitir ajustes restringidos" y volvé a probar.</span><button data-act="ajustes">Abrir ajustes de la app</button></div>`}
    <button class="go" data-act="permiso" data-k="${F[0][0]}">${F.length>1?`Activar los ${F.length} que faltan`:'Activar el que falta'}</button><button class="link" data-act="luego">Ahora no</button></div>`};
/* Ubicación: solo si el chofer la activa, con un flete en curso. En la app instalada sigue en segundo plano. */
const gps={on:localStorage.getItem('gps')==='1',pos:null,watch:null,enviado:0};
function seguir(c){const hace=gps.on&&c.dentro&&c.S.trips.some(vivo);
  if(hace&&gps.watch===null&&navigator.geolocation)gps.watch=navigator.geolocation.watchPosition(p=>{gps.pos={lat:p.coords.latitude,lon:p.coords.longitude};
      if(Date.now()-gps.enviado>12e3&&c.dentro){gps.enviado=Date.now();c.call('ubicacion',gps.pos).catch(()=>{})}c.pintar()},
    e=>{if(e.code===1){gps.on=false;localStorage.setItem('gps','0');parar();aviso('No diste permiso de ubicación. Podés activarlo en los ajustes del teléfono.');c.pintar()}},{enableHighAccuracy:true,maximumAge:10e3});
  if(!hace)parar()}
function parar(){if(gps.watch!==null)navigator.geolocation.clearWatch(gps.watch);gps.watch=null;gps.pos=null}
const ubicacion=()=>!isSecureContext||!navigator.geolocation?html`<p class="mut">Tu ubicación en el mapa funciona en la app instalada.</p>`
  :html`<div class="row"><span>${gps.on?gps.pos?cel.hay?'El cliente ve tu ubicación desde que salís, aunque uses otra app.':'El cliente ve tu ubicación desde que salís, con esta app abierta.':'Buscando tu ubicación…':'Activá tu ubicación para verte en el mapa y que el cliente te siga.'}</span><button data-act="gps">${gps.on?'Dejar de compartir':'Activar'}</button></div>`;
/** Abre la app de mapas del teléfono; en la web, el recorrido en OpenStreetMap. */
const parada=t=>t.status===4?(t.stops??[]).findIndex(s=>!s.done_at):-1;
function llegar(t){const r=t.status<3,n=t.status===3&&t.stops?.length?0:parada(t),s=t.stops?.[n],p=r?[t.from_lat,t.from_lon]:s?[s.lat,s.lon]:[t.to_lat,t.to_lon],q=encodeURIComponent((r?`${t.from_addr}, ${t.from_zone}`:s?`${s.addr}, ${s.zone}`:`${t.to_addr}, ${t.to_zone}`)+', Buenos Aires');
  return html`<a class="boton" target="_blank" rel="noopener" href="${window.Capacitor?`geo:${p[0]??0},${p[1]??0}?q=${p[0]?p.join(','):q}`:p[0]?`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${gps.pos?gps.pos.lat+','+gps.pos.lon:''};${p.join(',')}`:'https://www.openstreetmap.org/search?query='+q}">Navegar ${r?'al retiro':s?`a la parada ${n+1}`:'a la entrega'}</a>`}

/* Documentos que revisa soporte antes de habilitar la cuenta. */
let docu=null,selfie=false;
const MAL=['Falta','Rechazado','Vencido'];
const documentos=S=>html`<h3>Mis documentos</h3>${S.documentos.map(d=>html`<div class="card"><div class="row"><span><b>${d.name}</b>${d.expires&&html`<br><span class="mut">Vence el ${dia(d.expires)}</span>`}${d.note&&html`<br><span class="bad">${d.note}</span>`}</span><span class="tag ${MAL.includes(d.state)||d.state==='Por vencer'?'bad':''}">${d.state}</span></div>
  ${docu===d.kind?html`${d.fecha&&html`<label>Vence el<input type="date" id="dv-${d.kind}" data-borrador></label>`}${d.kind==='licencia_frente'&&html`<label>Clase de licencia<select id="dc" data-borrador>${S.clases.map(x=>html`<option>${x}</option>`)}</select></label>`}<button class="go" data-act="subir" data-k="${d.kind}">Sacar o elegir la foto</button>`
  :d.state!=='En revisión'&&html`<button data-act="docu" data-k="${d.kind}">${d.state==='Falta'?'Subir':'Subir de nuevo'}</button>`}</div>`)}<p class="mut">Solo los ve soporte, para verificar tu cuenta.</p>`;
const cuenta=S=>{const u=S.user,F=S.documentos.filter(d=>MAL.includes(d.state)),P=S.documentos.filter(d=>d.state==='Por vencer');
  return u.suspended?html`<div class="card"><h2>Cuenta suspendida</h2><p>${u.suspended}</p><p class="mut">Escribinos desde "Ayuda" para revisarlo.</p></div>`
  :!u.enabled?html`<div class="card"><h2>Falta habilitar tu cuenta</h2><p>${F.length?`Para recibir viajes ${F.length>1?`faltan ${F.length} documentos`:'falta 1 documento'}: ${F.map(d=>d.name).join(', ')}.`:'Estamos revisando tus documentos. Te vas a poder conectar cuando estén aprobados.'}</p>${F.length>0&&html`<button class="go" data-act="tab" data-k="perfil">Subir documentos</button>`}</div>`
  :P.length>0&&html`<div class="card"><b>${P.map(d=>`${d.name} vence el ${dia(d.expires)}`).join('. ')}.</b><span>Subí el nuevo antes de esa fecha para no dejar de recibir viajes.</span><button data-act="tab" data-k="perfil">Actualizar documentos</button></div>`};
const detalle=t=>html`<button data-act="lista">Volver</button><div class="row"><h2>${estado(t)}</h2><span class="mut">Pedido ${t.id}. ${cuando(t)}</span></div>
  ${!t.cancelled_by&&html`<div data-mapa></div>`}${vivo(t)&&html`${t.status<3&&t.approach&&html`<p><b>${t.approach.km.toFixed(1).replace('.',',')} km hasta el retiro</b>, unos ${t.approach.min} minutos sin tránsito.</p>`}${t.driver_loc?.sim?html`<p class="mut">${auto(t)} Es una prueba: no se usa tu ubicación real.</p>`:ubicacion()}
  ${t.status===2&&html`<label>Código de retiro<input id="cod" data-borrador inputmode="numeric" maxlength="4" autocomplete="off" placeholder="4 números"></label><p class="mut">Pedíselo al cliente cuando llegues.</p>`}
  ${parada(t)>=0?html`<p>Seguí a la <b>parada ${parada(t)+1}</b>: ${t.stops[parada(t)].kind.toLowerCase()} en ${t.stops[parada(t)].addr}, ${t.stops[parada(t)].zone}.</p><button class="go" data-act="parada" data-n="${parada(t)}">Parada ${parada(t)+1} lista</button>`:t.status>2?html`<p>${t.status===3?'Sacale una foto a la carga ya acomodada antes de salir.':'Sacale una foto a lo entregado.'} Te cuida si alguien reclama un daño.</p><button class="go" data-act="avanzar" data-foto="1" data-from="${t.status}">Sacar foto: ${SIG[t.status].toLowerCase()}</button><button class="link" data-act="avanzar" data-from="${t.status}">Seguir sin foto</button>`:html`<button class="go" data-act="avanzar" data-from="${t.status}">${SIG[t.status]}</button>`}<div class="wrap">${llegar(t)}</div>`}
  ${t.status===5&&!t.cancelled_by&&(t.client_stars?html`<p><b>Calificaste al cliente con ${t.client_stars} de 5.</b></p>`:html`<h3>¿Cómo fue con ${t.client_name}?</h3>${calificar()}`)}
  ${ruta(t)}<div class="box"><p>${t.items}</p>${fotos(t.photos)}<p class="mut">${extras(t)}</p><div class="row"><b>Cobrás en ${t.pay.toLowerCase()}</b><span class="big">${money(pagar(t))}</span></div>${t.discount>0&&html`<p class="mut">El cliente tiene un descuento. ${t.refunded_at?`Ya te reintegramos ${money(t.discount)}.`:`Nosotros te reintegramos ${money(t.discount)}.`}</p>`}${t.fee_pct>0&&html`<p class="mut">Te quedan ${money(neto(t))} después de la comisión.</p>`}</div>
  <div class="box">${vivo(t)?contacto(t.client_name,t.client_phone,'Cliente'):html`<b>${t.client_name}</b>`}${fama(t.client_rep)}${bloquear(t,t.client_name)}</div>${emergencia(t)}${chat(t,'chofer')}`;
const oferta=x=>html`<div class="card"><div class="row"><b>${cuando(x)}</b><span class="big">${money(neto(x))}</span></div>${x.favorito&&html`<div class="chapas"><span>★ Te eligió como favorito</span></div>`}<p><b>${x.from_zone}</b> a <b>${x.to_zone}</b></p>${x.stops.length>0&&html`<p>Con paradas: ${x.stops.map(s=>`${s.kind.toLowerCase()} en ${s.zone}`).join(', ')}.</p>`}<p>${x.items}</p>${fotos(x.photos)}<p class="mut">${extras(x)}. ${x.pay}.</p>
  <div class="box row"><b>Cliente</b>${fama(x.client_rep)}</div>${zona===x.id?html`<div data-mapa></div><p class="mut">Zonas aproximadas. La dirección exacta aparece al aceptar.</p>`:html`<button data-act="zona" data-id="${x.id}">Ver zonas en el mapa</button>`}
  <button class="go" data-act="aceptar" data-id="${x.id}">Aceptar</button><button class="no" data-act="rechazar" data-id="${x.id}">No puedo</button></div>`;
const fila=x=>html`<button class="trip" data-act="ver" data-id="${x.id}"><b>${x.id}</b><span>${x.from_zone} a ${x.to_zone}<br><span class="mut">${cuando(x)}</span></span><span class="tag ${x.cancelled_by?'bad':''}">${estado(x)}</span></button>`;

function pintar(c,antes){const{user:u,offers:o,trips:T,totals}=c.S,mios=T.filter(vivo).sort((a,b)=>b.status-a.status);
  if(antes&&antes!==c.S&&(o.some(x=>!antes.offers.some(y=>y.id===x.id))||mios.some(x=>!antes.trips.some(y=>y.id===x.id))))sonar();
  seguir(c);vigilar(c);const t=T.find(x=>x.id===sel);
  put($('app'),t?detalle(t):tab==='pedidos'?html`${cuenta(c.S)}${tarjetaPermisos()}${selfie&&html`<div class="card"><h2>Selfie de control</h2><p>De vez en cuando te pedimos una foto tuya antes de conectarte, para cuidar tu cuenta.</p><button class="go" data-act="selfie">Sacarme la selfie</button></div>`}<div class="estado ${u.available?'on':''}"><div><b>${u.available?'Disponible':'En pausa'}</b>${!u.available?'No recibís pedidos':cel.p?.notificaciones?'Te avisamos aunque uses otra app':'Te suena cuando entra un pedido'}</div>${u.enabled&&html`<button data-act="disp">${u.available?'Pausar':'Conectarme'}</button>`}</div>
    ${mios.length>0&&html`<h2>En curso</h2>${mios.map(fila)}`}<h2>Pedidos nuevos</h2>${!u.available?html`<p>Conectate para ver los pedidos.</p>`:o.length?o.map(oferta):html`<p>No hay pedidos para tu vehículo. Dejá la app abierta.</p>`}`
  :tab==='fletes'?html`<h2>Mis fletes</h2>${T.length?T.map(fila):html`<p>Todavía no hiciste fletes.</p>`}`
  :html`<div class="persona">${foto(u.photo,u.name,'g')}<div><h2>${u.name}</h2><p>${fama(u.rep)}</p><p class="mut">${VEHICULOS[u.vehicle]}, ${u.plate}</p></div></div>${progreso(u)}
    <button data-act="foto">${u.photo?'Cambiar foto':'Subir mi foto'}</button><p class="mut">La ve el cliente cuando aceptás su pedido.</p>
    <div class="nums"><div><p class="big">${totals.n}</p>Entregados</div><div><p class="big">${money(totals.net)}</p>Ganado</div>${c.S.reintegro>0&&html`<div><p class="big">${money(c.S.reintegro)}</p>Te debemos por descuentos</div>`}</div>${cuenta(c.S)}${documentos(c.S)}`);
  put($('abajo'),[['pedidos',o.length?`Pedidos (${o.length})`:'Pedidos'],['fletes','Mis fletes'],['perfil','Mi perfil']].map(([k,l])=>html`<button data-act="tab" data-k="${k}" aria-pressed="${!t&&tab===k}">${l}</button>`).join(''));
  const z=!t&&tab==='pedidos'&&o.find(x=>x.id===zona);
  mapa($('app'),t?deFlete(t,gps.pos):z?{clave:'z'+z.id,aprox:true,retiro:{lat:z.from_c[0],lon:z.from_c[1]},entrega:{lat:z.to_c[0],lon:z.to_c[1]},paradas:z.stops.map(s=>({lat:s.c[0],lon:s.c[1]}))}:null)}

/** Pide un permiso. Con "todos", sigue con los que faltan; el último abre una pantalla de ajustes. */
async function pedirPermiso(c,k,todos){cel.probo||=k==='encima';cel.p={...cel.p,...await nativo('pedir',{cual:k})};c.pintar();
  if(todos&&cel.p[k]){const s=faltan()[0];if(s)await pedirPermiso(c,s[0],true)}else if(todos&&k!=='encima'){const i=PERMISOS.findIndex(([x])=>x===k),s=PERMISOS.slice(i+1).find(([x])=>!cel.p[x]);if(s&&!document.hidden)await pedirPermiso(c,s[0],true)}}
app({rol:'chofer',titulo:'Fletes',chapa:'Chofer',pintar,alEntrar:c=>{permisos(c);if(!cel.oye){cel.oye=true;document.addEventListener('visibilitychange',()=>{if(!document.hidden&&c.dentro)permisos(c)})}},acciones:{
  permiso:(c,b)=>pedirPermiso(c,b.dataset.k,b.classList.contains('go')).catch(e=>aviso(e.message)),ajustes:()=>nativo('ajustes'),luego:c=>{cel.luego=true;sessionStorage.setItem('permisos-luego','1');c.pintar()},
  tab:(c,b)=>{sel=null;tab=b.dataset.k;c.pintar();scrollTo(0,0)},lista:c=>{sel=null;c.pintar()},ver:(c,b)=>{sel=+b.dataset.id;c.pintar();scrollTo(0,0)},zona:(c,b)=>{zona=+b.dataset.id;c.pintar()},
  gps:c=>{gps.on=!gps.on;localStorage.setItem('gps',gps.on?'1':'0');c.pintar()},
  foto:async(c,b)=>{try{const data=await sacarFoto({lado:480,cuadro:true});if(data)await c.hacer(b,()=>c.call('foto',{data}))}catch(e){aviso(e.message)}},
  docu:(c,b)=>{docu=b.dataset.k;c.pintar()},
  subir:async(c,b)=>{const kind=b.dataset.k,v=$('dv-'+kind);if(v&&!v.value)return aviso('Completá la fecha de vencimiento.');const x={kind,expires:v?.value,category:kind==='licencia_frente'?$('dc').value:undefined};
    try{const data=await sacarFoto({frente:kind==='selfie'});if(data)await c.hacer(b,async()=>{await c.call('documentos',{...x,data});docu=null;aviso('Recibido. Lo revisamos y te avisamos acá.')})}catch(e){aviso(e.message)}},
  disp:(c,b)=>c.hacer(b,async()=>{selfie=!!(await c.call('disponible',{available:!c.S.user.available})).selfie}),
  selfie:async(c,b)=>{try{const d=await sacarFoto({frente:true,lado:1000});if(d)await c.hacer(b,async()=>{await c.call('disponible',{available:true,selfie:d});selfie=false})}catch(e){aviso(e.message)}},
  estrella:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/calificar`,{stars:+b.dataset.n})),
  aceptar:(c,b)=>c.hacer(b,async()=>{await c.call(`pedidos/${b.dataset.id}/aceptar`,{});sel=+b.dataset.id;scrollTo(0,0)}),
  rechazar:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${b.dataset.id}/rechazar`,{})),
  parada:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/parada`,{n:+b.dataset.n})),
  avanzar:async(c,b)=>{const id=sel,x={from:+b.dataset.from,code:$('cod')?.value};try{if(b.dataset.foto&&!(x.foto=await sacarFoto({camara:true,lado:1280,max:5e5})))return;await c.hacer(b,()=>c.call(`pedidos/${id}/avanzar`,x))}catch(e){aviso(e.message)}}}});
