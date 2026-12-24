/**
 * Decke kleiner machen — fuer alle Raeume in public/backgrounds/raum.
 *
 * Fabian am 24.12.2026: "mache bei allen bilder die decke weg oder
 * klein sonst sieht es so aus".
 *
 * Warum nicht einfach oben abschneiden:
 * Schneidet man nur den oberen Rand weg, wird das Bild immer breiter
 * im Verhaeltnis. Bei 1344x756 (16:9) und 22 % oben weg kaeme 1344x590
 * heraus, also 2,28:1. mobile.de und AutoScout24 stellen Bilder in
 * 4:3 oder 16:9 dar und legen alles, was breiter ist, mit schwarzen
 * Balken aus. Das Fahrzeug wuerde auf der Inseratsseite kleiner, nicht
 * groesser -- das Gegenteil von dem, was gewollt ist.
 *
 * Darum: unten-mittig hineinzoomen. Es wird ein Fenster mit genau dem
 * gleichen Seitenverhaeltnis ausgeschnitten, unten buendig (der Boden
 * bleibt vollstaendig) und waagerecht mittig, und danach wieder auf
 * die alte Groesse gebracht. Ergebnis: gleiche Masze, gleiches
 * Verhaeltnis, weniger Decke, Fahrzeug groesser im Rahmen.
 *
 * Die Wandlinie verschiebt sich dabei und wird mitgerechnet:
 *   neu = (alt * hoehe - oben) / (hoehe - oben)
 *
 * Doppelt anwenden wuerde doppelt zoomen. Darum traegt das JSON
 * hinterher `deckeGekuerzt` -- Raeume mit diesem Feld werden
 * uebersprungen, ausser man gibt --nochmal an.
 *
 * Aufruf:
 *   npx tsx scripts/decke-kuerzen.ts            (0,22, alle offenen)
 *   npx tsx scripts/decke-kuerzen.ts 0.30       (staerker)
 *   npx tsx scripts/decke-kuerzen.ts 0.22 --nochmal
 */
import sharp from 'sharp';
import { promises as fs } from 'fs';
import path from 'path';

const ORDNER = path.join(process.cwd(), 'public', 'backgrounds', 'raum');

async function main() {
  const argv = process.argv.slice(2);
  const nochmal = argv.includes('--nochmal');
  const anteil = Number(argv.find((a) => !a.startsWith('--')) ?? '0.22');

  if (!(anteil > 0 && anteil < 0.5)) {
    console.error('Anteil muss zwischen 0 und 0,5 liegen. Bekommen: ' + anteil);
    process.exit(1);
  }

  const dateien = (await fs.readdir(ORDNER)).filter((d) => d.endsWith('.json')).sort();
  if (dateien.length === 0) {
    console.error('Keine Raeume in ' + ORDNER);
    process.exit(1);
  }

  console.log(`Decke kuerzen um ${(anteil * 100).toFixed(0)} %, unten-mittig gezoomt.\n`);

  for (const name of dateien) {
    const jsonWeg = path.join(ORDNER, name);
    const bildWeg = jsonWeg.replace(/\.json$/, '.jpg');
    const daten = JSON.parse(await fs.readFile(jsonWeg, 'utf8'));

    if (daten.deckeGekuerzt && !nochmal) {
      console.log(`${name.padEnd(18)} uebersprungen (schon um ${(daten.deckeGekuerzt * 100).toFixed(0)} % gekuerzt)`);
      continue;
    }

    // Erst ganz einlesen. Gibt man sharp den Pfad, haelt es die Datei
    // offen und das Zurueckschreiben auf denselben Pfad schlaegt unter
    // Windows mit UNKNOWN/-4094 fehl.
    const quelle = await fs.readFile(bildWeg);
    const m = await sharp(quelle).metadata();
    const breite = m.width!;
    const hoehe = m.height!;

    // Fenster mit gleichem Verhaeltnis, unten buendig, waagerecht mittig.
    const neuHoehe = Math.round(hoehe * (1 - anteil));
    const neuBreite = Math.round(breite * (1 - anteil));
    const oben = hoehe - neuHoehe;
    const links = Math.round((breite - neuBreite) / 2);

    const wandAlt: number = daten.wandlinie;
    const wandNeu = (wandAlt * hoehe - oben) / neuHoehe;

    if (!(wandNeu > 0.3 && wandNeu < 0.9)) {
      console.log(`${name.padEnd(18)} ABGELEHNT: Wandlinie ruckt auf ${wandNeu.toFixed(4)} -- zu weit.`);
      continue;
    }

    const roh = await sharp(quelle)
      .extract({ left: links, top: oben, width: neuBreite, height: neuHoehe })
      .resize(breite, hoehe, { fit: 'fill' })
      .jpeg({ quality: 92 })
      .toBuffer();
    await fs.writeFile(bildWeg, roh);

    daten.wandlinie = Number(wandNeu.toFixed(4));
    daten.deckeGekuerzt = anteil;
    await fs.writeFile(jsonWeg, JSON.stringify(daten, null, 2) + '\n');

    console.log(
      `${name.padEnd(18)} oben ${String(oben).padStart(3)} px weg, ` +
      `Wandlinie ${wandAlt.toFixed(4)} -> ${wandNeu.toFixed(4)}`
    );
  }

  console.log('\nTestbilder:');
  for (const name of dateien) {
    const raum = name.replace(/\.json$/, '');
    console.log(`  npx tsx scripts/kompo-nachlauf.ts tools/proben/haendler/seat_kante_maske.png ${raum} tools/proben/haendler/test_${raum}.jpg`);
  }
}

main().catch((f) => {
  console.error(f);
  process.exit(1);
});
