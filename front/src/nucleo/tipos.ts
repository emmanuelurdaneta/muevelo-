/** Lo que devuelve /api/estado para el backoffice. */
export type Rol = 'cliente' | 'chofer' | 'admin';
export type Reputacion = {trips: number; stars: number | null; votes: number} | null;
export type Punto = [number, number];

export type Mensaje = {id: number; name: string; role: Rol | 'bot'; body: string; at: string};
export type Parada = {kind: string; zone: string; addr: string; lat: number | null; lon: number | null; done_at: string | null};
export type Evento = {status: number | null; note: string | null; at: string};
export type FotoFlete = {stage: 'carga' | 'retiro' | 'entrega'; key: string; at: string};

export type Flete = {
  id: number; client_id: number; driver_id: number | null; status: number; cancelled_by: string | null; cancel_reason: string | null;
  from_zone: string; from_addr: string; to_zone: string; to_addr: string; stops: Parada[]; items: string; vehicle: number; helper: boolean; floors: number;
  pay: string; day: string | null; slot: string | null; km: number; lines: [string, number][]; total: number; discount: number; code: string | null;
  stars: number | null; client_stars: number | null; created_at: string; photos: FotoFlete[]; events: Evento[]; messages: Mensaje[];
  from_lat: number | null; from_lon: number | null; to_lat: number | null; to_lon: number | null; route: Punto[] | null; approach: {linea: Punto[]} | null;
  driver_loc: {lat: number; lon: number; at: string; moving: boolean | null; sim?: boolean} | null;
  client_name: string; client_phone: string; client_rep: Reputacion;
  driver_name: string | null; driver_phone: string | null; driver_rep: Reputacion; driver_photo: string | null;
};

export type DocumentoSubido = {id: number; user_id: number; kind: string; name: string; expires: string | null; category: string | null; status: string; note: string | null};
export type DocumentoPedido = {kind: string; name: string; state: string; expires: string | null; note: string | null};
export type Chofer = {
  id: number; name: string; phone: string; vehicle: number; plate: string; active: boolean; available: boolean; enabled: boolean; suspended: string | null;
  rep: Reputacion; photo: string | null; insignias: string[]; documentos: DocumentoPedido[]; revisar: DocumentoSubido[]; aprobados: DocumentoSubido[];
};

export type Idea = {id: number; body: string; status: string; note: string | null; created_at: string; name: string; role: Rol; ticket: number | null; ticket_status: string | null};
export type Ticket = {id: number; title: string; detail: string; kind: string; area: string; priority: string; status: string; from_name: string | null};
export type Caso = {id: number; kind: string; detail: string; resolution: string | null; trip_id: number | null; created_at: string; resolved_at: string | null};
export type Conversacion = {id: number; name: string; phone: string; role: Rol; messages: Mensaje[]; cases: Caso[]; abiertos: number};
export type Respuesta = {id: number; audience: string; question: string; keywords: string; answer: string; active: boolean};
export type Solicitud = {id: number; code: string; kind: 'Arrepentimiento' | 'Baja'; phone: string; trip: string | null; detail: string; created_at: string; resolved_at: string | null};
export type Totales = {inicio: number; app: number; cuentas: number; pedidos: number; entregados: number; compartidos: number};
export type Tarifas = {base0: number; base1: number; km: number; incluidos: number; ayudante: number; piso: number; parada: number; comision: number};

export type Estado = {
  prueba: boolean; simular: boolean; trips: Flete[]; drivers: Chofer[]; rates: Tarifas; ideas: Idea[]; tickets: Ticket[]; support: Conversacion[];
  faqs: Respuesta[]; solicitudes: Solicitud[]; totals: {n: number; billed: number};
  suspendidos: {id: number; name: string; phone: string; suspended: string}[];
  incentivos: {activo: boolean; porcentaje: number; tope: number; mes: number; deudas: {id: number; name: string; phone: string; n: number; total: number}[]};
  analitica: {d7: Totales; d30: Totales; origenes: {source: string; n: number}[]};
};
