# Desarrollo

Necesita Node 22.19 o más nuevo.

| Comando | Qué hace |
| --- | --- |
| `npm install` | Instala las dependencias |
| `npm run dev` | Abre el juego y el servidor de salas en el computador. Con `-- --host` también se puede abrir desde otros aparatos de la misma red Wi-Fi |
| `npm test` | Comprueba los acertijos, el duelo, las salas y las partidas guardadas |
| `npm run build` | Revisa los tipos y compila en `dist` |
| `npm start` | Entrega el juego compilado y las salas en un solo puerto: el de la variable `PORT` o el 8080 |
| `npm run web:deploy` | Compila el juego y lo publica en https://jaque-al-vacio.pages.dev |
| `npm run rooms:deploy` | Publica las salas en Cloudflare |

## Publicación del juego

Cada cambio en `main` prueba, compila y publica el juego en GitHub Pages. Pages solo entrega archivos, así que las salas en línea van aparte.

La dirección principal, https://jaque-al-vacio.pages.dev, está en Cloudflare Pages y no se actualiza sola: después de subir un cambio hay que correr `npm run web:deploy`. La dirección de las salas que usa está en `.env.cloudflare`.

## Salas en línea

Corren en Cloudflare, en su plan gratis. Cada sala es un Durable Object: los dos jugadores llegan siempre al mismo, y la partida queda guardada aunque el servicio se reinicie.

1. `npx wrangler login` abre el navegador para entrar a la cuenta de Cloudflare. Solo hace falta la primera vez.
2. `npm run rooms:deploy` publica las salas y muestra su dirección, parecida a `https://jaque-al-vacio-salas.tu-cuenta.workers.dev`.
3. Guarda esa dirección en la variable `SALAS_URL` del repositorio (Settings → Secrets and variables → Actions → Variables) y vuelve a correr la publicación del juego.

Después, solo hay que repetir el paso 2 cuando cambie algo de `worker`, `server/room.ts`, `src/net/protocol.ts` o `src/net/clock.ts`. Las salas se publican antes que el juego.

- Quien pierde la conexión tiene dos minutos para volver. Una sala sin nadie conectado se borra a los 15 minutos.
- El reloj de los duelos lo lleva la sala. No corre en la primera jugada de cada uno, ni mientras se ve la animación de la jugada anterior.
- El plan gratis permite 100.000 solicitudes al día. Si se acaban, las salas dejan de abrir hasta las 00:00 UTC, sin cobros.
- Cada red puede abrir 20 conexiones por minuto. Si se pasa, queda bloqueada un minuto y sus conexiones no llegan a las salas. El tope está en `worker/portero.ts`.
- Una sala tiene como máximo cuatro conexiones sin puesto. A quien no puede entrar se le cierra la conexión.
- Las conexiones rechazadas también gastan solicitudes del plan. Para frenarlas antes hace falta un dominio propio en Cloudflare, con reglas de filtrado.
- `npm run rooms:dev` simula Cloudflare en el computador. En Windows no arranca si la ruta del proyecto es muy larga.

`npm run dev` y `npm start` traen sus propias salas en Node, con las mismas reglas (`server/room.ts`). Sirven para jugar en la red de la casa o para alojar todo en un solo servidor; en ese caso debe correr una sola copia, porque guarda las salas en su memoria.

## Agregar un acertijo

Añade una entrada en `src/game/puzzles.ts`, en el grupo de su dificultad, con la posición en FEN y las jugadas aceptadas. `npm test` comprueba que el mate sea forzado, que no haya soluciones sin declarar y que no exista un mate más corto.
