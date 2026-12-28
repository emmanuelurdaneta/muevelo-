import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {sonar} from './sonido';
import type {Estado, Flete} from './tipos';

const LLAVE = 'fletes-admin';

type Sesion = {
  dentro: boolean;
  estado: Estado | null;
  sinRed: boolean;
  /** Llama a la API. Con "cuerpo" es un POST. */
  llamar: <T = unknown>(ruta: string, cuerpo?: object) => Promise<T>;
  /** Hace algo, avisa si falla y actualiza la pantalla. Devuelve si salió bien. */
  hacer: (accion: () => Promise<unknown>) => Promise<boolean>;
  avisar: (texto: string) => void;
  entrar: (celular: string, clave: string) => Promise<void>;
  salir: () => void;
};

const Contexto = createContext<Sesion | null>(null);

export function useSesion() {
  return useContext(Contexto)!;
}
/** Para las secciones, que solo se muestran con los datos ya cargados. */
export function useEstado() {
  return useSesion().estado!;
}

const ajenos = (t: Flete) => t.messages.filter(m => m.role !== 'admin').length;
const ultimo = (ids: number[]) => Math.max(0, ...ids);
/** ¿Entró un pedido, un mensaje, un caso, una sugerencia, una solicitud o un documento? */
function hayNovedad(antes: Estado, ahora: Estado) {
  const previos = new Map(antes.trips.map(t => [t.id, t]));
  const llegados = (e: Estado) => [
    ultimo(e.support.flatMap(g => g.cases.map(k => k.id))), ultimo(e.ideas.map(i => i.id)), ultimo(e.solicitudes.map(x => x.id)),
    ultimo(e.drivers.flatMap(d => d.revisar.map(x => x.id)))];
  const viejos = llegados(antes);
  return ahora.trips.some(t => !previos.has(t.id) || ajenos(t) > ajenos(previos.get(t.id)!)) || llegados(ahora).some((n, i) => n > viejos[i]);
}

export function ProveedorDeSesion({children}: {children: ReactNode}) {
  const [token, setToken] = useState(() => localStorage.getItem(LLAVE));
  const [estado, setEstado] = useState<Estado | null>(null);
  const [sinRed, setSinRed] = useState(false);
  const [aviso, setAviso] = useState<{texto: string} | null>(null);
  // La llave y el último pedido de datos cambian sin volver a pintar.
  const llave = useRef(token), turno = useRef(0), reloj = useRef(0), previo = useRef<Estado | null>(null);

  const avisar = useCallback((texto: string) => setAviso({texto}), []);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 5000);
    return () => clearTimeout(t);
  }, [aviso]);

  const cerrar = useCallback(() => {
    llave.current = null;
    previo.current = null;
    turno.current++;
    clearTimeout(reloj.current);
    localStorage.removeItem(LLAVE);
    setToken(null);
    setEstado(null);
  }, []);

  const llamar = useCallback(async <T,>(ruta: string, cuerpo?: object): Promise<T> => {
    const usada = llave.current;
    let r: Response;
    try {
      r = await fetch('/api/' + ruta, {
        method: cuerpo ? 'POST' : 'GET', body: cuerpo && JSON.stringify(cuerpo), signal: AbortSignal.timeout(15000),
        headers: {'content-type': 'application/json', ...(usada && {authorization: 'Bearer ' + usada})}});
    } catch {
      setSinRed(true);
      throw Error('No pudimos conectarnos. Revisá internet.');
    }
    setSinRed(false);
    const d = await r.json().catch(() => ({error: 'El servidor no respondió bien.'}));
    if (r.status === 401 && usada && usada === llave.current) cerrar();
    if (!r.ok) throw Error(d.error);
    return d;
  }, [cerrar]);

  const traer = useCallback(async () => {
    clearTimeout(reloj.current);
    if (!llave.current) return;
    const n = ++turno.current;
    try {
      const e = await llamar<Estado>('estado');
      if (n !== turno.current) return;
      if (previo.current && hayNovedad(previo.current, e)) sonar();
      previo.current = e;
      setEstado(e);
    } catch (e) {
      if (!previo.current && llave.current) avisar((e as Error).message);
    }
    if (n === turno.current && llave.current) reloj.current = window.setTimeout(traer, document.hidden ? 15000 : 4000);
  }, [llamar, avisar]);

  useEffect(() => {
    if (!token) return;
    const volver = () => { if (!document.hidden) void traer(); };
    void traer();
    document.addEventListener('visibilitychange', volver);
    return () => {
      document.removeEventListener('visibilitychange', volver);
      clearTimeout(reloj.current);
    };
  }, [token, traer]);

  const hacer = useCallback(async (accion: () => Promise<unknown>) => {
    let bien = true;
    try {
      await accion();
    } catch (e) {
      bien = false;
      avisar((e as Error).message);
    }
    await traer();
    return bien;
  }, [traer, avisar]);

  const entrar = useCallback(async (celular: string, clave: string) => {
    const r = await llamar<{token: string}>('ingreso', {role: 'admin', phone: celular, password: clave});
    llave.current = r.token;
    localStorage.setItem(LLAVE, r.token);
    setToken(r.token);
  }, [llamar]);

  const salir = useCallback(() => {
    llamar('salir', {}).catch(() => {});
    cerrar();
  }, [llamar, cerrar]);

  const valor = useMemo(() => ({dentro: !!token, estado, sinRed, llamar, hacer, avisar, entrar, salir}),
    [token, estado, sinRed, llamar, hacer, avisar, entrar, salir]);
  return <Contexto value={valor}>
    {children}
    <div id="aviso" role="status" hidden={!aviso}>{aviso?.texto}</div>
  </Contexto>;
}
