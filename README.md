# Gran Premio della Riviera

Gioco di corse 3D in stile Formula 1, nel browser. Three.js + Vite; modelli, circuito, texture e suoni sono generati dal codice.

    npm install
    npm run dev      # sviluppo
    npm run build    # crea dist/index.html, un unico file autonomo
    npm test         # simula gare complete senza grafica

| Comando | Tasto |
| --- | --- |
| Guida | W A S D o frecce |
| Boost | Spazio o Maiusc sinistro (si ricarica in frenata) |
| Visuale / guarda dietro | C / B |
| Torna in pista | R |
| Audio / pausa | M / Esc o P |
| Schermo intero | F, o il pulsante in alto |

Il sito si apre già in griglia di partenza: i semafori si accendono al primo colpo di gas (o con «Parti»). Scuderia, difficoltà, avversari e giri stanno in «Auto e opzioni» e restano salvati nel browser, come la visuale.

Sul telefono: ◀ ▶ a sinistra, Freno, Gas e Boost a destra. Boost tiene giù anche il gas, e il pollice può scivolare da un pulsante all'altro senza staccarsi. L'anello attorno a Boost è la carica rimasta. In orizzontale si vede più pista.

Le tre difficoltà (Principiante, Media, Pro) sono le schede `DIFFICULTIES` in `src/track.js`: aderenza, freni, potenza e margini degli aiuti, con una spiegazione per ogni numero.

- `src/track.js` tracciato (modifica `POINTS`), traiettoria ideale, velocità in curva
- `src/sim.js` fisica, avversari, contatti, regole di gara
- `src/sky.js` cielo, foschia e mare; `src/world.js` paesaggio; `src/carModel.js` auto e livree; `src/effects.js` fumo e scintille
- `src/hud.js`, `src/input.js`, `src/audio.js`, `src/main.js` interfaccia e ciclo di gioco
