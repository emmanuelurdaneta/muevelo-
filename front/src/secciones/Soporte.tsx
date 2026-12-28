import {useState} from 'react';
import {Boton} from '../comun/Boton';
import {Escribir, Mensajes} from '../comun/Chat';
import {Contacto} from '../comun/Persona';
import {celular, hora, varios} from '../nucleo/formato';
import {useEstado, useSesion} from '../nucleo/sesion';
import type {Conversacion, Solicitud} from '../nucleo/tipos';

export function Soporte({verPedido}: {verPedido: (id: number) => void}) {
  const {support, solicitudes} = useEstado();
  const [elegida, setElegida] = useState<number | null>(null);
  const actual = support.find(g => g.id === elegida) ?? support[0];
  // Queda fija aunque la lista se reordene mientras se escribe una respuesta.
  if (actual && actual.id !== elegida) setElegida(actual.id);
  return <div className="cols">
    <div className="pila">
      <h2>Soporte</h2>
      {solicitudes.filter(x => !x.resolved_at).map(x => <Pendiente key={x.id} x={x} />)}
      {support.map(g => <button key={g.id} className="trip" aria-pressed={g === actual} onClick={() => setElegida(g.id)}>
        <b>{g.role === 'chofer' ? 'Chofer' : 'Cliente'}</b>
        <span>{g.name}<br /><span className="mut">{g.messages.at(-1)?.body.slice(0, 60)}</span></span>
        <span className={`tag ${g.abiertos ? 'bad' : ''}`}>{g.abiertos ? varios(g.abiertos, 'caso', 'casos') : g.cases.length ? 'Resuelto' : 'Sin casos'}</span>
      </button>)}
      {!support.length && <p>Todavía nadie escribió a soporte.</p>}
    </div>
    {actual && <Charla key={actual.id} g={actual} verPedido={verPedido} />}
  </div>;
}

/** Pedido de baja o de arrepentimiento hecho desde la web. */
function Pendiente({x}: {x: Solicitud}) {
  const {llamar} = useSesion();
  return <div className="card">
    <div className="row"><b>{x.kind === 'Baja' ? 'Pedido de baja' : 'Arrepentimiento'}</b><span className="tag bad">{x.code}</span></div>
    <Contacto nombre={celular(x.phone)} tel={x.phone} que={x.trip ? `Pedido ${x.trip}` : ''} />
    {x.detail && <span className="texto">{x.detail}</span>}
    <span className="mut">{hora(x.created_at)}. Confirmá quién es llamando al celular de la cuenta antes de cancelar o borrar.</span>
    <Boton accion={() => llamar(`arrepentimiento/${x.id}/resolver`, {})}>Marcar como resuelto</Boton>
  </div>;
}

function Charla({g, verPedido}: {g: Conversacion; verPedido: (id: number) => void}) {
  return <div className="card">
    <Contacto nombre={g.name} tel={g.phone} que={celular(g.phone)} />
    {g.cases.map(k => <div key={k.id} className="box">
      <div className="row"><b>Caso {k.id}: {k.kind}</b><span className={`tag ${k.resolved_at ? '' : 'bad'}`}>{k.resolved_at ? 'Resuelto' : 'Abierto'}</span></div>
      <span className="texto">{k.detail}</span>
      <span className="mut">{hora(k.created_at)}</span>
      {k.trip_id && <button className="link" onClick={() => verPedido(k.trip_id!)}>Ver pedido {k.trip_id}</button>}
      {k.resolved_at ? <span className="mut">Respuesta: {k.resolution}</span> : <Escribir ruta={`soporte/${g.id}`} maximo={1000} caso={k.id} />}
    </div>)}
    <h3>Conversación</h3>
    <Mensajes lista={g.messages} vacio="" />
    <Escribir ruta={`soporte/${g.id}`} maximo={1000} />
  </div>;
}
