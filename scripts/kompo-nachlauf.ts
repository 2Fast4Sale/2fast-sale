/**
 * Komposition aus einer BEREITS gespeicherten Freistellung neu rechnen.
 *
 *   npx tsx scripts/kompo-nachlauf.ts <maske.png> [raum] [ziel.jpg]
 *
 * Kostet nichts: Gemini wird nicht gefragt. Das ist der Sinn -- am
 * Schatten und an der Platzierung laesst sich so oft probieren, wie
 * noetig, ohne je ein Bild zu bezahlen. Die Freistellung selbst
 * aendert sich dabei nicht, die Bildpunkte bleiben die des Haendlers.
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { komponieren, STANDARD, radaufstand } from '../lib/studio/kompositor';
import { raum, raumBild } from '../lib/studio/raeume';

const [maske, raumName = 'galerie_dunkel', ziel = 'tools/proben/haendler/kompo.jpg'] = process.argv.slice(2);
if (!maske || !fs.existsSync(maske)) { console.error('Maske fehlt'); process.exit(1); }

(async () => {
  const halle = raum(raumName);
  if (!halle) { console.error('Raum unbekannt'); process.exit(1); }
  const frei = fs.readFileSync(maske);
  const m = await sharp(frei).metadata();
  const k = await radaufstand(frei, m.width!, m.height!);
  if (k) {
    console.log('Raeder: x=' + k.radA + ' y=' + k.unten[k.radA] + '  |  x=' + k.radB + ' y=' + k.unten[k.radB]);
    console.log('Standlinie steil: ' + (k.steil ? 'JA -- Schatten folgt der Unterkante' : 'nein -- Gerade'));
  }
  const hg = await sharp(raumBild(halle)).resize(1264, 843, { fit: 'cover', position: 'centre' }).jpeg({ quality: 92 }).toBuffer();
  const bild = await komponieren(frei, hg, {
    ...STANDARD, horizont: halle.horizont, kameraHoehe: halle.kameraHoehe,
    brennweite: halle.brennweite, spiegelungStaerke: halle.bodenglanz,
  });
  fs.writeFileSync(ziel, bild.bild);
  console.log('Datei: ' + ziel);
})();
