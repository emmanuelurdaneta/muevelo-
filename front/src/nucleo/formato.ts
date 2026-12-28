import type {Flete} from './tipos';

export const ESTADOS = ['Pedido', 'Aceptado', 'En camino al retiro', 'Cargando', 'En viaje', 'Entregado'];
export const VEHICULOS = ['Utilitario', 'Camión chico'];

export const plata = (n: number) => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-AR');
export const numero = (n: number) => n.toLocaleString('es-AR', {maximumFractionDigits: 1});
export const varios = (n: number, uno: string, muchos: string) => `${n} ${n === 1 ? uno : muchos}`;
export const dia = (d: string) => d.split('-').reverse().join('/');
export const hora = (d: string) => new Date(d).toLocaleString('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false});

export const vivo = (t: Flete) => t.status < 5 && !t.cancelled_by;
export const estadoDe = (t: Flete) => t.cancelled_by ? 'Cancelado' : ESTADOS[t.status];
export const cuando = (t: Flete) => t.day ? `${dia(t.day)} a la ${t.slot}` : 'Lo antes posible';
/** Más de 5 minutos sin que lo tome ningún chofer. */
export const espera = (t: Flete) => vivo(t) && t.status === 0 && Date.now() - new Date(t.created_at).getTime() > 5 * 60e3;
export const extras = (t: Flete) => [
  VEHICULOS[t.vehicle], `unos ${t.km} km`, t.stops.length > 0 && varios(t.stops.length, 'parada', 'paradas'), t.helper && 'con ayudante',
  t.floors > 0 && `${varios(t.floors, 'piso', 'pisos')} por escalera`].filter(Boolean).join(', ');

/** Deja los 10 dígitos de un celular argentino, aunque lo peguen con +54 9, 0 o 15. */
export function digitos(v: string) {
  // Ningún código de área empieza con 54, 0 ni 9.
  let d = v.replace(/\D/g, '').replace(/^(54|0|9)+/, '');
  if (d.length === 12 && d.startsWith('1115')) d = '11' + d.slice(4);
  return d.slice(0, 10);
}
export function celular(v: string) {
  const d = digitos(v), [a, b] = d.startsWith('11') ? [2, 6] : [3, 6];
  return [d.slice(0, a), d.slice(a, b), d.slice(b)].filter(Boolean).join(' ');
}
