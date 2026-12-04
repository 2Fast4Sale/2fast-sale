/**
 * Nahaufnahme-Komposition aus einer gespeicherten Freistellung neu
 * rechnen -- ohne Gemini, also kostenlos.
 *
 *   npx tsx scripts/nah-nachlauf.ts <maske.png> [raum] [ziel.jpg]
 */
import fs from 'node:fs';
import { nahaufnahmePruefen, hintergrundTauschen } from '../lib/studio/nahaufnahme';
import { raum, raumBild } from '../lib/studio/raeume';

const [maske, raumName = 'galerie_waben', ziel = 'tools/proben/haendler/nah_neu.jpg'] = process.argv.slice(2);
if (!maske || !fs.existsSync(maske)) { console.error('Maske fehlt'); process.exit(1); }

(async () => {
  const halle = raum(raumName);
  if (!halle) { console.error('Raum unbekannt'); process.exit(1); }
  const frei = fs.readFileSync(maske);
  const n = await nahaufnahmePruefen(frei);
  console.log((n.anteil * 100).toFixed(1) + ' %, ' + n.raender + ' Raender -> '
    + (n.nah ? 'Nahaufnahme' : 'ganzes Fahrzeug'));
  fs.writeFileSync(ziel, await hintergrundTauschen(frei, raumBild(halle)));
  console.log('Datei: ' + ziel);
})();
