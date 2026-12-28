import {useEffect, useRef, useState} from 'react';
import {hora} from '../nucleo/formato';
import {useSesion} from '../nucleo/sesion';
import type {Mensaje} from '../nucleo/tipos';

export function Mensajes({lista, vacio}: {lista: Mensaje[]; vacio: string}) {
  const caja = useRef<HTMLDivElement>(null), ultimo = lista.at(-1)?.id;
  // Baja al último mensaje cuando llega uno y cuando la sección se vuelve a mostrar.
  useEffect(() => {
    const c = caja.current!, bajar = () => { c.scrollTop = c.scrollHeight; };
    const talla = new ResizeObserver(bajar);
    talla.observe(c);
    bajar();
    return () => talla.disconnect();
  }, [ultimo]);
  return <div className="chat" ref={caja}>
    {lista.length ? lista.map(m => <div key={m.id} className={`msg ${m.role === 'admin' ? 'me' : ''}`}>
      <small>{m.role === 'admin' ? 'Soporte' : m.name}, {hora(m.at)}</small>{m.body}
    </div>) : <p className="mut">{vacio}</p>}
  </div>;
}

/** Campo para mandar un mensaje. Con "caso", el mensaje lo resuelve. */
export function Escribir({ruta, maximo, caso}: {ruta: string; maximo: number; caso?: number}) {
  const {llamar, hacer} = useSesion();
  const [texto, setTexto] = useState(''), [ocupado, setOcupado] = useState(false);
  return <form className="say" onSubmit={async e => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    if (await hacer(() => llamar(ruta, {body: texto, ...(caso && {caso})}))) setTexto('');
    setOcupado(false);
  }}>
    <input aria-label="Mensaje" placeholder={caso ? 'Respuesta para la persona' : 'Escribí un mensaje'} maxLength={maximo} autoComplete="off" required
      value={texto} onChange={e => setTexto(e.target.value)} />
    <button disabled={ocupado} className={ocupado ? 'girando' : ''}>{caso ? 'Resolver' : 'Enviar'}</button>
  </form>;
}
