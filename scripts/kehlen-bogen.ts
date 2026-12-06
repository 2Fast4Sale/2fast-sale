/**
 * Kontaktbogen: EIN Fahrzeug in allen Hohlkehlen.
 *
 *   npx tsx scripts/kehlen-bogen.ts <maske.png> [ziel.jpg]
 *
 * Kostet nichts -- die Freistellung ist schon da, es wird nur
 * komponiert. Sinn: Die Wahl des Hintergrunds haengt an der
 * Fahrzeugfarbe, und das sieht man erst nebeneinander.
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { komponieren, STANDARD } from '../lib/studio/kompositor';
import { raeume, raumBild } from '../lib/studio/raeume';

const [maske, ziel = 'tools/proben/haendler/kehlen_bogen.jpg'] = process.argv.slice(2);
if (!maske || !fs.existsSync(maske)) { console.error('Maske fehlt'); process.exit(1); }

const ZB = 632, ZH = 421, SPALTEN = 4, LUECKE = 8;

(async () => {
  const frei = fs.readFileSync(maske);
  const liste = raeume();
  const teile: sharp.OverlayOptions[] = [];
  const zeilen = Math.ceil(liste.length / SPALTEN);

  for (let i = 0; i < liste.length; i++) {
    const r = liste[i];
    const hg = await sharp(raumBild(r)).resize(ZB, ZH, { fit: 'cover', position: 'centre' }).jpeg({ quality: 92 }).toBuffer();
    const e = await komponieren(frei, hg, {
      ...STANDARD, horizont: r.horizont, wandlinie: r.wandlinie,
      kameraHoehe: r.kameraHoehe, brennweite: r.brennweite, spiegelungStaerke: r.bodenglanz,
    });
    /* Name ins Bild, sonst weiss man beim Aussuchen nicht, welcher es war. */
    const schrift = Buffer.from(
      `<svg width="${ZB}" height="28"><rect width="${ZB}" height="28" fill="#000" opacity="0.55"/>`
      + `<text x="8" y="19" font-family="Arial" font-size="14" fill="#fff">${r.name}</text></svg>`);
    const kachel = await sharp(e.bild).composite([{ input: schrift, top: ZH - 28, left: 0 }]).jpeg({ quality: 90 }).toBuffer();
    teile.push({ input: kachel, left: (i % SPALTEN) * (ZB + LUECKE), top: Math.floor(i / SPALTEN) * (ZH + LUECKE) });
    console.log(r.name);
  }

  await sharp({ create: {
    width: SPALTEN * (ZB + LUECKE) - LUECKE, height: zeilen * (ZH + LUECKE) - LUECKE,
    channels: 3, background: '#ffffff' } })
    .composite(teile).jpeg({ quality: 88 }).toFile(ziel);
  console.log('\n' + liste.length + ' Kacheln -> ' + ziel);
})();
