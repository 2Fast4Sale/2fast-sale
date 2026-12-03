/**
 * Erkennt die Spiegelpruefung ein seitenverkehrtes Fahrzeug?
 *
 *   npx tsx scripts/spiegel-probe.ts
 *
 * Kostet nichts: Es laeuft nur das Fahrzeugmodell auf dieser Maschine,
 * kein Bild wird neu gemalt.
 *
 * Grundlage sind fuenf Laeufe am selben Haendlerfoto vom 02.12.2026.
 * Zwei davon kamen gespiegelt zurueck -- das ist bekannt, weil die
 * Bilder von Hand angesehen wurden.
 */
import fs from 'node:fs';
import { fahrzeugVergleich } from '../lib/studio/geminiStudio';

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
  console.log('  Lauf   gerade  verkehrt  Vorsprung  von Hand');
  const zeilen: { name: string; d: number; soll: boolean }[] = [];
  for (const f of FAELLE) {
    if (!fs.existsSync(f.datei)) { console.log('  fehlt: ' + f.datei); continue; }
    const v = await fahrzeugVergleich(foto, fs.readFileSync(f.datei));
    if (!v) { console.log('  ' + f.datei + ': kein Fahrzeug gefunden'); continue; }
    const d = v.gespiegelt - v.aehnlich;
    const name = f.datei.replace(/.*lauf/, 'Lauf ').replace('.jpg', '');
    console.log('  ' + name.padEnd(8)
      + v.aehnlich.toFixed(3) + '   ' + v.gespiegelt.toFixed(3) + '    '
      + (d >= 0 ? '+' : '') + d.toFixed(3) + '     '
      + (f.gespiegelt ? 'GESPIEGELT' : 'richtig'));
    zeilen.push({ name, d, soll: f.gespiegelt });
  }

  /* Taugt der Vorsprung als Entscheidung? Die schlechteste richtige
     Aufnahme muss unter der besten gespiegelten liegen, sonst gibt es
     keine Schwelle, die beide Seiten trennt. */
  const gespiegelt = zeilen.filter((z) => z.soll).map((z) => z.d);
  const richtig = zeilen.filter((z) => !z.soll).map((z) => z.d);
  console.log('');
  if (gespiegelt.length === 0 || richtig.length === 0) { console.log('Zu wenige Faelle.'); process.exit(1); }
  const schlechtesteGespiegelte = Math.min(...gespiegelt);
  const besteRichtige = Math.max(...richtig);
  console.log('  gespiegelt, kleinster Vorsprung: ' + schlechtesteGespiegelte.toFixed(3));
  console.log('  richtig,    groesster Vorsprung: ' + besteRichtige.toFixed(3));
  if (schlechtesteGespiegelte > besteRichtige) {
    const mitte = (schlechtesteGespiegelte + besteRichtige) / 2;
    console.log('');
    console.log('Bestanden. Die beiden Gruppen trennen sich; Schwelle in der Mitte: ' + mitte.toFixed(3));
  } else {
    console.log('');
    console.log('Durchgefallen: Die Gruppen ueberlappen. Dieser Wert kann nicht entscheiden.');
    process.exit(1);
  }
})();
