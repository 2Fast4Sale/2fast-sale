/**
 * Die Nahaufnahme-Erkennung an gespeicherten Freistellungen messen.
 *
 *   npx tsx scripts/nah-probe.ts <maske.png> [...]
 *
 * Kostet nichts. Sinn: Die Entscheidung "Nahaufnahme oder ganzes
 * Fahrzeug" steuert, ob das Auto an seiner Stelle bleibt oder in den
 * Raum gestellt wird. Faellt sie falsch, wird eine Tuer klein in eine
 * Halle gesetzt -- das sieht jeder sofort.
 *
 * Am 04.12.2026 lag die erste Schwelle (55 % Flaeche) genau zwischen
 * zwei Messungen DESSELBEN Fotos: 57,7 und 54,7. Seitdem traegt die
 * Zahl der beruehrten Bildraender die Entscheidung.
 */
import fs from 'node:fs';
import path from 'node:path';
import { nahaufnahmePruefen } from '../lib/studio/nahaufnahme';

const masken = process.argv.slice(2);
if (masken.length === 0) { console.error('Aufruf: nah-probe.ts <maske.png> [...]'); process.exit(1); }

(async () => {
  for (const m of masken) {
    if (!fs.existsSync(m)) { console.log(path.basename(m) + '  nicht gefunden'); continue; }
    const b = await nahaufnahmePruefen(fs.readFileSync(m));
    console.log(path.basename(m).padEnd(28)
      + (b.anteil * 100).toFixed(1).padStart(6) + ' %'
      + String(b.raender).padStart(4) + ' Raender   '
      + (b.nah ? 'NAH -- nur Hintergrund' : 'ganzes Fahrzeug'));
  }
})();
