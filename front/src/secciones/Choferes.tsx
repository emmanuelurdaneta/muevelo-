import {useState} from 'react';
import {Aprobar, Boton} from '../comun/Boton';
import {CampoCelular, Casilla, Formulario, Texto} from '../comun/Formulario';
import {Fama, Foto, QuitarSuspension, Suspender} from '../comun/Persona';
import {VEHICULOS, celular, dia, varios} from '../nucleo/formato';
import {useEstado, useSesion} from '../nucleo/sesion';
import type {Chofer, DocumentoSubido} from '../nucleo/tipos';

export function Choferes() {
  const {drivers, suspendidos} = useEstado();
  const [elegido, setElegido] = useState<number | null>(null), [editando, setEditando] = useState<number | null>(null);
  // Si no eligió ninguno, muestra el primero con documentos por revisar.
  const actual = drivers.find(d => d.id === elegido) ?? drivers.find(d => d.revisar.length);
  return <div className="cols">
    <div className="pila">
      <h2>Choferes</h2>
      {drivers.map(d => <Ficha key={d.id} d={d} elegido={d.id === elegido} elegir={() => { setElegido(d.id); setEditando(d.id); }} />)}
      {!drivers.length && <p>Todavía no hay choferes.</p>}
      {suspendidos.length > 0 && <h3>Clientes suspendidos</h3>}
      {suspendidos.map(x => <div key={x.id} className="card"><b>{x.name}, {celular(x.phone)}</b><span>{x.suspended}</span><QuitarSuspension id={x.id} /></div>)}
    </div>
    <div className="pila">
      {actual && <Legajo key={actual.id} d={actual} />}
      <Datos key={editando ?? 'nuevo'} d={drivers.find(d => d.id === editando)} cerrar={() => setEditando(null)} />
    </div>
  </div>;
}

function Ficha({d, elegido, elegir}: {d: Chofer; elegido: boolean; elegir: () => void}) {
  const mal = d.documentos.filter(x => ['Falta', 'Rechazado', 'Vencido'].includes(x.state)).length;
  const situacion = !d.active ? 'Inactivo' : d.suspended ? 'Suspendido' : !d.enabled ? 'No habilitado' : d.available ? 'Disponible' : 'En pausa';
  return <button className="trip" aria-pressed={elegido} onClick={elegir}>
    <Foto llave={d.photo} nombre={d.name} />
    <span>{d.name}, {d.plate}<br /><Fama rep={d.rep} /><br />
      <span className={`mut ${mal ? 'bad' : ''}`}>{VEHICULOS[d.vehicle]}. {mal ? `${varios(mal, 'documento', 'documentos')} sin resolver` : d.revisar.length ? `${d.revisar.length} por revisar` : 'Documentos al día'}</span>
    </span>
    <span className={`tag ${d.active && d.enabled ? '' : 'bad'}`}>{situacion}</span>
  </button>;
}

/** Documentos de un chofer: primero los que esperan decisión. */
function Legajo({d}: {d: Chofer}) {
  const {prueba} = useEstado(), {llamar, avisar} = useSesion();
  // Las imágenes se piden de a una, recién cuando alguien las quiere ver.
  const [imagenes, setImagenes] = useState<Record<number, string>>({});
  async function abrir(id: number) {
    try {
      const {data} = await llamar<{data: string}>(`documentos/${id}`);
      setImagenes(x => ({...x, [id]: data}));
    } catch (e) {
      avisar((e as Error).message);
    }
  }
  const Imagen = (x: DocumentoSubido, texto = `Ver ${x.name}`, clase = '') => imagenes[x.id]
    ? <img className="docu" src={`data:image/jpeg;base64,${imagenes[x.id]}`} alt={x.name} />
    : <button className={clase} onClick={() => abrir(x.id)}>{texto}</button>;
  const selfie = d.aprobados.find(x => x.kind === 'selfie');
  return <div className="card">
    <div className="row"><h3>{d.name}</h3><span className={`tag ${d.enabled ? '' : 'bad'}`}>{d.suspended ? 'Suspendido' : d.enabled ? 'Habilitado' : 'No habilitado'}</span></div>
    {d.insignias.length > 0 && <div className="chapas insignias">{d.insignias.map(x => <span key={x}>★ {x}</span>)}</div>}
    {d.suspended ? <><p>{d.suspended}</p><QuitarSuspension id={d.id} /></> : <Suspender id={d.id} nombre={d.name} />}
    {d.revisar.length > 0 && <h3>Por revisar ({d.revisar.length})</h3>}
    {d.revisar.map(x => <div key={x.id} className="box">
      <div className="row"><b>{x.name}</b><span className="mut">{x.category && `Clase ${x.category}. `}{x.expires && `Vence el ${dia(x.expires)}`}</span></div>
      {Imagen(x)}
      {x.kind === 'control' && selfie && <><span className="mut">Comparala con la aprobada:</span>{Imagen(selfie)}</>}
      {imagenes[x.id] ? <Decidir x={x} /> : <span className="mut">Mirá la imagen para decidir.</span>}
    </div>)}
    <h3>Documentos</h3>
    {d.documentos.map(x => {
      const a = d.aprobados.find(y => y.kind === x.kind);
      return <div key={x.kind} className="pila">
        <div className="row">
          <span>{x.name}{x.expires && <><br /><span className="mut">Vence el {dia(x.expires)}</span></>}</span>
          <span className={`tag ${['Falta', 'Rechazado', 'Vencido', 'Por vencer'].includes(x.state) ? 'bad' : ''}`}>{x.state}</span>
        </div>
        {a && Imagen(a, 'Ver imagen', 'link')}
      </div>;
    })}
    {prueba && !d.enabled && !d.suspended && <Boton accion={() => llamar(`choferes/${d.id}/ejemplo`, {})}>Completar con documentos de ejemplo (solo pruebas)</Boton>}
  </div>;
}

function Decidir({x}: {x: DocumentoSubido}) {
  const {llamar} = useSesion();
  const [rechazando, setRechazando] = useState(false), [motivo, setMotivo] = useState('');
  if (!rechazando) return <div className="wrap">
    <Aprobar accion={() => llamar(`documentos/${x.id}`, {ok: true})}>Aprobar</Aprobar>
    <button className="no" onClick={() => setRechazando(true)}><span aria-hidden="true">✗</span> Rechazar</button>
  </div>;
  return <>
    <label>Motivo, lo ve el chofer
      <input autoFocus maxLength={200} placeholder="Por ejemplo: la foto está borrosa" value={motivo} onChange={e => setMotivo(e.target.value)} /></label>
    <Boton className="no" accion={() => llamar(`documentos/${x.id}`, {ok: false, note: motivo})}>Rechazar</Boton>
  </>;
}

const VACIO = {name: '', phone: '', vehicle: 0, plate: '', active: true};

/** Alta de un chofer, o cambio de sus datos si viene "d". */
function Datos({d, cerrar}: {d?: Chofer; cerrar: () => void}) {
  const {llamar} = useSesion();
  const inicio = {...VACIO, ...(d && {name: d.name, phone: d.phone, vehicle: d.vehicle, plate: d.plate, active: d.active}), password: ''};
  const [v, setV] = useState(inicio);
  const poner = (x: Partial<typeof v>) => setV(y => ({...y, ...x}));
  return <Formulario boton="Guardar chofer" hecho="Chofer guardado." alEnviar={() => llamar(`choferes${d ? `/${d.id}` : ''}`, v)}
    alTerminar={() => d ? cerrar() : setV(inicio)} cancelar={d && cerrar}>
    <h3>{d ? `Editar a ${d.name}` : 'Sumar un chofer'}</h3>
    <Texto rotulo="Nombre" valor={v.name} cambiar={name => poner({name})} required maxLength={80} />
    <CampoCelular valor={v.phone} cambiar={phone => poner({phone})} />
    <div className="two">
      <label>Vehículo<select value={v.vehicle} onChange={e => poner({vehicle: +e.target.value})}>{VEHICULOS.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></label>
      <Texto rotulo="Patente" valor={v.plate} cambiar={plate => poner({plate})} required maxLength={12} />
    </div>
    <Texto rotulo={d ? 'Clave nueva (vacía para no cambiarla)' : 'Clave inicial'} valor={v.password} cambiar={password => poner({password})}
      required={!d} minLength={8} autoComplete="off" />
    {d && <Casilla rotulo="Cuenta activa" valor={v.active} cambiar={active => poner({active})} />}
  </Formulario>;
}
