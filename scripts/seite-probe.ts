/**
 * Erkennt das lesende Modell eine Spiegelung?
 *
 *   npx tsx scripts/seite-probe.ts
 *
 * Fuenf Laeufe am selben Haendlerfoto, zwei davon von Hand als
 * gespiegelt bestimmt. Kostet ein paar Cent, malt kein Bild.
 */
import fs from 'node:fs';
import { seiteVergleichen } from '../lib/studio/seitePruefen';

try {
  for (const zeile of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = zeile.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
} catch { /* ohne Datei zaehlt nur die Umgebung */ }

const ORIGINAL = 'tools/proben/haendler/mercedes_e_original.webp';
const FAELLE: { datei: string; gespiegelt: boolean }[] = [
  { datei: 'tools/proben/haendler/mercedes_e_lauf1.jpg', gespiegelt: true  },
  { datei: 'tools/proben/haendler/mercedes_e_lauf2.jpg', gespiegelt: false },
  { datei: 'tools/proben/haendler/mercedes_e_lauf3.jpg', gespiegelt: false },
  { datei: 'tools/proben/haendler/mercedes_e_lauf4.jpg', gespiegelt: true  },
  { datei: 'tools/proben/haendler/mercedes_e_lauf5.jpg', gespiegelt: false },
];

(async () => {
  const foto = fs.readFileSync(ORIGINAL);
  let durch = 0;
  for (const f of FAELLE) {
    if (!fs.existsSync(f.datei)) { console.log('  fehlt: ' + f.datei); continue; }
    const b = await seiteVergleichen(foto, fs.readFileSync(f.datei));
    const name = f.datei.replace(/.*lauf/, 'Lauf ').replace('.jpg', '');
    if (!b) { durch++; console.log('  FEHL ' + name + ': keine Antwort'); continue; }
    const sagtGespiegelt = !b.gleich;
    const ok = sagtGespiegelt === f.gespiegelt;
    if (!ok) durch++;
    console.log('  ' + (ok ? 'OK  ' : 'FEHL') + ' ' + name
      + '  Foto: ' + b.original.padEnd(7) + ' Studio: ' + b.ergebnis.padEnd(7)
      + ' -> ' + (sagtGespiegelt ? 'gespiegelt' : 'gleich').padEnd(11)
      + ' von Hand: ' + (f.gespiegelt ? 'GESPIEGELT' : 'richtig'));
  }
  console.log('');
  if (durch > 0) { console.log(durch + ' von ' + FAELLE.length + ' falsch.'); process.exit(1); }
  console.log('Bestanden.');
})();
