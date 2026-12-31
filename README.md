# Nalgas Beat

Juego de ritmo para el navegador del celular. Un carpincho de espaldas, dos carriles y una canción: cada ficha que llega al aro es un cachete que hay que apretar a tiempo.

**Jugar:** https://lautarob.github.io/nalgas-beat/

![Inicio y partida en un celular](docs/captura.png)

## Cómo se juega

1. Elegí una canción completa del buscador, un mp3 tuyo, el tema del juego o música que ya suene en otra app.
2. Elegí con qué jugás:
   - **Solo culo:** la mitad izquierda de la pantalla es el cachete izquierdo y la derecha, el derecho.
   - **Culo y dedos:** cuatro columnas. Al medio van las nalgas (fichas redondas) y a los costados los dedos (fichas cuadradas). A más dificultad, más dedos y cambios más seguidos.

   Si caen dos fichas unidas, usá los dos pulgares. Si la ficha es larga, mantené.
3. Hasta 65 ms de error es perfecto y hasta 140 ms es bien. Cada 10 de combo sube el multiplicador, hasta x4.

La partida tiene cuatro tramos: las dos juntas, de a una, más rápido y todo mezclado. El modo **Entrenar** juega solo, para seguirlo con los glúteos propios. Con dedos es mixto: las nalgas las ponés vos y solo puntúan los toques. En computadora se usan las flechas o F y J para las nalgas, y D y K para los dedos.

Las frases que aparecen mientras jugás están en `js/phrases.js`, agrupadas por situación.

Si con auriculares Bluetooth las fichas llegan antes que el sonido, corregilo con "Ajuste de sonido" hacia la derecha.

## De dónde sale la música

| Modo | Cómo se arma el patrón |
| --- | --- |
| Buscador de [Audius](https://audius.co) (principal) | Baja la canción completa y detecta los beats en el celular |
| mp3 propio | Igual, sin subir el archivo a ningún lado |
| Tema del juego | Lo sintetiza el navegador |
| Tres temas incluidos | Aparecen en el buscador si Audius no responde o no encuentra nada |
| Música de otra app | Se marca el pulso con 12 toques mientras suena Spotify, YouTube o un parlante |

Ningún modo pide cuenta ni clave.

La detección (`js/beat.js`) calcula el flujo espectral, estima el tempo por autocorrelación y ubica cada beat con programación dinámica. La dificultad cambia la densidad de notas, los contratiempos y la velocidad de las fichas. "Corta" juega el minuto con más ritmo de la canción y "Completa" la juega entera.

## Qué permite cada API

Términos revisados el 31/12/2026. Esto es una lectura de los textos, no asesoramiento legal.

- **Audius: se usa.** Sus [API Terms](https://audius.co/legal/api-terms) ([PDF](https://audius.co/documents/ApiTerms.pdf)) dan licencia para crear apps que usen su catálogo y no excluyen los juegos. La [Open Music License](http://audius.org/open-music-license.pdf) (punto 1.4) permite usar, comunicar al público y transmitir las canciones sin regalías, y Audius [aclara](https://blog.audius.co/posts/audius-terms-of-service-update) que cubre juegos. A cambio:
  - El audio solo se guarda durante la sesión. El juego lo tiene en memoria y nunca lo escribe en disco.
  - Hay que mostrar sus términos y su política de privacidad. Están al pie del buscador.
  - Se respeta lo que elige cada artista: no se muestran temas pagos, privados o con acceso restringido.
  - No se puede entrenar modelos de IA con las canciones.
- **Spotify: se sacó.** Su [política](https://developer.spotify.com/policy) prohíbe crear juegos y sincronizar música con contenido visual.
- **Deezer: se sacó.** Sus [términos](https://developers.deezer.com/termsofuse) prohíben usar las grabaciones para crear juegos y combinarlas con imágenes. También alcanza a los previews de 30 segundos.

### Temas incluidos

Vienen de [ccMixter](https://ccmixter.org), con licencia [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Se recodificaron a 128 kbps.

- [Urbana-Metronica (wooh-yeah mix)](https://ccmixter.org/files/jlbrock44/33345), de spinningmerkaba
- [Toronto Is My Beat](https://ccmixter.org/files/Whitewolf225/60181), de Whitewolf
- [Admiral funk](https://ccmixter.org/files/sparky/64447), de sparky

## Desarrollo

No hay build ni dependencias.

```sh
npm start   # http://127.0.0.1:8080
npm test
npm run bump   # antes de publicar, si cambió el JS o el CSS
```

Cada push a `main` se publica en GitHub Pages.

## Límites conocidos

- Safari de iPhone no permite vibración desde la web. En Android sí vibra.
- Audius es un catálogo de artistas independientes: no están los hits comerciales, aunque sí muchos remixes. Los temas los suben sus usuarios, que declaran tener los derechos.
- Audius a veces no responde. El juego reintenta y, si sigue caído, ofrece los temas incluidos.
- El buscador muestra canciones de 45 segundos a 6 minutos, para no agotar la memoria del celular. Una canción de Audius pesa cerca de 10 MB, así que conviene wifi.
- En canciones sin percusión clara o con cambios de tempo, el pulso detectado puede salir corrido.
