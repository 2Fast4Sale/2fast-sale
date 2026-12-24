/**
 * Die Maske einmal mit und einmal ohne Lochschliessung zusammensetzen,
 * damit man den Unterschied sieht statt ihn zu zaehlen.
 *
 *   npx tsx scripts/loecher-bild.ts <freistellung.png> <ziel.png>
 */
import sharp from 'sharp';
import { loecherSchliessen } from '../lib/studio/maskenloecher';

async function main() {
  const quelle = process.argv[2] ?? 'tools/proben/haendler/seat_kante_maske.png';
  const ziel = process.argv[3] ?? 'tools/proben/haendler/seat_maske_geschlossen.png';

  const { data, info } = await sharp(quelle).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const breite = info.width, hoehe = info.height, punkte = breite * hoehe;

  const maske = new Uint8Array(punkte);
  const original = new Uint8Array(punkte * 3);
  for (let p = 0, q = 0, o = 0; p < punkte; p++, q += 4, o += 3) {
    maske[p] = data[q + 3] > 127 ? 255 : 0;
    original[o] = data[q]; original[o + 1] = data[q + 1]; original[o + 2] = data[q + 2];
  }

  const b = loecherSchliessen(maske, original, breite, hoehe);
  console.log(`geschlossen ${b.geschlossen} von ${b.gefunden}, ${b.punkte} Punkte, offen ${b.offen}`);

  const raus = Buffer.alloc(punkte * 4);
  for (let p = 0, q = 0, o = 0; p < punkte; p++, q += 4, o += 3) {
    raus[q] = original[o]; raus[q + 1] = original[o + 1]; raus[q + 2] = original[o + 2];
    // Weiche Kante des Originals behalten, wo nichts geschlossen wurde.
    raus[q + 3] = maske[p] === 255 ? Math.max(data[q + 3], 255) : data[q + 3];
  }
  await sharp(raus, { raw: { width: breite, height: hoehe, channels: 4 } }).png().toFile(ziel);
  console.log('geschrieben: ' + ziel);
}
main().catch((f) => { console.error(f); process.exit(1); });
