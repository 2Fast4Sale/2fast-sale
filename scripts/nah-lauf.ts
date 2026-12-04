/**
 * Nahaufnahme-Weg an einem Foto messen.
 *
 *   npx tsx scripts/nah-lauf.ts <foto> [raum] [ziel.jpg]
 *
 * Freistellen mit Gemini, dann pruefen, ob es eine Nahaufnahme ist,
 * und nur den Hintergrund tauschen -- ohne zu skalieren, zu
 * verschieben oder einen Schatten zu rechnen.
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { freistellenMitGemini, freistellGrund } from '../lib/studio/geminiFreisteller';
import { nahaufnahmePruefen, hintergrundTauschen } from '../lib/studio/nahaufnahme';
import { raum, raumBild } from '../lib/studio/raeume';

try {
  for (const zeile of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = zeile.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
} catch { /* ohne Datei zaehlt nur die Umgebung */ }

const [foto, raumName = 'galerie_dunkel', ziel = 'tools/proben/haendler/nah.jpg'] = process.argv.slice(2);
if (!foto || !fs.existsSync(foto)) { console.error('Foto fehlt'); process.exit(1); }

(async () => {
  const halle = raum(raumName);
  if (!halle) { console.error('Raum unbekannt'); process.exit(1); }
  const quelle = await sharp(fs.readFileSync(foto)).rotate().jpeg({ quality: 95 }).toBuffer();
  const frei = await freistellenMitGemini(quelle, (n) => console.log('Bilder bei Google: ' + n));
  if (!frei) { console.error('Freistellen misslang: ' + freistellGrund()); process.exit(1); }

  /* Freistellung mitspeichern: Jeder weitere Versuch am Hintergrund
     kostet dann nichts mehr. Ohne das war beim ersten Nachbessern
     wieder eine Gemini-Anfrage faellig, obwohl sich nur die
     Unschaerfe geaendert hat. */
  const maske = ziel.replace(/\.jpe?g$/i, '') + '_maske.png';
  fs.writeFileSync(maske, frei);
  console.log('Maske:            ' + maske);

  const nah = await nahaufnahmePruefen(frei);
  console.log('Flaechenanteil:   ' + (nah.anteil * 100).toFixed(1) + ' %');
  console.log('Beruehrte Raender:' + nah.raender);
  console.log('Nahaufnahme:      ' + (nah.nah ? 'JA -- nur Hintergrund tauschen' : 'nein'));
  if (!nah.nah) { console.log('Der normale Weg waere hier richtig.'); }

  fs.writeFileSync(ziel, await hintergrundTauschen(frei, raumBild(halle)));
  console.log('Datei:            ' + ziel);
})();
