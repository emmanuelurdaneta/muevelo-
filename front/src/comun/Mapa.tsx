import L from 'leaflet';
import {useEffect, useRef} from 'react';
import type {Flete, Punto} from '../nucleo/tipos';

const TESELAS = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const AUTO = '<svg viewBox="22 34 64 46" aria-hidden="true"><path fill="#fff" d="M25 38h34v30H25z"/><path fill="#ffd9d2" d="M62 46h12l9 11v11H62z"/><g fill="#fff"><circle cx="38" cy="71" r="7"/><circle cx="71" cy="71" r="7"/></g></svg>';
const icono = (html: string | number, clase: string) => L.divIcon({className: 'pin ' + clase, html: `<span>${html}</span>`, iconSize: [34, 34], iconAnchor: [17, 17]});
const punto = (lat: number | null | undefined, lon: number | null | undefined): Punto | null => lat && lon ? [lat, lon] : null;

/** Mapa de Leaflet con el recorrido de un flete. El auto se desliza hasta cada posición nueva. */
class MapaDeFlete {
  private m: L.Map;
  private capas: L.LayerGroup;
  private auto: L.Marker | null = null;
  private meta: L.LatLng | null = null;
  private limites: L.LatLngBounds | null = null;
  private vista = '';
  private paso = 0;
  /** Si la persona movió el mapa, no se vuelve a encuadrar solo. */
  private tocado = false;
  private talla: ResizeObserver;

  constructor(private nodo: HTMLElement) {
    this.m = L.map(nodo, {zoomSnap: 0.5}).setView([-34.61, -58.43], 12);
    L.tileLayer(TESELAS, {
      maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'}).addTo(this.m);
    this.capas = L.layerGroup().addTo(this.m);
    this.m.on('dragstart', () => { this.tocado = true; });
    nodo.addEventListener('wheel', () => { this.tocado = true; }, {passive: true});
    this.talla = new ResizeObserver(() => {
      if (!nodo.clientWidth) return;
      this.m.invalidateSize();
      if (!this.tocado) this.encuadrar();
    });
    this.talla.observe(nodo);
  }

  cerrar() {
    this.paso++;
    this.talla.disconnect();
    this.m.remove();
  }

  private encuadrar() {
    if (this.nodo.clientWidth && this.limites) this.m.fitBounds(this.limites, {padding: [52, 40], maxZoom: 16, animate: false});
  }

  private mover(donde: Punto | null, saltar: boolean) {
    const n = ++this.paso;
    if (!donde) {
      this.auto?.remove();
      this.auto = this.meta = null;
      return;
    }
    const b = L.latLng(donde);
    this.auto ??= L.marker(b, {icon: icono(AUTO, 'pc'), title: 'Chofer', alt: 'Chofer', zIndexOffset: 500}).addTo(this.m);
    const auto = this.auto, a = auto.getLatLng(), t0 = performance.now();
    this.meta = b;
    if (saltar || matchMedia('(prefers-reduced-motion:reduce)').matches) return void auto.setLatLng(b);
    const ir = (t: number) => {
      if (n !== this.paso) return;
      const k = Math.min(1, Math.max(0, (t - t0) / 4000));
      auto.setLatLng([a.lat + (b.lat - a.lat) * k, a.lng + (b.lng - a.lng) * k]);
      if (k < 1) requestAnimationFrame(ir);
    };
    requestAnimationFrame(ir);
  }

  mostrar(t: Flete) {
    const vista = `${t.id}-${t.status}-${!!t.approach}-${!!t.driver_loc}`, cambio = vista !== this.vista;
    const chofer = punto(t.driver_loc?.lat, t.driver_loc?.lon), camino = t.approach?.linea ?? [];
    if (cambio || !chofer || !this.meta?.equals(L.latLng(chofer))) this.mover(chofer, cambio);
    this.capas.clearLayers();
    if (t.route) L.polyline(t.route, {color: '#0b3b8c', weight: 5, opacity: 0.85}).addTo(this.capas);
    if (camino.length) L.polyline(camino, {color: '#c9341c', weight: 4, dashArray: '8 8'}).addTo(this.capas);
    for (const [p, letra, clase, nombre] of marcas(t)) L.marker(p, {icon: icono(letra, clase), title: nombre, alt: nombre}).addTo(this.capas);
    this.limites = L.latLngBounds([...marcas(t).map(x => x[0]), ...(chofer ? [chofer] : []), ...(t.route ?? []), ...camino]);
    if (!cambio) return;
    this.vista = vista;
    this.tocado = false;
    this.encuadrar();
  }
}

type Marca = [Punto, string | number, string, string];
const marcas = (t: Flete) => ([
  [punto(t.from_lat, t.from_lon), 'R', 'pr', 'Retiro'],
  ...t.stops.map((s, i) => [punto(s.lat, s.lon), i + 1, 'pp', `Parada ${i + 1}`]),
  [punto(t.to_lat, t.to_lon), 'E', 'pe', 'Entrega']] as [Punto | null, string | number, string, string][]).filter((x): x is Marca => !!x[0]);

/** Qué está haciendo el auto, para mostrar debajo del mapa. */
function queHace(t: Flete) {
  const l = t.driver_loc;
  if (l?.moving == null) return '';
  const moviendo = ['', '', 'el auto va hacia el retiro', '', 'el auto va hacia la entrega'][t.status] || 'en movimiento';
  const quieto = l.sim ? ['', '', 'el auto llegó al retiro', 'el auto espera la carga', 'el auto llegó a la entrega'][t.status] : 'el auto está detenido';
  return `${l.sim ? 'Simulación: ' : ''}${l.moving ? moviendo : quieto}.`;
}

export function Mapa({flete}: {flete: Flete}) {
  const nodo = useRef<HTMLDivElement>(null), mapa = useRef<MapaDeFlete | null>(null);
  const hay = marcas(flete).length > 0 || !!flete.driver_loc;
  useEffect(() => {
    if (!hay) return;
    const m = mapa.current = new MapaDeFlete(nodo.current!);
    return () => {
      m.cerrar();
      mapa.current = null;
    };
  }, [hay]);
  useEffect(() => mapa.current?.mostrar(flete), [flete, hay]);
  const auto = queHace(flete);
  return <>
    {hay && <div className="mapa" ref={nodo} role="region" aria-label="Mapa del recorrido" />}
    {auto && <p className="mut">{auto}</p>}
  </>;
}
