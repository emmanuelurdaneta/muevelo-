import {$,html,put,app,money,vivo,estado,cuando,extras,ruta,detalle,pasos,contacto,chat,VEHICULOS,hora,aviso,sonar,mensajes,escribir,mascara,verClave,celular} from '../comun/ui.js';
const TAR=[['base0','Base utilitario ($)'],['base1','Base camión chico ($)'],['km','Km extra ($)'],['incluidos','Km incluidos'],['ayudante','Ayudante ($)'],['piso','Piso por escalera ($)'],['comision','Comisión (%)']];
let ponerCel,conv=null,sel=null,tab='pedidos',edit=null,filtro='curso';
const hoy=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Argentina/Buenos_Aires'});
const espera=t=>vivo(t)&&t.status===0&&Date.now()-new Date(t.created_at)>5*60e3;
function entrar(c){if($('tabs'))return;
  $('app').innerHTML=html`<nav class="tabs" id="tabs">${['pedidos','choferes','tarifas','sugerencias'].map(x=>html`<button data-act="tab" data-tab="${x}">${x[0].toUpperCase()+x.slice(1)}</button>`)}<button data-act="tab" data-tab="cuenta">Mi clave</button></nav>
  <section id="t-pedidos" class="pila"></section>
  <section id="t-choferes" class="cols" hidden><div id="lch" class="pila"></div><form id="fch" class="card"><h3 id="cht"></h3><label>Nombre<input id="cn" required maxlength="80"></label><label>Celular<input id="cp" type="tel" required></label>
  <div class="two"><label>Vehículo<select id="cv">${VEHICULOS.map((v,i)=>html`<option value="${i}">${v}</option>`)}</select></label><label>Patente<input id="cl" required maxlength="12"></label></div>
  <label>Seguro vigente hasta<input id="ci" type="date"></label><label id="lcw">Clave<input id="cw" type="text" minlength="8" autocomplete="off"></label><label class="check" id="lca"><input type="checkbox" id="ca">Cuenta activa</label>
  <button class="go">Guardar chofer</button><button type="button" id="cno">Cancelar</button></form></section>
  <section id="t-tarifas" hidden><form id="ft" class="card"><h3>Tarifas y comisión</h3><div class="grid">${TAR.map(([k,l])=>html`<label>${l}<input id="r-${k}" type="number" min="0" step="1" required></label>`)}</div><p class="mut">Los cambios valen para los pedidos nuevos.</p><button class="go">Guardar tarifas</button></form></section>
  <section id="t-sugerencias" class="cols" hidden><div id="lsu" class="pila"></div><div id="csu" class="card"></div></section>
  <section id="t-cuenta" hidden><form id="fk" class="card"><h3>Cambiar mi clave</h3><label>Clave actual<input id="k1" type="password" required autocomplete="current-password"></label><label>Clave nueva<input id="k2" type="password" minlength="8" required autocomplete="new-password"></label><button class="go">Cambiar clave</button></form></section>`;
  ponerCel=mascara($('cp'));verClave($('k1'));verClave($('k2'));
  $('cno').onclick=()=>editar(null);
  $('fch').onsubmit=async e=>{e.preventDefault();if(await c.hacer(e.submitter,()=>c.call('choferes'+(edit?'/'+edit:''),{name:$('cn').value,phone:$('cp').value,vehicle:+$('cv').value,plate:$('cl').value,insured_until:$('ci').value,password:$('cw').value,active:$('ca').checked}))){editar(null);aviso('Chofer guardado.')}};
  $('ft').onsubmit=async e=>{e.preventDefault();if(await c.hacer(e.submitter,()=>c.call('tarifas',Object.fromEntries(TAR.map(([k])=>[k,+$('r-'+k).value])))))aviso('Tarifas guardadas.')};
  $('fk').onsubmit=async e=>{e.preventDefault();if(await c.hacer(e.submitter,()=>c.call('clave',{current:$('k1').value,password:$('k2').value}))){e.target.reset();aviso('Clave cambiada.')}};
  editar(null)}
function editar(d){edit=d?.id??null;$('cht').textContent=d?'Editar a '+d.name:'Sumar un chofer';$('cn').value=d?.name??'';ponerCel(d?.phone??'');$('cv').value=d?.vehicle??0;$('cl').value=d?.plate??'';$('ci').value=d?.insured_until??'';$('cw').value='';$('cw').required=!d;$('lcw').firstChild.data=d?'Clave nueva (vacía para no cambiarla)':'Clave inicial';$('ca').checked=d?.active??true;$('lca').hidden=$('cno').hidden=!d}
function pintar(c,antes){const{trips:T,drivers:D,totals,rates,suggestions:G}=c.S;
  if(antes&&antes!==c.S&&T.some(x=>{const y=antes.trips.find(y=>y.id===x.id);return!y||x.messages.filter(m=>m.role!=='admin').length>y.messages.filter(m=>m.role!=='admin').length})||antes&&antes!==c.S&&G.some(g=>g.messages.at(-1).role!=='admin'&&g.messages.at(-1).id>Math.max(0,...antes.suggestions.map(x=>x.messages.at(-1).id))))sonar();
  document.querySelectorAll('#tabs button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===tab));for(const x of['pedidos','choferes','tarifas','sugerencias','cuenta'])$('t-'+x).hidden=x!==tab;
  const falta=G.filter(g=>g.messages.at(-1).role!=='admin').length,s=G.find(g=>g.id===conv)??G[0];conv=s?.id??null;
  document.querySelector('[data-tab=sugerencias]').textContent=falta?`Sugerencias (${falta} sin responder)`:'Sugerencias';
  put($('lsu'),html`<h2>Sugerencias</h2>${G.length?G.map(g=>{const m=g.messages.at(-1),p=m.role!=='admin';return html`<button class="trip" data-act="conv" data-id="${g.id}" aria-pressed="${g===s}"><b>${g.role==='chofer'?'Chofer':'Cliente'}</b><span>${g.name}<br><span class="mut">${m.body.slice(0,60)}</span></span><span class="tag ${p?'bad':''}">${p?'Sin responder':'Respondida'}</span></button>`}):html`<p>Todavía no hay sugerencias.</p>`}`);
  $('csu').hidden=!s;put($('csu'),s?html`${contacto(s.name,s.phone,celular(s.phone))}${mensajes(s.messages,'admin','')}${escribir('sug'+s.id,'sugerencias',1000,s.id)}`:'');
  if(!antes)for(const[k]of TAR)$('r-'+k).value=rates[k];
  const L=T.filter(x=>filtro==='todos'||vivo(x)),t=T.find(x=>x.id===sel)??L[0],ocupado=d=>T.some(x=>x.driver_id===d.id&&vivo(x)&&x.status>1),pend=T.filter(espera).length;
  const cand=t?D.filter(d=>d.active&&d.vehicle>=t.vehicle&&d.id!==t.driver_id):[];
  put($('t-pedidos'),html`<div class="nums"><div><p class="big">${T.filter(vivo).length}</p>En curso</div><div><p class="big ${pend?'bad':''}">${pend}</p>Más de 5 min sin chofer</div><div><p class="big">${D.filter(d=>d.available).length}</p>Choferes disponibles</div><div><p class="big">${totals.n}</p>Entregados</div><div><p class="big">${money(totals.billed)}</p>Total de fletes</div></div>
  <div class="cols"><div class="pila"><div class="tabs">${[['curso','En curso'],['todos','Todos']].map(([k,l])=>html`<button data-act="filtro" data-k="${k}" aria-pressed="${filtro===k}">${l}</button>`)}</div>
  ${L.length?L.map(x=>html`<button class="trip" data-act="ver" data-id="${x.id}" aria-pressed="${x===t}"><b>${x.id}</b><span>${x.from_zone} a ${x.to_zone}<br><span class="mut">${x.client_name}. ${x.driver_name??'Sin chofer'}. ${cuando(x)}</span></span><span class="tag ${x.cancelled_by||espera(x)?'bad':''}">${estado(x)}</span></button>`):html`<p>No hay pedidos en curso.</p>`}</div>
  ${t&&html`<div class="card det"><div class="pila"><h2>Pedido ${t.id}</h2><p class="mut">${estado(t)}. ${cuando(t)}. Creado el ${hora(t.created_at)}.${t.cancel_reason?' Motivo: '+t.cancel_reason:''}</p>${ruta(t)}<p>${t.items}</p><p class="mut">${extras(t)}</p><div class="box">${detalle(t.lines)}<div class="row"><b>Total, ${t.pay.toLowerCase()}</b><b>${money(t.total)}</b></div></div>
  <div class="box">${contacto(t.client_name,t.client_phone,'Cliente')}</div>${t.driver_name&&html`<div class="box">${contacto(t.driver_name,t.driver_phone,'Chofer')}</div>`}${t.stars&&html`<p>Calificación: <b>${t.stars} de 5</b></p>`}</div>
  <div class="pila">${pasos(t)}${vivo(t)&&t.status<3&&html`<h3>${t.driver_id?'Cambiar chofer':'Asignar chofer'}</h3><div class="wrap">${cand.length?cand.map(d=>html`<button data-act="asignar" data-id="${d.id}">${d.name}${ocupado(d)?' (en viaje)':d.available?'':' (en pausa)'}</button>`):html`<p class="mut">No hay otro chofer para este vehículo.</p>`}</div>`}
  ${vivo(t)&&html`<button class="no" data-act="cancelar" data-id="${t.id}">Cancelar pedido</button>`}${chat(t,'admin',true)}</div></div>`}</div>`);
  sel=t?.id??null;
  put($('lch'),html`<h2>Choferes</h2>${D.length?D.map(d=>{const v=d.insured_until&&d.insured_until<hoy();return html`<button class="trip" data-act="chofer" data-id="${d.id}"><b>${d.plate}</b><span>${d.name}<br><span class="mut ${v||!d.insured_until?'bad':''}">${VEHICULOS[d.vehicle]}. ${!d.insured_until?'Falta la fecha del seguro':(v?'Seguro vencido el ':'Seguro hasta el ')+d.insured_until.split('-').reverse().join('/')}</span></span><span class="tag ${d.active?'':'bad'}">${!d.active?'Inactivo':d.available?'Disponible':'En pausa'}</span></button>`}):html`<p>Todavía no hay choferes.</p>`}`)}
app({rol:'admin',titulo:'Fletes, backoffice',ancho:true,alEntrar:entrar,pintar,acciones:{
  tab:(c,b)=>{tab=b.dataset.tab;c.pintar()},filtro:(c,b)=>{filtro=b.dataset.k;c.pintar()},ver:(c,b)=>{sel=+b.dataset.id;c.pintar()},
  conv:(c,b)=>{conv=+b.dataset.id;c.pintar()},
  chofer:(c,b)=>editar(c.S.drivers.find(d=>d.id===+b.dataset.id)),
  asignar:(c,b)=>c.hacer(b,()=>c.call(`pedidos/${sel}/asignar`,{driver_id:+b.dataset.id})),
  cancelar:(c,b)=>{if(b.dataset.si)c.hacer(b,()=>c.call(`pedidos/${b.dataset.id}/cancelar`,{reason:''}));else{b.dataset.si=1;b.textContent='Tocá otra vez para cancelar'}}}});
