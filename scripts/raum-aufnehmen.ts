/**
 * Einen fertigen Showroom in die Auswahl aufnehmen.
 *
 *   npx tsx scripts/raum-aufnehmen.ts <bild> <name> ["Titel"]
 *
 * Misst die Wand-Boden-Kante, legt Bild und .json nach
 * public/backgrounds/raum und setzt ein Testfahrzeug darauf.
 *
 * ── Warum gemessen und nicht geschaetzt ───────────────────────────
 *
 * Der Kompositor stellt das Fahrzeug auf eine waagerechte Standlinie
 * und rechnet den Schatten in Bodenkoordinaten. Beides haengt an
 * `wandlinie` und `horizont`. Liegt die Wandlinie zwei Prozent
 * daneben, schwebt das Auto oder es steckt im Boden.
 *
 * `horizont` laesst sich aus einem flachen Boden nicht ablesen. Er
 * steht deshalb auf 0,50 -- die Annahme "Kamera ohne Neigung". Das
 * ist eine Annahme und keine Messung, und sie steht hier, damit
 * niemand sie fuer eine haelt.
 *
 * ── Was abgelehnt wird ────────────────────────────────────────────
 *
 * Hochformat, und eine Wandlinie ausserhalb von 45 bis 72 Prozent.
 * Beides laesst sich nicht nachtraeglich geradebiegen.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const [quelle, name, titelArg] = process.argv.slice(2);
if (!quelle || !name) {
  console.error('Aufruf: raum-aufnehmen.ts <bild> <name> ["Titel"]');
  process.exit(1);
}
if (!fs.existsSync(quelle)) { console.error('Bild nicht gefunden: ' + quelle); process.exit(1); }

const ORDNER = 'public/backgrounds/raum';

(async () => {
  const roh = await sharp(fs.readFileSync(quelle)).rotate().toBuffer();
  const m = await sharp(roh).metadata();
  const b = m.width ?? 0, h = m.height ?? 0;
  console.log('Masze:      ' + b + 'x' + h + '  (' + (b / h).toFixed(2) + ':1)');

  if (h > b) { console.error('ABGELEHNT: Hochformat. Das Studiobild ist quer.'); process.exit(2); }
  if (b < 1264) console.log('HINWEIS:    nur ' + b + ' Punkte breit, das Studiobild ist 1264 -- wird hochskaliert.');

  /* Staerkste waagerechte Kante, auf eine Spalte eingedampft.
     Seitliche Deko faellt damit kaum ins Gewicht. */
  const spalte = await sharp(roh).grayscale().resize(1, h, { fit: 'fill' }).raw().toBuffer();

  /*
   * ── Die TIEFSTE starke Kante, nicht die staerkste ────────────────
   *
   * Erste Fassung nahm einfach die staerkste waagerechte Kante. Am
   * 22.12.2026 ist sie an einem Showroom mit dunkler Decke
   * danebengegriffen: Der Uebergang Decke/Wand bei y=235 war
   * kontrastreicher als der Uebergang Wand/Boden bei rund y=490, und
   * das Bild wurde mit "Wandlinie 0,3108" abgelehnt, obwohl es gut
   * ist.
   *
   * In einem Raum gibt es immer mehrere waagerechte Kanten --
   * Deckenkante, Wandfuss, Fugen im Boden. Die gesuchte ist nicht die
   * staerkste, sondern die TIEFSTE unter den starken: Unter dem
   * Wandfuss liegt nur noch Boden, und der hat keine so harte Kante.
   *
   * Darum: alle Kanten ueber 55 Prozent der staerksten sammeln, davon
   * die unterste nehmen.
   */
  /*
   * Gemessen wird nicht die Ableitung von Zeile zu Zeile, sondern der
   * Unterschied zweier BAENDER ober- und unterhalb von y.
   *
   * Grund: Am Showroom vom 22.12.2026 (Holzwand, Fensterfront) hatte
   * die Wand-Boden-Kante eine Ableitung von 1 bis 2, die Deckenkante
   * dagegen 25 -- der Uebergang zum Boden lief ueber mehrere Pixel
   * und war in der Helligkeit nur schwach. Ein Ein-Pixel-Detektor
   * findet so etwas nicht; ein Bandvergleich schon, weil er die
   * Stufe ueber zwoelf Prozent der Bildhoehe mittelt.
   */
  const band = Math.max(4, Math.round(h * 0.06));
  const mittel = (a: number, e: number) => {
    let s = 0, n = 0;
    for (let y = Math.max(0, a); y < Math.min(h, e); y++) { s += spalte[y]; n++; }
    return n ? s / n : 0;
  };
  const von = Math.round(h * 0.15), bis = Math.round(h * 0.85);
  const stufe = (y: number) => Math.abs(mittel(y, y + band) - mittel(y - band, y));

  const staerksteIn = (a: number, e: number) => {
    let besteY = -1, bestD = 0;
    for (let y = a; y < e; y++) { const d = stufe(y); if (d > bestD) { bestD = d; besteY = y; } }
    return { y: besteY, d: bestD };
  };

  /*
   * Erst die staerkste Stufe. Liegt sie ueber 45 Prozent der
   * Bildhoehe, ist sie nicht der Wandfuss, sondern die Deckenkante --
   * dann wird UNTERHALB davon noch einmal gesucht.
   *
   * Am Showroom mit dunkler Decke und Fensterfront (22.12.2026) war
   * die Deckenkante bei y=235 die staerkste Stufe und der Wandfuss
   * bei rund y=490 die zweitstaerkste. Ohne diesen zweiten Durchgang
   * wurde das Bild mit "Wandlinie 0,3108" abgelehnt, obwohl es gut
   * ist.
   *
   * Zwei Fassungen davor sind verworfen worden: "unterste Stufe ueber
   * 55 Prozent der staerksten" fand den schwachen Wandfuss nicht, und
   * mit 30 Prozent griff sie Bodenspiegelungen am unteren Bildrand --
   * dabei ist auch das vorher richtig gemessene Bild kaputtgegangen.
   * Zwei gemessene Fehlschlaege, deshalb steht es hier.
   */
  let { y: zeile, d: roh_d } = staerksteIn(von, bis);
  if (zeile / h < 0.45) {
    const zweiter = staerksteIn(zeile + band * 2, bis);
    if (zweiter.y > 0) { zeile = zweiter.y; roh_d = zweiter.d; }
  }
  let sprung = Math.round(roh_d);
  let wandlinie = zeile / h;

  /*
   * ── Wandlinie von Hand, viertes Argument ─────────────────────────
   *
   * Am 22.12.2026 sind vier Detektoren an EINEM Bild gescheitert
   * (Showroom mit dunkler Decke und Fensterfront, Wandfuss bei rund
   * 0,648):
   *
   *   Ableitung je Zeile, staerkste       -> 0,3108  (Deckenkante)
   *   unterste Kante ueber 55 Prozent     -> 0,3108  (dieselbe)
   *   Bandvergleich, unterste ueber 30 %  -> 0,8479  (Bodenspiegelung)
   *   Bandvergleich, zweiter Durchgang    -> 0,8161  (Bodenspiegelung)
   *   Texturwechsel glatt/fleckig         -> 0,3995  (daneben)
   *
   * Der Grund ist im Bild messbar: An der Wand-Boden-Kante betraegt
   * die Ableitung 1 bis 2, an der Deckenkante 25. Wand und Boden sind
   * dort fast gleich hell, und der Uebergang laeuft weich ueber
   * mehrere Pixel.
   *
   * Fuer einen Menschen ist die Linie in zwei Sekunden abgelesen. Ein
   * fuenfter Detektor waere Raten mit mehr Code. Deshalb: ansagen
   * duerfen, und im Log steht, dass der Wert abgelesen und nicht
   * gemessen wurde.
   */
  const vorgabe = process.argv[5];
  if (vorgabe !== undefined) {
    const v = Number(vorgabe);
    if (!Number.isFinite(v) || v <= 0 || v >= 1) {
      console.error('Vierter Wert muss die Wandlinie als Anteil sein, z. B. 0.648');
      process.exit(1);
    }
    console.log('Wandlinie:  gemessen ' + wandlinie.toFixed(4)
      + ', ABGELESEN ' + v.toFixed(4) + ' -- der abgelesene gilt.');
    wandlinie = v;
    zeile = Math.round(v * h);
    sprung = -1;
  }
  console.log('Wandlinie:  y=' + zeile + ' = ' + wandlinie.toFixed(4) + '  (Sprung ' + sprung + ')');
  if (sprung >= 0 && sprung < 8) console.log('HINWEIS:    schwacher Sprung -- Wand und Boden sind fast gleich hell, der Wert ist unsicher.');
  if (wandlinie < 0.45 || wandlinie > 0.72) {
    console.error('ABGELEHNT: Wandlinie liegt ausserhalb 0,45 bis 0,72. Das Fahrzeug bekommt keinen Platz.');
    process.exit(2);
  }

  /* Bodenglanz aus dem Bild: Wie stark schwankt die Helligkeit im
     Boden? Ein polierter Boden hat Lichtbaender, ein matter nicht. */
  const bodenRoh = await sharp(roh)
    .extract({ left: 0, top: zeile, width: b, height: h - zeile })
    .grayscale().resize(64, 32, { fit: 'fill' }).raw().toBuffer();
  let summe = 0; for (const v of bodenRoh) summe += v;
  const bodenMittel = summe / bodenRoh.length;
  let abw = 0; for (const v of bodenRoh) abw += (v - bodenMittel) ** 2;
  const streuung = Math.sqrt(abw / bodenRoh.length);
  const bodenglanz = Math.max(0.05, Math.min(0.26, Number((streuung / 110).toFixed(2))));
  console.log('Bodenglanz: ' + bodenglanz + '  (Streuung ' + streuung.toFixed(1) + ')');

  fs.mkdirSync(ORDNER, { recursive: true });
  const ziel = path.join(ORDNER, name + '.jpg');
  await sharp(roh).jpeg({ quality: 94 }).toFile(ziel);
  fs.writeFileSync(path.join(ORDNER, name + '.json'), JSON.stringify({
    titel: titelArg || name,
    breite: b, hoehe: h,
    wandlinie: Number(wandlinie.toFixed(4)),
    /* Annahme, keine Messung: Kamera ohne Neigung. */
    horizont: 0.50,
    kameraHoehe: 1.5, brennweite: 50,
    bodenglanz, decke: 0,
  }, null, 2) + '\n');

  console.log('\nAufgenommen: ' + ziel);
  console.log('Testbild:    npx tsx scripts/kompo-nachlauf.ts tools/proben/haendler/seat_kante_maske.png '
    + name + ' tools/proben/haendler/test_' + name + '.jpg');
})();
