/**
 * Wurde das Fahrzeug beim Malen seitenverkehrt?
 *
 * ── Warum diese Datei ──────────────────────────────────────────────
 *
 * Gemini zeichnet das Auto neu, statt es freizustellen, und waehlt
 * dabei manchmal die andere Seite. Am ersten echten Haendlerfoto
 * (02.12.2026, E-Klasse von vorne RECHTS) kamen zwei von fuenf
 * Laeufen von vorne LINKS zurueck -- einer davon, nachdem drei Saetze
 * in der Anweisung genau das verboten hatten.
 *
 * Das ist kein Schoenheitsfehler. Auf einem gespiegelten Bild sitzt
 * der Kratzer auf der falschen Seite, und der Haendler haftet fuer
 * das, was sein Inserat zeigt.
 *
 * ── Was vorher versucht wurde und nicht ging ───────────────────────
 *
 * Erst sollte es ohne Modell gehen: Ergebnis einmal mit dem
 * Fahrzeugausschnitt des Fotos vergleichen und einmal mit dessen
 * Spiegelbild (`fahrzeugVergleich` in geminiStudio.ts). Gemessen an
 * denselben fuenf Laeufen (`scripts/spiegel-probe.ts`):
 *
 *   Lauf 1  gerade 0,739  verkehrt 0,758  +0,019  GESPIEGELT
 *   Lauf 2  gerade 0,740  verkehrt 0,751  +0,011  richtig
 *   Lauf 3  gerade 0,744  verkehrt 0,740  -0,004  richtig
 *   Lauf 4  gerade 0,758  verkehrt 0,743  -0,015  GESPIEGELT
 *   Lauf 5  gerade 0,747  verkehrt 0,755  +0,008  richtig
 *
 * Die beiden Gruppen ueberlappen vollstaendig; Lauf 4 ist gespiegelt
 * und passt trotzdem besser ungespiegelt. Der Grund ist bekannt: Die
 * Aehnlichkeit rechnet auf 96x96 Graustufen, und darin ist jedes Auto
 * ein graues Trapez. Es gibt keine Schwelle, die das trennt.
 *
 * Darum hier ein Modell, das hinsieht. Die Frage ist fuer ein
 * Bildmodell leicht -- "von welcher Seite" ist viel einfacher als
 * "welcher Fleck fehlt".
 */

const MODELL = process.env.GEMINI_TEXT_MODELL || 'gemini-3.8-flash';
const ZEITLIMIT_MS = Number(process.env.GEMINI_TEXT_ZEITLIMIT_MS || '60000');
const AUFLOESUNG = 1024;

export interface Seitenbefund {
  /** Welche Seite im Originalfoto zu sehen ist. */
  original: 'links' | 'rechts' | 'vorne' | 'hinten' | 'unklar';
  /** Welche Seite im Studiobild zu sehen ist. */
  ergebnis: 'links' | 'rechts' | 'vorne' | 'hinten' | 'unklar';
  /** Sind beide dieselbe Ansicht? */
  gleich: boolean;
  modell: string;
}

const ANWEISUNG =
  'Two photographs of the same car. Image 1 was taken outdoors, image 2 is a retouched version in a showroom.\n\n'
  + 'For each image, say which side of the car the camera sees.\n'
  + 'Use "links" when you see the car\'s left-hand side (the driver\'s side in Germany), "rechts" when you see its right-hand side, '
  + '"vorne" for a straight frontal view with neither side visible, "hinten" for a straight rear view, and "unklar" if you cannot tell.\n\n'
  + 'How to decide: if the front of the car points to the LEFT of the picture, you are seeing its right-hand side. '
  + 'If the front points to the RIGHT of the picture, you are seeing its left-hand side.\n\n'
  + 'Then say whether both images show the same side.\n\n'
  + 'Answer with nothing but JSON:\n'
  + '{"original":"...","ergebnis":"...","gleich":true}';

function mitZeitlimit<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);
}

/** null heisst: nicht geprueft. Ein Fehler hier darf kein Bild kosten. */
export async function seiteVergleichen(original: Buffer, ergebnis: Buffer): Promise<Seitenbefund | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  try {
    const sharp = (await import('sharp')).default;
    const [a, b] = await Promise.all([
      sharp(original).resize(AUFLOESUNG, AUFLOESUNG, { fit: 'inside' }).jpeg({ quality: 90 }).toBuffer(),
      sharp(ergebnis).resize(AUFLOESUNG, AUFLOESUNG, { fit: 'inside' }).jpeg({ quality: 90 }).toBuffer(),
    ]);
    const antwort = await mitZeitlimit(fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODELL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: ANWEISUNG },
              { inline_data: { mime_type: 'image/jpeg', data: a.toString('base64') } },
              { inline_data: { mime_type: 'image/jpeg', data: b.toString('base64') } },
            ],
          }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      },
    ), ZEITLIMIT_MS);

    if (!antwort) { console.warn('[seite] Zeitlimit'); return null; }
    if (!antwort.ok) { console.warn('[seite] HTTP', antwort.status, (await antwort.text()).slice(0, 200)); return null; }
    const daten = await antwort.json();
    const text = daten?.candidates?.[0]?.content?.parts?.map((t: { text?: string }) => t?.text ?? '').join('') ?? '';
    const roh = JSON.parse(text);
    const seite = (x: unknown): Seitenbefund['original'] =>
      x === 'links' || x === 'rechts' || x === 'vorne' || x === 'hinten' ? x : 'unklar';
    return {
      original: seite(roh?.original),
      ergebnis: seite(roh?.ergebnis),
      gleich: roh?.gleich === true,
      modell: MODELL,
    };
  } catch (err) {
    console.warn('[seite] fehlgeschlagen:', err);
    return null;
  }
}

/*
 * ── Gemessen am 03.12.2026, und es geht auch so nicht ──────────────
 *
 * `npx tsx scripts/seite-probe.ts` an denselben fuenf Laeufen:
 *
 *   Lauf 1  Foto rechts  Studio rechts  -> gleich      war GESPIEGELT
 *   Lauf 2  Foto links   Studio links   -> gleich      war richtig
 *   Lauf 3  Zeitlimit nach 60 s
 *   Lauf 4  Zeitlimit nach 60 s
 *   Lauf 5  Foto rechts  Studio rechts  -> gleich      war richtig
 *
 * Das Modell meldet dreimal dasselbe Originalfoto -- und nennt dafuer
 * einmal "links" und zweimal "rechts". Wenn es die Seite des Fotos
 * nicht sicher bestimmt, kann es die Spiegelung erst recht nicht
 * feststellen. Dazu zwei Zeitlimits bei fuenf Aufrufen.
 *
 * Dieser Weg wird NICHT im Betrieb benutzt. Die Datei bleibt, damit
 * niemand dieselbe Idee ein zweites Mal baut.
 *
 * Damit sind drei Wege gemessen und drei gescheitert:
 *   1. Anweisung an Gemini ("do not mirror") -- haelt nicht in jedem Lauf
 *   2. Aehnlichkeit gegen das Spiegelbild    -- Gruppen ueberlappen
 *   3. Lesendes Modell nach der Seite fragen -- unzuverlaessig
 *
 * Was bleibt: Der Haendler sieht Foto und Ergebnis nebeneinander und
 * entscheidet selbst. Er kennt sein Auto.
 */
