import {useState} from 'react';
import {Boton} from '../comun/Boton';
import {Casilla, Formulario, Numero} from '../comun/Formulario';
import {Cifra} from '../comun/Pestanas';
import {celular, plata, varios} from '../nucleo/formato';
import {useEstado, useSesion} from '../nucleo/sesion';

export function Incentivos() {
  const {incentivos: i} = useEstado(), {llamar} = useSesion();
  const [activo, setActivo] = useState(i.activo), [porcentaje, setPorcentaje] = useState(String(i.porcentaje)), [tope, setTope] = useState(String(i.tope));
  return <div className="cols">
    <Formulario boton="Guardar" hecho="Incentivos guardados." alEnviar={() => llamar('incentivos', {activo, porcentaje: +porcentaje, tope: +tope})}>
      <h3>Descuento del segundo flete</h3>
      <Casilla rotulo="Activo" valor={activo} cambiar={setActivo} />
      <div className="two">
        <Numero rotulo="Descuento (%)" valor={porcentaje} cambiar={setPorcentaje} max={100} />
        <Numero rotulo="Tope por mes ($)" valor={tope} cambiar={setTope} />
      </div>
      <p className="mut">Cada cliente lo recibe una sola vez, después de su primer flete entregado. Al llegar al tope del mes, deja de aplicarse.</p>
    </Formulario>
    <div className="pila">
      <div className="nums">
        <Cifra valor={plata(i.mes)}>Descuentos de este mes</Cifra>
        <Cifra valor={plata(Math.max(0, i.tope - i.mes))}>Queda del tope</Cifra>
      </div>
      <h3>A reintegrar a choferes</h3>
      {i.deudas.map(d => <div key={d.id} className="card">
        <div className="row"><b>{d.name}</b><b>{plata(d.total)}</b></div>
        <span className="mut">{varios(d.n, 'flete', 'fletes')} con descuento. {celular(d.phone)}</span>
        {/* Si cambia el monto, hay que confirmar de nuevo. */}
        <Boton key={d.total} confirmar="Tocá otra vez: ya se lo pagué" accion={() => llamar(`choferes/${d.id}/reintegrar`, {total: d.total})}>Marcar como pagado</Boton>
      </div>)}
      {!i.deudas.length && <p>No hay nada pendiente.</p>}
    </div>
  </div>;
}
