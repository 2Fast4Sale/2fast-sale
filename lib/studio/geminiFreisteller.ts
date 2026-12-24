/**
 * Freistellen mit Gemini — aber das Fahrzeug bleibt das Originalfoto.
 *
 * ── Das Problem, das dieser Weg loest ──────────────────────────────
 *
 * `geminiStudio.ts` laesst Gemini das ganze Bild neu malen: freistellen,
 * in die Halle setzen, Schatten, Licht. Das Ergebnis sitzt sauber im
 * Raum — aber das Auto darin ist nicht mehr das fotografierte Auto. Es
 * ist eine Nachzeichnung davon. Deshalb sieht es "fake" aus, und zwar
 * zu Recht: Der Lack ist nachgerechnet, die Felgen sind nachgerechnet,
 * die Spiegelungen sind erfunden.
 *
 * Fuer ein Verkaufsinserat ist das zusaetzlich das falsche Werkzeug am
 * falschen Ort. Der Haendler haftet fuer das, was das Foto zeigt. Ein
 * neu gemaltes Auto kann einen Kratzer verlieren, ohne dass es jemandem
 * auffaellt — und genau dann faellt es auf, wenn der Kaeufer davorsteht.
 *
 * ── Der Weg hier ──────────────────────────────────────────────────
 *
 * Gemini bekommt nur noch EINE Aufgabe, und es ist die, die es gut kann
 * und die kein Modell im Browser schafft: zu erkennen, welche Bildpunkte
 * zum Fahrzeug gehoeren. Es soll das Bild in derselben Groesse und
 * demselben Ausschnitt zurueckgeben, mit allem ausserhalb des Fahrzeugs
 * in reinem Magenta.
 *
 * Aus dieser Antwort wird NUR die Maske gelesen. Die Farbe kommt aus dem
 * Originalfoto, in voller Aufloesung, Bildpunkt fuer Bildpunkt. Was am
 * Ende in der Halle steht, ist damit das Auto des Haendlers und nicht
 * seine Nachzeichnung.
 *
 * Hinstellen, Schatten und Spiegelung macht danach `komponieren()` aus
 * kompositor.ts — der rechnet mit den Kameradaten des Raums statt zu
 * raten.
 *
 * ── Warum Magenta ─────────────────────────────────────────────────
 *
 * Es muss eine Farbe sein, die an einem Auto nicht vorkommt. Weiss,
 * Schwarz und Grau scheiden aus (Lack), Gruen und Blau ebenso
 * (Lack, Scheiben). Magenta kommt auf keinem Fahrzeug vor, das ein
 * Haendler verkauft, und liegt weit von jedem Grauton entfernt.
 */

import sharp from 'sharp';
import { loecherSchliessen } from './maskenloecher';

const MODELL = process.env.GEMINI_BILD_MODELL || 'gemini-3.1-flash-image';
const ZEITLIMIT_MS = 35_000;

/** Wird nach jedem Bild aufgerufen, das Google berechnet hat. */
export type Bildzaehler = (anzahl: number) => void | Promise<void>;

let letzterGrund = '';
export const freistellGrund = () => letzterGrund;

/*
 * ── Die Anweisung selbst aendern ───────────────────────────────────
 *
 * Zwei Wege, beide ohne mich:
 *
 *   1. Hier im Text weiter unten. Danach committen und pushen, Vercel
 *      baut neu. Das ist der Weg, wenn die Aenderung bleiben soll --
 *      sie steht dann in der Versionsgeschichte und laesst sich
 *      zurueckdrehen.
 *
 *   2. In Vercel unter Settings > Environment Variables eine Variable
 *      GEMINI_FREISTELL_ANWEISUNG anlegen und den ganzen Text
 *      hineinschreiben. Dann gilt der statt diesem hier, ohne dass
 *      eine Zeile Code angefasst wird. Variable loeschen = zurueck auf
 *      den Text hier. Das ist der Weg zum Ausprobieren.
 *
 * Zeilenumbrueche in der Variablen: "\n" schreiben, das wird umgesetzt.
 *
 * ── Was die Anweisung NICHT darf ───────────────────────────────────
 *
 * Nach einem Fahrzeug fragen, das anders aussieht als im Foto. Dieses
 * Modell bekommt nur EINE Aufgabe: sagen, welche Bildpunkte zum Auto
 * gehoeren. Alles andere wird magenta. Die Farbe des Autos kommt
 * danach Punkt fuer Punkt aus der Datei des Haendlers, nicht aus der
 * Antwort des Modells -- steht so in freistellenMitGemini() weiter
 * unten. Ein Satz wie "make the car look clean" waere deshalb nicht
 * nur falsch, er haette auch gar keine Wirkung.
 */
const STANDARD_ANWEISUNG = (breite: number, hoehe: number) =>
  /*
   * Fabians Text, woertlich, am 04.12.2026: "lösch alles und schreib
   * das rein.. male das auto nicht neu schneide den hintergrund sauber
   * und realistisch ab und mache den wagen in dieses hintergrund rein
   * als würde er in echt da drinne stehen dreck kratzer und so weiter
   * lässt du am auto erfinde nix neues"
   */
  'Do not repaint the car. Cut the background away cleanly and realistically, and put the car into this background so that it looks as if it is really standing in there. Dirt, scratches and so on stay on the car. Do not invent anything new.\n\n'

  /*
   * Fabian am 24.12.2026: "in den promt muss lasse das auto original
   * aendere nur den hintergrund"
   *
   * Anlass war ein Lauf im hellen Showroom, der auf den ersten Blick
   * sauber aussah: Gemini hatte rechts ueber der Motorhaube eine
   * A-Saeule samt Aussenspiegel frei in die Luft gemalt, ohne
   * Verbindung zum Wagen -- dazu braune Flecken auf der Scheibe, wo
   * die Plaketten sassen. Aus diesem Blickwinkel ist die rechte
   * A-Saeule hinter der Karosserie verdeckt; das Modell hat ergaenzt,
   * was es dort erwartet hat.
   *
   * Der Satz steht hier, weil Fabian ihn so haben will. Er ersetzt
   * keine Pruefung: ein Modell, das malt, haelt sich an eine solche
   * Anweisung nicht zuverlaessig -- das ist am 04.12. am Seitenschaden
   * gemessen worden (71,4 % und 86,9 % veraenderte Flaeche). Darum
   * laeuft die Freistellung im Maskenweg: die Farbe kommt aus der
   * Haendlerdatei, nicht aus dem Modell.
   */
  + 'Leave the car exactly as it is in the original. Change only the background.\n\n'

  /*
   * Gemessen am 24.12.2026: Gemini hat rechts ueber der Motorhaube
   * eine A-Saeule mit Aussenspiegel frei in die Luft gesetzt, weil
   * sie aus diesem Blickwinkel verdeckt war. Darum der zweite Satz.
   */
  + 'If a part of the car is hidden behind the body from this angle, leave it hidden. Do not add a pillar, a mirror, an aerial or any other part that is not visible in the photo.\n\n'

  /*
   * Fabian am 04.12.2026: "wenn nicht das ganze auto gesehen wird pass
   * den hintergrund an."
   *
   * Woertlich uebernommen. Was dabei wirklich passiert, macht aber
   * nicht dieses Modell, sondern eigener Code: nahaufnahmePruefen() in
   * lib/studio/nahaufnahme.ts zaehlt den Flaechenanteil des Fahrzeugs
   * und die beruehrten Bildraender, und bei einer Nahaufnahme wird der
   * Raum nur hinter das Fahrzeug gelegt -- ohne zu skalieren, zu
   * verschieben oder einen Schatten zu rechnen. Am Seat-Foto gemessen:
   * 57,7 Prozent Flaeche, 2 Raender.
   *
   * Der Satz hier schadet nicht und kann dem Modell helfen, die Kante
   * bei einem angeschnittenen Fahrzeug sauber zu ziehen statt das
   * fehlende Stueck zu erfinden.
   */
  + 'If the whole car is not visible, adapt the background.\n\n'

  /*
   * Die beiden Saetze darunter stehen NICHT im Text oben, und sie
   * haben einen anderen Grund: Der Code liest aus der Antwort nicht
   * das Bild, sondern nur, WO magenta ist. Ohne die Magenta-Zeile kam
   * am 04.12.2026 gemessen "kein Hintergrund erkannt (100 % Fahrzeug)"
   * zurueck -- Bild bezahlt, nichts verwendbar.
   */
  + 'The image is ' + breite + ' by ' + hoehe + ' pixels. Return an image of exactly the same size and the same framing: every pixel of the car must stay where it is.\n\n'
  + 'Keep every pixel of the car in its original colour. Replace every pixel that is not the car with pure magenta, RGB 255 0 255, flat and even. The magenta is how I read where the car ends, so it must be exact: no magenta on the paint, and no ring of old background left around the car. Magenta also between the wheel spokes, under the mirrors, between tyre and wheel arch, and for the shadow on the ground.\n\n'
  /*
   * ── Diese zwei Saetze waren schon einmal weg ─────────────────────
   *
   * Am 04.12.2026 vormittags geloescht ("loesch alles und schreib das
   * rein"), am selben Abend zurueckgeholt, weil im Ergebnis genau das
   * wieder auftauchte, wogegen sie geschrieben worden waren:
   *
   *   Seat Ibiza, schwarz, Foto bei Sonnenuntergang
   *     -> orangener Saum entlang der Dachkante. Das ist der Himmel
   *        aus dem Originalfoto, den die Maske stehen liess.
   *   Seat Ibiza, Stahlfelge vorne
   *     -> Felge und Reifen unten angefressen, Loecher im Gummi.
   *
   * Sie sagen nichts darueber, wie das Auto aussehen soll -- nur, wo
   * es aufhoert. Das ist der einzige Teil der Antwort, der ueberhaupt
   * gelesen wird.
   */
  + 'Be exact where this usually goes wrong: fill the gaps between the spokes of the wheels with magenta, the hollow underneath the wing mirrors, the gap between tyre and wheel arch, and the dark area under the bumpers down to the ground. Keep the whole tyre, including the bottom of it.\n\n'
  + 'Follow the true outline of the body closely: no magenta biting into the paint, and no ring, fringe or halo of the old background left around the car, not even one pixel wide. Watch the roof line and the window frames in particular -- a bright sky behind a dark car leaves a coloured edge there.\n\n'

  + 'Return exactly one image, nothing else.';

/*
 * Der Text, der wirklich an Google geht.
 *
 * Eine leere oder nur aus Leerzeichen bestehende Variable zaehlt NICHT
 * als Anweisung -- sonst reicht ein versehentlich geleertes Feld in
 * Vercel, und jedes Foto kommt ohne Freistellung zurueck.
 */
export function anweisung(breite: number, hoehe: number): string {
  const eigen = (process.env.GEMINI_FREISTELL_ANWEISUNG || '').trim();
  if (eigen.length === 0) return STANDARD_ANWEISUNG(breite, hoehe);
  /* Im eigenen Text koennen {breite} und {hoehe} stehen; sonst wird er
     unveraendert genommen. */
  return eigen.replace(/\\n/g, '\n')
    .replace(/\{breite\}/g, String(breite))
    .replace(/\{hoehe\}/g, String(hoehe));
}

function mitZeitlimit<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);
}

/**
 * Stellt das Fahrzeug frei und gibt das ORIGINALFOTO mit Alphakanal
 * zurueck (PNG). null, wenn kein Schluessel gesetzt ist, Gemini nichts
 * liefert oder die Maske unbrauchbar aussieht.
 */
export async function freistellenMitGemini(
  foto: Buffer,
  gezaehlt?: Bildzaehler,
): Promise<Buffer | null> {
  letzterGrund = '';
  const key = process.env.GEMINI_API_KEY;
  if (!key) { letzterGrund = 'kein Schluessel'; return null; }

  const meta = await sharp(foto).metadata();
  const breite = meta.width ?? 0;
  const hoehe = meta.height ?? 0;
  if (!breite || !hoehe) { letzterGrund = 'Foto nicht lesbar'; return null; }

  try {
    /*
     * Hochgeschickt wird eine kleinere Fassung: Die Maske braucht keine
     * volle Aufloesung, sie wird ohnehin wieder hochgezogen. Die FARBE
     * kommt spaeter aus dem Original, nicht hieraus.
     */
    const klein = await sharp(foto).resize(1536, 1536, { fit: 'inside' }).jpeg({ quality: 92 }).toBuffer();
    /*
     * Die Masze fuer die Anweisung kommen von der VERKLEINERTEN
     * Fassung, nicht vom Original -- genau die bekommt das Modell zu
     * sehen. Mit den Originalmaszen stuende in der Anweisung
     * "1500x2000", waehrend tatsaechlich 1152x1536 ankommen; dann ist
     * die Zahl keine Hilfe mehr, sondern ein Widerspruch.
     */
    const km = await sharp(klein).metadata();
    const hochBreite = km.width ?? breite;
    const hochHoehe = km.height ?? hoehe;

    const antwort = await mitZeitlimit(fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODELL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: anweisung(hochBreite, hochHoehe) },
              { inline_data: { mime_type: 'image/jpeg', data: klein.toString('base64') } },
            ],
          }],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
      },
    ), ZEITLIMIT_MS);

    if (!antwort) { letzterGrund = 'Zeitlimit'; return null; }
    if (!antwort.ok) {
      letzterGrund = `HTTP ${antwort.status}`;
      console.error('[gemini-freisteller]', antwort.status, (await antwort.text()).slice(0, 300));
      return null;
    }

    await gezaehlt?.(1);
    const daten = await antwort.json();
    const teile: Array<{ inlineData?: { data?: string } }> = daten?.candidates?.[0]?.content?.parts ?? [];
    const bildTeil = teile.find((t) => t.inlineData?.data);
    if (!bildTeil?.inlineData?.data) { letzterGrund = 'kein Bild in der Antwort'; return null; }

    /*
     * Die Antwort auf die Groesse des Originals ziehen. Gemini liefert
     * nicht zwingend dieselben Masze zurueck — fuer eine Maske ist das
     * verschmerzbar, fuer die Farbe waere es das nicht. Deshalb wird aus
     * dieser Antwort auch nur die Maske gelesen.
     */
    /*
     * Erst pruefen, ob die Antwort ueberhaupt dasselbe Bildformat hat.
     *
     * Am 03.12.2026 kam am Haendlerfoto (hochkant 1500x2000) eine
     * Maske zurueck, die das Fahrzeug rechts mit einer geraden
     * senkrechten Kante abgeschnitten hat -- die halbe Front fehlte.
     * Ursache ist diese Zeile: 'fill' zieht die Antwort auf die Masze
     * des Originals, egal welches Format sie hat. Hat das Modell ein
     * quadratisches oder querformatiges Bild geliefert, sitzt die
     * Maske danach an der falschen Stelle, und es wird mitten durchs
     * Auto geschnitten.
     *
     * Eine verschobene Maske ist schlimmer als gar keine: Das Ergebnis
     * sieht auf den ersten Blick fertig aus. Darum lieber ablehnen --
     * der Aufrufer nimmt dann den anderen Weg.
     */
    const antwortBild = sharp(Buffer.from(bildTeil.inlineData.data, 'base64'));
    const am = await antwortBild.metadata();
    const abw = Math.abs(((am.width ?? 1) / (am.height ?? 1)) / (breite / hoehe) - 1);
    console.info('[gemini-freisteller] Antwort ' + (am.width ?? 0) + 'x' + (am.height ?? 0)
      + ', Foto ' + breite + 'x' + hoehe + ', Formatabweichung ' + (abw * 100).toFixed(1) + ' %');
    if (abw > 0.02) {
      letzterGrund = `Antwort hat ein anderes Bildformat (${(abw * 100).toFixed(0)} % Abweichung)`;
      return null;
    }

    const roh = await antwortBild
      .resize(breite, hoehe, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer();

    const punkte = breite * hoehe;
    const maske = Buffer.alloc(punkte);
    let fahrzeug = 0;
    for (let i = 0, p = 0; p < punkte; i += 3, p++) {
      const r = roh[i], g = roh[i + 1], b = roh[i + 2];
      /*
       * Magenta grosszuegig erkennen: Die Antwort ist durch JPEG
       * gelaufen, an den Kanten liegen Mischfarben. Rot und Blau hoch,
       * Gruen deutlich darunter — das trifft kein Lack und keine
       * Scheibe.
       */
      const istMagenta = r > 150 && b > 150 && g < 110 && (r - g) > 60 && (b - g) > 60;
      if (!istMagenta) { maske[p] = 255; fahrzeug++; }
    }

    const anteil = fahrzeug / punkte;
    /*
     * Zwei Arten, auf die diese Antwort unbrauchbar ist, und beide sind
     * schon vorgekommen: Das Modell malt gar kein Magenta (dann ist
     * alles "Fahrzeug"), oder es malt das ganze Bild zu (dann bleibt
     * nichts). Beides faellt hier durch, und der Aufrufer nimmt den
     * anderen Weg, statt ein Bild ohne Auto auszuliefern.
     *
     * Das ganz zugemalte Bild ist dabei kein Fehler, sondern eine
     * Antwort: Die Anweisung verlangt es ausdruecklich, wenn auf dem
     * Foto kein Auto ist. Dann greift weiter unten die Pruefung, die
     * dem Haendler sagt, dass er das falsche Bild hochgeladen hat —
     * statt ihm einen Mann im Poloshirt in die Halle zu stellen.
     */
    if (anteil > 0.92) { letzterGrund = `kein Hintergrund erkannt (${(anteil * 100).toFixed(0)} % Fahrzeug)`; return null; }
    if (anteil < 0.04) { letzterGrund = `fast nichts uebrig (${(anteil * 100).toFixed(1)} % Fahrzeug)`; return null; }

    /*
     * Loecher mitten im Fahrzeug schliessen, BEVOR die Kante
     * eingezogen wird -- dann laufen die geschlossenen Stellen durch
     * dasselbe Weichzeichnen wie der Rest und haben keine harte Naht.
     *
     * Das Originalfoto wird dafuer hier schon gelesen; weiter unten
     * wird dieselbe Fassung noch einmal gebraucht.
     */
    const original = await sharp(foto).removeAlpha().raw().toBuffer();
    const loecher = loecherSchliessen(maske, original, breite, hoehe);
    if (loecher.geschlossen > 0) {
      console.log(
        `[gemini-freisteller] ${loecher.geschlossen} von ${loecher.gefunden} Loechern geschlossen ` +
        `(${loecher.punkte} Punkte), ${loecher.offen} offen gelassen`
      );
      for (const z of loecher.zeilen) console.log('[gemini-freisteller]   ' + z);
    }

    /*
     * Die Maske um ein bis zwei Bildpunkte einziehen.
     *
     * Gemini zeichnet das Auto beim Antworten neu, auch wenn es die
     * Farbe behalten soll — die Kante kann dadurch um ein, zwei Punkte
     * verrutschen. Nimmt man die Maske dann unveraendert auf das
     * Original, steht ringsum ein feiner Saum des alten Hintergrunds.
     * Genau dieser Saum ist das, woran man ein bearbeitetes Inseratfoto
     * sofort erkennt.
     *
     * Weichzeichnen und hoch abschneiden zieht die Kante nach innen;
     * das zweite, schwaechere Weichzeichnen danach gibt ihr den weichen
     * Uebergang zurueck, den ein Objektiv auch hat.
     */
    const kante = await sharp(maske, { raw: { width: breite, height: hoehe, channels: 1 } })
      .blur(2.2)
      .threshold(240)
      .blur(0.5)
      /*
       * Ohne diese Zeile gibt sharp die Maske mit DREI Kanaelen zurueck:
       * Weichzeichnen hebt das Bild nach sRGB. Der Alphakanal wurde dann
       * aus jedem dritten Byte gelesen, die Maske war voellig verschoben,
       * und heraus kam ein leeres Bild. Die Probe in scripts/maske-probe.ts
       * hat genau das gezeigt: 0,0 Prozent des Fahrzeugs sichtbar.
       */
      .toColourspace('b-w')
      .raw()
      .toBuffer();

    const rgba = Buffer.alloc(punkte * 4);
    for (let p = 0, q = 0, o = 0; p < punkte; p++, q += 4, o += 3) {
      rgba[q] = original[o];
      rgba[q + 1] = original[o + 1];
      rgba[q + 2] = original[o + 2];
      rgba[q + 3] = kante[p];
    }

    return await sharp(rgba, { raw: { width: breite, height: hoehe, channels: 4 } })
      .png()
      .toBuffer();
  } catch (fehler) {
    letzterGrund = fehler instanceof Error ? fehler.message : 'unbekannter Fehler';
    console.error('[gemini-freisteller]', fehler);
    return null;
  }
}
