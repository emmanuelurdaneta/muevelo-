import {Cifra} from '../comun/Pestanas';
import {useEstado} from '../nucleo/sesion';
import type {Totales} from '../nucleo/tipos';

const CIFRAS: [keyof Totales, string][] = [
  ['inicio', 'Visitas al inicio'], ['app', 'Abrieron la app'], ['cuentas', 'Cuentas nuevas'], ['pedidos', 'Pedidos'],
  ['entregados', 'Entregados'], ['compartidos', 'Vistas de viajes compartidos']];

export function Visitas() {
  const {analitica: a} = useEstado();
  return <div className="pila">
    <h2>Visitas</h2>
    {([['Últimos 7 días', a.d7], ['Últimos 30 días', a.d30]] as const).map(([titulo, t]) => <div key={titulo} className="pila">
      <h3>{titulo}</h3>
      <div className="nums">{CIFRAS.map(([k, nombre]) => <Cifra key={k} valor={t[k].toLocaleString('es-AR')}>{nombre}</Cifra>)}</div>
    </div>)}
    <h3>Desde dónde llegan, últimos 30 días</h3>
    <div className="card">
      {a.origenes.map(o => <div key={o.source} className="row"><span>{o.source}</span><b>{o.n.toLocaleString('es-AR')}</b></div>)}
      {!a.origenes.length && <p>Todavía no hay visitas.</p>}
    </div>
    <p className="mut">Cuenta páginas vistas en la web, no personas. No usa cookies ni guarda datos de quien visita. Lo que se hace desde las apps instaladas figura solo en cuentas, pedidos y entregados.</p>
  </div>;
}
