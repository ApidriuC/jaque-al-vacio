# Jaque al Vacío

Juego web de ajedrez en 3D. Subes una montaña resolviendo mates clásicos; cada error rompe un pedazo de la cornisa que sostiene a tu personaje, y al tercero cae al precipicio.

## Jugar

```
npm install
npm run dev
```

Toca o haz clic en una ficha y luego en la casilla, o arrástrala. En PC, `V` cambia a la vista desde arriba, `M` silencia y `Esc` abre el menú; dentro del menú, las flechas y `Enter` recorren las opciones y `Esc` vuelve atrás.

Funciona en PC, tablet y celular, en vertical y horizontal. Para probarlo en un celular conectado a la misma red Wi-Fi, abre en él la dirección «Network» que muestra este comando:

```
npm run dev -- --host
```

## Jugar en línea

En «Dos jugadores», «Crear una sala» da un código de cinco caracteres y un enlace. Quien abra el enlace o escriba el código entra como rival y la partida empieza sola.

El servidor de salas arranca junto con `npm run dev`. En la misma red Wi-Fi basta con el comando `--host` de arriba: las dos personas deben abrir la dirección «Network», porque los enlaces con `localhost` solo sirven en el propio computador. Para jugar por internet hay que publicarlo en un servidor con Node 22.18 o más nuevo:

```
npm install
npm run build
npm start
```

`npm start` entrega el juego y las salas en un solo puerto, el de la variable `PORT` o el 8080. El alojamiento debe permitir WebSockets.

### GitHub Pages

Cada cambio en `main` prueba, compila y publica el juego en GitHub Pages. Pages solo entrega archivos, así que ahí se puede subir la montaña y jugar el duelo en el mismo dispositivo, pero no hay salas en línea.

Para activarlas, publica el servidor (`npm start`) en otro alojamiento y guarda su dirección, por ejemplo `https://mi-servidor.com`, en la variable `SALAS_URL` del repositorio (Settings → Secrets and variables → Actions → Variables). La siguiente publicación ya se conecta a él.

### Cómo funcionan las salas

- El servidor lleva la partida y revisa cada jugada con las reglas del ajedrez.
- Si a alguien se le cae la conexión o recarga la página, vuelve solo a su puesto. Si no regresa en dos minutos, pierde.
- Las salas viven en la memoria del servidor: si se reinicia, las partidas en curso se pierden. Una sala sin nadie conectado se borra a los 15 minutos.

## Qué trae el demo

- 10 niveles por partida: tres mates en 1, cuatro en 2, dos en 3 y un jefe con el remate de una partida célebre. Se sortean entre 32 acertijos y una partida nueva no repite ninguno de la anterior.
- Subida escalando la roca. Después de los niveles 3, 6 y 9 el escalador encuentra un morral a mitad de camino y se queda colgado mientras eliges una mejora. Ojo de halcón y Susurro se recargan en cada nivel; la Cuerda se gasta al salvarte de una caída.
- En la cima, el escalador clava su bandera.
- Tres dificultades: Tranquila (5 apoyos), Normal (3) y Extrema (1, sin marcar las jugadas posibles y sin poder cambiarla durante la partida).
- Tres espacios para guardar y cargar partidas, además del progreso que se guarda solo.
- Dos jugadores, en línea o en el mismo dispositivo: ajedrez completo entre dos entes. El que gana remata al otro con una guadaña. En línea hay rendición y revancha; en el mismo dispositivo la partida se guarda en cada jugada y se puede deshacer.
- Opciones de sonido, viento, gráficos, sacudidas y giro de cámara.

La subida, los ajustes y el duelo en el mismo dispositivo se guardan en ese navegador.

## Cómo está organizado

| Carpeta | Contenido |
| --- | --- |
| `src/game` | Niveles, reglas del acertijo y del duelo, partidas guardadas, ajustes y dirección de la partida |
| `src/net` | Mensajes y conexión con las salas |
| `server` | Salas en línea y servidor de producción |
| `src/scene` | Piezas, tablero, montaña, personaje, rival y efectos |
| `src/audio` | Sonidos sintetizados con Web Audio |
| `src/ui` | Ventana de carga, menú, paneles, cursores y estilos |
| `tests` | Verificación de los acertijos, el duelo, las salas y las partidas guardadas |

No hay modelos, texturas ni audios externos: todo se genera por código. Las montañas y las fichas más complejas se tallan en hilos aparte (`src/scene/carving.worker.ts`) mientras se ve la ventana de carga. Antes de mostrar el título también se prepara el sonido y se dibuja una vez todo lo que puede aparecer, para que nada se trabe a mitad de partida.

El juego mide cuánto tarda cada cuadro y baja la resolución solo si el equipo no alcanza.

## Agregar un acertijo

Añade una entrada en `src/game/puzzles.ts`, en el grupo de su dificultad, con la posición en FEN y las jugadas aceptadas. `npm test` comprueba que el mate sea forzado, que no haya soluciones sin declarar y que no exista un mate más corto. Los mates en 3 se reparten en varios archivos de prueba para que corran en paralelo.
