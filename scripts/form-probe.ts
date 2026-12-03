/**
 * Laesst sich ein unbrauchbares Studiobild an der FORM des Fahrzeugs
 * erkennen?
 *
 *   npx tsx scripts/form-probe.ts
 *
 * Kostet nichts: nur das Fahrzeugmodell auf dieser Maschine.
 *
 * ── Die Idee ───────────────────────────────────────────────────────
 *
 * Dasselbe Auto aus demselben Winkel hat immer dasselbe Verhaeltnis
 * von Breite zu Hoehe. Zeichnet Gemini eine gestreckte Limousine mit
 * vier Tueren statt der zwei sichtbaren, aendert sich dieses
 * Verhaeltnis deutlich -- und zwar messbar, ohne Modell, das raet.
 *
 * Gemessen wird der Fahrzeugkasten im Originalfoto und im Ergebnis,
 * jeweils in Bildpunkten.
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { fahrzeugKastenFinden } from '../lib/studio/kennzeichenModell';

const ORIGINAL = 'tools/proben/haendler/mercedes_e_original.webp';

/** Von Hand beurteilt, nachdem jedes Bild angesehen wurde. */
const BILDER: { datei: string; brauchbar: boolean; was: string }[] = [
  { datei: 'mercedes_e_lauf1.jpg', brauchbar: false, was: 'gespiegelt' },
  { datei: 'mercedes_e_lauf2.jpg', brauchbar: true,  was: 'gut' },
  { datei: 'mercedes_e_lauf3.jpg', brauchbar: true,  was: 'gut, Raum eng' },
  { datei: 'mercedes_e_lauf4.jpg', brauchbar: false, was: 'gespiegelt, Rost erfunden' },
  { datei: 'mercedes_e_lauf5.jpg', brauchbar: true,  was: 'gut' },
  { datei: 'serie_1.jpg',          brauchbar: false, was: 'gespiegelt und zur Limousine gestreckt' },
  { datei: 'serie_2.jpg',          brauchbar: true,  was: 'gut' },
  { datei: 'serie_3.jpg',          brauchbar: false, was: 'Karosserie verzogen, sitzt zu tief' },
];

async function kasten(pfad: string) {
  const bild = fs.readFileSync(pfad);
  const k = await fahrzeugKastenFinden(bild);
  if (!k || k === 'keins') return null;
  const m = await sharp(bild).metadata();
  const b = (k.x1 - k.x0) * (m.width ?? 1);
  const h = (k.y1 - k.y0) * (m.height ?? 1);
  return { verhaeltnis: b / h, anteilBreite: k.x1 - k.x0, x0: k.x0, x1: k.x1, y1: k.y1 };
}

(async () => {
  const o = await kasten(ORIGINAL);
  if (!o) { console.error('Im Originalfoto kein Fahrzeug gefunden.'); process.exit(1); }
  console.log('Original: Breite/Hoehe = ' + o.verhaeltnis.toFixed(2));
  console.log('');
  console.log('  Datei              B/H    Abw.    Rand   von Hand');
  const zeilen: { abw: number; gut: boolean }[] = [];
  for (const b of BILDER) {
    const pfad = 'tools/proben/haendler/' + b.datei;
    if (!fs.existsSync(pfad)) { console.log('  fehlt: ' + b.datei); continue; }
    const k = await kasten(pfad);
    if (!k) { console.log('  ' + b.datei.padEnd(20) + 'kein Fahrzeug gefunden'); continue; }
    const abw = k.verhaeltnis / o.verhaeltnis - 1;
    /* Beruehrt das Fahrzeug den Bildrand? Dann ist etwas abgeschnitten. */
    const rand = k.x0 < 0.01 || k.x1 > 0.99 || k.y1 > 0.99;
    console.log('  ' + b.datei.padEnd(20)
      + k.verhaeltnis.toFixed(2) + '  '
      + (abw >= 0 ? '+' : '') + (abw * 100).toFixed(0).padStart(3) + ' %  '
      + (rand ? 'JA ' : '-- ') + '   '
      + (b.brauchbar ? 'gut' : 'SCHLECHT') + ' (' + b.was + ')');
    zeilen.push({ abw: Math.abs(abw), gut: b.brauchbar });
  }
  const gut = zeilen.filter((z) => z.gut).map((z) => z.abw);
  const schlecht = zeilen.filter((z) => !z.gut).map((z) => z.abw);
  console.log('');
  console.log('  gut:      Abweichung bis ' + (Math.max(...gut) * 100).toFixed(0) + ' %');
  console.log('  schlecht: Abweichung ab  ' + (Math.min(...schlecht) * 100).toFixed(0) + ' %');
  if (Math.max(...gut) < Math.min(...schlecht)) {
    console.log('');
    console.log('Bestanden: Die Form trennt gut von schlecht.');
  } else {
    console.log('');
    console.log('Die Form allein trennt nicht.');
    process.exit(1);
  }
})();

/*
 * ── Gemessen am 03.12.2026: trennt nicht ──────────────────────────
 *
 *   Original B/H 1,55 (hochkant, Auto diagonal, vorne rechts
 *   angeschnitten)
 *
 *   gut      lauf2 +32 %  lauf3 +37 %  lauf5 +20 %  serie_2 +38 %
 *   schlecht lauf1 +15 %  lauf4 +36 %  serie_1 +35 %  serie_3 +21 %
 *
 * Die Gruppen liegen ineinander. Der Grund ist der Vergleichswert
 * selbst: Auf dem hochkanten Haendlerfoto steht das Auto schraeg und
 * ist am Rand angeschnitten, also sagt sein Kasten nichts darueber,
 * wie breit das Fahrzeug wirklich ist.
 *
 * Damit ist dies die VIERTE automatische Pruefung, die an diesen acht
 * Bildern scheitert -- nach Anweisung, Spiegelbild-Aehnlichkeit und
 * lesendem Modell.
 *
 * Was daraus folgt, steht in docs/plan.md: Nicht das Ergebnis pruefen,
 * sondern das EINGANGSFOTO. Ein gerade aufgenommenes Querformat mit
 * vollstaendigem Fahrzeug laesst dem Modell nichts zu erfinden.
 */
