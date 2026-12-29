# Desarrollo

Necesita Node 22.18 o más nuevo.

| Comando | Qué hace |
| --- | --- |
| `npm install` | Instala las dependencias |
| `npm run dev` | Abre el juego y el servidor de salas en el computador. Con `-- --host` también se puede abrir desde otros aparatos de la misma red Wi-Fi |
| `npm test` | Comprueba los acertijos, el duelo, las salas y las partidas guardadas |
| `npm run build` | Revisa los tipos y compila en `dist` |
| `npm start` | Entrega el juego compilado y las salas en un solo puerto: el de la variable `PORT` o el 8080 |

## Publicación

Cada cambio en `main` prueba, compila y publica el juego en GitHub Pages. Pages solo entrega archivos, así que esa versión no tiene salas en línea.

Para activarlas, publica el servidor (`npm start`) en un alojamiento con Node que permita WebSockets y guarda su dirección, por ejemplo `https://mi-servidor.com`, en la variable `SALAS_URL` del repositorio (Settings → Secrets and variables → Actions → Variables). La siguiente publicación ya se conecta a él.

- Debe correr una sola copia del servidor: las salas viven en su memoria. Si se reinicia, las partidas en curso se pierden.
- Quien pierde la conexión tiene dos minutos para volver. Una sala sin nadie conectado se borra a los 15 minutos.

## Agregar un acertijo

Añade una entrada en `src/game/puzzles.ts`, en el grupo de su dificultad, con la posición en FEN y las jugadas aceptadas. `npm test` comprueba que el mate sea forzado, que no haya soluciones sin declarar y que no exista un mate más corto.
