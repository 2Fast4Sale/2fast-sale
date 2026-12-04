/**
 * Die Wand-Boden-Kante in einem Hintergrundbild messen.
 *
 *   npx tsx scripts/wandlinie-messen.ts <bild.jpg> [...]
 *
 * ── Wozu ───────────────────────────────────────────────────────────
 *
 * Der Kompositor stellt das Fahrzeug auf die Standlinie und rechnet
 * den Schatten in Bodenkoordinaten. Beides haengt an `horizont` und
 * `wandlinie` in der .json neben dem Bild. Geraten taugen die Werte
 * nicht: Liegt der Horizont zwei Prozent zu hoch, schwebt das Auto.
 *
 * Gesucht wird die staerkste waagerechte Helligkeitskante. Bei einem
 * Studiohintergrund ist das die Kante zwischen Wand und Boden.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const bilder = process.argv.slice(2);
if (bilder.length === 0) { console.error('Aufruf: wandlinie-messen.ts <bild.jpg> [...]'); process.exit(1); }

(async () => {
  for (const datei of bilder) {
    if (!fs.existsSync(datei)) { console.log(path.basename(datei) + ': nicht gefunden'); continue; }
    const m = await sharp(datei).metadata();
    const b = m.width ?? 0, h = m.height ?? 0;

    /* Auf eine schmale Spalte eindampfen: Je Zeile ein Helligkeitswert.
       Seitliche Deko (Blumentoepfe, Lampen) faellt damit kaum ins
       Gewicht, die durchgehende Kante bleibt. */
    const spalte = await sharp(datei).grayscale().resize(1, h, { fit: 'fill' }).raw().toBuffer();

    let besteZeile = -1, besterSprung = 0;
    /* Die aeussersten 15 Prozent oben und unten scheiden aus: Dort
       liegen Vignette und Bildrand, nicht die Wandkante. */
    for (let y = Math.round(h * 0.15); y < Math.round(h * 0.85); y++) {
      const sprung = Math.abs(spalte[y + 1] - spalte[y - 1]);
      if (sprung > besterSprung) { besterSprung = sprung; besteZeile = y; }
    }

    const wandlinie = besteZeile / h;
    console.log(path.basename(datei));
    console.log('  Masze:      ' + b + 'x' + h + '  (' + (b / h).toFixed(2) + ':1)');
    console.log('  Wandlinie:  y=' + besteZeile + '  = ' + wandlinie.toFixed(4)
      + '   (Sprung ' + besterSprung + ')');
    console.log('  Horizont:   ' + (wandlinie - 0.19).toFixed(4)
      + '   -- Schaetzung, muss am fertigen Bild geprueft werden');
  }
})();

/*
 * ── Was am 04.12.2026 am Referenzbild gemessen wurde ───────────────
 *
 * Fabian hat ein Bild von Piranha danebengelegt -- Jaguar F-Type,
 * derselbe Zweck, derselbe Markt -- und gefragt, ob man den
 * Unterschied sieht. Man sieht ihn, und er laesst sich beziffern:
 *
 *                        Piranha        wir (vorher)
 *   Fahrzeugbreite       84 %           52 %  (effektiv 40 %)
 *   Fahrzeughoehe        54 %           50 % Obergrenze
 *   Unterkante bei       92 %           84 %
 *
 * Die Hoehengrenze von 50 Prozent war der eigentliche Fehler: Sie hat
 * vor der Breite zugeschlagen, und deshalb blieb das Fahrzeug bei 40
 * Prozent Breite, egal was bei breitenanteil stand. Jetzt 0,78 Breite,
 * 0,56 Hoehe, 0,10 Bodenabstand.
 *
 * Die wichtigste Zahl steht aber woanders -- im Seitenverhaeltnis des
 * Ausschnitts:
 *
 *   Jaguar von Piranha                 1343 x 646  = 2,08
 *   Mercedes vom Haendlerfoto           510 x 422  = 1,21
 *
 * Ein richtig aufgenommenes Foto ergibt einen breiten, flachen
 * Ausschnitt. Ein Foto aus zwei Metern im Hochformat ergibt einen fast
 * quadratischen. Ein fast quadratischer Ausschnitt kann das Bild nie
 * fuellen: Zieht man ihn auf 84 Prozent Breite, stoesst das Dach an
 * die Decke.
 *
 * Das ist kein Einstellungsproblem im Kompositor. Das ist die Kamera,
 * die zu dicht und zu hoch stand.
 */
