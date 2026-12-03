/**
 * Weg 2: ausschneiden statt neu malen.
 *
 *   npx tsx scripts/ausschnitt-lauf.ts <foto> [raum] [ziel.jpg]
 *
 * ── Warum dieser Weg ───────────────────────────────────────────────
 *
 * Fabian am 03.12.2026: "ich will ja nicht das das auto neugemalt wird,
 * nur hintergrund wechseln."
 *
 * Gemini bekommt hier nur EINE Aufgabe: sagen, welche Bildpunkte zum
 * Fahrzeug gehoeren (alles andere Magenta). Die FARBE kommt aus dem
 * Originalfoto, Punkt fuer Punkt. Danach stellt komponieren() das
 * Fahrzeug mit den Kameradaten des Raums auf den Boden.
 *
 * Damit kann das Auto nicht gespiegelt werden, keinen Rost bekommen
 * und keinen Dreck verlieren -- es sind dieselben Bildpunkte.
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { freistellenMitGemini, freistellGrund } from '../lib/studio/geminiFreisteller';
import { komponieren, STANDARD } from '../lib/studio/kompositor';
import { raum, raumBild } from '../lib/studio/raeume';
import { kennzeichenAufServerFinden } from '../lib/studio/kennzeichenModell';

try {
  for (const zeile of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = zeile.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
} catch { /* ohne Datei zaehlt nur die Umgebung */ }

const [foto, raumName = 'galerie_dunkel', ziel = 'tools/proben/haendler/ausschnitt.jpg'] = process.argv.slice(2);
if (!foto || !fs.existsSync(foto)) { console.error('Foto fehlt'); process.exit(1); }

(async () => {
  const start = Date.now();
  const halle = raum(raumName);
  if (!halle) { console.error('Raum nicht gefunden: ' + raumName); process.exit(1); }

  /* EXIF-Drehung anwenden, sonst steht das Auto auf der Nase. */
  const quelle = await sharp(fs.readFileSync(foto)).rotate().jpeg({ quality: 95 }).toBuffer();
  const vorher = await kennzeichenAufServerFinden(quelle);
  console.log('Kennzeichen im Foto:  ' + (vorher === 'keins' ? 'keins' : vorher ? 'gefunden' : 'nicht geprueft'));

  const frei = await freistellenMitGemini(quelle, (n) => console.log('Bilder bei Google: ' + n));
  if (!frei) { console.error('Freistellen misslang: ' + freistellGrund()); process.exit(1); }

  fs.writeFileSync('tools/proben/haendler/maske_frei.png', frei);
  const zielBreite = 1264, zielHoehe = 843;
  const hg = await sharp(raumBild(halle))
    .resize(zielBreite, zielHoehe, { fit: 'cover', position: 'centre' })
    .jpeg({ quality: 92 }).toBuffer();

  const bild = await komponieren(frei, hg, {
    ...STANDARD,
    horizont: halle.horizont,
    kameraHoehe: halle.kameraHoehe,
    brennweite: halle.brennweite,
    spiegelungStaerke: halle.bodenglanz,
  });
  fs.writeFileSync(ziel, bild.bild);
  console.log('Dauer:                ' + ((Date.now() - start) / 1000).toFixed(1) + ' s');
  console.log('Datei:                ' + ziel);
})();
