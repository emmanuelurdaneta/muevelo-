import {$,html,put,app,money,vivo,estado,cuando,extras,ruta,contacto,chat,VEHICULOS,sonar,fama,foto,calificar,aviso} from '../comun/ui.js';
import {crearMapa,deFlete} from '../comun/mapa.js';
const SIG=['','Salir hacia el retiro','Llegué, empezar a cargar','Carga lista, salir','Marcar como entregado'];
const mapa=crearMapa();let sel=null,tab='pedidos',zona=null;
const neto=t=>t.total*(1-t.fee_pct/100);

/* Ubicación: solo si el chofer la activa, con un flete en curso y la app abierta. */
const gps={on:localStorage.getItem('gps')==='1',pos:null,watch:null,enviado:0};
function seguir(c){const hace=gps.on&&c.dentro&&c.S.trips.some(vivo);
  if(hace&&gps.watch===null&&navigator.geolocation)gps.watch=navigator.geolocation.watchPosition(p=>{gps.pos={lat:p.coords.latitude,lon:p.coords.longitude};
      if(Date.now()-gps.enviado>12e3&&c.dentro){gps.enviado=Date.now();c.call('ubicacion',gps.pos).catch(()=>{})}c.pintar()},
    e=>{if(e.code===1){gps.on=false;localStorage.removeItem('gps');parar();aviso('No diste permiso de ubicación. Podés activarlo en los ajustes del teléfono.');c.pintar()}},{enableHighAccuracy:true,maximumAge:10e3});
  if(!hace)parar()}
function parar(){if(gps.watch!==null)navigator.geolocation.clearWatch(gps.watch);gps.watch=null;gps.pos=null}
const ubicacion=()=>!isSecureContext||!navigator.geolocation?html`<p class="mut">Tu ubicación en el mapa funciona en la app instalada.</p>`
  :html`<div class="row"><span>${gps.on?gps.pos?'El cliente ve tu ubicación desde que salís, con esta app abierta.':'Buscando tu ubicación…':'Activá tu ubicación para verte en el mapa y que el cliente te siga.'}</span><button data-act="gps">${gps.on?'Dejar de compartir':'Activar'}</button></div>`;
/** Abre la app de mapas del teléfono; en la web, el recorrido en OpenStreetMap. */
function llegar(t){const r=t.status<3,p=r?[t.from_lat,t.from_lon]:[t.to_lat,t.to_lon],q=encodeURIComponent((r?`${t.from_addr}, ${t.from_zone}`:`${t.to_addr}, ${t.to_zone}`)+', Buenos Aires');
  return html`<a class="boton" target="_blank" rel="noopener" href="${window.Capacitor?`geo:${p[0]??0},${p[1]??0}?q=${p[0]?p.join(','):q}`:p[0]?`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${gps.pos?gps.pos.lat+','+gps.pos.lon:''};${p.join(',')}`:'https://www.openstreetmap.org/search?query='+q}">Navegar ${r?'al retiro':'a la entrega'}</a>`}

const detalle=t=>html`<button data-act="lista">Volver</button><div class="row"><h2>${estado(t)}</h2><span class="mut">Pedido ${t.id}. ${cuando(t)}</span></div>
  ${!t.cancelled_by&&html`<div data-mapa></div>`}${vivo(t)&&html`${t.status<3&&t.approach&&html`<p><b>${t.approach.km.toFixed(1).replace('.',',')} km hasta el retiro</b>, unos ${t.approach.min} minutos sin tránsito.</p>`}${ubicacion()}
  <button class="go" data-act="avanzar" data-from="${t.status}">${SIG[t.status]}</button><div class="wrap">${llegar(t)}</div>`}
  ${t.status===5&&!t.cancelled_by&&(t.client_stars?html`<p><b>Calificaste al cliente con ${t.client_stars} de 5.</b></p>`:html`<h3>¿Cómo fue con ${t.client_name}?</h3>${calificar()}`)}
  ${ruta(t)}<div class="box"><p>${t.items}</p><p class="mut">${extras(t)}</p><div class="row"><b>Cobrás en ${t.pay.toLowerCase()}</b><span class="big">${money(t.total)}</span></div>${t.fee_pct>0&&html`<p class="mut">Te quedan ${money(neto(t))} después de la comisión.</p>`}</div>
  <div class="box">${vivo(t)?contacto(t.client_name,t.client_phone,'Cliente'):html`<b>${t.client_name}</b>`}${fama(t.client_rep)}</div>${chat(t,'chofer')}`;
const oferta=x=>html`<div class="card"><div class="row"><b>${cuando(x)}</b><span class="big">${money(neto(x))}</span></div><p><b>${x.from_zone}</b> a <b>${x.to_zone}</b></p><p>${x.items}</p><p class="mut">${extras(x)}. ${x.pay}.</p>
  <div class="box row"><b>Cliente</b>${fama(x.client_rep)}</div>${zona===x.id?html`<div data-mapa></div><p class="mut">Zonas aproximadas. La dirección exacta aparece al aceptar.</p>`:html`<button data-act="zona" data-id="${x.id}">Ver zonas en el mapa</button>`}
  <button class="go" data-act="aceptar" data-id="${x.id}">Aceptar</button><button class="no" data-act="rechazar" data-id="${x.id}">No puedo</button></div>`;
const fila=x=>html`<button class="trip" data-act="ver" data-id="${x.id}"><b>${x.id}</b><span>${x.from_zone} a ${x.to_zone}<br><span class="mut">${cuando(x)}</span></span><span class="tag ${x.cancelled_by?'bad':''}">${estado(x)}</span></button>`;

function pintar(c,antes){const{user:u,offers:o,trips:T,totals}=c.S,mios=T.filter(vivo).sort((a,b)=>b.status-a.status);
  if(antes&&antes!==c.S&&(o.some(x=>!antes.offers.some(y=>y.id===x.id))||mios.some(x=>!antes.trips.some(y=>y.id===x.id))))sonar();
  seguir(c);const t=T.find(x=>x.id===sel);
  put($('app'),t?detalle(t):tab==='pedidos'?html`<div class="estado ${u.available?'on':''}"><div><b>${u.available?'Disponible':'En pausa'}</b>${u.available?'Te suena cuando entra un pedido':'No recibís pedidos'}</div><button data-act="disp">${u.available?'Pausar':'Conectarme'}</button></div>
    ${mios.length>0&&html`<h2>En curso</h2>${mios.map(fila)}`}<h2>Pedidos nuevos</h2>${!u.available?html`<p>Conectate para ver los pedidos.</p>`:o.length?o.map(oferta):html`<p>No hay pedidos para tu vehículo. Dejá la app abierta.</p>`}`
  :tab==='fletes'?html`<h2>Mis fletes</h2>${T.length?T.map(fila):html`<p>Todavía no hiciste fletes.</p>`}`
  :html`<div class="persona">${foto(u.photo,u.name,'g')}<div><h2>${u.name}</h2><p>${fama(u.rep)}</p><p class="mut">${VEHICULOS[u.vehicle]}, ${u.plate}</p></div></div>
    <button data-act="foto">${u.photo?'Cambiar foto':'Subir mi foto'}</button><p class="mut">La ve el cliente cuando aceptás su pedido.</p>
    <div class="nums"><div><p class="big">${totals.n}</p>Entregados</div><div><p class="big">${money(totals.net)}</p>Ganado</div></div>`);
  put($('abajo'),[['pedidos',o.length?`Pedidos (${o.length})`:'Pedidos'],['fletes','Mis fletes'],['perfil','Mi perfil']].map(([k,l])=>html`<button data-act="tab" data-k="${k}" aria-pressed="${!t&&tab===k}">${l}</button>`).join(''));
  const z=!t&&tab==='pedidos'&&o.find(x=>x.id===zona);
  mapa($('app'),t?deFlete(t,gps.pos):z?{clave:'z'+z.id,aprox:true,retiro:{lat:z.from_c[0],lon:z.from_c[1]},entrega:{lat:z.to_c[0],lon:z.to_c[1]}}:null)}

/** Recorta la foto a un cuadrado de 480 px antes de subirla. */
async function achicar(f){const i=await createImageBitmap(f),l=Math.min(i.width,i.height),k=Object.assign(document.createElement('canvas'),{width:480,height:480});
  const x=k.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,480,480);x.drawImage(i,(i.width-l)/2,(i.height-l)/2,l,l,0,0,480,480);return k.toDataURL('image/jpeg',.82).split(',')[1]}
app({rol:'chofer',titulo:'Fletes',chapa:'Chofer',pintar,acciones:{
  tab:(c,b)=>{sel=null;tab=b.dataset.k;c.pintar();scrollTo(0,0)},lista:c=>{sel=null;c.pintar()},ver:(c,b)=>{sel=+b.dataset.id;c.pintar();scrollTo(0,0)},zona:(c,b)=>{zona=+b.dataset.id;c.pintar()},
  gps:c=>{gps.on=!gps.on;gps.on?localStorage.setItem('gps','1'):localStorage.removeItem('gps');c.pintar()},
  foto:(c,b)=>{const i=Object.assign(document.createElement('input'),{type:'file',accept:'image/*'});i.onchange=()=>i.files[0]&&c.hacer(b,async()=>{let data;try{data=await achicar(i.files[0])}catch{throw Error('No pudimos leer esa foto. Probá con otra.')}await c.call('foto',{data})});i.click()},
  disp:(c,b)=>c.hacer(b,()=>c.call('disponible',{available:!c.S.user.available})),
  estrella:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/calificar`,{stars:+b.dataset.n})),
  aceptar:(c,b)=>c.hacer(b,async()=>{await c.call(`pedidos/${b.dataset.id}/aceptar`,{});sel=+b.dataset.id;scrollTo(0,0)}),
  rechazar:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${b.dataset.id}/rechazar`,{})),
  avanzar:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/avanzar`,{from:+b.dataset.from}))}});
