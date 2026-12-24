/**
 * Löcher mitten im Fahrzeug aus der Maske nehmen.
 *
 * ── Der Befund ────────────────────────────────────────────────────
 * Am 24.12.2026 hat Fabian ein Ergebnis aus showroom_03 geschickt:
 * vier olivfarbene Flecken mitten in der Windschutzscheibe und eine
 * beige Sichel in der Mitte des Vorderrads. Das waren Wand und Boden
 * der Halle, die durch das Auto schienen.
 *
 * Dasselbe Fahrzeug, derselbe Raum, aber aus der gespeicherten Maske
 * zusammengesetzt: sauber. Der Unterschied lag allein im Lauf, also
 * in der Maske, die Gemini zurueckgegeben hat.
 *
 * Warum ausgerechnet Scheibe und Radmitte:
 *  - Glas ist durchsichtig. Das Modell stuft Teile davon als "nicht
 *    Auto" ein, weil dort der Hintergrund zu sehen ist.
 *  - In der Anweisung steht, es soll "die Luecken zwischen den
 *    Speichen mit Magenta fuellen". Der Seat hat Stahlfelgen ohne
 *    Radkappe. Das Modell hat die Regel auf die ganze Radmitte
 *    ausgeweitet.
 *
 * Aufgefallen ist es erst jetzt, weil bis zum 22.12. alle Raeume
 * dunkel waren. Auf oliv und beige leuchten die Loecher.
 *
 * ── Warum das nicht in den Prompt gehoert ─────────────────────────
 * "Mach keine Loecher ins Glas" ist der fuenfte Satz dieser Art.
 * Gemessen am 04.12.2026: ein malendes Modell veraendert 71,4 % bis
 * 86,9 % der Flaeche, egal was in der Anweisung steht. Ein Loch
 * mitten im Fahrzeug ist dagegen rechnerisch zu finden -- also wird
 * es gerechnet.
 *
 * ── Das Verfahren ─────────────────────────────────────────────────
 * 1. Vom Bildrand aus durch alle Hintergrundpunkte fluten. Was dabei
 *    erreicht wird, ist echter Hintergrund rings um das Auto.
 * 2. Was danach noch Hintergrund ist, liegt eingeschlossen im
 *    Fahrzeug. Diese Flecken einzeln einsammeln.
 * 3. Fuer jeden Fleck entscheiden, ob er echt ist.
 *
 * Nicht jedes eingeschlossene Loch ist ein Fehler: Zwischen den
 * Speichen einer Felge sieht man wirklich hindurch, unter dem
 * Aussenspiegel auch. Blind alle zu schliessen hiesse, dort den
 * ALTEN Hintergrund stehen zu lassen -- genau der Kopfsteinpflaster-
 * Fleck, der bei dem fremden Golf unter dem Hinterrad klebt.
 *
 * Unterschieden wird am Originalfoto, und zwar an der einen Stelle,
 * an der es einen messbaren Unterschied gibt:
 *   - Durch eine echte Luecke sieht man den alten Hintergrund. Die
 *     Farbe dort aehnelt dem Hintergrund RUND UM diese Stelle.
 *   - Ein falsches Loch liegt ueber Blech oder Glas. Die Farbe dort
 *     aehnelt dem Hintergrund nicht.
 * Verglichen wird mit dem Hintergrund in der Umgebung des Lochs,
 * nicht mit dem ganzen Bild: Himmel oben und Asphalt unten sind
 * verschieden, ein Mittelwert ueber beides traefe keines von beiden.
 *
 * Dazu eine harte Obergrenze: Ein einzelnes Loch, das groesser ist
 * als 0,4 % der Fahrzeugflaeche, wird immer geschlossen. So viel
 * Hintergrund sieht man durch kein Auto -- die Flecken in der
 * Windschutzscheibe lagen bei 0,6 bis 1,9 %.
 */

export type Lochbericht = {
  /** Gefundene eingeschlossene Flecken. */
  gefunden: number;
  /** Davon geschlossen, weil sie nicht nach Hintergrund aussahen. */
  geschlossen: number;
  /** Davon offen gelassen, weil man dort wirklich hindurchsieht. */
  offen: number;
  /** Punkte, die dadurch wieder Fahrzeug wurden. */
  punkte: number;
  /** Je geschlossenem Loch eine Zeile fuer das Protokoll. */
  zeilen: string[];
};

/**
 * Ein Loch wird immer geschlossen, wenn es groesser ist als dieser
 * Anteil der Fahrzeugflaeche.
 *
 * Stand zuerst auf 0,004 -- geschaetzt. Die Probe hat gezeigt, dass
 * die Grenze damit nie greift: Die vier Loecher vom 24.12.2026 waren
 * 1628 bis 2272 Punkte gross, die Grenze lag bei rund 2400.
 *
 * Gemessen an der gespeicherten Freistellung (tools/proben/haendler/
 * seat_kante_maske.png, 1500x2000): Die groessten ECHTEN Luecken --
 * zwischen Speichen, unter dem Spiegel, im Kuehlergrill -- liegen bei
 * 485 Punkten, also 0,08 % der Fahrzeugflaeche. Alles ueber 0,15 %
 * ist in diesem Material keine Luecke mehr.
 *
 * Was dadurch falsch laufen kann: Eine offene Tuer oder Heckklappe
 * macht eine echte, grosse Oeffnung. Die wird geschlossen, und dort
 * bleibt dann der alte Hintergrund stehen -- der Kopfsteinpflaster-
 * Fleck. Das ist der mildere Fehler: ein Stueck Hof im Tuerausschnitt
 * faellt weniger auf als die Hallenwand mitten in der Scheibe.
 */
const ZU_GROSS = 0.0015;

/** Farbabstand, bis zu dem ein Loch noch als "zeigt den alten Hintergrund" gilt. */
const AEHNLICH = 42;

/**
 * Schliesst falsche Loecher in der Maske. Arbeitet auf `maske`
 * direkt: 255 = Fahrzeug, 0 = Hintergrund.
 *
 * `original` ist das Originalfoto als RGB, drei Bytes je Punkt, in
 * derselben Groesse wie die Maske.
 */
export function loecherSchliessen(
  maske: Uint8Array,
  original: Uint8Array,
  breite: number,
  hoehe: number,
): Lochbericht {
  const punkte = breite * hoehe;
  const bericht: Lochbericht = { gefunden: 0, geschlossen: 0, offen: 0, punkte: 0, zeilen: [] };

  let fahrzeugFlaeche = 0;
  for (let p = 0; p < punkte; p++) if (maske[p] !== 0) fahrzeugFlaeche++;
  if (fahrzeugFlaeche === 0) return bericht;

  /*
   * Schritt 1: vom Rand aus fluten.
   *
   * Mit eigenem Stapel statt Rekursion. Ein Bild mit 1152x1536
   * Punkten hat 1,8 Millionen Felder; eine rekursive Flutung laeuft
   * dabei zuverlaessig in den Stapelueberlauf.
   */
  const aussen = new Uint8Array(punkte);
  const stapel = new Int32Array(punkte);
  let oben = 0;

  const anstossen = (p: number) => {
    if (maske[p] === 0 && aussen[p] === 0) { aussen[p] = 1; stapel[oben++] = p; }
  };
  for (let x = 0; x < breite; x++) { anstossen(x); anstossen((hoehe - 1) * breite + x); }
  for (let y = 0; y < hoehe; y++) { anstossen(y * breite); anstossen(y * breite + breite - 1); }

  while (oben > 0) {
    const p = stapel[--oben];
    const x = p % breite, y = (p - x) / breite;
    if (x > 0)          anstossen(p - 1);
    if (x < breite - 1) anstossen(p + 1);
    if (y > 0)          anstossen(p - breite);
    if (y < hoehe - 1)  anstossen(p + breite);
  }

  /*
   * Schritt 2 und 3: was jetzt noch Hintergrund ist und nicht vom Rand
   * erreicht wurde, liegt eingeschlossen. Fleck fuer Fleck einsammeln
   * und entscheiden.
   */
  const besucht = new Uint8Array(punkte);
  const fleck = new Int32Array(punkte);

  for (let start = 0; start < punkte; start++) {
    if (maske[start] !== 0 || aussen[start] !== 0 || besucht[start] !== 0) continue;

    // Fleck einsammeln.
    let anzahl = 0;
    oben = 0;
    besucht[start] = 1;
    stapel[oben++] = start;
    let xMin = breite, xMax = 0, yMin = hoehe, yMax = 0;

    while (oben > 0) {
      const p = stapel[--oben];
      fleck[anzahl++] = p;
      const x = p % breite, y = (p - x) / breite;
      if (x < xMin) xMin = x; if (x > xMax) xMax = x;
      if (y < yMin) yMin = y; if (y > yMax) yMax = y;
      const nachbarn = [
        x > 0          ? p - 1      : -1,
        x < breite - 1 ? p + 1      : -1,
        y > 0          ? p - breite : -1,
        y < hoehe - 1  ? p + breite : -1,
      ];
      for (const n of nachbarn) {
        if (n >= 0 && maske[n] === 0 && aussen[n] === 0 && besucht[n] === 0) {
          besucht[n] = 1;
          stapel[oben++] = n;
        }
      }
    }

    bericht.gefunden++;

    // Mittlere Farbe des Lochs im Originalfoto.
    let lr = 0, lg = 0, lb = 0;
    for (let i = 0; i < anzahl; i++) {
      const o = fleck[i] * 3;
      lr += original[o]; lg += original[o + 1]; lb += original[o + 2];
    }
    lr /= anzahl; lg /= anzahl; lb /= anzahl;

    const anteil = anzahl / fahrzeugFlaeche;

    /*
     * Zu gross: Durch kein Auto sieht man so viel Hintergrund. Die
     * Farbprobe wird hier gar nicht erst gezogen -- bei den Flecken in
     * der Windschutzscheibe haette sie taeuschen koennen, weil hinter
     * der Scheibe tatsaechlich Hintergrund steht.
     */
    if (anteil > ZU_GROSS) {
      for (let i = 0; i < anzahl; i++) maske[fleck[i]] = 255;
      bericht.geschlossen++;
      bericht.punkte += anzahl;
      bericht.zeilen.push(
        `Loch ${anzahl} Punkte (${(anteil * 100).toFixed(2)} % des Fahrzeugs) bei ${xMin}..${xMax} / ${yMin}..${yMax} -- zu gross, geschlossen`
      );
      continue;
    }

    /*
     * Verglichen wird mit dem, was das Loch UMGIBT.
     *
     * Erster Anlauf war: Hintergrund in der Umgebung suchen und die
     * Farbe damit vergleichen. Die Probe an der gespeicherten, guten
     * Maske hat ihn widerlegt -- 42 von 46 Loechern wurden
     * geschlossen, darunter die echten Speichenluecken. Grund: eine
     * Speichenluecke liegt tief im Fahrzeug, der Radkasten rundherum
     * ist ueberall Blech. In der Umgebung findet sich gar kein
     * Hintergrund, und die Regel "kein Hintergrund in der Naehe, also
     * kein echtes Loch" trifft dann jede tiefliegende Luecke.
     *
     * Der Vergleich, der beide Faelle trennt, geht ueber das FAHRZEUG
     * ringsum:
     *   - Speichenluecke: rundherum dunkle Felge, im Loch der helle
     *     Hof dahinter. Grosser Abstand -> echt, bleibt offen.
     *   - Fleck in der Scheibe: rundherum Glas, im Loch ebenfalls
     *     Glas. Kleiner Abstand -> Fehler, wird geschlossen.
     *   - Sichel in der Radmitte: rundherum dunkler Stahl, im Loch
     *     ebenfalls dunkler Stahl. Kleiner Abstand -> geschlossen.
     *
     * Der Ring wird gezogen, indem der Fleck um ein paar Punkte
     * gedehnt wird und davon nur genommen wird, was Fahrzeug ist.
     */
    const dicke = Math.max(3, Math.round(Math.sqrt(anzahl) * 0.35));
    let vr = 0, vg = 0, vb = 0, vn = 0;
    const yVon = Math.max(0, yMin - dicke), yBis = Math.min(hoehe - 1, yMax + dicke);
    const xVon = Math.max(0, xMin - dicke), xBis = Math.min(breite - 1, xMax + dicke);
    for (let y = yVon; y <= yBis; y++) {
      for (let x = xVon; x <= xBis; x++) {
        const p = y * breite + x;
        if (maske[p] === 0) continue;           // nur Fahrzeug
        if (besucht[p] !== 0) continue;         // nicht der Fleck selbst
        // nur ein schmaler Ring, nicht die ganze Umgebung
        const nahX = x < xMin || x > xMax ? Math.min(Math.abs(x - xMin), Math.abs(x - xMax)) : 0;
        const nahY = y < yMin || y > yMax ? Math.min(Math.abs(y - yMin), Math.abs(y - yMax)) : 0;
        if (Math.max(nahX, nahY) > dicke) continue;
        const o = p * 3;
        vr += original[o]; vg += original[o + 1]; vb += original[o + 2]; vn++;
      }
    }

    /*
     * Kein Fahrzeug ringsum -- dann ist der Fleck kein Loch IM Auto,
     * sondern haengt an einer Stelle, an der die Maske ohnehin wirr
     * ist. Offen lassen und nichts anfassen.
     */
    if (vn === 0) { bericht.offen++; continue; }

    vr /= vn; vg /= vn; vb /= vn;
    const abstand = Math.sqrt((lr - vr) ** 2 + (lg - vg) ** 2 + (lb - vb) ** 2);

    if (abstand <= AEHNLICH) {
      for (let i = 0; i < anzahl; i++) maske[fleck[i]] = 255;
      bericht.geschlossen++;
      bericht.punkte += anzahl;
      bericht.zeilen.push(
        `Loch ${anzahl} Punkte bei ${xMin}..${xMax} / ${yMin}..${yMax} -- ` +
        `Farbabstand ${abstand.toFixed(1)} zum Fahrzeug ringsum, also kein Durchblick, geschlossen`
      );
    } else {
      bericht.offen++;
      bericht.zeilen.push(
        `Loch ${anzahl} Punkte bei ${xMin}..${xMax} / ${yMin}..${yMax} -- ` +
        `Farbabstand ${abstand.toFixed(1)} zum Fahrzeug ringsum, also Durchblick, OFFEN gelassen`
      );
    }
  }

  return bericht;
}
