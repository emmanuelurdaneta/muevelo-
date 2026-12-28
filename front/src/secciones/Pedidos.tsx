import {useEffect} from 'react';
import {Boton} from '../comun/Boton';
import {Escribir, Mensajes} from '../comun/Chat';
import {Mapa} from '../comun/Mapa';
import {Contacto, Fama, Foto, Suspender} from '../comun/Persona';
import {Cifra, Pestanas} from '../comun/Pestanas';
import {ESTADOS, cuando, espera, estadoDe, extras, hora, plata, vivo} from '../nucleo/formato';
import {useEstado, useSesion} from '../nucleo/sesion';
import type {Flete} from '../nucleo/tipos';

type Props = {elegido: number | null; elegir: (id: number) => void; todos: boolean; verTodos: (v: boolean) => void};

export function Pedidos({elegido, elegir, todos, verTodos}: Props) {
  const {trips, drivers, totals, simular} = useEstado(), {llamar} = useSesion();
  const lista = trips.filter(t => todos || vivo(t)), actual = trips.find(t => t.id === elegido) ?? lista[0];
  // Queda fijo aunque entre un pedido nuevo mientras se lo está mirando.
  const fijo = actual?.id;
  useEffect(() => { if (fijo && fijo !== elegido) elegir(fijo); }, [fijo, elegido, elegir]);
  const demorados = trips.filter(espera).length;
  return <div className="pila">
    <div className="nums">
      <Cifra valor={trips.filter(vivo).length}>En curso</Cifra>
      <Cifra valor={demorados} mal={demorados > 0}>Más de 5 min sin chofer</Cifra>
      <Cifra valor={drivers.filter(d => d.available).length}>Choferes disponibles</Cifra>
      <Cifra valor={totals.n}>Entregados</Cifra>
      <Cifra valor={plata(totals.billed)}>Total de fletes</Cifra>
    </div>
    <div className="box row">
      <span><b>Simulación del auto {simular ? 'activada' : 'apagada'}.</b> {simular ? 'Se mueve solo cuando el chofer cambia de estado. No se usa su ubicación real.' : 'Se usa la ubicación real del chofer.'}</span>
      <Boton accion={() => llamar('simular', {on: !simular})}>{simular ? 'Apagar' : 'Activar'}</Boton>
    </div>
    <div className="cols">
      <div className="pila">
        <Pestanas opciones={[['curso', 'En curso'], ['todos', 'Todos']]} elegida={todos ? 'todos' : 'curso'} elegir={k => verTodos(k === 'todos')} />
        {lista.map(t => <button key={t.id} className="trip" aria-pressed={t === actual} onClick={() => elegir(t.id)}>
          <b>{t.id}</b>
          <span>{t.from_zone} a {t.to_zone}<br /><span className="mut">{t.client_name}. {t.driver_name ?? 'Sin chofer'}. {cuando(t)}</span></span>
          <span className={`tag ${t.cancelled_by || espera(t) ? 'bad' : ''}`}>{estadoDe(t)}</span>
        </button>)}
        {!lista.length && <p>{todos ? 'Todavía no hay pedidos.' : 'No hay pedidos en curso.'}</p>}
      </div>
      {actual && <Detalle t={actual} />}
    </div>
  </div>;
}

function Detalle({t}: {t: Flete}) {
  const {llamar} = useSesion();
  return <div className="card det">
    <div className="pila">
      <h2>Pedido {t.id}</h2>
      <p className="mut">{estadoDe(t)}. {cuando(t)}. Creado el {hora(t.created_at)}.{t.cancel_reason && ` Motivo: ${t.cancel_reason}`}</p>
      <Direcciones t={t} />
      <Mapa flete={t} />
      <p>{t.items}</p>
      <Fotos t={t} />
      <p className="mut">{extras(t)}</p>
      <Precio t={t} />
      <div className="box">
        <Contacto nombre={t.client_name} tel={t.client_phone} que="Cliente" />
        <Fama rep={t.client_rep} />
        {t.client_stars && <span>El chofer le puso {t.client_stars} de 5.</span>}
        {vivo(t) && t.status < 3 && t.code && <span>Código de retiro: <b>{t.code}</b></span>}
        <Suspender key={t.client_id} id={t.client_id} nombre={t.client_name} />
      </div>
      {t.driver_name && <div className="box">
        <Contacto nombre={t.driver_name} tel={t.driver_phone!} que="Chofer" />
        <div className="persona"><Foto llave={t.driver_photo} nombre={t.driver_name} /><Fama rep={t.driver_rep} /></div>
        {t.stars && <span>El cliente le puso {t.stars} de 5.</span>}
      </div>}
    </div>
    <div className="pila">
      <Pasos t={t} />
      {vivo(t) && t.status < 3 && <Asignar t={t} />}
      {vivo(t) && <Boton key={`c${t.id}`} className="no" confirmar="Tocá otra vez para cancelar" accion={() => llamar(`pedidos/${t.id}/cancelar`, {})}>Cancelar pedido</Boton>}
      <h3>Chat del pedido</h3>
      <Mensajes lista={t.messages} vacio="Sin mensajes. Lo leen el cliente, el chofer y soporte." />
      <Escribir key={`m${t.id}`} ruta={`pedidos/${t.id}/mensajes`} maximo={500} />
    </div>
  </div>;
}

function Direcciones({t}: {t: Flete}) {
  return <div className="route">
    <b>Retiro</b><span>{t.from_addr}, {t.from_zone}</span>
    {t.stops.map((s, i) => [
      <b key={`b${i}`}>Parada {i + 1}</b>,
      <span key={`s${i}`}>{s.kind} en {s.addr}, {s.zone}{s.done_at && <span className="mut"> (lista, {hora(s.done_at).slice(-5)})</span>}</span>])}
    <b>Entrega</b><span>{t.to_addr}, {t.to_zone}</span>
  </div>;
}

function Fotos({t}: {t: Flete}) {
  const etapas = [['carga', 'Fotos de la carga'], ['retiro', 'Foto al retirar'], ['entrega', 'Foto al entregar']];
  return etapas.map(([k, nombre]) => {
    const fotos = t.photos.filter(p => p.stage === k);
    return fotos.length > 0 && <div key={k}><b>{nombre}</b><div className="tira">
      {fotos.map(p => <a key={p.key} href={`/foto/${p.key}.jpg`} target="_blank" rel="noopener"><img src={`/foto/${p.key}.jpg`} alt={nombre} loading="lazy" /></a>)}
    </div></div>;
  });
}

function Precio({t}: {t: Flete}) {
  return <div className="box">
    {t.lines.map(([que, monto]) => <div key={que} className="row mut"><span>{que}</span><span>{plata(monto)}</span></div>)}
    <div className="row"><b>Total, {t.pay.toLowerCase()}</b><b>{plata(t.total)}</b></div>
    {t.discount > 0 && <>
      <div className="row mut"><span>Descuento del segundo flete</span><span>-{plata(t.discount)}</span></div>
      <div className="row"><b>El cliente paga</b><b>{plata(t.total - t.discount)}</b></div>
    </>}
  </div>;
}

function Pasos({t}: {t: Flete}) {
  return <ol>{ESTADOS.map((nombre, i) => {
    const e = i <= t.status ? t.events.findLast(e => e.status === i) : undefined;
    return <li key={nombre} className={i <= t.status ? 'ok' : ''}>
      <span>{nombre}{e?.note === 'Sin foto' && <span className="mut"> (sin foto)</span>}</span><span>{e && hora(e.at)}</span>
    </li>;
  })}</ol>;
}

function Asignar({t}: {t: Flete}) {
  const {trips, drivers} = useEstado(), {llamar} = useSesion();
  const enViaje = new Set(trips.filter(x => vivo(x) && x.status > 1).map(x => x.driver_id));
  const posibles = drivers.filter(d => d.active && d.enabled && d.vehicle >= t.vehicle && d.id !== t.driver_id);
  return <>
    <h3>{t.driver_id ? 'Cambiar chofer' : 'Asignar chofer'}</h3>
    <div className="wrap">
      {posibles.map(d => <Boton key={d.id} accion={() => llamar(`pedidos/${t.id}/asignar`, {driver_id: d.id})}>
        {d.name}{enViaje.has(d.id) ? ' (en viaje)' : d.available ? '' : ' (en pausa)'}
      </Boton>)}
      {!posibles.length && <p className="mut">No hay otro chofer para este vehículo.</p>}
    </div>
  </>;
}
