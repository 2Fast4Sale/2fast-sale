/**
 * Hohlkehle statt Raum: ein gerechneter Studiohintergrund ohne Decke.
 *
 *   npx tsx scripts/sweep-probe.ts <maske.png> [ziel.jpg]
 *
 * ── Warum ──────────────────────────────────────────────────────────
 *
 * Fabian am 06.12.2026 ueber die eigenen Renders: "die waren alle mit
 * decke ich brauche ohne decke und die sahen gezeichnet aus."
 *
 * Beides stimmt. Nur ist die Antwort darauf nicht, fremde Bilder zu
 * nehmen, sondern WENIGER Raum zu bauen: Ein Raum mit Decke, Saeulen
 * und Kanten sieht gezeichnet aus, weil man an jeder Kante sieht, dass
 * sie gerechnet ist. Eine Hohlkehle hat keine Kanten -- nur einen
 * Verlauf, einen Boden und einen Lichtfleck. Daran ist nichts, was
 * falsch aussehen koennte.
 *
 * Genau so sieht auch der Hintergrund auf dem Referenzbild von
 * Piranha aus: helle Wand, zwei Lichtkegel, matter heller Boden,
 * keine Decke im Bild.
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { studioHintergrund, raumAusCode } from '../lib/studio/hintergrund';
import { komponieren, STANDARD } from '../lib/studio/kompositor';

const [maske, ziel = 'tools/proben/haendler/sweep.jpg'] = process.argv.slice(2);
if (!maske || !fs.existsSync(maske)) { console.error('Maske fehlt'); process.exit(1); }

(async () => {
  const breite = 1264, hoehe = 843;
  const spec = {
    ...raumAusCode('W02B02'),
    /* Keine Decke, keine Strahler, keine Ecke: nichts mit Kanten. */
    decke: 0,
    strahler: 0,
    strahlerStaerke: 0,
    ecke: null,
    horizont: 0.56,
    wandOben:  '#e9ebee',
    wandUnten: '#f3f4f6',
    bodenOben: '#d9dbde',
    bodenUnten:'#bfc2c6',
    lichtX: 0.5, lichtY: 0.34, lichtGroesse: 0.85, lichtStaerke: 0.42,
    bodenglanz: 0.10,
  };
  const hg = await studioHintergrund(spec as never, breite, hoehe);
  fs.writeFileSync('tools/proben/haendler/sweep_leer.jpg', hg);

  const bild = await komponieren(fs.readFileSync(maske), hg, {
    ...STANDARD, horizont: 0.5, wandlinie: 0.56, kameraHoehe: 1.5,
    brennweite: 50, spiegelungStaerke: 0.10,
  });
  fs.writeFileSync(ziel, bild.bild);
  console.log('leer:   tools/proben/haendler/sweep_leer.jpg');
  console.log('mit Auto: ' + ziel);
})();
