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
export const money=n=>'$'+Math.round(n).toLocaleString('es-AR');
const TZ={timeZone:'America/Argentina/Buenos_Aires'};
export const hora=d=>new Date(d).toLocaleString('es-AR',{...TZ,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
export const ESTADOS=['Pedido','Aceptado','En camino al retiro','Cargando','En viaje','Entregado'],VEHICULOS=['Utilitario','Camión chico'];
export const vivo=t=>t.status<5&&!t.cancelled_by;
export const estado=t=>t.cancelled_by?'Cancelado':ESTADOS[t.status];
export const cuando=t=>t.day?`${t.day.split('-').reverse().join('/')} a la ${t.slot}`:'Lo antes posible';
export const extras=t=>[VEHICULOS[t.vehicle],`unos ${t.km} km`,t.helper&&'con ayudante',t.floors&&`${t.floors} ${t.floors>1?'pisos':'piso'} por escalera`].filter(Boolean).join(', ');
export const ruta=t=>html`<div class="route"><b>Retiro</b><span>${t.from_addr}, ${t.from_zone}</span><b>Entrega</b><span>${t.to_addr}, ${t.to_zone}</span></div>`;
export const detalle=l=>l.map(x=>html`<div class="row mut"><span>${x[0]}</span><span>${money(x[1])}</span></div>`);
export const pasos=t=>html`<ol>${ESTADOS.map((s,i)=>{const e=t.events.findLast(e=>e.status===i);return html`<li class="${i<=t.status?'ok':''}"><span>${s}</span><span>${i<=t.status&&e?hora(e.at):''}</span></li>`})}</ol>`;
export const contacto=(n,tel,que)=>html`<div class="row"><b>${n}</b><span class="mut">${que}</span></div><div class="wrap"><a class="boton" href="tel:+549${tel}">Llamar</a><a class="boton" href="https://wa.me/549${tel}" target="_blank" rel="noopener">WhatsApp</a></div>`;
export const chat=(t,rol,abierto=vivo(t))=>html`<h3>Chat del pedido</h3><div class="chat">${t.messages.length?t.messages.map(m=>html`<div class="msg ${m.role===rol?'me':''}"><small>${m.role==='admin'?'Soporte':m.name}, ${hora(m.at)}</small>${m.body}</div>`):html`<p class="mut">Sin mensajes. Lo leen el cliente, el chofer y soporte.</p>`}</div>
${abierto&&html`<form class="say" data-say="${t.id}"><input id="say${t.id}" aria-label="Mensaje" placeholder="Escribí un mensaje" maxlength="500" autocomplete="off" required><button>Enviar</button></form>`}`;

/** Pinta solo si cambió, y conserva lo que la persona está escribiendo. */
const last=new WeakMap();
export function put(el,h){h=String(h);if(last.get(el)===h)return;last.set(el,h);
  const a=document.activeElement,id=el.contains(a)&&a.id,sel=id&&[a.selectionStart,a.selectionEnd];
  const keep=[...el.querySelectorAll('.say input')].map(e=>[e.id,e.value]);el.innerHTML=h;
  for(const[i,v]of keep)if($(i))$(i).value=v;
  if(id&&$(id)){$(id).focus();try{$(id).setSelectionRange(...sel)}catch{}}
  el.querySelectorAll('.chat').forEach(c=>c.scrollTop=c.scrollHeight)}

let timer;export function aviso(m){let a=$('aviso');if(!a){a=document.createElement('div');a.id='aviso';a.setAttribute('role','status');document.body.append(a)}a.hidden=false;a.textContent=m;clearTimeout(timer);timer=setTimeout(()=>a.hidden=true,5000)}
let audio;addEventListener('pointerdown',()=>{try{audio??=new AudioContext();audio.resume()}catch{}});
export function sonar(){navigator.vibrate?.([200,100,200]);if(!audio)return;for(const k of[0,.3]){const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=880;g.gain.value=.2;o.connect(g).connect(audio.destination);o.start(audio.currentTime+k);o.stop(audio.currentTime+k+.18)}}

/** Arma ingreso, sesión y actualización periódica; cada app aporta su pantalla. */
export function app({rol,titulo,registro=false,ancho=false,pintar,acciones={},alEntrar}){
  const KEY='fletes-'+rol;let token=localStorage.getItem(KEY),S=null,seq=0,nuevo=false,t=0;
  document.body.innerHTML=html`<div id="red" hidden role="alert">Sin conexión. Reintentando…</div><header class="top"><h1>${titulo}</h1><button id="salir" hidden>Salir</button></header>
  <main id="login"><form id="fin"><h2 id="ftit"></h2><label id="lname">Nombre<input id="fname" autocomplete="name" maxlength="80"></label>
  <label>Celular<input id="fphone" type="tel" autocomplete="tel" required placeholder="11 1234 5678"></label><label>Clave<input id="fpass" type="password" minlength="8" required></label>
  ${EDITABLE&&html`<label>Servidor de prueba<input id="fsrv" required autocapitalize="off" autocomplete="off" value="${base}"></label>`}<button class="go" id="fgo"></button>${registro&&html`<button type="button" class="link" id="fswap"></button>`}</form></main><main id="app" hidden class="${ancho?'ancho':''}"></main>`;
  async function call(path,body){let r;
    try{r=await fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token&&{authorization:'Bearer '+token})},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)})}
    catch{$('red').hidden=false;throw Error('No pudimos conectarnos. Revisá internet.')}
    $('red').hidden=true;const d=await r.json().catch(()=>({error:'El servidor no respondió bien.'}));
    if(r.status===401&&token){cerrar();throw Error(d.error)}if(!r.ok)throw Error(d.error);return d}
  function modo(){$('lname').hidden=!nuevo;$('fname').required=nuevo;$('ftit').textContent=nuevo?'Creá tu cuenta':'Ingresá';$('fgo').textContent=nuevo?'Crear cuenta':'Ingresar';$('fpass').autocomplete=nuevo?'new-password':'current-password';if(registro)$('fswap').textContent=nuevo?'Ya tengo cuenta':'Crear una cuenta nueva'}
  function cerrar(){token=null;S=null;seq++;localStorage.removeItem(KEY);clearTimeout(t);$('app').hidden=$('salir').hidden=true;$('login').hidden=false}
  function abrir(){$('login').hidden=true;$('app').hidden=$('salir').hidden=false;alEntrar?.(ctx)}
  async function traer(){clearTimeout(t);if(!token)return;const n=++seq;
    try{const d=await call('estado');if(n===seq){const antes=S;S=d;pintar(ctx,antes)}}catch(e){if(!S&&token)aviso(e.message)}
    if(n===seq&&token)t=setTimeout(traer,document.hidden?15000:4000)}
  /** Ejecuta una acción, muestra el error si falla y actualiza la pantalla. */
  async function hacer(boton,fn){if(boton?.disabled)return;if(boton)boton.disabled=true;let ok=true;try{await fn()}catch(e){ok=false;aviso(e.message)}finally{if(boton)boton.disabled=false}await traer();return ok}
  const ctx={call,hacer,traer,get S(){return S},pintar:()=>S&&pintar(ctx,S)};
  if(registro)$('fswap').onclick=()=>{nuevo=!nuevo;modo()};
  $('salir').onclick=()=>{call('salir',{}).catch(()=>{});cerrar()};
  $('fin').onsubmit=e=>{e.preventDefault();hacer($('fgo'),async()=>{if(EDITABLE)$('fsrv').value=servidor($('fsrv').value);const r=await call(nuevo?'registro':'ingreso',{role:rol,name:$('fname').value,phone:$('fphone').value,password:$('fpass').value});token=r.token;localStorage.setItem(KEY,token);$('fpass').value='';abrir()})};
  document.addEventListener('submit',e=>{const f=e.target;if(!f.dataset.say)return;e.preventDefault();const i=f.querySelector('input'),v=i.value;hacer(f.querySelector('button'),async()=>{await call(`pedidos/${f.dataset.say}/mensajes`,{body:v});const x=$(i.id);if(x)x.value=''})});
  document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)acciones[b.dataset.act](ctx,b)});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)traer()});
  modo();if(token){abrir();traer()}
}
