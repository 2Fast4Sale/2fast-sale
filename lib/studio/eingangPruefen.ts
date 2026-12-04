/**
 * Taugt das Foto ueberhaupt fuer ein Studiobild?
 *
 * ── Warum diese Datei ──────────────────────────────────────────────
 *
 * Fabian am 04.12.2026: "es darf nicht neu gemalt werden."
 *
 * Damit faellt der Weg weg, auf dem Gemini das ganze Bild malt. Was
 * bleibt, ist der Ausschnitt-Weg: Gemini sagt, welche Bildpunkte zum
 * Fahrzeug gehoeren, die FARBE kommt Punkt fuer Punkt aus der Datei
 * des Haendlers, und der eigene Kompositor stellt den Ausschnitt in
 * den Raum. Das Auto kann so nicht gespiegelt werden, keinen Rost
 * bekommen und keinen Dreck verlieren.
 *
 * Der Preis dafuer: Was im Foto fehlt, fehlt auch im Studiobild. Vier
 * automatische Pruefungen am ERGEBNIS sind gemessen worden und alle
 * vier sind gescheitert (siehe scripts/form-probe.ts). Die einzige
 * Stelle, an der sich noch etwas entscheiden laesst, ist davor: das
 * Eingangsfoto.
 *
 * ── Was am echten Haendlerfoto gemessen wurde ──────────────────────
 *
 * Dunkelblaue E-Klasse, 02.12.2026, erstes echtes Haendlerfoto:
 *
 *   Hochformat 1500x2000       -> im 3:2-Studiobild bleibt oben und
 *                                 unten Luft, das Auto wird klein
 *   Front rechts am Bildrand   -> die vordere rechte Ecke ist
 *                                 abgeschnitten. Der Ausschnitt endet
 *                                 an einer senkrechten Kante.
 *   Radaufstand 309/1095 und   -> Steigung 0,64. Die Kamera stand
 *   1190/1662                     einen Meter vor dem Wagen und tief.
 *                                 In einer Halle, die mit 55 mm aus
 *                                 acht Metern gerendert ist, gibt es
 *                                 diese Perspektive nicht -- das Heck
 *                                 steht dort ueber der Bodenkante,
 *                                 also in der Wand.
 *
 * Diese drei Fehler sind mit KEINEM Code zu beheben, solange nicht neu
 * gemalt werden darf. Also werden sie gemeldet, bevor ein Bild bezahlt
 * ist. Genau das macht CarCutter mit seiner AR-Aufnahmehilfe: Die App
 * sagt dem Fotografen, wo er stehen soll, bevor er abdrueckt.
 *
 * ── Was hier NICHT passiert ────────────────────────────────────────
 *
 * Kein Foto wird abgelehnt. Es gibt einen Befund und einen Satz, was
 * zu tun ist; ob der Haendler neu fotografiert, entscheidet er. Ein
 * stiller Ablehner, der sich irrt, ist schlimmer als ein Hinweis, den
 * man wegklicken kann.
 */

/** Ein einzelner Befund am Eingangsfoto. */
export interface Eingangsmangel {
  /** Kuerzel, damit die Oberflaeche nicht auf Text pruefen muss. */
  code: 'hochformat' | 'angeschnitten' | 'zu_klein' | 'zu_dicht';
  /** Was am Foto nicht stimmt, in einem Satz fuer den Haendler. */
  was: string;
  /** Was er anders machen soll, in einem Satz. */
  tun: string;
  /**
   * schwer: Das Studiobild wird dadurch sichtbar falsch.
   * leicht: Es wird schlechter, aber nicht falsch.
   */
  gewicht: 'schwer' | 'leicht';
}

export interface Eingangsbefund {
  maengel: Eingangsmangel[];
  /** Kein schwerer Mangel -- das Foto kann so durchlaufen. */
  tauglich: boolean;
}

function befund(maengel: Eingangsmangel[]): Eingangsbefund {
  return { maengel, tauglich: !maengel.some((m) => m.gewicht === 'schwer') };
}

/**
 * Erste Stufe: nur das Dateiformat. Kostet nichts.
 *
 * Laeuft VOR jeder Anfrage an Google. Ein Hochformat erkennt man ohne
 * Modell, und wenn es schon daran scheitert, ist jede weitere Ausgabe
 * verschenkt.
 *
 * Das Foto muss hier bereits nach EXIF gedreht sein -- sonst steht ein
 * Querformat als Hochformat in den Metadaten.
 */
export function formatPruefen(breite: number, hoehe: number): Eingangsbefund {
  const maengel: Eingangsmangel[] = [];

  /*
   * Das Studiobild ist 3:2 quer. Ein Hochformat muss hineinskaliert
   * werden; vom Fahrzeug bleibt dann rund die halbe Breite, und der
   * Raum drumherum wirkt riesig. Alle acht Hallen sind quer gerendert.
   */
  if (hoehe > breite * 1.02) {
    maengel.push({
      code: 'hochformat',
      was: 'Das Foto ist hochkant aufgenommen.',
      tun: 'Handy quer halten. Das Studiobild ist quer, hochkant bleibt vom Auto nur die halbe Breite.',
      gewicht: 'schwer',
    });
  }

  return befund(maengel);
}

/**
 * Zweite Stufe: was die Freistellung ueber das Foto verraet.
 *
 * Braucht die Maske, kostet also die eine Gemini-Anfrage, die ohnehin
 * noetig ist. Danach ist noch nichts komponiert -- es ist also immer
 * noch vor dem teuren Teil.
 *
 * `unten` und `steil` kommen unveraendert aus radaufstand() im
 * Kompositor, damit hier nicht eine zweite, abweichende Erkennung
 * entsteht.
 */
export function ausschnittPruefen(
  kasten: { xVon: number; xBis: number; yVon: number; yBis: number },
  breite: number,
  hoehe: number,
  steil: boolean,
): Eingangsbefund {
  const maengel: Eingangsmangel[] = [];
  const fBreite = kasten.xBis - kasten.xVon;

  /*
   * Beruehrt der Ausschnitt den Bildrand, ist das Fahrzeug dort
   * abgeschnitten. Beim Malen hat Gemini die fehlende Ecke erfunden --
   * genau das soll nicht mehr passieren, also endet der Wagen jetzt an
   * einer senkrechten Kante. Das sieht man sofort.
   *
   * Ein Pixel Toleranz reicht nicht: Freistellungen lassen am Rand
   * gern eine duenne Reihe stehen. Zwei Promille der Bildbreite.
   */
  const rand = Math.max(2, Math.round(Math.min(breite, hoehe) * 0.002));
  const seiten: string[] = [];
  if (kasten.xVon <= rand) seiten.push('links');
  if (kasten.xBis >= breite - 1 - rand) seiten.push('rechts');
  if (kasten.yVon <= rand) seiten.push('oben');
  /*
   * Unten NICHT pruefen: Bei einem richtig aufgenommenen Foto steht das
   * Fahrzeug oft bis an die untere Kante, und das ist in Ordnung --
   * dort fehlt nur Boden, kein Fahrzeug.
   */
  if (seiten.length > 0) {
    maengel.push({
      code: 'angeschnitten',
      was: 'Das Fahrzeug ist am Bildrand abgeschnitten (' + seiten.join(' und ') + ').',
      tun: 'Zwei Schritte zuruecktreten, bis das ganze Auto mit etwas Luft im Bild steht.',
      gewicht: 'schwer',
    });
  }

  /*
   * Zu klein: Dann wird der Ausschnitt hochskaliert und ist im
   * Studiobild unscharf. Unter 45 Prozent der Bildbreite lohnt es
   * nicht. Kein schwerer Mangel -- unscharf ist aergerlich, aber nicht
   * falsch.
   */
  if (fBreite < breite * 0.45) {
    maengel.push({
      code: 'zu_klein',
      was: 'Das Fahrzeug nimmt nur ' + Math.round((fBreite / breite) * 100) + ' Prozent der Bildbreite ein.',
      tun: 'Naeher herangehen, bis das Auto gut die Haelfte des Bildes fuellt.',
      gewicht: 'leicht',
    });
  }

  /*
   * Zu dicht und zu tief: die Steigung zwischen den Radaufstands-
   * punkten. Am Haendlerfoto 0,64 -- gemessen, nicht geschaetzt.
   *
   * Das ist der Mangel, den niemand von selbst sieht. Auf dem Handy
   * sieht so ein Foto gut aus; erst in der Halle steht das Heck ueber
   * der Bodenkante.
   */
  if (steil) {
    maengel.push({
      code: 'zu_dicht',
      was: 'Die Kamera stand zu dicht und zu tief: Vorder- und Hinterrad liegen im Bild viel zu weit auseinander.',
      tun: 'Drei bis vier Schritte zurueck und das Handy auf Huefthoehe halten, nicht tiefer.',
      gewicht: 'schwer',
    });
  }

  return befund(maengel);
}

/** Beide Befunde zu einem zusammenfassen. */
export function zusammen(...teile: Eingangsbefund[]): Eingangsbefund {
  return befund(teile.flatMap((t) => t.maengel));
}
