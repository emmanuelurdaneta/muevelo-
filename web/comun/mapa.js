/* global L */
const TESELAS='https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const punto=(t,c)=>L.divIcon({className:'pin '+c,html:`<span>${t}</span>`,iconSize:[34,34],iconAnchor:[17,17]});
/** Crea un mapa que se puede mover de un hueco a otro sin perder el zoom. Los huecos son elementos con data-mapa. */
export function crearMapa(){
  const nodo=document.createElement('div');nodo.className='mapa';nodo.setAttribute('role','region');nodo.setAttribute('aria-label','Mapa del recorrido');
  let m,capas,clave,limites,tocado=false;
  const encuadrar=()=>{if(nodo.clientWidth&&limites)m.fitBounds(limites,{padding:[52,40],maxZoom:16,animate:false})};
  const talla=new ResizeObserver(()=>{if(!m||!nodo.clientWidth)return;m.invalidateSize();if(!tocado)encuadrar()});talla.observe(nodo);
  /** d: {clave, retiro, entrega, chofer:{lat,lon}, linea, camino:[[lat,lon],…], aprox} */
  return(padre,d)=>{const hueco=padre?.querySelector('[data-mapa]'),P=[d?.retiro,d?.entrega,d?.chofer].filter(p=>p?.lat);
    if(!hueco||!P.length){nodo.remove();return}
    if(nodo.parentNode!==hueco)hueco.replaceChildren(nodo);
    if(!m){m=L.map(nodo,{zoomSnap:.5}).setView([-34.61,-58.43],12);
      // OpenStreetMap pide que la web informe su origen y que las apps no lo hagan.
      L.tileLayer(TESELAS,{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',referrerPolicy:window.Capacitor?'no-referrer':'strict-origin-when-cross-origin'}).addTo(m);
      capas=L.layerGroup().addTo(m);m.on('dragstart',()=>tocado=true);nodo.addEventListener('wheel',()=>tocado=true,{passive:true})}
    capas.clearLayers();
    if(d.linea)L.polyline(d.linea,{color:'#0b3b8c',weight:5,opacity:.85}).addTo(capas);
    if(d.camino)L.polyline(d.camino,{color:'#c9341c',weight:4,dashArray:'8 8'}).addTo(capas);
    for(const[p,t,c,n]of[[d.retiro,'R','pr','Retiro'],[d.entrega,'E','pe','Entrega'],[d.chofer,'<svg viewBox="22 34 64 46" aria-hidden="true"><path fill="#fff" d="M25 38h34v30H25z"/><path fill="#ffd9d2" d="M62 46h12l9 11v11H62z"/><g fill="#fff"><circle cx="38" cy="71" r="7"/><circle cx="71" cy="71" r="7"/></g></svg>','pc','Chofer']])
      if(p?.lat){if(d.aprox)L.circle([p.lat,p.lon],{radius:700,color:c==='pr'?'#0b3b8c':'#c9341c',weight:1}).addTo(capas);L.marker([p.lat,p.lon],{icon:punto(t,c),title:n,alt:n,zIndexOffset:c==='pc'?500:0}).addTo(capas)}
    limites=L.latLngBounds([...P.map(p=>[p.lat,p.lon]),...(d.linea??[]),...(d.camino??[])]);
    if(clave!==d.clave){clave=d.clave;tocado=false;encuadrar()}};
}
/** Datos del mapa de un flete ya creado. */
export const deFlete=(t,yo)=>({clave:`${t.id}-${t.status}-${!!t.approach}-${!!(yo??t.driver_loc)}`,retiro:{lat:t.from_lat,lon:t.from_lon},entrega:{lat:t.to_lat,lon:t.to_lon},chofer:yo??t.driver_loc,linea:t.route,camino:t.approach?.linea});
