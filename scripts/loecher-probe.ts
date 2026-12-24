/**
 * Probe für loecherSchliessen().
 *
 * Zwei Fragen, und die zweite ist die wichtigere:
 *
 * 1. Schliesst es die Loecher, die am 24.12.2026 aufgetreten sind --
 *    vier Flecken in der Windschutzscheibe, eine Sichel in der
 *    Radmitte?
 * 2. Laesst es die ECHTEN Luecken in Ruhe? Zwischen den Speichen
 *    sieht man wirklich hindurch. Wuerden die mitgeschlossen, stuende
 *    dort der alte Hintergrund im fertigen Bild -- genau der
 *    Kopfsteinpflaster-Fleck, der bei dem fremden Golf unter dem
 *    Hinterrad klebt. Ein Verfahren, das Frage 1 loest und Frage 2
 *    verdirbt, ist kein Fortschritt.
 *
 * Gelaufen wird gegen eine gespeicherte, als gut befundene
 * Freistellung. Dort darf nichts oder fast nichts geschlossen werden.
 * Danach werden die beiden Loecher kuenstlich hineingestanzt, und
 * dann muessen sie weg sein.
 *
 *   npx tsx scripts/loecher-probe.ts tools/proben/haendler/seat_kante_maske.png
 */
import sharp from 'sharp';
import { loecherSchliessen } from '../lib/studio/maskenloecher';

async function main() {
  const weg = process.argv[2] ?? 'tools/proben/haendler/seat_kante_maske.png';

  const { data, info } = await sharp(weg).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const breite = info.width, hoehe = info.height, punkte = breite * hoehe;
  console.log(`${weg}  ${breite}x${hoehe}\n`);

  const bauen = () => {
    const maske = new Uint8Array(punkte);
    const original = new Uint8Array(punkte * 3);
    for (let p = 0, q = 0, o = 0; p < punkte; p++, q += 4, o += 3) {
      maske[p] = data[q + 3] > 127 ? 255 : 0;
      original[o] = data[q]; original[o + 1] = data[q + 1]; original[o + 2] = data[q + 2];
    }
    return { maske, original };
  };

  // ── Frage 2 zuerst: tut es der guten Maske weh? ──────────────────
  {
    const { maske, original } = bauen();
    let vorher = 0;
    for (let p = 0; p < punkte; p++) if (maske[p] !== 0) vorher++;
    const b = loecherSchliessen(maske, original, breite, hoehe);
    console.log('An der gespeicherten, guten Maske:');
    console.log(`  eingeschlossene Flecken gefunden: ${b.gefunden}`);
    console.log(`  davon geschlossen:                ${b.geschlossen}  (${b.punkte} Punkte = ${(b.punkte / vorher * 100).toFixed(3)} % des Fahrzeugs)`);
    console.log(`  offen gelassen:                   ${b.offen}`);
    for (const z of b.zeilen) console.log('    ' + z);
    console.log();
  }

  // ── Frage 1: die beiden Loecher vom 24.12. hineinstanzen ─────────
  {
    const { maske, original } = bauen();
    const markiert = new Uint8Array(punkte);

    /*
     * Die Loecher werden relativ zum FAHRZEUG gestanzt, nicht relativ
     * zum Bild. Erster Anlauf hatte die Anteile aus dem fertigen
     * Kompositbild genommen -- dort steht der Wagen aber ganz anders
     * im Rahmen als in der hochkant aufgenommenen Freistellung. Drei
     * von vier Stanzungen trafen Hintergrund und zaehlten 0 Punkte.
     */
    let bxMin = breite, bxMax = 0, byMin = hoehe, byMax = 0;
    for (let p = 0; p < punkte; p++) {
      if (maske[p] === 0) continue;
      const x = p % breite, y = (p - x) / breite;
      if (x < bxMin) bxMin = x; if (x > bxMax) bxMax = x;
      if (y < byMin) byMin = y; if (y > byMax) byMax = y;
    }
    const fB = bxMax - bxMin, fH = byMax - byMin;
    console.log(`  Fahrzeug im Bild: ${bxMin}..${bxMax} / ${byMin}..${byMax}  (${fB}x${fH})`);

    // Lage im Fahrzeug, nicht im Bild.
    const stanzen = (name: string, mx: number, my: number, rx: number, ry: number) => {
      let n = 0;
      const cx = bxMin + mx * fB, cy = byMin + my * fH, ax = rx * fB, ay = ry * fH;
      for (let y = Math.max(0, Math.round(cy - ay)); y < Math.min(hoehe, Math.round(cy + ay)); y++) {
        for (let x = Math.max(0, Math.round(cx - ax)); x < Math.min(breite, Math.round(cx + ax)); x++) {
          const dx = (x - cx) / ax, dy = (y - cy) / ay;
          if (dx * dx + dy * dy > 1) continue;
          const p = y * breite + x;
          if (maske[p] === 0) continue;
          maske[p] = 0; markiert[p] = 1; n++;
        }
      }
      console.log(`  gestanzt: ${name}, ${n} Punkte`);
      return n;
    };

    console.log('Kuenstliche Loecher an den Stellen vom 24.12.2026:');
    const gestanzt =
      stanzen('Windschutzscheibe links',  0.42, 0.30, 0.035, 0.022) +
      stanzen('Windschutzscheibe mitte',  0.52, 0.33, 0.030, 0.020) +
      stanzen('Windschutzscheibe rechts', 0.63, 0.31, 0.040, 0.018) +
      stanzen('Radmitte vorn',            0.40, 0.72, 0.028, 0.030);

    const b = loecherSchliessen(maske, original, breite, hoehe);

    /*
     * Nur die GESTANZTEN Punkte zaehlen, nicht alles, was der Lauf
     * geschlossen hat. Der erste Anlauf dieser Probe hat b.punkte
     * gegen die gestanzte Flaeche gehalten -- darin steckten aber die
     * 2519 Punkte, die schon an der guten Maske geschlossen werden.
     * Die Zahl war dadurch wertlos.
     */
    let wiederZu = 0;
    for (let p = 0; p < punkte; p++) if (markiert[p] === 1 && maske[p] === 255) wiederZu++;

    console.log(`\n  gefunden:     ${b.gefunden}`);
    console.log(`  geschlossen:  ${b.geschlossen}`);
    console.log(`  offen:        ${b.offen}`);
    for (const z of b.zeilen) console.log('    ' + z);

    const quote = gestanzt > 0 ? wiederZu / gestanzt : 0;
    console.log(`\n  ${quote >= 0.95 ? 'BESTANDEN' : 'DURCHGEFALLEN'}: ${wiederZu} von ${gestanzt} gestanzten Punkten wieder geschlossen (${(quote * 100).toFixed(1)} %).`);
  }
}

main().catch((f) => { console.error(f); process.exit(1); });
