import {$,html,put,app,money,vivo,estado,cuando,extras,ruta,contacto,chat,VEHICULOS,sonar} from '../comun/ui.js';
const SIG=['','Salir hacia el retiro','Llegué, empezar a cargar','Carga lista, salir','Marcar como entregado'];
let sel=null;const neto=t=>t.total*(1-t.fee_pct/100),mapa=q=>'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(q+', Ciudad Autónoma de Buenos Aires');
function pintar(c,antes){const{user:u,offers:o,trips:T,totals}=c.S,mios=T.filter(vivo).sort((a,b)=>b.status-a.status);
  if(antes&&antes!==c.S&&(o.some(x=>!antes.offers.some(y=>y.id===x.id))||mios.some(x=>!antes.trips.some(y=>y.id===x.id))))sonar();
  const t=T.find(x=>x.id===sel);
  put($('app'),t?html`<button data-act="lista">Volver</button><h2>${estado(t)}</h2><p class="mut">Pedido ${t.id}. ${cuando(t)}.</p>${ruta(t)}
  ${vivo(t)&&html`<div class="wrap"><a class="boton" target="_blank" rel="noopener" href="${mapa(t.status<3?t.from_addr+', '+t.from_zone:t.to_addr+', '+t.to_zone)}">Cómo llegar ${t.status<3?'al retiro':'a la entrega'}</a></div><div class="box">${contacto(t.client_name,t.client_phone,'Cliente')}</div>`}
  <div class="box"><p>${t.items}</p><p class="mut">${extras(t)}</p><div class="row"><b>Cobrás en ${t.pay.toLowerCase()}</b><span class="big">${money(t.total)}</span></div>${t.fee_pct>0&&html`<p class="mut">Te quedan ${money(neto(t))} después de la comisión.</p>`}</div>
  ${vivo(t)&&html`<button class="go" data-act="avanzar" data-from="${t.status}">${SIG[t.status]}</button>`}${chat(t,'chofer')}`
  :html`<div class="box row"><div><b>${u.name}</b><br><span class="mut">${VEHICULOS[u.vehicle]}, ${u.plate}</span></div><button data-act="disp">${u.available?'Pausar':'Ponerme disponible'}</button></div>
  ${mios.length>0&&html`<h2>Mis fletes</h2>${mios.map(x=>html`<button class="trip" data-act="ver" data-id="${x.id}"><b>${x.id}</b><span>${x.from_zone} a ${x.to_zone}<br><span class="mut">${cuando(x)}</span></span><span class="tag">${estado(x)}</span></button>`)}`}
  <h2>Pedidos nuevos</h2>${!u.available?html`<p>Estás en pausa. Ponete disponible para ver pedidos.</p>`:o.length?o.map(x=>html`<div class="card"><div class="row"><b>${cuando(x)}</b><span class="big">${money(neto(x))}</span></div><p><b>${x.from_zone}</b> a <b>${x.to_zone}</b></p><p>${x.items}</p><p class="mut">${extras(x)}. ${x.pay}.</p><button class="go" data-act="aceptar" data-id="${x.id}">Aceptar</button><button class="no" data-act="rechazar" data-id="${x.id}">No puedo</button></div>`):html`<p>No hay pedidos para tu vehículo. Dejá esta pantalla abierta: suena cuando entra uno.</p>`}
  <div class="row"><span>Entregados: <b>${totals.n}</b></span><span>Ganado: <b>${money(totals.net)}</b></span></div>`)}
app({rol:'chofer',titulo:'Fletes, chofer',pintar,acciones:{
  lista:c=>{sel=null;c.pintar()},ver:(c,b)=>{sel=+b.dataset.id;c.pintar();scrollTo(0,0)},
  disp:(c,b)=>c.hacer(b,()=>c.call('disponible',{available:!c.S.user.available})),
  aceptar:(c,b)=>c.hacer(b,async()=>{await c.call(`pedidos/${b.dataset.id}/aceptar`,{});sel=+b.dataset.id;scrollTo(0,0)}),
  rechazar:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${b.dataset.id}/rechazar`,{})),
  avanzar:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/avanzar`,{from:+b.dataset.from}))}});
