import {useState} from 'react';
import {Aprobar, Boton} from '../comun/Boton';
import {Pestanas} from '../comun/Pestanas';
import {hora} from '../nucleo/formato';
import {useEstado, useSesion} from '../nucleo/sesion';

const VISTAS = [['Pendiente', 'Por decidir'], ['Aceptada', 'Aceptadas'], ['Descartada', 'Descartadas']] as const;

export function Sugerencias({verTicket}: {verTicket: (id: number) => void}) {
  const {ideas} = useEstado(), {llamar, avisar} = useSesion();
  const [vista, setVista] = useState<string>('Pendiente');
  const lista = ideas.filter(i => i.status === vista);
  const decidir = async (id: number, status: 'Aceptada' | 'Descartada') => {
    await llamar(`sugerencias/${id}`, {status});
    avisar(status === 'Aceptada' ? 'Aceptada. Ya está en Tickets.' : 'Descartada.');
  };
  return <div className="pila">
    <h2>Sugerencias</h2>
    <Pestanas opciones={VISTAS.map(([k, t]) => [k, `${t} (${ideas.filter(i => i.status === k).length})`])} elegida={vista} elegir={setVista} />
    {lista.map(i => <div key={i.id} className="card idea">
      <div>
        <b className="texto">{i.body}</b>
        <p className="mut">{i.role === 'chofer' ? 'Chofer' : 'Cliente'}, {i.name}, {hora(i.created_at)}</p>
        {i.note && <p className="mut">Respuesta: {i.note}</p>}
        {i.ticket && <button className="link" onClick={() => verTicket(i.ticket!)}>Ticket {i.ticket}: {i.ticket_status}</button>}
      </div>
      <div className="wrap">
        {i.status !== 'Aceptada' && <Aprobar accion={() => decidir(i.id, 'Aceptada')}>Aceptar</Aprobar>}
        {i.status !== 'Descartada' && <Boton className="no" accion={() => decidir(i.id, 'Descartada')}><span aria-hidden="true">✗</span> Descartar</Boton>}
      </div>
    </div>)}
    {!lista.length && <p>{vista === 'Pendiente' ? 'No hay sugerencias por decidir.' : 'No hay ninguna.'}</p>}
  </div>;
}
