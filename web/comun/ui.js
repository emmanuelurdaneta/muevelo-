import {API,EDITABLE} from './config.js';
let base=EDITABLE&&localStorage.getItem('servidor')||API;
/** Acepta "192.168.0.15" o una dirección completa. */
function servidor(v){v=v.trim();let u;try{u=new URL(/^https?:\/\//i.test(v)?v:'http://'+v)}catch{throw Error('La dirección del servidor no es válida.')}
  if(!/:\d+$/.test(v.replace(/\/+$/,''))&&u.protocol==='http:')u.port='3000';base=u.origin;localStorage.setItem('servidor',base);return base}
export const $=i=>document.getElementById(i);
class Html{constructor(s){this.s=s}toString(){return this.s}}
const esc=v=>v instanceof Html?v.s:Array.isArray(v)?v.map(esc).join(''):v==null||v===false?'':String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
/** Plantilla que escapa todo lo que se le inserta, salvo otro resultado de html``. */
export const html=(p,...v)=>new Html(p.reduce((a,s,i)=>a+esc(v[i-1])+s));
/** Enlace a una página legal del servidor. */
const legal=(p,t)=>html`<a href="${base}/${p}" target="_blank" rel="noopener">${t}</a>`;
export const money=n=>(n<0?'-$':'$')+Math.abs(Math.round(n)).toLocaleString('es-AR');
const TZ={timeZone:'America/Argentina/Buenos_Aires'};
export const hora=d=>new Date(d).toLocaleString('es-AR',{...TZ,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
export const ESTADOS=['Pedido','Aceptado','En camino al retiro','Cargando','En viaje','Entregado'],VEHICULOS=['Utilitario','Camión chico'];
export const vivo=t=>t.status<5&&!t.cancelled_by;
export const estado=t=>t.cancelled_by?'Cancelado':ESTADOS[t.status];
export const cuando=t=>t.day?`${t.day.split('-').reverse().join('/')} a la ${t.slot}`:'Lo antes posible';
export const extras=t=>[VEHICULOS[t.vehicle],`unos ${t.km} km`,t.stops?.length&&`${t.stops.length} ${t.stops.length>1?'paradas':'parada'}`,t.helper&&'con ayudante',t.floors&&`${t.floors} ${t.floors>1?'pisos':'piso'} por escalera`].filter(Boolean).join(', ');
export const ruta=t=>html`<div class="route"><b>Retiro</b><span>${t.from_addr}, ${t.from_zone}</span>${(t.stops??[]).map((s,i)=>html`<b>Parada ${i+1}</b><span>${s.kind} en ${s.addr&&s.addr+', '}${s.zone}${s.done_at&&html` <span class="mut">(lista, ${hora(s.done_at).slice(-5)})</span>`}</span>`)}<b>Entrega</b><span>${t.to_addr}, ${t.to_zone}</span></div>`;
export const detalle=l=>l.map(x=>html`<div class="row mut"><span>${x[0]}</span><span>${money(x[1])}</span></div>`);
export const pasos=t=>html`<ol>${ESTADOS.map((s,i)=>{const e=t.events.findLast(e=>e.status===i);return html`<li class="${i<=t.status?'ok':''}"><span>${s}${i<=t.status&&e?.note==='Sin foto'&&html` <span class="mut">(sin foto)</span>`}</span><span>${i<=t.status&&e?hora(e.at):''}</span></li>`})}</ol>`;
const num=n=>n.toLocaleString('es-AR',{maximumFractionDigits:1});
/** Estrellas y viajes de una persona. */
export const fama=r=>html`<span class="est">${r?.votes?html`<b aria-hidden="true">★</b> ${num(r.stars)} de 5`:'Sin calificaciones'}, ${r?.trips??0} ${r?.trips===1?'viaje':'viajes'}</span>`;
export const foto=(key,nombre,cl='')=>key?html`<img class="foto ${cl}" src="${base}/foto/${key}.jpg" alt="Foto de ${nombre}">`:html`<span class="foto ${cl}" aria-hidden="true">${nombre.trim()[0].toUpperCase()}</span>`;
const ETAPA={carga:'Fotos de la carga',retiro:'Foto al retirar',entrega:'Foto al entregar'};
/** Fotos de un flete, por etapa. Al tocarlas se abren grandes. */
export const fotos=L=>Object.keys(ETAPA).map(e=>{const X=(L??[]).filter(p=>p.stage===e);return X.length>0&&html`<div><b>${ETAPA[e]}</b><div class="tira">${X.map(p=>html`<a href="${base}/foto/${p.key}.jpg" target="_blank" rel="noopener"><img src="${base}/foto/${p.key}.jpg" alt="${ETAPA[e]}" loading="lazy"></a>`)}</div></div>`});
export const calificar=()=>html`<div class="stars">${[1,2,3,4,5].map(k=>html`<button data-act="estrella" data-n="${k}" aria-label="${k} de 5">${k} <span aria-hidden="true">★</span></button>`)}</div>`;
export const contacto=(n,tel,que)=>html`<div class="row"><b>${n}</b><span class="mut">${que}</span></div><div class="wrap"><a class="boton" href="tel:+549${tel}">Llamar</a><a class="boton" href="https://wa.me/549${tel}" target="_blank" rel="noopener">WhatsApp</a></div>`;
/** Lo que paga el cliente al chofer. El descuento lo reintegra la empresa. */
export const pagar=t=>t.total-(t.discount??0);
export const dia=d=>d.split('-').reverse().join('/');
export const chapas=L=>L?.length>0&&html`<div class="chapas insignias">${L.map(x=>html`<span>★ ${x}</span>`)}</div>`;
export const progreso=u=>html`${chapas(u.insignias)}${u.falta&&html`<p class="mut">${u.falta}</p>`}`;
let emer=null;
/** Botón de emergencia de un flete en curso. Se abre en dos toques para evitar avisos sin querer. */
export const emergencia=t=>vivo(t)&&t.driver_id&&(emer===t.id?html`<div class="box emer"><b>¿Hay alguien en peligro?</b><a class="boton" href="tel:911">Llamar al 911</a><button class="no" data-act="emergencia" data-id="${t.id}">Avisar a soporte ahora</button><button class="link" data-act="emer" data-id="${t.id}">Cerrar</button></div>`:html`<button class="no" data-act="emer" data-id="${t.id}">Emergencia</button>`);
export const bloquear=(t,n)=>!vivo(t)&&n&&html`<button class="link" data-act="bloquear" data-id="${t.id}">No volver a trabajar con ${n}</button>`;
/** Abre la cámara o la galería y devuelve la foto achicada, en base64. "cuadro" la recorta cuadrada. */
export function sacarFoto({lado=1500,cuadro=false,frente=false,camara=false,max=1.05e6}={}){return new Promise((bien,mal)=>{const i=Object.assign(document.createElement('input'),{type:'file',accept:'image/*'});if(frente||camara)i.setAttribute('capture',frente?'user':'environment');
  i.oncancel=()=>bien(null);i.onchange=async()=>{if(!i.files[0])return bien(null);try{const f=await createImageBitmap(i.files[0]),l=Math.min(f.width,f.height),k=cuadro?lado/l:Math.min(1,lado/Math.max(f.width,f.height)),w=cuadro?lado:Math.round(f.width*k),h=cuadro?lado:Math.round(f.height*k),c=Object.assign(document.createElement('canvas'),{width:w,height:h}),x=c.getContext('2d');
    x.fillStyle='#fff';x.fillRect(0,0,w,h);cuadro?x.drawImage(f,(f.width-l)/2,(f.height-l)/2,l,l,0,0,w,h):x.drawImage(f,0,0,w,h);
    let q=.82,d;do{d=c.toDataURL('image/jpeg',q).split(',')[1];q-=.15}while(d.length>max&&q>.2);bien(d)}catch{mal(Error('No pudimos leer esa foto. Probá con otra.'))}};i.click()})}
/** "extra" agrega algo debajo de cada mensaje. */
export const mensajes=(L,rol,vacio,extra=()=>'')=>html`<div class="chat">${L.length?L.map(m=>html`<div class="msg ${m.role===rol?'me':''}"><small>${m.role==='admin'?'Soporte':m.name}, ${hora(m.at)}</small>${m.body}</div>${extra(m)}`):html`<p class="mut">${vacio}</p>`}</div>`;
/** Formulario de mensaje. "url" es a dónde se envía; "caso" lo usa soporte para resolver un caso con ese mensaje. */
export const escribir=(id,url,max,caso='')=>html`<form class="say" data-url="${url}" data-caso="${caso}"><input id="say${id}" aria-label="Mensaje" placeholder="${caso?'Respuesta para la persona':'Escribí un mensaje'}" maxlength="${max}" autocomplete="off" required><button>${caso?'Resolver':'Enviar'}</button></form>`;
export const chat=(t,rol,abierto=vivo(t))=>html`<h3>Chat del pedido</h3>${mensajes(t.messages,rol,'Sin mensajes. Lo leen el cliente, el chofer y soporte.')}${abierto&&escribir(t.id,`pedidos/${t.id}/mensajes`,500)}`;

/** Deja los 10 dígitos de un celular argentino, aunque lo peguen con +54 9, 0 o 15. */
export function digitos(v){let d=String(v).replace(/\D/g,'');
  // Ningún código de área empieza con 54, 0 ni 9.
  while(/^(54|0|9)/.test(d))d=d.replace(/^(54|0|9)/,'');
  if(d.length===12&&d.startsWith('1115'))d='11'+d.slice(4);return d.slice(0,10)}
export const celular=v=>{const d=digitos(v),c=d.startsWith('11')?[2,6]:[3,6];return[d.slice(0,c[0]),d.slice(c[0],c[1]),d.slice(c[1])].filter(Boolean).join(' ')};
/** Separa el número mientras se escribe y dice cuántos dígitos faltan. */
export function mascara(i){const n=document.createElement('span');n.className='mut';n.id=i.id+'-ayuda';i.after(n);i.setAttribute('aria-describedby',n.id);i.inputMode='numeric';
  const ver=()=>{const f=10-digitos(i.value).length;n.textContent=f===10?'Código de área y número, sin 0 ni 15.':f?`${f>1?'Faltan':'Falta'} ${f} ${f>1?'números':'número'}.`:'Número completo.';i.setCustomValidity(f&&f<10?'El celular tiene que tener 10 números.':'')};
  i.addEventListener('input',()=>{const fin=i.selectionStart===i.value.length,antes=digitos(i.value.slice(0,i.selectionStart)).length;i.value=celular(i.value);
    if(!fin){let p=0,k=0;while(k<antes&&p<i.value.length)if(/\d/.test(i.value[p++]))k++;i.setSelectionRange(p,p)}ver()});
  ver();return v=>{i.value=celular(v);ver()}}
/** Agrega "Ver" a un campo de clave. Devuelve una función que la vuelve a ocultar. */
export function verClave(i){const c=document.createElement('span'),b=document.createElement('button');c.className='clave';b.type='button';i.replaceWith(c);c.append(i,b);
  const poner=v=>{i.type=v?'text':'password';b.textContent=v?'Ocultar':'Ver';b.setAttribute('aria-label',v?'Ocultar la clave':'Ver la clave');b.setAttribute('aria-pressed',v)};
  i.autocapitalize='off';i.spellcheck=false;b.onclick=()=>{poner(i.type==='password');i.focus()};poner(false);return()=>poner(false)}

/** Pinta solo si cambió, y conserva lo que la persona está escribiendo. */
const last=new WeakMap();
export function put(el,h){h=String(h);if(last.get(el)===h)return;last.set(el,h);
  const a=document.activeElement,id=el.contains(a)&&a.id,sel=id&&[a.selectionStart,a.selectionEnd];
  const keep=[...el.querySelectorAll('.say input,[data-borrador]')].map(e=>[e.id,e.value]);el.innerHTML=h;
  for(const[i,v]of keep)if($(i))$(i).value=v;
  if(id&&$(id)){$(id).focus();try{$(id).setSelectionRange(...sel)}catch{}}
  el.querySelectorAll('.chat').forEach(c=>c.scrollTop=c.scrollHeight)}

let timer;export function aviso(m){let a=$('aviso');if(!a){a=document.createElement('div');a.id='aviso';a.setAttribute('role','status');document.body.append(a)}a.hidden=false;a.textContent=m;clearTimeout(timer);timer=setTimeout(()=>a.hidden=true,5000)}
let audio;addEventListener('pointerdown',()=>{try{audio??=new AudioContext();audio.resume()}catch{}});
export function sonar(){navigator.vibrate?.([200,100,200]);if(!audio)return;for(const k of[0,.3]){const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=880;g.gain.value=.2;o.connect(g).connect(audio.destination);o.start(audio.currentTime+k);o.stop(audio.currentTime+k+.18)}}

/** Arma ingreso, sesión y actualización periódica; cada app aporta su pantalla. */
export function app({rol,titulo,chapa,registro=false,ancho=false,pintar,acciones={},alEntrar}){
  const KEY='fletes-'+rol;let token=localStorage.getItem(KEY),S=null,seq=0,nuevo=false,t=0,verSug=false,pest='soporte';
  document.body.className='r-'+rol;
  document.body.innerHTML=html`<div id="red" hidden role="alert">Sin conexión. Reintentando…</div><header class="top"><h1>${titulo}${chapa&&html` <span class="rol">${chapa}</span>`}</h1><div class="wrap" id="menu" hidden>${rol!=='admin'&&html`<button id="bsug" aria-pressed="false">Ayuda</button>`}<button id="salir">Salir</button></div></header>
  <main id="login"><form id="fin"><h2 id="ftit"></h2><label id="lname">Nombre<input id="fname" autocomplete="name" maxlength="80"></label>
  <label>Celular<input id="fphone" type="tel" autocomplete="tel" required placeholder="11 1234 5678"></label><label>Clave<input id="fpass" type="password" minlength="8" required></label>
  ${EDITABLE&&html`<label>Servidor de prueba<input id="fsrv" required autocapitalize="off" autocomplete="off" value="${base}"></label>`}${!registro&&html`<button class="go" id="fgo"></button>`}${registro&&html`<label class="check" id="lterm"><input type="checkbox" id="fterm"><span>Leí y acepto los ${legal('terminos','términos')} y la ${legal('privacidad','política de privacidad')}</span></label><label class="trampa" aria-hidden="true">No completar<input id="fweb" tabindex="-1" autocomplete="off"></label><button class="go" id="fgo"></button><button type="button" class="link" id="fswap"></button>`}</form>${rol!=='admin'&&html`<p class="legales">${legal('privacidad','Privacidad')}${legal('terminos','Términos')}${legal('arrepentimiento','Arrepentimiento y baja')}</p>`}</main><main id="carga" hidden role="status"><p class="girando">Cargando tus datos…</p></main><main id="legal" hidden><div class="card"><h2>Antes de seguir</h2><p>Leé cómo funciona el servicio y qué hacemos con tus datos.</p><p>${legal('terminos','Términos y condiciones')}<br>${legal('privacidad','Política de privacidad')}</p><button class="go" id="acepto">Leí y acepto</button></div></main><main id="app" hidden class="${ancho?'ancho':''}"></main><main id="sug" hidden></main><nav class="abajo" id="abajo" hidden></nav>`;
  $('acepto').onclick=()=>hacer($('acepto'),()=>call('aceptar',{}));
  const ocultar=verClave($('fpass'));mascara($('fphone'));
  async function call(path,body){let r;
    try{r=await fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token&&{authorization:'Bearer '+token})},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(body?.foto||body?.fotos||body?.data||body?.selfie?60000:15000)})}
    catch{$('red').hidden=false;throw Error('No pudimos conectarnos. Revisá internet.')}
    $('red').hidden=true;const d=await r.json().catch(()=>({error:'El servidor no respondió bien.'}));
    if(r.status===401&&token){cerrar();throw Error(d.error)}if(!r.ok)throw Error(d.error);return d}
  function modo(){$('lname').hidden=!nuevo;$('fname').required=nuevo;if(registro){$('lterm').hidden=!nuevo;$('fterm').required=nuevo}$('ftit').textContent=nuevo?'Creá tu cuenta':'Ingresá';$('fgo').textContent=nuevo?'Crear cuenta':'Ingresar';$('fpass').autocomplete=nuevo?'new-password':'current-password';if(registro)$('fswap').textContent=nuevo?'Ya tengo cuenta':'Crear una cuenta nueva'}
  function cerrar(){token=null;S=null;seq++;localStorage.removeItem(KEY);clearTimeout(t);verSug=false;vista()}
  function abrir(){vista();alEntrar?.(ctx)}
  /** Decide qué pantalla se ve: ingreso, carga, ayuda o la app. */
  function vista(){$('login').hidden=!!token;$('menu').hidden=!token;$('carga').hidden=!token||!!S;const falta=S?.user.terms===false&&rol!=='admin'&&!verSug;$('legal').hidden=!falta;$('app').hidden=!S||verSug||falta;$('sug').hidden=!S||!verSug;$('abajo').hidden=rol!=='chofer'||!S||verSug||falta;
    if(!S||rol==='admin')return;const L=S.support?.messages??[],ult=L.findLast(m=>m.role==='admin')?.id??0,VK=KEY+'-visto-'+S.user.id;
    if(verSug)localStorage.setItem(VK,ult);const nueva=ult>+(localStorage.getItem(VK)??0);
    $('bsug').textContent=verSug?'Volver':nueva?'Ayuda (1 nueva)':'Ayuda';$('bsug').setAttribute('aria-pressed',verSug);
    if(verSug)put($('sug'),html`<div class="tabs">${[['soporte','Hablar con soporte'],['ideas','Sugerir una mejora']].map(([k,l])=>html`<button data-act="pest" data-k="${k}" aria-pressed="${pest===k}">${l}</button>`)}</div>
      ${pest==='soporte'?soporte(L):ideas(S.ideas??[])}`)}
  const opciones=L=>L.at(-1)?.role==='bot'?L.at(-1).options??[]:L.findLast(m=>m.role==='bot')?[{t:'Ver opciones',a:null}]:[];
  const soporte=L=>html`<p class="mut">El asistente te responde al momento.</p>${mensajes(L,rol,'Un segundo…')}<div class="wrap opciones">${opciones(L).map((o,i)=>html`<button data-act="opcion" data-i="${i}">${o.t}</button>`)}</div>${escribir('sop','soporte',1000)}`;
  const ideas=I=>html`<form class="card" data-url="sugerencias" data-ok="Gracias, ya la recibimos."><label>¿Qué mejorarías o qué te falta?<textarea id="ideatxt" data-borrador rows="4" maxlength="1000" required></textarea></label><button class="go">Enviar sugerencia</button></form>
    ${I.length>0&&html`<h3>Mis sugerencias</h3>${I.map(i=>html`<div class="card"><div class="row"><span class="mut">${hora(i.created_at)}</span><span class="tag">${i.state}</span></div><span class="texto">${i.body}</span></div>`)}`}`;
  const saludar=()=>pest==='soporte'&&!S.support?.messages.length&&hacer(null,()=>call('soporte',{menu:true}));
  const ayuda={emer:(c,b)=>{emer=emer===+b.dataset.id?null:+b.dataset.id;c.pintar()},emergencia:(c,b)=>hacer(b,async()=>{await call(`pedidos/${b.dataset.id}/emergencia`,{});emer=null;aviso('Soporte ya recibió tu aviso.')}),
    bloquear:(c,b)=>{if(b.dataset.si)hacer(b,async()=>{await call(`pedidos/${b.dataset.id}/bloquear`,{});aviso('Listo. No se van a volver a cruzar.')});else{b.dataset.si=1;b.textContent='Tocá otra vez para confirmar'}},
    pest:(c,b)=>{pest=b.dataset.k;vista();saludar()},
    opcion:(c,b)=>{const o=opciones(S.support.messages)[b.dataset.i];hacer(b,()=>call('soporte',o.a===null?{body:'Ver opciones'}:o.faq?{faq:o.faq}:{accion:o.a,trip:o.trip}))}};
  async function traer(){clearTimeout(t);if(!token)return;const n=++seq;
    try{const d=await call('estado');if(n===seq){const antes=S;S=d;vista();pintar(ctx,antes)}}catch(e){if(!S&&token)aviso(e.message)}
    if(n===seq&&token)t=setTimeout(traer,document.hidden?15000:4000)}
  /** Ejecuta una acción, muestra el error si falla y actualiza la pantalla. */
  async function hacer(boton,fn){if(boton?.disabled)return;if(boton){boton.disabled=true;boton.classList.add('girando');boton.setAttribute('aria-busy',true)}let ok=true;try{await fn()}catch(e){ok=false;aviso(e.message)}finally{if(boton){boton.disabled=false;boton.classList.remove('girando');boton.removeAttribute('aria-busy')}}await traer();return ok}
  const ctx={call,hacer,traer,get dentro(){return!!token},get acceso(){return{servidor:base,token}},get S(){return S},pintar:()=>S&&pintar(ctx,S)};
  if(registro)$('fswap').onclick=()=>{nuevo=!nuevo;modo()};
  $('salir').onclick=()=>{call('salir',{}).catch(()=>{});cerrar()};
  if($('bsug'))$('bsug').onclick=()=>{verSug=!verSug;vista();scrollTo(0,0);if(verSug)saludar()};
  // Mientras se conecta: botón girando, campos bloqueados y un aviso si demora.
  $('fin').onsubmit=async e=>{e.preventDefault();if($('fgo').disabled)return;ocultar();const campos=[...$('fin').querySelectorAll('input,button')].filter(x=>x!==$('fgo'));
    $('fgo').textContent='Conectando…';campos.forEach(x=>x.disabled=true);const lento=setTimeout(()=>$('fgo').textContent='Sigue conectando, esperá…',5000);
    await hacer($('fgo'),async()=>{try{if(EDITABLE)$('fsrv').value=servidor($('fsrv').value);const r=await call(nuevo?'registro':'ingreso',{role:rol,name:$('fname').value,phone:$('fphone').value,password:$('fpass').value,...(nuevo&&{acepta:$('fterm').checked,web:$('fweb').value})});token=r.token;localStorage.setItem(KEY,token);$('fpass').value='';abrir()}finally{clearTimeout(lento);campos.forEach(x=>x.disabled=false);modo()}})};
  document.addEventListener('submit',e=>{const f=e.target;if(!f.dataset.url)return;e.preventDefault();const i=f.querySelector('input,textarea'),v=i.value;hacer(f.querySelector('button'),async()=>{await call(f.dataset.url,{body:v,...(f.dataset.caso&&{caso:+f.dataset.caso})});const x=$(i.id);if(x)x.value='';if(f.dataset.ok)aviso(f.dataset.ok)})});
  document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)(acciones[b.dataset.act]??ayuda[b.dataset.act])(ctx,b)});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)traer()});
  modo();if(token){abrir();traer()}
}
