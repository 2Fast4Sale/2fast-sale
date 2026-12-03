/**
 * Findet der Kennzeichen-Erkenner das, was er finden soll -- und laesst
 * er in Ruhe, was keins ist?
 *
 *   npx tsx scripts/kennzeichen-probe-bilder.ts
 *
 * Kostet nichts, ruft niemanden: Das Modell laeuft auf dieser Maschine.
 *
 * Der Fall, der das ausgeloest hat: Gemini malt an Fahrzeuge ohne
 * Kennzeichen ein LEERES Schild. Findet der Erkenner es nicht, bleibt
 * ein erfundenes Schild im Inserat stehen.
 */
import fs from 'node:fs';
import { kennzeichenAufServerFinden } from '../lib/studio/kennzeichenModell';

interface Fall { bild: string; erwartet: 'schild' | 'keins'; warum: string; }

const FAELLE: Fall[] = [
  { bild: 'tools/proben/haendler/mercedes_e_lauf5.jpg', erwartet: 'schild',
    warum: 'leeres Schild, das Gemini dazugemalt hat' },
  { bild: 'tools/proben/haendler/mercedes_e_lauf3.jpg', erwartet: 'schild',
    warum: 'ebenso, anderer Lauf' },
  { bild: 'tools/proben/kennzeichen_test.jpg', erwartet: 'schild',
    warum: 'echtes Kennzeichen mit Schrift' },
  { bild: 'tools/proben/haendler/mercedes_e_original.webp', erwartet: 'keins',
    warum: 'Fahrzeug hat vorne kein Kennzeichen' },
];

(async () => {
  let durch = 0;
  for (const f of FAELLE) {
    if (!fs.existsSync(f.bild)) { console.log('  ???? fehlt: ' + f.bild); continue; }
    const r = await kennzeichenAufServerFinden(fs.readFileSync(f.bild));
    const hat = r !== null && r !== 'keins';
    const soll = f.erwartet === 'schild';
    const wo = hat ? `x ${r.x0.toFixed(2)}-${r.x1.toFixed(2)} y ${r.y0.toFixed(2)}-${r.y1.toFixed(2)}` : String(r);
    if (hat === soll) console.log('  OK   ' + f.warum.padEnd(42) + wo);
    else { durch++; console.log('  FEHL ' + f.warum.padEnd(42) + wo + '   erwartet: ' + f.erwartet); }
  }
  console.log('');
  if (durch > 0) { console.log(durch + ' Faelle durchgefallen.'); process.exit(1); }
  console.log('Bestanden.');
})();
