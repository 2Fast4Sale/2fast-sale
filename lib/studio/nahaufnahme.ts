/**
 * Nahaufnahmen: nur den Hintergrund tauschen, sonst nichts.
 *
 * ── Warum ──────────────────────────────────────────────────────────
 *
 * Fabian am 04.12.2026, zu einem Foto von einer eingedellten hinteren
 * Tuer: "as bild grade ist nur hintergrund wechseln gleiche
 * perspektive."
 *
 * Davor stand die Frage, ob das Modell bei so einem Foto "mit der
 * Kamera weiter nach vorne" gehen soll. Das waere Erfinden: Von dem
 * Auto sind eine Tuer und ein Rad im Bild, Motorhaube und Front hat
 * das Modell nie gesehen. Und es ist ein SCHADENSFOTO -- die Delle ist
 * der Grund, warum es aufgenommen wurde. Zieht die Kamera zurueck,
 * wird die Delle klein. Ein Inserat, auf dem ein dokumentierter Schaden
 * nicht mehr zu sehen ist, ist nach § 5 Abs. 4 UWG eine irrefuehrende
 * Angabe, und der Haendler haftet.
 *
 * ── Was hier passiert ──────────────────────────────────────────────
 *
 * Der normale Weg (komponieren()) stellt das Fahrzeug neu auf: Er
 * skaliert es auf rund die halbe Bildbreite, setzt es auf die
 * Standlinie des Raums und rechnet einen Bodenschatten dazu. Das ist
 * bei einem ganzen Auto richtig und bei einer Nahaufnahme Unsinn --
 * eine einzelne Tuer wuerde dann klein in der Mitte einer Halle
 * schweben.
 *
 * Hier wird stattdessen gar nichts bewegt. Das Fahrzeug bleibt Pixel
 * fuer Pixel an seiner Stelle, in seiner Groesse, in seiner
 * Perspektive. Getauscht werden nur die Bildpunkte, die nicht zum
 * Fahrzeug gehoeren. Kein Schatten, keine Spiegelung, keine
 * Angleichung: Alles davon wuerde das Fahrzeug anfassen.
 */

import sharp from 'sharp';

export interface Nahbefund {
  /** Anteil der Bildflaeche, den das Fahrzeug einnimmt, 0 bis 1. */
  anteil: number;
  /** Wie viele der vier Bildraender das Fahrzeug beruehrt. */
  raender: number;
  /** Nahaufnahme: nur Hintergrund tauschen, nichts verschieben. */
  nah: boolean;
}

/**
 * Nahaufnahme oder ganzes Fahrzeug?
 *
 * Zwei Merkmale, beide aus der Freistellung und beide ohne Modell:
 *
 *   Flaechenanteil  Ein ganzes Auto in einem vernuenftig aufgenommenen
 *                   Foto nimmt selten mehr als die Haelfte der Flaeche
 *                   ein -- darunter ist Boden, darueber Himmel. Ueber
 *                   55 Prozent heisst: Die Kamera stand direkt davor.
 *
 *   Beruehrte Raender  Ein ganzes Auto beruehrt hoechstens unten den
 *                   Rand. Drei oder vier Raender heissen: Das Fahrzeug
 *                   geht ueber das Bild hinaus, also ist nur ein Teil
 *                   davon zu sehen.
 *
 * Eines von beiden reicht. Lieber einmal zu oft "nah" als einmal eine
 * Tuer in eine Halle gestellt: Im Zweifel bleibt das Bild so, wie der
 * Haendler es aufgenommen hat, und das ist nie falsch.
 */
export async function nahaufnahmePruefen(freigestellt: Buffer): Promise<Nahbefund> {
  const bild = sharp(freigestellt);
  const m = await bild.metadata();
  const b = m.width ?? 0, h = m.height ?? 0;
  if (!b || !h) return { anteil: 0, raender: 0, nah: false };

  const alpha = await sharp(freigestellt).ensureAlpha().extractChannel(3).raw().toBuffer();

  let fahrzeug = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i] > 8) fahrzeug++;
  const anteil = fahrzeug / (b * h);

  /*
   * Ein Rand gilt als beruehrt, wenn dort ein nennenswerter Teil
   * Fahrzeug liegt, nicht schon bei einem einzelnen Bildpunkt --
   * Freistellungen lassen am Rand gern eine duenne Reihe stehen.
   * Fuenf Prozent der Kantenlaenge.
   */
  const treffer = (zaehle: (k: number) => number, laenge: number) => {
    let n = 0;
    for (let k = 0; k < laenge; k++) if (zaehle(k) > 8) n++;
    return n > laenge * 0.05;
  };
  let raender = 0;
  if (treffer((x) => alpha[x], b)) raender++;                       // oben
  if (treffer((x) => alpha[(h - 1) * b + x], b)) raender++;         // unten
  if (treffer((y) => alpha[y * b], h)) raender++;                   // links
  if (treffer((y) => alpha[y * b + (b - 1)], h)) raender++;         // rechts

  return { anteil, raender, nah: anteil > 0.55 || raender >= 3 };
}

/**
 * Hintergrund tauschen, sonst nichts anfassen.
 *
 * Das Ergebnis hat die Masze des FOTOS, nicht die des Studiobildes:
 * Umrechnen hiesse skalieren, und skaliert wird nicht. Der Raum wird
 * auf diese Masze zugeschnitten.
 */
export async function hintergrundTauschen(freigestellt: Buffer, raumBild: Buffer): Promise<Buffer> {
  const m = await sharp(freigestellt).metadata();
  const b = m.width ?? 0, h = m.height ?? 0;

  const hinten = await sharp(raumBild)
    .resize(b, h, { fit: 'cover', position: 'centre' })
    .toBuffer();

  return sharp(hinten)
    .composite([{ input: freigestellt, left: 0, top: 0 }])
    .jpeg({ quality: 92 })
    .toBuffer();
}
