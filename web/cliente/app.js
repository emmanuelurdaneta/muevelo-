import {$,html,put,app,money,vivo,estado,cuando,extras,ruta,detalle,pasos,contacto,chat,VEHICULOS,aviso,fama,foto,calificar,pagar,progreso,chapas,emergencia,bloquear} from '../comun/ui.js';
import {crearMapa,deFlete,auto} from '../comun/mapa.js';
const mapaPedido=crearMapa(),mapaViaje=crearMapa();
let sel=null,pidiendo=false,cot=null,n=0;
// Barrio elegido a mano: solo se pide si no se ubicó la dirección.
const LADOS={from:['fa','fb','fz','fu','Desde'],to:['ta','tb','tz','tu','Hasta']};
const datos=()=>({...Object.fromEntries(Object.entries(LADOS).flatMap(([k,[a,,z,u]])=>[[k+'_addr',$(a).value],[k+'_zone',$(z).parentElement.hidden?null:$(z).value||null],[k+'_unit',$(u).value]])),items:$('it').value,vehicle:+$('ve').value,helper:$('he').checked,floors:+$('fl').value||0,pay:$('pa').value,permitido:$('pe').checked,day:$('dw').value?$('dy').value:null,slot:$('dw').value||null});
async function cotizar(c){const k=++n;cot=null;$('ok').disabled=true;$('ok').classList.add('girando');
  try{const d=datos(),q=await c.call('cotizar',d);if(k!==n)return;$('ok').classList.remove('girando');
    for(const[x,[a,b,z]]of Object.entries(LADOS)){const p=q[x],escrita=d[x+'_addr'].trim();
      if(p&&$(a).value===d[x+'_addr'])$(a).value=p.nombre;$(z).parentElement.hidden=!!p||!escrita;
      $(b).textContent=p?'Barrio: '+p.zona:escrita?'No la encontramos en la Ciudad. Elegila de la lista, o indicá el barrio y seguí igual.':'';$(b).classList.toggle('bad',!p)}
    const ambas=q.from&&q.to;put($('dm'),html`${ambas&&html`<div class="box row"><b>${q.route?'Distancia':'Distancia aproximada'}</b><span><span class="big">${q.km} km</span>${q.min&&html`<br><span class="mut">Unos ${q.min} minutos sin tránsito</span>`}</span></div>`}<div data-mapa></div>`);
    mapaPedido($('dm'),{clave:JSON.stringify([q.from,q.to]),retiro:q.from,entrega:q.to,linea:q.route});
    if(q.total===null)return put($('q'),html`<p class="mut">Completá "Desde" y "Hasta" para ver los kilómetros y el precio.</p>`);
    cot=q;put($('q'),html`${detalle(q.lines)}<div class="row"><b>Precio total</b><span class="big">${money(q.total)}</span></div><p class="mut">Le pagás directo al chofer.</p>`);$('ok').disabled=false}
  catch(e){if(k!==n)return;$('ok').classList.remove('girando');put($('q'),html`<p class="bad">${e.message}</p>`)}}
/** Sugiere direcciones debajo del campo mientras se escribe. Se eligen tocando o con las flechas y Enter. */
function sugerir(c,i,listo){const l=$(i.id+'-l');let L=[],foco=-1,t=0,k=0;
  const cerrar=()=>{k++;clearTimeout(t);L=[];ver()};
  const ver=()=>{foco=Math.min(foco,L.length-1);l.hidden=!L.length;i.setAttribute('aria-expanded',!!L.length);i.setAttribute('aria-activedescendant',foco<0?'':`${i.id}-${foco}`);
    put(l,html`${L.map((x,j)=>html`<li role="option" id="${i.id}-${j}" data-j="${j}" aria-selected="${j===foco}">${x.texto}${!x.completa&&html` <span class="mut">y la altura</span>`}</li>`)}`)};
  const elegir=x=>{cerrar();i.value=x.texto+(x.completa?'':' ');i.focus();if(x.completa)listo()};
  i.addEventListener('input',()=>{clearTimeout(t);const m=++k,q=i.value;foco=-1;if(q.trim().length<3)return cerrar();
    t=setTimeout(async()=>{try{const r=await c.call('direcciones',{q});if(m!==k)return;L=r.sugerencias;
      // Escribió la dirección entera: se toma sin pedirle que la elija.
      if(L.length===1&&L[0].completa&&L[0].texto===q.trim()){L=[];listo()}ver()}catch{}},300)});
  i.addEventListener('keydown',e=>{if(!L.length)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();foco=(foco+(e.key==='ArrowDown'?1:-1)+L.length)%L.length;ver()}
    else if(e.key==='Enter'){e.preventDefault();elegir(L[Math.max(foco,0)])}else if(e.key==='Escape')cerrar()});
  l.addEventListener('pointerdown',e=>e.preventDefault()); // no saca el cursor del campo
  l.addEventListener('mousedown',e=>e.preventDefault());
  l.addEventListener('click',e=>{const o=e.target.closest('[data-j]');if(o)elegir(L[o.dataset.j])});
  i.addEventListener('blur',cerrar)}
async function entrar(c){
  if(!$('nuevo'))$('app').innerHTML=html`<section id="nuevo" hidden><form id="fp"><h2>Pedí tu flete</h2>
  ${Object.values(LADOS).map(([a,b,z,u,t])=>html`<div class="lado"><div class="dir"><label>${t}<input id="${a}" required maxlength="120" placeholder="Calle y altura" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${a}-l" aria-describedby="${b}"></label><ul id="${a}-l" class="sugs" role="listbox" aria-label="Direcciones sugeridas" hidden></ul></div>
  <label>Piso o depto<input id="${u}" maxlength="40" placeholder="Opcional" autocomplete="off"></label><p id="${b}" class="mut" role="status"></p><label hidden>Barrio<select id="${z}"></select></label></div>`)}
  <div id="dm" class="pila"></div>
  <label>Qué llevamos<textarea id="it" rows="3" required maxlength="300" placeholder="Por ejemplo: heladera, mesa y 6 cajas"></textarea></label>
  <label>Vehículo<select id="ve">${VEHICULOS.map((v,i)=>html`<option value="${i}">${v}</option>`)}</select></label>
  <div class="two"><label>Cuándo<select id="dw"><option value="">Lo antes posible</option><option value="mañana">Un día a la mañana</option><option value="tarde">Un día a la tarde</option></select></label><label id="ld" hidden>Día<input type="date" id="dy"></label></div>
  <div class="two"><label>Pisos por escalera<input id="fl" type="number" min="0" max="20" value="0" inputmode="numeric"></label><label>Pago<select id="pa"><option>Efectivo</option><option>Transferencia</option></select></label></div>
  <label class="check"><input type="checkbox" id="he">Sumar un ayudante</label><label class="check"><input type="checkbox" id="pe" required>No llevo cargas prohibidas</label><p class="mut">No se puede llevar: garrafas, nafta u otros inflamables, armas, drogas, animales, personas, dinero, joyas ni nada ilegal.</p><div class="box" id="q"></div><button class="go" id="ok">Confirmar pedido</button></form></section><section id="ver" class="pila"></section>`;
  try{const z=await c.call('zonas');for(const i of['fz','tz'])put($(i),html`<option value="">Elegí el barrio</option>${z.zones.map(x=>html`<option>${x}</option>`)}`);$('dy').min=z.today}catch(e){aviso(e.message);setTimeout(()=>entrar(c),5000);return}
  for(const i of['fa','ta'])sugerir(c,$(i),()=>cotizar(c));
  // Al cambiar una dirección el precio anterior ya no vale.
  $('fp').oninput=e=>{const x=e.target.id;$('ld').hidden=!$('dw').value;$('dy').required=!!$('dw').value;if(['fz','tz','ve','he','fl'].includes(x))cotizar(c);else if(['fa','ta'].includes(x)){n++;cot=null;$('ok').disabled=true;$('ok').classList.remove('girando')}};
  $('fp').onchange=e=>{if(['fa','ta'].includes(e.target.id))cotizar(c)};
  $('fp').onsubmit=async e=>{e.preventDefault();if(!cot)return;const bien=await c.hacer($('ok'),async()=>{sel=(await c.call('pedidos',{...datos(),total:cot.total})).id;pidiendo=false;$('pe').checked=false;for(const x of['it','fa','ta','fu','tu'])$(x).value=''});if(bien)scrollTo(0,0);cotizar(c)};
  cotizar(c)}
const hace=d=>{const m=Math.round((Date.now()-new Date(d))/60e3);return m<1?'menos de un minuto':m===1?'1 minuto':m+' minutos'};
function pintar(c){ver(c);const t=c.S.trips.find(x=>x.id===sel);mapaViaje($('ver'),$('nuevo')?.hidden&&t&&!t.cancelled_by?deFlete(t):null)}
function ver(c){if(!$('nuevo'))return;const T=c.S.trips,t=T.find(x=>x.id===sel);$('nuevo').hidden=!(pidiendo||!T.length);
  if(!$('nuevo').hidden)return put($('ver'),T.length?html`<button data-act="lista">Ver mis pedidos</button>`:'');
  put($('ver'),!t?html`<button class="go" data-act="nuevo">Pedir un flete</button>${c.S.user.suspended&&html`<div class="card"><b>Tu cuenta está suspendida</b><span>${c.S.user.suspended} Escribinos desde "Ayuda".</span></div>`}<p>Tu perfil: ${fama(c.S.user.rep)}</p>${progreso(c.S.user)}<h2>Mis pedidos</h2>${T.map(x=>html`<button class="trip" data-act="ver" data-id="${x.id}"><b>${x.id}</b><span>${x.from_zone} a ${x.to_zone}<br><span class="mut">${cuando(x)}</span></span><span class="tag ${x.cancelled_by?'bad':''}">${estado(x)}</span></button>`)}`
  :html`<button data-act="lista">Ver mis pedidos</button><h2>${t.status===0&&vivo(t)?'Buscando chofer':estado(t)}</h2><p class="mut">Pedido ${t.id}. ${cuando(t)}.${t.cancel_reason?' Motivo: '+t.cancel_reason:''}</p>
  <div data-mapa></div>${t.driver_loc&&html`<p class="mut">${auto(t)} ${!t.driver_loc.sim&&html`Ubicación del chofer de hace ${hace(t.driver_loc.at)}.`}</p>`}
  ${t.code&&html`<div class="box row"><span><b>Código de retiro</b><br><span class="mut">Decíselo al chofer cuando llegue.</span></span><span class="big codigo">${t.code}</span></div>`}
  ${t.driver_name&&html`<div class="box"><div class="persona">${foto(t.driver_photo,t.driver_name)}<div><b>${t.driver_name}</b><br>${fama(t.driver_rep)}${chapas(t.driver_insignias)}</div></div>${vivo(t)&&contacto(VEHICULOS[t.driver_vehicle],t.driver_phone,'Patente '+t.driver_plate)}${bloquear(t,t.driver_name)}</div>`}${emergencia(t)}${ruta(t)}<p>${t.items}</p><p class="mut">${extras(t)}</p>${!t.cancelled_by&&pasos(t)}
  <div class="box row"><b>${t.pay} al chofer</b><span class="big">${money(pagar(t))}</span></div>${t.discount>0&&html`<p class="mut">Incluye ${money(t.discount)} de descuento por tu segundo flete.</p>`}
  ${t.status===5&&(t.stars?html`<p><b>Calificaste con ${t.stars} de 5.</b></p>`:html`<h3>¿Cómo estuvo el servicio?</h3>${calificar()}`)}
  ${chat(t,'cliente')}${vivo(t)&&t.status<2&&html`<button class="no" data-act="cancelar">Cancelar pedido</button>`}`)}
app({rol:'cliente',titulo:'Fletes',registro:true,alEntrar:entrar,pintar,acciones:{
  nuevo:c=>{pidiendo=true;c.pintar();cotizar(c)},lista:c=>{pidiendo=false;sel=null;c.pintar()},ver:(c,b)=>{sel=+b.dataset.id;c.pintar();scrollTo(0,0)},
  estrella:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/calificar`,{stars:+b.dataset.n})),
  // Segundo toque para confirmar.
  cancelar:(c,b)=>{if(b.dataset.si)c.hacer(b,()=>c.call(`pedidos/${sel}/cancelar`,{}));else{b.dataset.si=1;b.textContent='Tocá otra vez para cancelar'}}}});
