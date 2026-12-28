import {$,html,put,app,money,vivo,estado,cuando,extras,ruta,detalle,pasos,contacto,chat,VEHICULOS,aviso,fama,foto,calificar,pagar,progreso,chapas,emergencia,bloquear,fotos,sacarFoto,hora} from '../comun/ui.js';
import {crearMapa,deFlete,auto} from '../comun/mapa.js';
const mapaPedido=crearMapa(),mapaViaje=crearMapa();
const MAXF=4;let carga=[],guardando=null;
let sel=null,pidiendo=false,cot=null,n=0;
// Barrio elegido a mano: solo se pide si no se ubicó la dirección.
const LADOS={from:['fa','fb','fz','fu','Desde'],to:['ta','tb','tz','tu','Hasta']};
// Paradas intermedias: están siempre en el formulario y se muestran las primeras "np".
const PARADAS=[1,2,3].map(i=>[`p${i}a`,`p${i}b`,`p${i}z`,`p${i}u`,'Parada '+i,`p${i}k`]);let np=0;
/** Direcciones a la vista, en orden: clave y elementos. */
const lados=()=>[['from',LADOS.from],...PARADAS.slice(0,np).map((p,i)=>['p'+(i+1),p]),['to',LADOS.to]];
function mostrarParadas(){PARADAS.forEach(([a],i)=>{$(a).required=i<np;$(a+'-c').hidden=i>=np});$('mas').hidden=np>=PARADAS.length}
const lado=k=>lados().find(([x])=>x===k)[1];
const barrioDe=z=>$(z).parentElement.hidden?null:$(z).value||null;
const datos=()=>({stops:PARADAS.slice(0,np).map(([a,,z,u,,k])=>({addr:$(a).value,zone:barrioDe(z),unit:$(u).value,kind:$(k).value})),...Object.fromEntries(Object.entries(LADOS).flatMap(([k,[a,,z,u]])=>[[k+'_addr',$(a).value],[k+'_zone',barrioDe(z)],[k+'_unit',$(u).value]])),items:$('it').value,vehicle:+$('ve').value,helper:$('he').checked,floors:+$('fl').value||0,pay:$('pa').value,permitido:$('pe').checked,day:$('dw').value?$('dy').value:null,slot:$('dw').value||null});
async function cotizar(c){const k=++n;cot=null;$('ok').disabled=true;$('ok').classList.add('girando');
  try{const d=datos(),q=await c.call('cotizar',d);if(k!==n)return;$('ok').classList.remove('girando');
    for(const[x,[a,b,z]]of lados()){const i=x==='from'||x==='to'?-1:x[1]-1,p=i<0?q[x]:q.stops[i],antes=i<0?d[x+'_addr']:d.stops[i].addr,escrita=antes.trim();
      if(p&&$(a).value===antes)$(a).value=p.nombre;$(z).parentElement.hidden=!!p||!escrita;
      $(b).textContent=p?'Barrio: '+p.zona:escrita?'No la encontramos en la Ciudad. Elegila de la lista, o indicá el barrio y seguí igual.':'';$(b).classList.toggle('bad',!p)}
    atajos(c);const ambas=q.from&&q.to&&q.stops.every(Boolean);put($('dm'),html`${ambas&&html`<div class="box row"><b>${q.route?'Distancia':'Distancia aproximada'}</b><span><span class="big">${q.km} km</span>${q.min&&html`<br><span class="mut">Unos ${q.min} minutos sin tránsito</span>`}</span></div>`}<div data-mapa></div>`);
    mapaPedido($('dm'),{clave:JSON.stringify([q.from,q.stops,q.to]),retiro:q.from,entrega:q.to,paradas:q.stops.filter(Boolean),linea:q.route});
    if(q.total===null)return put($('q'),html`<p class="mut">Completá las direcciones para ver los kilómetros y el precio.</p>`);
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
/** Separa el piso de una dirección ya guardada: "Corrientes Av. 1234, 3B". */
const partir=d=>{const m=/^(.*?\s\d+)\s*,\s*(.*)$/.exec(d);return m?[m[1],m[2]]:[d,'']};
/** Direcciones para completar con un toque: las guardadas y, después, las últimas que usó. */
function lugares(S){const L=S.lugares.map(p=>({...p,texto:p.name})),ya=new Set(L.map(p=>p.addr));
  for(const t of S.trips)for(const d of[t.from_addr,t.to_addr]){const[addr,unit]=partir(d);if(L.length<S.lugares.length+3&&!ya.has(addr)){ya.add(addr);L.push({addr,unit,texto:addr})}}return L}
/** Botones debajo de cada dirección del formulario. */
function atajos(c){for(const[k,[a,b,,u]]of lados()){const h=$(a+'-g'),d=$(a).value.trim(),ok=$(b).textContent.startsWith('Barrio:'),L=lugares(c.S);
  put(h,!d?L.map((p,i)=>html`<button type="button" data-act="usar" data-k="${k}" data-i="${i}">${p.texto}</button>`).join(''):!ok||c.S.lugares.some(p=>p.addr===d)?'':guardando===k?html`<input id="${a}-n" data-borrador maxlength="30" aria-label="Nombre de la dirección" placeholder="Nombre, por ejemplo: Casa"><button type="button" data-act="guardarLugar" data-k="${k}">Guardar</button>`:html`<button type="button" class="link" data-act="nombrar" data-k="${k}">Guardar esta dirección</button>`)}
  put($('fo'),html`<b>Fotos de la carga</b><span class="mut">Opcional, hasta ${MAXF}. El chofer las ve antes de aceptar.</span><div class="tira">${carga.map((d,i)=>html`<span><img src="data:image/jpeg;base64,${d}" alt="Foto ${i+1}"><button type="button" data-act="sacar" data-i="${i}" aria-label="Quitar la foto ${i+1}">✗</button></span>`)}</div>${carga.length<MAXF&&html`<button type="button" data-act="agregar">Agregar foto</button>`}`)}
/** Enlace para seguir un flete sin tener la app. */
const enlace=(c,t)=>`${c.acceso.servidor||location.origin}/seguir/#${t.share_key}`;
const cajaCompartir=(c,t)=>vivo(t)&&(t.share_key?html`<div class="box"><b>Compartir el viaje</b><span class="mut">Quien tenga el enlace ve el mapa y el estado. No ve teléfonos ni el precio.</span><input id="enl" readonly value="${enlace(c,t)}" aria-label="Enlace del viaje"><div class="wrap"><a class="boton" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Seguí mi flete en el mapa: '+enlace(c,t))}">WhatsApp</a><button data-act="copiar">Copiar enlace</button></div><button class="link" data-act="compartir" data-no="1">Dejar de compartir</button></div>`
  :html`<button data-act="compartir">Compartir el viaje</button>`);
async function entrar(c){
  if(!$('nuevo'))$('app').innerHTML=html`<section id="nuevo" hidden><form id="fp"><h2>Pedí tu flete</h2>
  ${[LADOS.from,...PARADAS,LADOS.to].map(([a,b,z,u,t,k])=>html`${a==='ta'&&html`<button type="button" id="mas" data-act="masParada">Agregar una parada</button>`}<div class="lado" id="${a}-c">${k&&html`<div class="row todo"><label>En la parada<select id="${k}"><option>Entregar</option><option>Retirar</option></select></label><button type="button" class="no" data-act="quitarParada" data-i="${t.at(-1)-1}">Quitar parada</button></div>`}<div class="dir"><label>${t}<input id="${a}" required maxlength="120" placeholder="Calle y altura" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${a}-l" aria-describedby="${b}"></label><ul id="${a}-l" class="sugs" role="listbox" aria-label="Direcciones sugeridas" hidden></ul></div>
  <label>Piso o depto<input id="${u}" maxlength="40" placeholder="Opcional" autocomplete="off"></label><p id="${b}" class="mut" role="status"></p><div id="${a}-g" class="wrap atajos"></div><label hidden>Barrio<select id="${z}"></select></label></div>`)}
  <div id="dm" class="pila"></div>
  <label>Qué llevamos<textarea id="it" rows="3" required maxlength="300" placeholder="Por ejemplo: heladera, mesa y 6 cajas"></textarea></label><div id="fo" class="pila fotos"></div>
  <label>Vehículo<select id="ve">${VEHICULOS.map((v,i)=>html`<option value="${i}">${v}</option>`)}</select></label>
  <div class="two"><label>Cuándo<select id="dw"><option value="">Lo antes posible</option><option value="mañana">Un día a la mañana</option><option value="tarde">Un día a la tarde</option></select></label><label id="ld" hidden>Día<input type="date" id="dy"></label></div>
  <div class="two"><label>Pisos por escalera<input id="fl" type="number" min="0" max="20" value="0" inputmode="numeric"></label><label>Pago<select id="pa"><option>Efectivo</option><option>Transferencia</option></select></label></div>
  <label class="check"><input type="checkbox" id="he">Sumar un ayudante</label><label class="check"><input type="checkbox" id="pe" required>No llevo cargas prohibidas</label><p class="mut">No se puede llevar: garrafas, nafta u otros inflamables, armas, drogas, animales, personas, dinero, joyas ni nada ilegal.</p><div class="box" id="q"></div><button class="go" id="ok">Confirmar pedido</button></form></section><section id="ver" class="pila"></section>`;
  try{const z=await c.call('zonas');mostrarParadas();for(const i of['fz','tz','p1z','p2z','p3z'])put($(i),html`<option value="">Elegí el barrio</option>${z.zones.map(x=>html`<option>${x}</option>`)}`);$('dy').min=z.today}catch(e){aviso(e.message);setTimeout(()=>entrar(c),5000);return}
  for(const i of['fa','ta','p1a','p2a','p3a'])sugerir(c,$(i),()=>cotizar(c));
  // Al cambiar una dirección el precio anterior ya no vale.
  $('fp').oninput=e=>{const x=e.target.id;$('ld').hidden=!$('dw').value;$('dy').required=!!$('dw').value;if(['ve','he','fl'].includes(x)||/^(f|t|p\d)z$/.test(x))cotizar(c);else if(/^(f|t|p\d)a$/.test(x)){n++;cot=null;$('ok').disabled=true;$('ok').classList.remove('girando');$(x.slice(0,-1)+'b').textContent='';atajos(c)}};
  $('fp').onchange=e=>{if(/^(f|t|p\d)a$/.test(e.target.id))cotizar(c)};
  $('fp').onsubmit=async e=>{e.preventDefault();if(!cot)return;const bien=await c.hacer($('ok'),async()=>{sel=(await c.call('pedidos',{...datos(),total:cot.total,fotos:carga})).id;pidiendo=false;carga=[];np=0;mostrarParadas();$('pe').checked=false;for(const x of['it','fa','ta','fu','tu',...PARADAS.flatMap(p=>[p[0],p[3]])])$(x).value=''});if(bien)scrollTo(0,0);cotizar(c)};
  cotizar(c)}
const hace=d=>{const m=Math.round((Date.now()-new Date(d))/60e3);return m<1?'menos de un minuto':m===1?'1 minuto':m+' minutos'};
function pintar(c){ver(c);const t=c.S.trips.find(x=>x.id===sel);mapaViaje($('ver'),$('nuevo')?.hidden&&t&&!t.cancelled_by?deFlete(t):null)}
function ver(c){if(!$('nuevo'))return;const T=c.S.trips,t=T.find(x=>x.id===sel);$('nuevo').hidden=!(pidiendo||!T.length);
  if(!$('nuevo').hidden){atajos(c);return put($('ver'),T.length?html`<button data-act="lista">Ver mis pedidos</button>`:'')}
  put($('ver'),!t?html`<button class="go" data-act="nuevo">Pedir un flete</button>${c.S.user.suspended&&html`<div class="card"><b>Tu cuenta está suspendida</b><span>${c.S.user.suspended} Escribinos desde "Ayuda".</span></div>`}<p>Tu perfil: ${fama(c.S.user.rep)}</p>${progreso(c.S.user)}<h2>Mis pedidos</h2>${T.map(x=>html`<button class="trip" data-act="ver" data-id="${x.id}"><b>${x.id}</b><span>${x.from_zone} a ${x.to_zone}<br><span class="mut">${cuando(x)}</span></span><span class="tag ${x.cancelled_by?'bad':''}">${estado(x)}</span></button>`)}${c.S.favoritos.length>0&&html`<h2>Mis choferes favoritos</h2><p class="mut">Tus pedidos les llegan primero durante 3 minutos.</p>${c.S.favoritos.map(f=>html`<div class="card"><div class="persona">${foto(f.photo,f.name)}<div><b>${f.name}</b><br>${fama(f.rep)}</div></div><button class="no" data-act="noFavorito" data-id="${f.id}">Quitar de favoritos</button></div>`)}`}${c.S.lugares.length>0&&html`<h2>Mis direcciones</h2>${c.S.lugares.map(p=>html`<div class="card"><div class="row"><span><b>${p.name}</b><br><span class="mut">${p.addr}${p.unit&&', '+p.unit}</span></span><button class="no" data-act="borrarLugar" data-id="${p.id}">Borrar</button></div></div>`)}`}`
  :html`<button data-act="lista">Ver mis pedidos</button><h2>${t.status===0&&vivo(t)?'Buscando chofer':estado(t)}</h2>${!vivo(t)&&html`<button class="go" data-act="repetir">Pedir de nuevo</button>`}<p class="mut">Pedido ${t.id}. ${cuando(t)}.${t.cancel_reason?' Motivo: '+t.cancel_reason:''}</p>
  ${t.first_until&&html`<p>Primero lo ven tus choferes favoritos. Si nadie lo acepta antes de las ${hora(t.first_until).slice(-5)}, lo ven todos.</p>`}<div data-mapa></div>${t.driver_loc&&html`<p class="mut">${auto(t)} ${!t.driver_loc.sim&&html`Ubicación del chofer de hace ${hace(t.driver_loc.at)}.`}</p>`}
  ${t.code&&html`<div class="box row"><span><b>Código de retiro</b><br><span class="mut">Decíselo al chofer cuando llegue.</span></span><span class="big codigo">${t.code}</span></div>`}
  ${t.driver_name&&html`<div class="box"><div class="persona">${foto(t.driver_photo,t.driver_name)}<div><b>${t.driver_name}</b><br>${fama(t.driver_rep)}${chapas(t.driver_insignias)}</div></div>${vivo(t)&&contacto(VEHICULOS[t.driver_vehicle],t.driver_phone,'Patente '+t.driver_plate)}${t.status===5&&!t.cancelled_by&&(c.S.favoritos.some(f=>f.id===t.driver_id)?html`<p>★ Es uno de tus favoritos. Tus pedidos le llegan primero.</p>`:html`<button data-act="favorito">Agregar a mis favoritos</button>`)}${bloquear(t,t.driver_name)}</div>`}${emergencia(t)}${cajaCompartir(c,t)}${ruta(t)}<p>${t.items}</p>${fotos(t.photos)}<p class="mut">${extras(t)}</p>${!t.cancelled_by&&pasos(t)}
  <div class="box row"><b>${t.pay} al chofer</b><span class="big">${money(pagar(t))}</span></div>${t.discount>0&&html`<p class="mut">Incluye ${money(t.discount)} de descuento por tu segundo flete.</p>`}
  ${t.status===5&&(t.stars?html`<p><b>Calificaste con ${t.stars} de 5.</b></p>`:html`<h3>¿Cómo estuvo el servicio?</h3>${calificar()}`)}
  ${chat(t,'cliente')}${vivo(t)&&t.status<2&&html`<button class="no" data-act="cancelar">Cancelar pedido</button>`}`)}
app({rol:'cliente',titulo:'Fletes',registro:true,alEntrar:entrar,pintar,acciones:{
  nuevo:c=>{pidiendo=true;c.pintar();cotizar(c)},lista:c=>{pidiendo=false;sel=null;c.pintar()},ver:(c,b)=>{sel=+b.dataset.id;c.pintar();scrollTo(0,0)},
  estrella:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/calificar`,{stars:+b.dataset.n})),
  agregar:async(c,b)=>{try{const d=await sacarFoto({lado:1280,max:4.5e5});if(d&&carga.length<MAXF){carga.push(d);atajos(c)}}catch(e){aviso(e.message)}},sacar:(c,b)=>{carga.splice(+b.dataset.i,1);atajos(c)},
  usar:(c,b)=>{const p=lugares(c.S)[b.dataset.i],[a,,,u]=lado(b.dataset.k);$(a).value=p.addr;$(u).value=p.unit;cotizar(c)},
  nombrar:(c,b)=>{guardando=b.dataset.k;atajos(c);$(lado(guardando)[0]+'-n').focus()},
  guardarLugar:(c,b)=>{const[a,,,u]=lado(b.dataset.k);c.hacer(b,async()=>{await c.call('lugares',{name:$(a+'-n').value,addr:$(a).value,unit:$(u).value});guardando=null;aviso('Dirección guardada.')})},
  borrarLugar:(c,b)=>c.hacer(b,()=>c.call(`lugares/${b.dataset.id}/borrar`,{})),
  masParada:c=>{const[a,b,,u]=PARADAS[np++];$(a).value=$(u).value=$(b).textContent='';mostrarParadas();cotizar(c);$(a).focus()},
  quitarParada:(c,b)=>{for(let i=+b.dataset.i;i<np-1;i++)for(const j of[0,2,3,5])$(PARADAS[i][j]).value=$(PARADAS[i+1][j]).value;np--;$(PARADAS[np][0]).value='';mostrarParadas();cotizar(c)},
  favorito:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/favorito`,{})),noFavorito:(c,b)=>c.hacer(b,()=>c.call(`favoritos/${b.dataset.id}/borrar`,{})),
  // Copia todo menos la fecha y las fotos; el precio se calcula de nuevo.
  repetir:c=>{const t=c.S.trips.find(x=>x.id===sel);for(const[k,[a,,z,u]]of Object.entries(LADOS)){[$(a).value,$(u).value]=partir(t[k+'_addr']);$(z).value=t[k+'_zone']}
    np=t.stops.length;t.stops.forEach((s,i)=>{const[a,,z,u,,k]=PARADAS[i];[$(a).value,$(u).value]=partir(s.addr);$(z).value=s.zone;$(k).value=s.kind});mostrarParadas();
    $('it').value=t.items;$('ve').value=t.vehicle;$('he').checked=t.helper;$('fl').value=t.floors;$('pa').value=t.pay;$('dw').value='';$('ld').hidden=true;$('dy').required=false;$('pe').checked=false;carga=[];pidiendo=true;sel=null;c.pintar();scrollTo(0,0);cotizar(c)},
  compartir:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/compartir`,{no:!!b.dataset.no})),
  copiar:async()=>{const i=$('enl');try{await navigator.clipboard.writeText(i.value)}catch{i.select();document.execCommand('copy')}aviso('Enlace copiado.')},
  // Segundo toque para confirmar.
  cancelar:(c,b)=>{if(b.dataset.si)c.hacer(b,()=>c.call(`pedidos/${sel}/cancelar`,{}));else{b.dataset.si=1;b.textContent='Tocá otra vez para cancelar'}}}});
