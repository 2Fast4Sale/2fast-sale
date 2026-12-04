/**
 * Die Eingangspruefung an echten Fotos messen.
 *
 *   npx tsx scripts/eingang-probe.ts <ordner-oder-foto> [...]
 *
 * Kostet nichts: Stufe 1 (Format) braucht nur die Metadaten.
 *
 * ── Wozu ───────────────────────────────────────────────────────────
 *
 * Eine Pruefung, die zu oft anschlaegt, ist schlimmer als keine: Dann
 * klickt der Haendler sie beim dritten Foto weg und sieht sie beim
 * zehnten nicht mehr, wo sie recht haette. Darum wird hier gezaehlt,
 * wie viele ganz normale Fotos durchfallen.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { formatPruefen } from '../lib/studio/eingangPruefen';

const ziele = process.argv.slice(2);
if (ziele.length === 0) { console.error('Aufruf: eingang-probe.ts <ordner-oder-foto> [...]'); process.exit(1); }

function fotosIn(p: string): string[] {
  if (!fs.existsSync(p)) return [];
  if (fs.statSync(p).isFile()) return [p];
  return fs.readdirSync(p)
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
    .map((f) => path.join(p, f));
}

(async () => {
  const fotos = ziele.flatMap(fotosIn);
  let durch = 0;
  const gefallen: string[] = [];

  for (const f of fotos) {
    /* EXIF-Drehung anwenden, sonst steht ein Querformat als Hochformat
       in den Metadaten. Genau dieser Fehler wuerde die Pruefung bei
       jedem zweiten Handyfoto falsch ausloesen. */
    const m = await sharp(await sharp(fs.readFileSync(f)).rotate().toBuffer()).metadata();
    const b = formatPruefen(m.width ?? 0, m.height ?? 0);
    if (b.tauglich) { durch++; continue; }
    gefallen.push(path.basename(f) + '  ' + m.width + 'x' + m.height + '  ' + b.maengel.map((x) => x.code).join(','));
  }

  console.log('Fotos geprueft:   ' + fotos.length);
  console.log('durchgelassen:    ' + durch);
  console.log('beanstandet:      ' + gefallen.length
    + (fotos.length ? '  (' + Math.round((gefallen.length / fotos.length) * 100) + ' %)' : ''));
  for (const g of gefallen) console.log('  ' + g);
})();
