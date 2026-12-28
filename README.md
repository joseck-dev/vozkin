# Vozkin

Cambiador de voz para Windows. Te pone la voz más grave o más aguda en tiempo real. Funciona con cualquier app que use micrófono: Discord, OBS, juegos, videollamadas...

## Instalar

Descarga `Instalar Vozkin.exe` desde Releases y ábrelo. La primera vez te pide instalar un micrófono virtual, dale a que sí.

Después, en la app donde quieras usar la voz, elige `CABLE Output` como micrófono.

Si Windows dice "editor desconocido" es porque el exe no está firmado. Más información > Ejecutar de todas formas.

## Uso

- **Pitch**: a la izquierda más grave, a la derecha más aguda. Entre -5 y +5 es donde mejor suena.
- **Timbre**: cuánto cambia el resto de la voz junto con el tono.
- **Grabar prueba**: graba 5 segundos y te los reproduce.
- **Escucharme**: te oyes en directo. Usa auriculares o se acopla.
- **Usar mi voz original**: manda tu voz sin cambios.

Hay unos 100 ms de retardo. Si tienes Voicemod abierto, ciérralo.

## Compilar

Hace falta Node.js.

```
npm install
node node_modules/electron/install.js
npm start
```

`npm test` pasa las pruebas y `npm run build` saca los exe en `dist`.

El cambio de tono está en `src/psola.js` (TD-PSOLA).

## Licencia

El código es MIT.

El micrófono virtual es [VB-CABLE](https://vb-audio.com/Cable/), de VB-Audio (www.vb-cable.com). No es mío y tiene su propia [licencia](https://vb-audio.com/Services/licensing.htm). Es donationware, así que si te sirve puedes hacerles una donación.
