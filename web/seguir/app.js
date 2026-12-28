// Página pública para seguir un flete con un enlace. La clave va después del # para que no quede en registros.
import {html,put,$,pasos,estado,foto,cuando,vivo,VEHICULOS} from '../comun/ui.js';
import {crearMapa,deFlete,auto} from '../comun/mapa.js';
const mapa=crearMapa();document.body.className='r-cliente';
document.body.innerHTML=html`<header class="top"><h1>Fletes</h1></header><main id="v"><p class="girando">Buscando el flete…</p></main>`;
async function traer(){let seguir=true;
  try{const r=await fetch('/api/seguir',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:location.hash.slice(1)}),signal:AbortSignal.timeout(15000)}),t=await r.json();
    if(!r.ok){seguir=r.status!==404;if(!seguir){put($('v'),html`<h2>Enlace no disponible</h2><p>${t.error} Pedile uno nuevo a quien te lo mandó.</p>`)}}
    else{seguir=vivo(t);put($('v'),html`<h2>${t.status===0&&vivo(t)?'Buscando chofer':estado(t)}</h2><p>De <b>${t.from_zone}</b> a <b>${t.to_zone}</b>. ${cuando(t)}.${t.stops.length>0&&` Con paradas en ${t.stops.map(s=>s.zone+(s.done_at?' (lista)':'')).join(', ')}.`}</p>${!t.cancelled_by&&html`<div data-mapa></div>`}${auto(t)&&html`<p class="mut">${auto(t)}</p>`}
      ${t.driver_name&&html`<div class="box"><div class="persona">${foto(t.driver_photo,t.driver_name)}<div><b>${t.driver_name}</b><br><span class="mut">${VEHICULOS[t.driver_vehicle]}, patente ${t.driver_plate}</span></div></div></div>`}${!t.cancelled_by&&pasos(t)}`);mapa($('v'),t.cancelled_by?null:deFlete(t))}
  }catch{/* sin conexión: reintenta */}
  if(seguir)setTimeout(traer,document.hidden?15000:5000)}
addEventListener('hashchange',()=>location.reload());traer();
