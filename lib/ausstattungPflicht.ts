/**
 * Ausstattung, die das Fahrzeug nach dem Gesetz HABEN MUSS.
 *
 * ── Warum das kein Raten ist ───────────────────────────────────────
 *
 * Eine Vorauswahl nach Modell oder Ausstattungslinie waere Raten: Ein
 * "Golf Highline" hat meistens Sitzheizung, aber eben nicht immer, und
 * ein falsch gesetztes Haekchen ist eine falsche Zusicherung, fuer die
 * der Haendler haftet.
 *
 * Hier ist es anders herum. Die EU schreibt bestimmte Systeme fuer
 * NEUFAHRZEUGE ab einem Stichtag vor. Steht im Fahrzeugschein ein
 * Erstzulassungsdatum nach diesem Stichtag, dann hat das Fahrzeug das
 * System -- sonst haette es keine Zulassung bekommen. Das ist
 * abgelesen, nicht abgeleitet: Quelle ist das Datum im Schein, das
 * ohnehin schon gelesen wird.
 *
 * ── Warum nur zwei Merkmale ────────────────────────────────────────
 *
 * Weil nur fuer diese zwei der Stichtag am 01.12.2026 belegt werden
 * konnte, und zwar der STRENGE: der Tag, ab dem ALLE neuen Fahrzeuge
 * es haben mussten, nicht der frueheren Tag fuer neue Fahrzeugtypen.
 *
 * Verordnung (EG) Nr. 661/2009 ueber die allgemeine Sicherheit von
 * Kraftfahrzeugen, Stufenregelung nach Artikel 13:
 *
 *   neue Fahrzeugtypen      01.11.2011
 *   ALLE Neufahrzeuge M1    01.11.2014   <- dieser Wert wird benutzt
 *
 * Betroffen sind elektronische Stabilitaetskontrolle (ESC/ESP) und
 * Reifendruckkontrollsystem (RDKS/TPMS).
 *
 * Bewusst NICHT aufgenommen, weil der Stichtag nicht sauber belegt
 * werden konnte oder die Regel nicht alle Fahrzeuge erfasst:
 *
 *   ABS              Pflicht seit angeblich 2004 -- Quelle nicht gefunden
 *   Tagfahrlicht     Datum nicht belegt
 *   eCall            gilt ab 31.03.2018 nur fuer neue TYPgenehmigungen,
 *                    nicht fuer alle Neufahrzeuge. Ein 2019 zugelassener
 *                    Wagen eines aelteren Typs kann es nicht haben.
 *   Airbags          nie EU-weit vorgeschrieben, nur faktischer Standard
 *
 * Wer hier etwas ergaenzt, bringt die Fundstelle mit. Ein Haekchen
 * ohne Beleg ist genau der Fehler, den dieses Modul vermeiden soll.
 *
 * ── Was damit NICHT gesagt ist ─────────────────────────────────────
 *
 * Die Regel gilt fuer Fahrzeuge, die in der EU neu zugelassen wurden.
 * Ein Direktimport aus den USA oder der Schweiz kann abweichen. Darum
 * werden die Merkmale VORGESCHLAGEN und nicht gesetzt -- der Haendler
 * klickt sie an, und damit hat er sie bestaetigt.
 */

/** Stichtag: ab hier mussten ALLE neu zugelassenen M1 es haben. */
const ALLE_NEUFAHRZEUGE = Date.UTC(2014, 10, 1); // 1. November 2014

/** Die Merkmals-IDs aus lib/equipmentDatabase.ts. */
export const PFLICHT_AB_11_2014 = ['esp', 'reifendruck'] as const;

export interface Pflichtvorschlag {
  /** IDs aus der Ausstattungsliste, die das Fahrzeug haben muss. */
  ids: string[];
  /** Ein Satz fuer die Oberflaeche, warum das vorgeschlagen wird. */
  grund: string | null;
}

/**
 * Wandelt das Erstzulassungsfeld in einen Zeitpunkt.
 *
 * Im Schein steht "11/2016" (Feld B als Monat/Jahr), aus dem Formular
 * kann auch "2016-11" oder ein volles Datum kommen. Alles andere gibt
 * null -- dann wird nichts vorgeschlagen.
 *
 * Bei Monatsangaben wird der ERSTE des Monats genommen. Das ist die
 * vorsichtige Richtung: "11/2014" zaehlt damit nicht als nach dem
 * Stichtag, obwohl der 01.11. genau darauf faellt -- doch, es zaehlt,
 * weil gleich gilt. Gemeint ist: Ein Fahrzeug aus 10/2014 faellt
 * heraus, auch wenn es am 31.10. zugelassen wurde.
 */
export function erstzulassungAlsZeit(roh: unknown): number | null {
  if (typeof roh !== 'string') return null;
  const text = roh.trim();
  if (!text) return null;

  // 11/2016 oder 11.2016
  const monatJahr = text.match(/^(\d{1,2})[./](\d{4})$/);
  if (monatJahr) {
    const m = Number(monatJahr[1]), j = Number(monatJahr[2]);
    if (m < 1 || m > 12) return null;
    return Date.UTC(j, m - 1, 1);
  }

  // 2016-11 oder 2016-11-23
  const iso = text.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (iso) {
    const j = Number(iso[1]), m = Number(iso[2]), t = Number(iso[3] ?? 1);
    if (m < 1 || m > 12) return null;
    return Date.UTC(j, m - 1, t);
  }

  // 23.11.2016
  const deutsch = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (deutsch) {
    const t = Number(deutsch[1]), m = Number(deutsch[2]), j = Number(deutsch[3]);
    if (m < 1 || m > 12) return null;
    return Date.UTC(j, m - 1, t);
  }

  // Nur ein Jahr: zu ungenau. "2014" kann vor oder nach dem Stichtag
  // liegen, und ein Haekchen auf Verdacht ist genau das Falsche.
  return null;
}

/**
 * Was muss dieses Fahrzeug nach dem Gesetz haben?
 *
 * @param erstzulassung Feld B aus dem Schein, z.B. "11/2016".
 * @param schonGesetzt  Was der Haendler bereits angehakt hat -- das
 *                      wird nicht noch einmal vorgeschlagen.
 */
export function pflichtausstattung(
  erstzulassung: unknown,
  schonGesetzt: readonly string[] = [],
): Pflichtvorschlag {
  const zeit = erstzulassungAlsZeit(erstzulassung);
  if (zeit === null || zeit < ALLE_NEUFAHRZEUGE) return { ids: [], grund: null };

  const offen = PFLICHT_AB_11_2014.filter((id) => !schonGesetzt.includes(id));
  if (offen.length === 0) return { ids: [], grund: null };

  return {
    ids: [...offen],
    grund: 'Seit dem 1.11.2014 muss jedes neu zugelassene Auto ESP und '
         + 'Reifendruckkontrolle haben (EU-Verordnung 661/2009). '
         + 'Bitte bestätigen — bei einem Import aus dem Ausland kann es abweichen.',
  };
}
