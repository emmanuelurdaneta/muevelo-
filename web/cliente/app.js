import {$,html,put,app,money,vivo,estado,cuando,extras,ruta,detalle,pasos,contacto,chat,VEHICULOS,aviso} from '../comun/ui.js';
let sel=null,pidiendo=false,cot=null,n=0;
const datos=()=>({from_zone:$('fz').value,to_zone:$('tz').value,from_addr:$('fa').value,to_addr:$('ta').value,items:$('it').value,vehicle:+$('ve').value,helper:$('he').checked,floors:+$('fl').value||0,pay:$('pa').value,day:$('dw').value?$('dy').value:null,slot:$('dw').value||null});
async function cotizar(c){const k=++n;cot=null;$('ok').disabled=true;
  try{const q=await c.call('cotizar',datos());if(k!==n)return;cot=q;put($('q'),html`${detalle(q.lines)}<div class="row"><b>Precio total</b><span class="big">${money(q.total)}</span></div><p class="mut">Le pagás directo al chofer.</p>`);$('ok').disabled=false}
  catch(e){if(k===n)put($('q'),html`<p class="bad">${e.message}</p>`)}}
async function entrar(c){
  if(!$('nuevo'))$('app').innerHTML=html`<section id="nuevo" hidden><form id="fp"><h2>Pedí tu flete</h2><div class="two"><label>Desde<select id="fz"></select></label><label>Hasta<select id="tz"></select></label></div>
  <label>Dirección de retiro<input id="fa" required maxlength="120" placeholder="Calle, número, piso"></label><label>Dirección de entrega<input id="ta" required maxlength="120" placeholder="Calle, número, piso"></label>
  <label>Qué llevamos<textarea id="it" rows="3" required maxlength="300" placeholder="Por ejemplo: heladera, mesa y 6 cajas"></textarea></label>
  <label>Vehículo<select id="ve">${VEHICULOS.map((v,i)=>html`<option value="${i}">${v}</option>`)}</select></label>
  <div class="two"><label>Cuándo<select id="dw"><option value="">Lo antes posible</option><option value="mañana">Un día a la mañana</option><option value="tarde">Un día a la tarde</option></select></label><label id="ld" hidden>Día<input type="date" id="dy"></label></div>
  <div class="two"><label>Pisos por escalera<input id="fl" type="number" min="0" max="20" value="0" inputmode="numeric"></label><label>Pago<select id="pa"><option>Efectivo</option><option>Transferencia</option></select></label></div>
  <label class="check"><input type="checkbox" id="he">Sumar un ayudante</label><div class="box" id="q"></div><button class="go" id="ok">Confirmar pedido</button></form></section><section id="ver" class="pila"></section>`;
  try{const z=await c.call('zonas');for(const i of['fz','tz'])put($(i),z.zones.map(x=>String(html`<option>${x}</option>`)).join(''));$('tz').selectedIndex=1;$('dy').min=z.today}catch(e){aviso(e.message);setTimeout(()=>entrar(c),5000);return}
  $('fp').oninput=e=>{$('ld').hidden=!$('dw').value;$('dy').required=!!$('dw').value;if(['fz','tz','ve','he','fl'].includes(e.target.id))cotizar(c)};
  $('fp').onsubmit=async e=>{e.preventDefault();if(!cot)return;const bien=await c.hacer($('ok'),async()=>{sel=(await c.call('pedidos',{...datos(),total:cot.total})).id;pidiendo=false;$('it').value=''});if(bien)scrollTo(0,0);else cotizar(c)};
  cotizar(c)}
function pintar(c){if(!$('nuevo'))return;const T=c.S.trips,t=T.find(x=>x.id===sel);$('nuevo').hidden=!(pidiendo||!T.length);
  if(!$('nuevo').hidden)return put($('ver'),T.length?html`<button data-act="lista">Ver mis pedidos</button>`:'');
  put($('ver'),!t?html`<button class="go" data-act="nuevo">Pedir un flete</button><h2>Mis pedidos</h2>${T.map(x=>html`<button class="trip" data-act="ver" data-id="${x.id}"><b>${x.id}</b><span>${x.from_zone} a ${x.to_zone}<br><span class="mut">${cuando(x)}</span></span><span class="tag ${x.cancelled_by?'bad':''}">${estado(x)}</span></button>`)}`
  :html`<button data-act="lista">Ver mis pedidos</button><h2>${t.status===0&&vivo(t)?'Buscando chofer':estado(t)}</h2><p class="mut">Pedido ${t.id}. ${cuando(t)}.${t.cancel_reason?' Motivo: '+t.cancel_reason:''}</p>
  ${t.driver_name&&vivo(t)&&html`<div class="box">${contacto(t.driver_name,t.driver_phone,VEHICULOS[t.driver_vehicle]+', '+t.driver_plate)}</div>`}${ruta(t)}<p>${t.items}</p><p class="mut">${extras(t)}</p>${!t.cancelled_by&&pasos(t)}
  <div class="box row"><b>${t.pay} al chofer</b><span class="big">${money(t.total)}</span></div>
  ${t.status===5&&(t.stars?html`<p><b>Calificaste con ${t.stars} de 5.</b></p>`:html`<h3>¿Cómo estuvo el servicio?</h3><div class="stars">${[1,2,3,4,5].map(k=>html`<button data-act="estrella" data-n="${k}" aria-label="${k} de 5">${k}</button>`)}</div>`)}
  ${chat(t,'cliente')}${vivo(t)&&t.status<2&&html`<button class="no" data-act="cancelar">Cancelar pedido</button>`}`)}
app({rol:'cliente',titulo:'Fletes',registro:true,alEntrar:entrar,pintar,acciones:{
  nuevo:c=>{pidiendo=true;c.pintar();cotizar(c)},lista:c=>{pidiendo=false;sel=null;c.pintar()},ver:(c,b)=>{sel=+b.dataset.id;c.pintar();scrollTo(0,0)},
  estrella:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/calificar`,{stars:+b.dataset.n})),
  // Segundo toque para confirmar.
  cancelar:(c,b)=>{if(b.dataset.si)c.hacer(b,()=>c.call(`pedidos/${sel}/cancelar`,{}));else{b.dataset.si=1;b.textContent='Tocá otra vez para cancelar'}}}});
