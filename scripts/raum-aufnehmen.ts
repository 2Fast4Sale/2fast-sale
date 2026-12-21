/**
 * Einen fertigen Showroom in die Auswahl aufnehmen.
 *
 *   npx tsx scripts/raum-aufnehmen.ts <bild> <name> ["Titel"]
 *
 * Misst die Wand-Boden-Kante, legt Bild und .json nach
 * public/backgrounds/raum und setzt ein Testfahrzeug darauf.
 *
 * ── Warum gemessen und nicht geschaetzt ───────────────────────────
 *
 * Der Kompositor stellt das Fahrzeug auf eine waagerechte Standlinie
 * und rechnet den Schatten in Bodenkoordinaten. Beides haengt an
 * `wandlinie` und `horizont`. Liegt die Wandlinie zwei Prozent
 * daneben, schwebt das Auto oder es steckt im Boden.
 *
 * `horizont` laesst sich aus einem flachen Boden nicht ablesen. Er
 * steht deshalb auf 0,50 -- die Annahme "Kamera ohne Neigung". Das
 * ist eine Annahme und keine Messung, und sie steht hier, damit
 * niemand sie fuer eine haelt.
 *
 * ── Was abgelehnt wird ────────────────────────────────────────────
 *
 * Hochformat, und eine Wandlinie ausserhalb von 45 bis 72 Prozent.
 * Beides laesst sich nicht nachtraeglich geradebiegen.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const [quelle, name, titelArg] = process.argv.slice(2);
if (!quelle || !name) {
  console.error('Aufruf: raum-aufnehmen.ts <bild> <name> ["Titel"]');
  process.exit(1);
}
if (!fs.existsSync(quelle)) { console.error('Bild nicht gefunden: ' + quelle); process.exit(1); }

const ORDNER = 'public/backgrounds/raum';

(async () => {
  const roh = await sharp(fs.readFileSync(quelle)).rotate().toBuffer();
  const m = await sharp(roh).metadata();
  const b = m.width ?? 0, h = m.height ?? 0;
  console.log('Masze:      ' + b + 'x' + h + '  (' + (b / h).toFixed(2) + ':1)');

  if (h > b) { console.error('ABGELEHNT: Hochformat. Das Studiobild ist quer.'); process.exit(2); }
  if (b < 1264) console.log('HINWEIS:    nur ' + b + ' Punkte breit, das Studiobild ist 1264 -- wird hochskaliert.');

  /* Staerkste waagerechte Kante, auf eine Spalte eingedampft.
     Seitliche Deko faellt damit kaum ins Gewicht. */
  const spalte = await sharp(roh).grayscale().resize(1, h, { fit: 'fill' }).raw().toBuffer();
  let zeile = -1, sprung = 0;
  for (let y = Math.round(h * 0.15); y < Math.round(h * 0.85); y++) {
    const d = Math.abs(spalte[y + 1] - spalte[y - 1]);
    if (d > sprung) { sprung = d; zeile = y; }
  }
  const wandlinie = zeile / h;
  console.log('Wandlinie:  y=' + zeile + ' = ' + wandlinie.toFixed(4) + '  (Sprung ' + sprung + ')');
  if (sprung < 8) console.log('HINWEIS:    schwacher Sprung -- Wand und Boden sind fast gleich hell, der Wert ist unsicher.');
  if (wandlinie < 0.45 || wandlinie > 0.72) {
    console.error('ABGELEHNT: Wandlinie liegt ausserhalb 0,45 bis 0,72. Das Fahrzeug bekommt keinen Platz.');
    process.exit(2);
  }

  /* Bodenglanz aus dem Bild: Wie stark schwankt die Helligkeit im
     Boden? Ein polierter Boden hat Lichtbaender, ein matter nicht. */
  const bodenRoh = await sharp(roh)
    .extract({ left: 0, top: zeile, width: b, height: h - zeile })
    .grayscale().resize(64, 32, { fit: 'fill' }).raw().toBuffer();
  let summe = 0; for (const v of bodenRoh) summe += v;
  const mittel = summe / bodenRoh.length;
  let abw = 0; for (const v of bodenRoh) abw += (v - mittel) ** 2;
  const streuung = Math.sqrt(abw / bodenRoh.length);
  const bodenglanz = Math.max(0.05, Math.min(0.26, Number((streuung / 110).toFixed(2))));
  console.log('Bodenglanz: ' + bodenglanz + '  (Streuung ' + streuung.toFixed(1) + ')');

  fs.mkdirSync(ORDNER, { recursive: true });
  const ziel = path.join(ORDNER, name + '.jpg');
  await sharp(roh).jpeg({ quality: 94 }).toFile(ziel);
  fs.writeFileSync(path.join(ORDNER, name + '.json'), JSON.stringify({
    titel: titelArg || name,
    breite: b, hoehe: h,
    wandlinie: Number(wandlinie.toFixed(4)),
    /* Annahme, keine Messung: Kamera ohne Neigung. */
    horizont: 0.50,
    kameraHoehe: 1.5, brennweite: 50,
    bodenglanz, decke: 0,
  }, null, 2) + '\n');

  console.log('\nAufgenommen: ' + ziel);
  console.log('Testbild:    npx tsx scripts/kompo-nachlauf.ts tools/proben/haendler/seat_kante_maske.png '
    + name + ' tools/proben/haendler/test_' + name + '.jpg');
})();
