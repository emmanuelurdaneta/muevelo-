import {useState} from 'react';
import {Formulario, Numero} from '../comun/Formulario';
import {useEstado, useSesion} from '../nucleo/sesion';
import type {Tarifas as Valores} from '../nucleo/tipos';

const CAMPOS: [keyof Valores, string][] = [
  ['base0', 'Base utilitario ($)'], ['base1', 'Base camión chico ($)'], ['km', 'Km extra ($)'], ['incluidos', 'Km incluidos'],
  ['ayudante', 'Ayudante ($)'], ['piso', 'Piso por escalera ($)'], ['parada', 'Cada parada ($)'], ['comision', 'Comisión (%)']];

export function Tarifas() {
  const {rates} = useEstado(), {llamar} = useSesion();
  const [v, setV] = useState(() => Object.fromEntries(CAMPOS.map(([k]) => [k, String(rates[k])])));
  return <Formulario boton="Guardar tarifas" hecho="Tarifas guardadas." alEnviar={() => llamar('tarifas', Object.fromEntries(CAMPOS.map(([k]) => [k, +v[k]])))}>
    <h2>Tarifas y comisión</h2>
    <div className="grid">
      {CAMPOS.map(([k, rotulo]) => <Numero key={k} rotulo={rotulo} valor={v[k]} cambiar={x => setV({...v, [k]: x})} max={k === 'comision' ? 100 : undefined} />)}
    </div>
    <p className="mut">Los cambios valen para los pedidos nuevos.</p>
  </Formulario>;
}
