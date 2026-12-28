import {useState, type ReactNode} from 'react';
import {CampoCelular, CampoClave} from './comun/Formulario';
import {ProveedorDeSesion, useEstado, useSesion} from './nucleo/sesion';
import {Bot} from './secciones/Bot';
import {Choferes} from './secciones/Choferes';
import {Cuenta} from './secciones/Cuenta';
import {Incentivos} from './secciones/Incentivos';
import {Pedidos} from './secciones/Pedidos';
import {Soporte} from './secciones/Soporte';
import {Sugerencias} from './secciones/Sugerencias';
import {Tarifas} from './secciones/Tarifas';
import {Tickets, type Edicion} from './secciones/Tickets';
import {Visitas} from './secciones/Visitas';

export function App() {
  return <ProveedorDeSesion><Pantalla /></ProveedorDeSesion>;
}

function Pantalla() {
  const {dentro, estado, sinRed, salir} = useSesion();
  return <>
    <div id="red" role="alert" hidden={!sinRed}>Sin conexión. Reintentando…</div>
    <header className="top">
      <h1>Fletes <span className="rol">Backoffice</span></h1>
      {dentro && <button onClick={salir}>Salir</button>}
    </header>
    {!dentro ? <Ingreso /> : estado ? <Secciones /> : <main id="carga" role="status"><p className="girando">Cargando tus datos…</p></main>}
  </>;
}

function Ingreso() {
  const {entrar, avisar} = useSesion();
  const [tel, setTel] = useState(''), [clave, setClave] = useState(''), [ocupado, setOcupado] = useState(false);
  return <main id="login"><form onSubmit={async e => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      await entrar(tel, clave);
    } catch (e) {
      avisar((e as Error).message);
      setOcupado(false);
    }
  }}>
    <h2>Ingresá</h2>
    <CampoCelular valor={tel} cambiar={setTel} autoComplete="tel" placeholder="11 1234 5678" disabled={ocupado} />
    <CampoClave rotulo="Clave" valor={clave} cambiar={setClave} minLength={8} autoComplete="current-password" disabled={ocupado} />
    <button className={`go ${ocupado ? 'girando' : ''}`} disabled={ocupado}>{ocupado ? 'Conectando…' : 'Ingresar'}</button>
  </form></main>;
}

type Nombre = 'pedidos' | 'choferes' | 'tarifas' | 'incentivos' | 'sugerencias' | 'tickets' | 'soporte' | 'bot' | 'visitas' | 'cuenta';

function Secciones() {
  const e = useEstado();
  const [actual, setActual] = useState<Nombre>('pedidos');
  // Los usan varias secciones: desde un caso se abre su pedido, y desde una sugerencia, su ticket.
  const [pedido, setPedido] = useState<number | null>(null), [ticket, setTicket] = useState<Edicion>(null);
  const [todos, setTodos] = useState(false);

  const verPedido = (id: number) => { setPedido(id); setTodos(true); setActual('pedidos'); };
  const verTicket = (id: number) => { setTicket(id); setActual('tickets'); };
  const porDecidir = e.ideas.filter(i => i.status === 'Pendiente').length, porRevisar = e.drivers.reduce((n, d) => n + d.revisar.length, 0);
  const abiertos = e.support.reduce((n, g) => n + g.abiertos, 0) + e.solicitudes.filter(x => !x.resolved_at).length;
  const conCuenta = (nombre: string, n: number, que = '') => n ? `${nombre} (${n}${que})` : nombre;

  const secciones: [Nombre, string, ReactNode][] = [
    ['pedidos', 'Pedidos', <Pedidos elegido={pedido} elegir={setPedido} todos={todos} verTodos={setTodos} />],
    ['choferes', conCuenta('Choferes', porRevisar, ' por revisar'), <Choferes />],
    ['tarifas', 'Tarifas', <Tarifas />],
    ['incentivos', 'Incentivos', <Incentivos />],
    ['sugerencias', conCuenta('Sugerencias', porDecidir), <Sugerencias verTicket={verTicket} />],
    ['tickets', 'Tickets', <Tickets editando={ticket} editar={setTicket} />],
    ['soporte', conCuenta('Soporte', abiertos), <Soporte verPedido={verPedido} />],
    ['bot', 'Bot', <Bot />],
    ['visitas', 'Visitas', <Visitas />],
    ['cuenta', 'Mi clave', <Cuenta />]];
  return <main id="app" className="ancho">
    <nav className="tabs">{secciones.map(([k, texto]) => <button key={k} aria-pressed={k === actual} onClick={() => setActual(k)}>{texto}</button>)}</nav>
    {/* Quedan todas armadas para no perder lo que se está escribiendo al cambiar de sección. */}
    {secciones.map(([k, , contenido]) => <section key={k} hidden={k !== actual}>{contenido}</section>)}
  </main>;
}
