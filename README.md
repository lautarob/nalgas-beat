# Nalgas Beat

Juego de ritmo para el navegador del celular. Un carpincho de espaldas, dos carriles y una canción: cada ficha que llega al aro es un cachete que hay que apretar a tiempo.

**Jugar:** https://lautarob.github.io/nalgas-beat/

![Inicio y partida en un celular](docs/captura.png)

## Cómo se juega

1. Elegí una canción del buscador, un mp3 tuyo, el tema del juego o música que ya suene en otra app.
2. Tocá la mitad izquierda para el cachete izquierdo y la derecha para el derecho. Si caen las dos fichas unidas, usá los dos pulgares. Si la ficha es larga, mantené.
3. Hasta 65 ms de error es perfecto y hasta 140 ms es bien. Cada 10 de combo sube el multiplicador, hasta x4.

La partida tiene cuatro tramos: las dos juntas, de a una, más rápido y todo mezclado. El modo **Entrenar** juega solo, para seguirlo con los glúteos propios. En computadora se usan las flechas o F y J.

Si con auriculares Bluetooth las fichas llegan antes que el sonido, corregilo con "Ajuste de sonido" hacia la derecha.

## De dónde sale el ritmo

| Modo | Login | Cómo se arma el patrón |
| --- | --- | --- |
| Buscador (principal) | No | Baja el preview de 30 s de Deezer y detecta los beats. En "Larga" repite un tramo cortando justo en el compás |
| mp3 propio | No | Detecta los beats de la canción entera, sin subirla a ningún lado |
| Tema del juego | No | Lo sintetiza el navegador, así que no usa ningún servicio de música |
| Música de otra app | No | Se marca el pulso con 12 toques mientras suena Spotify, YouTube o un parlante |
| Spotify conectado (opcional) | Sí, Premium | Tempo por ID de Spotify desde ReccoBeats y 8 toques para ubicar el pulso |

La detección (`js/beat.js`) calcula el flujo espectral, estima el tempo por autocorrelación y ubica cada beat con programación dinámica. No usa dependencias.

## Qué se decidió y por qué

- **El modo principal no usa Spotify.** Spotify cerró `audio-features` y `audio-analysis` a las apps nuevas y su SDK no entrega el audio, así que no se puede analizar lo que suena. El preview de Deezer sí se puede leer desde el navegador, y da beats reales en vez de una estimación.
- **No se usa la búsqueda de iTunes.** En iPhone redirige a `musics://` y no funciona desde una web.
- **No se escucha por micrófono.** En el mismo celular, abrir el micrófono puede bajar o cortar la música de la otra app, y los auriculares lo dejan sin nada que oír. Marcar el pulso funciona en todos los casos.
- **Sin analizar el audio, el juego se corrige solo.** En los modos con toques, cada acierto ajusta un poco el desfasaje.
- **La respuesta de Deezer corre en un iframe aislado**, porque su API solo permite JSONP y ese script no debe acceder a la página.

## Activar Spotify (opcional)

> **Antes de hacerlo:** la [política para desarrolladores de Spotify](https://developer.spotify.com/policy) prohíbe crear juegos y sincronizar su música con contenido visual. Si se activa, Spotify puede dar de baja la app. El modo "Música de otra app" no usa su API ni necesita crear nada.

1. Entrá a https://developer.spotify.com/dashboard con una cuenta Premium y tocá **Create app**.
2. En **Redirect URIs** agregá exactamente `https://lautarob.github.io/nalgas-beat/`, con la barra final. Para desarrollo agregá también `http://127.0.0.1:8080/`.
3. Marcá **Web API** y **Web Playback SDK**.
4. Pegá el **Client ID** en `js/config.js` y publicá el cambio. El botón "Conectar Spotify" aparece solo. No hace falta el Client Secret.
5. Para que juegue otra persona, agregá su cuenta en **User Management**.

En iPhone conviene dejar "App de Spotify" como salida: el SDK dentro de Safari tiene fallas conocidas.

## Desarrollo

No hay build ni dependencias.

```sh
npm start   # http://127.0.0.1:8080
npm test
```

Cada push a `main` se publica en GitHub Pages.

## Límites conocidos

- Safari de iPhone no permite vibración desde la web. En Android sí vibra.
- Los previews dependen de que Deezer siga ofreciéndolos. Si se caen, quedan los otros modos.
- En canciones sin percusión clara o con cambios de tempo, el pulso detectado puede salir corrido.
