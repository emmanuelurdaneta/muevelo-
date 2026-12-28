import {useState} from 'react';
import {numero, varios} from '../nucleo/formato';
import {useSesion} from '../nucleo/sesion';
import type {Reputacion} from '../nucleo/tipos';
import {Boton} from './Boton';

/** Estrellas y viajes de una persona. */
export function Fama({rep}: {rep: Reputacion}) {
  return <span className="est">
    {rep?.votes ? <><b aria-hidden="true">★</b> {numero(rep.stars!)} de 5</> : 'Sin calificaciones'}, {varios(rep?.trips ?? 0, 'viaje', 'viajes')}
  </span>;
}

export function Foto({llave, nombre}: {llave: string | null; nombre: string}) {
  return llave ? <img className="foto" src={`/foto/${llave}.jpg`} alt={`Foto de ${nombre}`} />
    : <span className="foto" aria-hidden="true">{nombre.trim()[0].toUpperCase()}</span>;
}

export function Contacto({nombre, tel, que}: {nombre: string; tel: string; que: string}) {
  return <>
    <div className="row"><b>{nombre}</b><span className="mut">{que}</span></div>
    <div className="wrap">
      <a className="boton" href={`tel:+549${tel}`}>Llamar</a>
      <a className="boton" href={`https://wa.me/549${tel}`} target="_blank" rel="noopener">WhatsApp</a>
    </div>
  </>;
}

/** Suspende una cuenta. Pide el motivo antes. */
export function Suspender({id, nombre}: {id: number; nombre: string}) {
  const {llamar} = useSesion();
  const [abierto, setAbierto] = useState(false), [motivo, setMotivo] = useState('');
  if (!abierto) return <button className="link" onClick={() => setAbierto(true)}>Suspender cuenta</button>;
  return <>
    <label>Motivo de la suspensión<input autoFocus maxLength={200} value={motivo} onChange={e => setMotivo(e.target.value)} /></label>
    <Boton className="no" accion={async () => {
      if (!motivo.trim()) throw Error('Escribí el motivo.');
      await llamar(`cuentas/${id}/suspender`, {motivo});
      setAbierto(false);
    }}>Suspender a {nombre}</Boton>
  </>;
}

export function QuitarSuspension({id}: {id: number}) {
  const {llamar} = useSesion();
  return <Boton accion={() => llamar(`cuentas/${id}/suspender`, {})}>Quitar la suspensión</Boton>;
}
