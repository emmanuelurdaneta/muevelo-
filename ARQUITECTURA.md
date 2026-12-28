# Cómo está separada la app

| Parte | Tecnología | Carpeta | Estado |
|---|---|---|---|
| Back (API, reglas y base) | Python 3.13 con FastAPI, PostgreSQL 16 | `back/` | Hecho |
| Backoffice | React con TypeScript | `web/admin` hoy, `front/` después | Pendiente |
| Apps de cliente y chofer | Propuesta: React Native con Expo, a confirmar | `web/` y `android/` hoy, `apps/` después | Pendiente |
| Inteligencia artificial del chat | pgvector, en la misma base | `back/fletes/soporte/` | Pendiente |

El back y las pantallas se hablan solo por `/api`. La API es la misma que tenía el servidor de Node, así que las pantallas y los APK anteriores siguen funcionando mientras se rehacen.

## Módulos del back
Cada carpeta de `back/fletes/` tiene sus rutas en `rutas.py`:

- `cuentas`: registro, ingreso, clave, insignias, arrepentimiento y baja.
- `pedidos`: el flete de punta a punta, precio, descuentos y simulación.
- `choferes`: documentos, disponibilidad y avisos.
- `soporte`: chat, bot, casos y preguntas frecuentes.
- `mejoras`: sugerencias y tickets.
- `mapa`: direcciones, barrios, recorridos y ubicación.
- `backoffice`: tarifas, incentivos y lo que ve cada pantalla (`/api/estado`).
- `sitio`: páginas públicas, archivos y visitas.
- `nucleo`: base, sesión, permisos y validaciones. Lo usan todos.

Con el servidor prendido y sin `PUBLIC_URL`, la lista de rutas se ve en `/api/docs`.

## Pasos que siguen
1. **Backoffice en React.** Usa la misma API; reemplaza a `web/admin`.
2. **Apps de cliente y chofer.** Un código para Android y iPhone. Reemplazan a `web/cliente`, `web/chofer` y `android/`.
3. **Chat con pgvector.** El bot busca la respuesta por significado y no por palabra exacta. Entra por `soporte/decidir.py`; las acciones con confirmación no cambian.

Al activar pgvector hay que cambiar la imagen de la base. La actual es Alpine; si la nueva es Debian, ordena los textos distinto y hay que correr `REINDEX DATABASE` después de una copia de seguridad.
