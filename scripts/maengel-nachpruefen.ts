/**
 * Nur die Maengelpruefung laufen lassen -- ohne ein neues Bild zu malen.
 *
 *   npx tsx scripts/maengel-nachpruefen.ts <original> <studiobild>
 *
 * Ein Gemini-Bild kostet Geld und rund zwei Minuten. Die Pruefung ist
 * ein Textmodell und kostet fast nichts. Wer an der Pruefung schraubt,
 * soll sie an einem Paar wiederholen koennen, das schon da ist.
 */
import fs from 'node:fs';
import { maengelVergleichen } from '../lib/studio/maengelPruefen';

try {
  for (const zeile of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = zeile.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
} catch { /* ohne Datei zaehlt nur die Umgebung */ }

const [a, b] = process.argv.slice(2);
if (!a || !b) { console.error('Aufruf: maengel-nachpruefen.ts <original> <studiobild>'); process.exit(1); }

(async () => {
  const start = Date.now();
  const bericht = await maengelVergleichen(fs.readFileSync(a), fs.readFileSync(b));
  if (!bericht) { console.error('Pruefung misslang -- kein Bericht.'); process.exit(1); }
  const zeig = (titel: string, liste: string[]) =>
    console.log('  ' + titel.padEnd(14) + (liste.length ? liste.join('; ') : 'keine'));
  console.log('Maengelpruefung (' + bericht.modell + '), ' + ((Date.now() - start) / 1000).toFixed(1) + ' s');
  zeig('gesehen:', bericht.gefunden);
  zeig('VERSCHWUNDEN:', bericht.verschwunden);
  zeig('HINZUGEKOMMEN:', bericht.hinzugekommen);
})();
