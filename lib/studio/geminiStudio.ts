/**
 * Das ganze Studiobild von Gemini — freistellen, Halle und Schatten in
 * einem Schritt.
 *
 * ── Warum ueberhaupt ───────────────────────────────────────────────
 *
 * Der eigene Weg scheitert an schwierigen Fotos: Das kostenlose
 * Freistellen im Browser laesst bei dunklen Autos auf dunklem Pflaster
 * ganze Stuecke Untergrund stehen (Live-Test, schwarzer Golf). Eine
 * Bild-KI hat dieses Problem nicht, weil sie das Bild versteht statt
 * Kanten zu suchen.
 *
 * ── Warum es trotzdem gefaehrlich ist ──────────────────────────────
 *
 * Eine Bild-KI malt das GANZE Bild neu, also auch das Fahrzeug. Dabei
 * verschwinden Kratzer und Dellen, Felgen bekommen andere Speichen,
 * Embleme veraendern sich. In einem Verkaufsinserat ist das eine falsche
 * Angabe zum Fahrzeug, und dafuer haftet der Haendler.
 *
 * Deshalb prueft diese Datei das Ergebnis nach: Das Fahrzeug im neuen
 * Bild wird mit dem Original verglichen. Weicht es zu stark ab, wird das
 * Bild verworfen und der Aufrufer nimmt den eigenen Weg. Lieber ein
 * schlichteres Bild als ein geschoentes Auto.
 *
 * NOCH NICHT AN ECHTEN FOTOS GEPRUEFT — es fehlt ein Gemini-Schluessel.
 * Die Schwelle in AEHNLICH_MIN muss am ersten Testlauf nachgezogen
 * werden.
 */

import sharp from 'sharp';

/*
 * Nano Banana 2. Das kleinere "lite" stand hier als Voreinstellung, und
 * genau daran lag es: In der Vorschau hielt sich das kleine Modell nicht
 * an die Anweisung — Kennzeichen nicht ueberdeckt, Scheiben nicht
 * gesaeubert. Dieselben Texte mit dem grossen Modell liefen sauber.
 */
const MODELL = process.env.GEMINI_BILD_MODELL || 'gemini-3.1-flash-image';
/*
 * 35 statt 60 Sekunden: Auf dem Hobby-Tarif bricht Vercel eine Funktion
 * nach 60 Sekunden hart ab. Dann kaeme gar keine Antwort beim Haendler
 * an — mit dem kuerzeren Limit bleibt Zeit, wenigstens das eigene Bild
 * zurueckzugeben.
 *
 * Mit 2K dauert ein Bild laenger als mit 1K. Gemessen an der echten
 * Schnittstelle (scripts/bildgroesse-probe.ts): 53,9 Sekunden fuer ein
 * 2K-Bild, davon ein Teil Hochladen ueber eine Hausleitung — auf
 * Vercel sitzt die Funktion im Rechenzentrum und ist schneller.
 *
 * 40 Sekunden passen zur Vorgabe 1K: Gemessen dauert ein 1K-Bild 12
 * Sekunden, also ist das reichlich Luft fuer einen langsamen Tag, und
 * auf dem Hobby-Tarif bleiben von den 60 Sekunden noch 20 fuer die
 * Nachbearbeitung. Wer auf Pro umstellt und GEMINI_BILD_GROESSE=2K
 * setzt, zieht GEMINI_ZEITLIMIT_MS auf 90000 nach.
 */
const ZEITLIMIT_MS = Number(process.env.GEMINI_ZEITLIMIT_MS || '40000');

/**
 * Wie gross Gemini das Bild rechnen soll: 1K, 2K oder 4K.
 *
 * ── Warum das der wichtigste Wert in dieser Datei ist ──────────────
 *
 * Ohne Angabe liefert Nano Banana 2 die Voreinstellung 1K, also rund
 * 1024 Punkte Breite. Im Browser wird das Studiobild aber mit bis zu
 * 2000 Punkten angezeigt — der Rest war hochgerechnet. Genau so sieht
 * ein hochgerechnetes Bild aus: weicher Lack, verwaschene Spaltmasse,
 * matschige Embleme, Felgenspeichen ohne Kante. Das ist der Grund,
 * warum fertige Bilder "wie gemalt" wirkten, obwohl das Modell alles
 * richtig gemacht hatte. Mehr Saetze in der Anweisung haetten daran
 * nichts geaendert.
 *
 * Welche Werte die Schnittstelle annimmt, ist nicht geraten, sondern
 * gemessen (scripts/bildgroesse-feldprobe.ts, kostet nichts, weil ein
 * falscher Wert vor der Berechnung abgelehnt wird):
 *
 *   generationConfig.imageConfig.imageSize  → "Supported values are:
 *   1K, 2K, 4K, 512, 512P, 512PX."
 *
 * Das in den Unterlagen genannte response_format auf oberster Ebene
 * kennt v1beta dagegen nicht ("Unknown name").
 *
 * 2K und nicht 4K: 2K deckt die 2000 Punkte der Anzeige ab, 4K kostet
 * mehr und dauert laenger, ohne dass man es im Inserat sieht.
 *
 * ── Warum trotzdem 1K die Vorgabe ist ──────────────────────────────
 *
 * Weil der Tarif entscheidet, nicht der Geschmack. Gemessen dauert ein
 * 2K-Bild 36 Sekunden, ein 1K-Bild 12. Auf dem Hobby-Tarif beendet
 * Vercel die Funktion nach 60 Sekunden — mit 2K plus Nachbearbeitung
 * plus einem zweiten Anlauf nach HTTP 429 reicht das nicht, und dann
 * bekommt der Haendler gar kein Bild statt eines weicheren.
 *
 * Sobald das Geschaeftskonto steht und der Pro-Tarif laeuft, gehoert
 * hier GEMINI_BILD_GROESSE=2K gesetzt. Das ist eine Variable in Vercel,
 * keine Veroeffentlichung.
 */
const BILD_GROESSE = process.env.GEMINI_BILD_GROESSE || '1K';

/**
 * Wie breit das Bild bei dieser Groesse wirklich ankommt.
 *
 * Nicht gerechnet, sondern gemessen (scripts/groesse-vergleich.ts):
 * 1K liefert 1264 Punkte, 2K liefert 2528 — nicht 1024 und 2048, wie
 * die Namen nahelegen.
 *
 * Die Zahl wird gebraucht, damit die Route das Ergebnis nicht wieder
 * hochrechnet. Ein echtes Bild mit 1264 Punkten ist schaerfer als
 * dasselbe Bild auf 2000 aufgeblasen.
 *
 * 4K steht hier mit 2048, weil es nicht gemessen ist und die Anzeige
 * ohnehin nicht mehr als 2000 Punkte zeigt — geschaetzt wird nichts.
 */
export const ECHTE_BREITE = ({
  '512': 632, '512P': 632, '512PX': 632,
  '1K': 1264,
  '2K': 2528,
  '4K': 2048,
} as Record<string, number>)[BILD_GROESSE] ?? 1264;

/**
 * Wie aehnlich das Fahrzeug dem Original mindestens bleiben muss, 0 bis 1.
 *
 * Verglichen werden Graustufen-Miniaturen des Fahrzeugbereichs. Ein
 * anderer Hintergrund und ein neuer Schatten aendern den Wert kaum, ein
 * neu erfundenes Auto sehr wohl.
 */
/*
 * Nur noch eine Notbremse, keine Qualitaetspruefung.
 *
 * Solange der eigene Kompositor das Bild baute, war 0,82 sinnvoll: Dort
 * durfte sich am Fahrzeug fast nichts aendern. Jetzt macht Gemini alles
 * — freistellen, einsetzen, Schatten — und dabei aendert sich naturgemaess
 * viel. Eine strenge Schwelle wuerde genau die Arbeit verwerfen, die
 * gewuenscht ist.
 *
 * 0,55 faengt nur noch den Fall ab, dass ein voellig anderes Bild
 * zurueckkommt. Wer strenger pruefen will, setzt GEMINI_AEHNLICH_MIN.
 */
const AEHNLICH_MIN = Number(process.env.GEMINI_AEHNLICH_MIN || '0.55');

/*
 * Wie viel Prozent des Bildes sich mindestens von der LEEREN HALLE
 * unterscheiden muessen, damit ein Fahrzeug darin stehen kann.
 *
 * Gemessen statt geschaetzt (scripts/leerer-raum-probe.ts, Vergleich
 * ueber 256er-Miniaturen): Die leere Halle zurueckzubekommen ergibt
 * 0,0 Prozent. Ein Fahrzeug ueber 30 Prozent der Bildbreite ergibt
 * 5,7, ueber 50 Prozent 15,8.
 *
 * Deshalb fuenf und nicht zwoelf: Zwoelf haette ein Fahrzeug ueber 40
 * Prozent der Breite verworfen (10,2) — und kleiner als vorgesehen
 * stellt Gemini das Auto regelmaessig hin. Fuenf trennt sicher, was
 * hier getrennt werden muss: Auto da oder Auto nicht da.
 */
const LEERER_RAUM_MAX = Number(process.env.GEMINI_LEERER_RAUM_MAX || '5');

/*
 * Die gesamte Arbeit steht in diesem Text.
 *
 * Auf ausdruecklichen Wunsch macht Gemini alles: freistellen, in den
 * Raum setzen, Groesse waehlen, auf den Boden stellen, Schatten, Licht,
 * Scheiben und das Haendlerschild. Daneben laeuft kein eigener
 * Rechenschritt mehr, der etwas davon korrigiert.
 *
 * Damit haengt das Ergebnis vollstaendig an diesen Saetzen. Sie sind
 * nach Aufgaben geordnet und nennen Zahlen, wo Zahlen moeglich sind:
 * Ein Modell haelt sich eher an "etwa die Haelfte der Bildbreite" als
 * an "nicht zu gross".
 */
export type SchildModus = 'name' | 'neutral' | 'original';

/**
 * Die Anweisung an Gemini.
 *
 * ── Warum sie so kurz ist ──────────────────────────────────────────
 *
 * Hier standen bis zum 30.11.2026 rund 22.000 Zeichen: acht Schritte,
 * sieben benannte Fehler aus echten Laeufen, eine Schlusspruefung mit
 * neun Punkten. Gewachsen war der Text Absatz fuer Absatz, jedes Mal
 * nach einem misslungenen Bild.
 *
 * Gebracht hat er wenig. Dreimal stand darin, dass jeder Kratzer,
 * jede Delle und jeder Fleck stehenbleiben muss -- und die
 * Maengelpruefung fand am 30.11.2026 trotzdem zwei von drei Dingen
 * im Ergebnis nicht wieder. Ein langer Text mit vielen Verboten
 * lenkt ein Modell eher ab, als dass er es fuehrt.
 *
 * Fabian hat deshalb entschieden, auf diese zwei Saetze zu kuerzen.
 * Die alte Fassung steht vollstaendig in der Git-Historie (vor Commit
 * "Gemini-Anweisung auf zwei Saetze kuerzen") und laesst sich jederzeit
 * zurueckholen.
 *
 * ── Was der kurze Text NICHT mehr sagt ─────────────────────────────
 *
 * Nicht mehr erwaehnt werden die sieben Fehler, die in echten Laeufen
 * aufgetreten sind: Hecke und Himmel hinter den hinteren Seitenscheiben,
 * Boden spiegelt wie Glas, Farbe ausgewaschen bis ins Graue, fehlender
 * Kontaktschatten unter den Reifen, zu glatte Flaechen ohne Korn. Wenn
 * eines davon zurueckkommt, liegt es hieran -- das ist der Preis der
 * Kuerze und er war bekannt.
 *
 * Das Kennzeichen haengt NICHT an diesem Text. Es wird vor dem Aufruf
 * vom eigenen Code abgedeckt und danach noch einmal gesucht und
 * ueberdeckt (siehe app/api/studio-eigen/verarbeiten/route.ts). Genau
 * deshalb ist die Kuerzung an dieser Stelle gefahrlos: Der einzige
 * Punkt, an dem Datenschutz haengt, stand noch nie allein in der
 * Anweisung.
 *
 * Ob das Ergebnis besser oder schlechter wird, entscheidet nicht die
 * Meinung, sondern der Vergleich am selben Foto:
 *   npx tsx scripts/gemini-studio-lauf.ts <foto> <raum>
 * Die Maengelpruefung im selben Lauf sagt, was verlorengegangen ist.
 */
const anweisung = (firma?: string | null, schild: SchildModus = 'name') =>
  /*
   * Der erste Satz, und der wichtigste.
   *
   * Am 02.12.2026 kam das Auto aus dem ersten echten Haendlerfoto
   * geputzt zurueck: Wassertropfen von der Motorhaube weg,
   * Scheinwerfer poliert, Stossstange glatt, dazu ein Kennzeichen an
   * einem Wagen, der vorne keins hat. Die Anweisung sagte bis dahin
   * nur, welche EINZELNEN Dinge stehenbleiben muessen -- eine Liste,
   * und was nicht auf der Liste steht, raeumt das Modell auf.
   *
   * Darum steht jetzt die Regel vor der Liste: Das Auto selbst wird
   * NICHT angefasst. Geaendert wird nur, was um das Auto herum ist.
   */
  /*
   * Fabian am 04.12.2026, woertlich: "gemini macht alles aber malt nix
   * neu nix neues erfinden."
   *
   * Dieser Satz steht ganz vorn, weil er die Bedingung ist, unter der
   * dieser Weg ueberhaupt wieder laeuft. Gemessen wurde an acht
   * Laeufen mit demselben Foto, dass das Modell sich nicht immer
   * daran haelt: etwa jedes dritte Bild gespiegelt, gestreckt, Rost
   * erfunden oder Wasserflecken wegpoliert. Vier automatische
   * Pruefungen, die die schlechten Laeufe finden sollten, sind
   * gemessen worden und alle vier haben die Gruppen nicht getrennt.
   *
   * Die Anweisung ist damit die einzige Sicherung, die es gibt. Jeder
   * Satz darunter ist ein Fehler, der einmal passiert ist.
   */
  'Do not paint the car again and do not invent anything that is not in image 1. ' +
  // Fabian am 24.12.2026: "lasse das auto original aendere nur den hintergrund"
  'Leave the car exactly as it is in the original. Change only the background. ' +
  // Gemessen am 24.12.2026: frei schwebende A-Saeule mit Aussenspiegel.
  'If a part of the car is hidden behind the body from this angle, leave it hidden. Do not add a pillar, a mirror, an aerial or any other part that is not visible in image 1. '
  + 'Do not change the car itself in any way. Leave it exactly as it is in image 1: same paint, same dirt, same wear, same parts, same number plate or no number plate at all. You are only allowed to change what is AROUND the car -- the background, the ground and the light. If something about the car looks worn, dirty or damaged, that is how the car is, and it stays. Add nothing to the car that is not in image 1. '
  + 'Leave every scratch, scuff, dent, stone chip, rust spot, kerbed rim, sticker, dirt and dirty patch on this car exactly as it is in image 1. '
  + 'Put the car into the showroom shown in image 2.\n\n'

  /*
   * Fremde Fahrzeuge.
   *
   * Am 04.12.2026 abends kam der Seat mit dem VW Golf des Nachbarn
   * zurueck -- der stand im Originalfoto hinter ihm auf dem Hof und
   * ist mit in die Halle gewandert, Kennzeichen inklusive. Ein fremdes
   * Kennzeichen im Inserat des Haendlers ist ein personenbezogenes
   * Datum eines Dritten.
   *
   * Nur EIN Fahrzeug kommt in den Raum.
   */
  + 'There is exactly one car for sale in image 1 -- the one in the foreground. Any other vehicle in image 1 belongs to the yard, not to the sale: leave every other car, van and trailer out of the new picture completely, together with their number plates. Also leave out people, buildings, fences, signs and the sky.\n\n'

  /*
   * Wie gross das Auto im Raum steht.
   *
   * In der langen Anweisung stand bis zum 30.11.2026 eine Zahl dafuer.
   * Beim Kuerzen ist sie mit rausgeflogen, und seitdem waehlt das
   * Modell die Groesse selbst. Am 02.12.2026 fuellte die E-Klasse den
   * Raum fast vollstaendig aus: Decke knapp ueber dem Dach, Rueckwand
   * direkt hinter dem Heck. Das sieht nicht nach Ausstellungsraum aus,
   * sondern nach einer Kiste, in die jemand ein Auto gestellt hat.
   *
   * Ein Modell haelt sich eher an "etwa zwei Drittel der Bildbreite"
   * als an "nicht zu gross" -- darum stehen hier Zahlen.
   */
  + 'The room is a large hall and the camera stands well back. The car must take up about two thirds of the image width, not more. Do not show the ceiling: the picture ends on the wall, well above the roof of the car. Leave clear space above the roof -- at least the height of one wheel -- and leave floor visible in front of the car and behind it. The car must not touch any wall, the ceiling or the edge of the picture.\n\n'

  /*
   * Der Satz gegen das Neuzeichnen.
   *
   * Am 02.12.2026 kam das erste echte Haendlerfoto: eine dunkelblaue
   * E-Klasse W211, von vorne RECHTS fotografiert, Tuer offen, nasse
   * Motorhaube. Gemini lieferte dasselbe Auto von vorne LINKS, Tuer
   * zu, auf anderen Felgen. Also kein freigestelltes Foto im neuen
   * Raum, sondern ein NEU GEZEICHNETES Auto, das dem echten aehnelt.
   *
   * Das ist der schwerste Fehler, den die Bildverarbeitung machen
   * kann: Wenn das Modell die Ansicht frei waehlt, zeichnet es jedes
   * Blech neu, und dann steht kein Kratzer mehr da, wo er wirklich
   * ist. Der Haendler haftet fuer ein Bild, das es so nie gab.
   *
   * Darum wird die Kameraposition hier ausdruecklich festgenagelt.
   * Wenn das Auto wieder gedreht zurueckkommt, liegt es an diesem
   * Satz -- und dann ist der Weg ueber Gemini allein am Ende.
   */
  + 'Keep the camera exactly where it was in image 1: same angle, same side of the car, same height, same distance. '
  + 'Do not rotate, mirror, re-pose or re-draw the car, and do not close an open door or change the wheels. '
  + 'Cut this exact car out of image 1 and place it in the new room unchanged.\n\n'

  /*
   * Der eine Satz, der zurueckkam.
   *
   * Die gekuerzte Anweisung liess am 30.11.2026 in beiden Laeufen die
   * alte Umgebung in den Scheiben stehen: im Golf VII ein Nadelbaum in
   * der hinteren Seitenscheibe, im Q7 die Hecke. Das ist die Stelle,
   * in die ein Kaeufer hineinzoomt, weil er den Innenraum sehen will.
   *
   * Er steht hier einzeln und nicht als neuer Absatz-Block: Wenn die
   * Scheiben wieder gruen werden, liegt es an diesem Satz, und man
   * kann ihn aendern, ohne den Rest anzufassen.
   */
  + 'Look through every window, especially the small rear ones: nothing of the old place may stay visible behind the glass — no hedge, no tree, no sky.\n\n'

  + (schild === 'original'
    ? 'Leave the number plate as it is.'
    : schild === 'name' && firma
      ? `Cover the number plate with a plain dark sign reading "${firma}".`
      : 'Cover the number plate with a plain dark sign without text.');

/**
 * Die Anweisung im Wortlaut — fuer scripts/anweisung-zeigen.ts.
 *
 * Der Schalter `kurz` hat keine Wirkung mehr: Seit dem 30.11.2026 gibt
 * es nur noch eine Fassung, und die ist die kurze. Der Parameter
 * bleibt stehen, damit die Aufrufer unveraendert weiterlaufen.
 */
export const anweisungFuerGemini = (firma?: string | null, schild: SchildModus = 'name', _kurz = false) =>
  anweisung(firma, schild);


function mitZeitlimit<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);
}

/** Anteil deutlich veraenderter Bildpunkte in Prozent, an 256er-Miniaturen. */
async function anteilGeaendert(a: Buffer, b: Buffer): Promise<number> {
  const masse = { width: 256, height: 256, fit: 'fill' as const };
  const [ga, gb] = await Promise.all([
    sharp(a).flatten({ background: '#808080' }).resize(masse).greyscale().raw().toBuffer(),
    sharp(b).flatten({ background: '#808080' }).resize(masse).greyscale().raw().toBuffer(),
  ]);
  let zaehler = 0;
  for (let i = 0; i < ga.length; i++) if (Math.abs(ga[i] - gb[i]) > 25) zaehler++;
  return (zaehler / ga.length) * 100;
}

/** Mittlere Abweichung zweier Graustufen-Miniaturen, als Aehnlichkeit 0 bis 1. */
async function aehnlichkeit(a: Buffer, b: Buffer): Promise<number> {
  const masse = { width: 96, height: 96, fit: 'fill' as const };
  const [ga, gb] = await Promise.all([
    sharp(a).flatten({ background: '#808080' }).resize(masse).greyscale().raw().toBuffer(),
    sharp(b).flatten({ background: '#808080' }).resize(masse).greyscale().raw().toBuffer(),
  ]);
  let summe = 0;
  for (let i = 0; i < ga.length; i++) summe += Math.abs(ga[i] - gb[i]);
  return 1 - summe / (ga.length * 255);
}

/*
 * Aehnlichkeit NUR des Fahrzeugs, unabhaengig davon, wo es im Bild steht.
 *
 * Seit Gemini das Auto verschieben darf, taugt der Vergleich ganzer Bilder
 * nicht mehr: Ein gutes Ergebnis, bei dem nur die Lage anders ist, kam auf
 * 0,735 und waere abgelehnt worden. Deshalb wird in beiden Bildern das
 * Fahrzeug gesucht, ausgeschnitten und auf dieselbe Groesse gebracht.
 * Verglichen wird dann Blech mit Blech.
 *
 * Findet das Modell in einem der beiden Bilder kein Fahrzeug, gibt es
 * null zurueck — dann prueft der Aufrufer wie bisher das ganze Bild.
 * Lieber streng ablehnen als blind durchwinken.
 */
async function fahrzeugAusschnitt(bild: Buffer): Promise<Buffer | null> {
  const { fahrzeugKastenFinden } = await import('./kennzeichenModell');
  const kasten = await fahrzeugKastenFinden(bild);
  if (!kasten || kasten === 'keins') return null;

  const meta = await sharp(bild).metadata();
  const b = meta.width ?? 0, h = meta.height ?? 0;
  if (!b || !h) return null;

  const links = Math.max(0, Math.round(kasten.x0 * b));
  const oben  = Math.max(0, Math.round(kasten.y0 * h));
  const breit = Math.min(b - links, Math.round((kasten.x1 - kasten.x0) * b));
  const hoch  = Math.min(h - oben,  Math.round((kasten.y1 - kasten.y0) * h));
  if (breit < 32 || hoch < 32) return null;

  return sharp(bild).extract({ left: links, top: oben, width: breit, height: hoch })
    .jpeg({ quality: 92 }).toBuffer();
}

/**
 * Vergleicht Foto und Ergebnis -- und prueft dabei, ob das Fahrzeug
 * gespiegelt wurde.
 *
 * ── Warum die Spiegelpruefung ──────────────────────────────────────
 *
 * Gemini zeichnet das Auto neu, statt es freizustellen, und waehlt
 * dabei manchmal die andere Seite. Am Haendlerfoto vom 02.12.2026
 * (E-Klasse, von vorne RECHTS fotografiert) kam in zwei von fuenf
 * Laeufen ein Wagen von vorne LINKS zurueck -- einmal sogar, nachdem
 * drei Saetze in der Anweisung genau das verboten hatten.
 *
 * Ein gespiegeltes Auto ist kein Schoenheitsfehler: Der Kratzer sitzt
 * dann auf der falschen Seite, die Beifahrertuer ist die Fahrertuer,
 * und der Haendler haftet fuer das Bild.
 *
 * Die Pruefung ist einfacher als sie klingt: Das Ergebnis wird einmal
 * mit dem Fahrzeugausschnitt des Fotos verglichen und einmal mit
 * dessen Spiegelbild. Gewinnt das Spiegelbild deutlich, wurde
 * gespiegelt. Das ist eine viel leichtere Frage als "ist das dasselbe
 * Auto" -- es ist dieselbe Aufnahme, nur seitenverkehrt.
 *
 * Der Ausschnitt wird je Bild nur EINMAL gesucht; das Fahrzeugmodell
 * braucht rund sieben Sekunden je Aufruf.
 */
export interface FahrzeugVergleich {
  /** Aehnlichkeit in der richtigen Richtung. */
  aehnlich: number;
  /** Aehnlichkeit, wenn man das Foto spiegelt. */
  gespiegelt: number;
}

export async function fahrzeugVergleich(a: Buffer, b: Buffer): Promise<FahrzeugVergleich | null> {
  const [ca, cb] = await Promise.all([fahrzeugAusschnitt(a), fahrzeugAusschnitt(b)]);
  if (!ca || !cb) return null;
  const caGespiegelt = await sharp(ca).flop().jpeg({ quality: 92 }).toBuffer();
  const [gerade, verkehrt] = await Promise.all([
    aehnlichkeit(ca, cb),
    aehnlichkeit(caGespiegelt, cb),
  ]);
  return { aehnlich: gerade, gespiegelt: verkehrt };
}

export interface StudioErgebnis {
  bild: Buffer;
  aehnlich: number;
  /**
   * Anteil der Bildpunkte, die sich deutlich geaendert haben, in Prozent.
   *
   * Die Aehnlichkeit allein sagt zu wenig: Ein Bild, an dem Gemini nur
   * die Scheiben gesaeubert hat, und ein Bild, das es unveraendert
   * zurueckschickt, liegen beide bei 0,98. Dieser Wert unterscheidet
   * beide Faelle — bei einer echten Aenderung liegt er ueber 1 Prozent,
   * bei einer blossen Rueckgabe nahe null.
   */
  geaendert: number;
  /** Was Gemini am Fahrzeug gesehen hat -- null, wenn es nichts geschrieben hat. */
  befunde: string | null;
  /** Ob dieselben Punkte im Ergebnis noch zu sehen sind, laut Gemini. */
  erhalten: string | null;
}

/**
 * Baut das Studiobild. Gibt null zurueck, wenn kein Schluessel gesetzt
 * ist, etwas schiefgeht oder das Ergebnis dem Original zu unaehnlich ist.
 */
export async function studioBildMitGemini(
  foto: Buffer,
  raumBild: Buffer,
  zielBreite: number,
  zielHoehe: number,
  /** Name fuers Haendlerschild. Leer: nur ein dunkles Schild ohne Text. */
  firma?: string | null,
  /** Wird nach jedem Bild aufgerufen, das Google berechnet hat. */
  gezaehlt?: Bildzaehler,
  /** Was mit dem Kennzeichen geschehen soll. */
  schild: SchildModus = 'name',
  /** Kurze Anweisung statt der langen — zum Vergleichen am selben Foto. */
  kurz = false,
): Promise<StudioErgebnis | null> {
  const key = process.env.GEMINI_API_KEY;
  letzterGrund = '';
  if (!key) { letzterGrund = 'kein Schluessel'; return null; }

  const start = Date.now();
  try {
    const anfrageSenden = async () => {
      /*
       * 2048 und Qualitaet 94 fuer das Fahrzeugfoto: Das Modell kann nur
       * erhalten, was es sieht. Bei 1536/90 waren Spaltmasse, Schrift auf
       * dem Heck und Kratzer im Lack schon in der EINGABE weich — was
       * dann im Ergebnis fehlt, hat nie an der Anweisung gelegen.
       * Die Halle bleibt klein: eine ruhige Flaeche braucht keine
       * Schaerfe und blaeht die Anfrage nur auf.
       */
      const auto = await sharp(foto).resize(2048, 2048, { fit: 'inside' }).jpeg({ quality: 94 }).toBuffer();
      const halle = await sharp(raumBild).resize(1536, 1536, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer();

      return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELL}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{
            parts: [
              /* Nur noch eine Anweisung. `kurz` bleibt ohne Wirkung,
                 siehe Kommentar bei anweisungFuerGemini. */
              { text: anweisung(firma, schild) },
              { inline_data: { mime_type: 'image/jpeg', data: auto.toString('base64') } },
              { inline_data: { mime_type: 'image/jpeg', data: halle.toString('base64') } },
            ],
          }],
          generationConfig: {
            /* TEXT dazu, weil die Anweisung am Ende zwei Zeilen
               verlangt: was an Maengeln da war und ob es noch zu sehen
               ist. Ohne TEXT verwirft Google diesen Teil stillschweigend
               und das Bild sieht genauso aus wie vorher. */
            responseModalities: ['IMAGE', 'TEXT'],
            imageConfig: { aspectRatio: '3:2', imageSize: BILD_GROESSE },
          },
        }),
      });
    };

    let antwort = await mitZeitlimit(anfrageSenden(), ZEITLIMIT_MS);

    if (!antwort) { console.error('[gemini-studio] Zeitlimit'); return null; }

    /*
     * 429 heisst bei Google nicht "kaputt", sondern "zu schnell": In Tier 1
     * gilt eine Ausgabenbremse von 10 $ je 10 Minuten, dazu Grenzen je
     * Minute. Ein kurzer Ausschlag ist nach ein paar Sekunden vorbei,
     * deshalb ein zweiter Versuch, bevor der eigene Weg genommen wird.
     * 503 ist dasselbe Spiel auf Googles Seite.
     */
    if (antwort.status === 429 || antwort.status === 503) {
      console.warn('[gemini-studio] HTTP', antwort.status, '— zweiter Versuch in 4 s');
      await new Promise((ok) => setTimeout(ok, 4000));
      const zweite = await mitZeitlimit(anfrageSenden(), ZEITLIMIT_MS);
      if (zweite && zweite.ok) {
        antwort = zweite;
      } else {
        console.error('[gemini-studio] auch der zweite Versuch scheiterte');
        return null;
      }
    } else if (!antwort.ok) {
      console.error('[gemini-studio] HTTP', antwort.status, (await antwort.text()).slice(0, 300));
      return null;
    }

    /* Ab hier hat Google geantwortet und damit ein Bild berechnet —
       das wird abgerechnet, auch wenn die Pruefung es gleich verwirft. */
    await gezaehlt?.(1);
    const daten = await antwort.json();
    const teile: Array<{ inlineData?: { data?: string }; text?: string }> = daten?.candidates?.[0]?.content?.parts ?? [];
    const bildTeil = teile.find((t) => t.inlineData?.data);
    if (!bildTeil?.inlineData?.data) { console.error('[gemini-studio] Kein Bild in der Antwort'); return null; }

    /*
     * Die zwei Zeilen am Ende der Anweisung: was an Maengeln da war,
     * und ob es im Ergebnis noch zu sehen ist.
     *
     * Sie sind Aussagen des Modells ueber die eigene Arbeit, also kein
     * Beweis — aber sie sind nachpruefbar, und das war die Liste vorher
     * nicht. Der Haendler kennt sein Auto und haelt sie dagegen.
     * Fehlen sie ganz, bleiben die Felder leer; das Bild wird deshalb
     * nicht verworfen.
     */
    const gesagt = teile.map((t) => t.text ?? '').join('\n');
    const zeile = (wort: string): string | null => {
      const m = gesagt.match(new RegExp('^\\s*' + wort + '\\s*:?\\s*(.+)$', 'im'));
      return m ? m[1].trim() : null;
    };
    const befunde = zeile('BEFUNDE');
    const erhalten = zeile('ERHALTEN');
    if (befunde) console.info('[gemini-studio] Befunde:', befunde);
    if (erhalten) console.info('[gemini-studio] erhalten:', erhalten);
    if (!befunde) {
      console.warn('[gemini-studio] Keine Befundzeile in der Antwort -- Maengel sind damit ungeprueft');
      /* Damit man unterscheiden kann: hat Gemini gar nichts geschrieben,
         oder etwas anderes als die verlangten zwei Zeilen? */
      console.warn('[gemini-studio] Text der Antwort (' + gesagt.length + ' Zeichen):', gesagt.slice(0, 400) || '(leer)');
    }

    const bild = await sharp(Buffer.from(bildTeil.inlineData.data, 'base64'))
      .resize(zielBreite, zielHoehe, { fit: 'fill' })
      .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
      .toBuffer();

    /*
     * Pruefung: Ist das noch dasselbe Auto?
     *
     * Verglichen wird grob ueber das ganze Bild. Das ist absichtlich
     * streng genug, um ein neu erfundenes Fahrzeug zu bemerken, und grob
     * genug, um einen anderen Hintergrund zu verzeihen.
     */
    /*
     * Erst Blech gegen Blech. Nur wenn das Fahrzeugmodell nicht laeuft,
     * wird ersatzweise das ganze Bild verglichen.
     */
    /*
     * Zuerst die Frage, die alles andere erledigt: Ist ueberhaupt ein
     * Auto im Ergebnis?
     *
     * Im Live-Test kamen Bilder zurueck, die nur die leere Halle
     * zeigten — Wand, Boden, sonst nichts. Die Aehnlichkeitspruefung
     * unten hat das durchgewinkt (0,796 und 0,851 gegen eine Schwelle
     * von 0,55), denn sie vergleicht mit dem Originalfoto, und ein
     * leerer Raum ist einem Hof mit Auto ungefaehr so unaehnlich wie
     * eine gelungene Freistellung.
     *
     * Der richtige Vergleich ist der mit dem RAUM: Wenn sich das
     * Ergebnis kaum von der leeren Halle unterscheidet, steht da kein
     * Fahrzeug. Ein Auto deckt nach unserer eigenen Vorgabe rund die
     * halbe Bildbreite ab und veraendert damit zwangslaeufig einen
     * zweistelligen Prozentsatz der Bildpunkte.
     */
    const gegenRaum = await anteilGeaendert(raumBild, bild);
    console.info('[gemini-studio] Unterschied zur leeren Halle:', gegenRaum.toFixed(1), '%');
    if (gegenRaum < LEERER_RAUM_MAX) {
      letzterGrund = `verworfen, kein Fahrzeug im Bild (nur ${gegenRaum.toFixed(1)} % Unterschied zur leeren Halle)`;
      console.warn('[gemini-studio]', letzterGrund);
      return null;
    }

    const vergleich = await fahrzeugVergleich(foto, bild);
    const nurAuto = vergleich ? vergleich.aehnlich : null;
    const aehnlich = nurAuto ?? await aehnlichkeit(foto, bild);
    console.info('[gemini-studio] Vergleich',
      nurAuto === null ? 'ganzes Bild (Fahrzeugmodell lieferte nichts)' : 'nur Fahrzeug');
    console.info('[gemini-studio] fertig in', Date.now() - start, 'ms, Aehnlichkeit', aehnlich.toFixed(3));
    if (aehnlich < AEHNLICH_MIN) {
      letzterGrund = `verworfen, Fahrzeug weicht zu stark ab (${aehnlich.toFixed(3)} unter ${AEHNLICH_MIN})`;
      console.warn('[gemini-studio]', letzterGrund);
      return null;
    }
    return { bild, aehnlich, geaendert: await anteilGeaendert(foto, bild), befunde, erhalten };
  } catch (err) {
    letzterGrund = 'Fehler: ' + (err instanceof Error ? err.message : String(err));
    console.error('[gemini-studio] fehlgeschlagen:', err);
    return null;
  }
}

/*
 * ── Zweiter Weg: Gemini verfeinert nur ─────────────────────────────
 *
 * Warum es diesen Weg gibt: Gemini haelt sich nicht an Groessenangaben.
 * Zwei Versuche mit klaren Zahlen im Text ("etwa 55 Prozent der
 * Bildbreite, hoechstens 65", "mindestens 15 Prozent freier Boden an
 * jeder Seite") aenderten nichts — das Auto fuellte weiter fast das
 * ganze Bild, und die Halle wirkte wie eine Garage.
 *
 * Also bestimmt der Kompositor die Groesse, und Gemini bekommt das
 * fertig zusammengesetzte Bild. Es darf dann nur noch das tun, was es
 * wirklich besser kann als eine Rechnung: Schatten, Licht und die
 * Spiegelungen in den Scheiben.
 *
 * Weil Lage und Groesse festliegen, vergleicht die Pruefung hier das
 * GANZE Bild und darf streng sein.
 */
const VERFEINERN_MIN = Number(process.env.GEMINI_VERFEINERN_MIN || '0.90');

/*
 * Wie viel Prozent des Bildes Gemini mindestens angefasst haben muss.
 *
 * Ein Modell, das die Aufgabe ueberspringt, schickt das Eingabebild
 * beinahe unveraendert zurueck. Die Aehnlichkeit liegt dann bei 0,98 —
 * genau wie bei einer gelungenen Verfeinerung, denn auch die aendert nur
 * Scheiben, Schatten und Licht. Nur der Anteil geaenderter Bildpunkte
 * trennt beide Faelle: gemessen 4,9 Prozent bei echter Arbeit, nahe null
 * bei blosser Rueckgabe.
 */
const GEAENDERT_MIN = Number(process.env.GEMINI_GEAENDERT_MIN || '0.8');

const verfeinernText = (firma?: string | null) =>
  'Image 1 shows a car that has already been placed into a showroom at exactly the right size and position, but it still looks pasted in. '
  + 'Your MOST IMPORTANT task is the glass: look carefully through the windscreen, the side windows and the rear window of the car. '
  + 'Whatever is visible through that glass comes from the place where the car was originally photographed, so every other car, fence, tree, building, street, sky and person behind the glass must be painted over. '
  + 'Replace all of it with the calm, plain reflections and surfaces of this showroom, so that only this hall can be seen in the glass. '
  + 'Keep the glass as glass: it stays transparent where it was transparent, the seats, the steering wheel and the interior stay visible, and the tint stays exactly as dark as it is now. '
  + 'Your second task is the ground shadow: add a realistic soft shadow under the car, darkest under the tyres and the underbody, fading out softly, lying only on the floor and never on the walls. '
  + 'Your third task is the light: match brightness, contrast and white balance of the car to the light of this hall, without repainting the car. '
  + 'Keep the picture exactly as bright as image 1: wall, floor and empty space must keep their brightness, and you must not darken the room, not even slightly — a dark showroom looks cheap in a listing. '
  + 'Everything else must stay exactly as it is. '
  + 'Keep the car exactly where it is and exactly as large as it is: do not move it, do not scale it, do not rotate it, do not mirror it and do not re-frame the picture. '
  + 'Keep the room exactly as it is: same walls, same floor, same ceiling lights, same camera, same framing. '
  + 'The car itself must stay exactly as photographed: same shape, same colour, same wheels, same badges, same trim, same mirrors. '
  + (firma
    ? `Your fourth task is the number plate: cover it completely with a plain dark rectangular dealer sign, in the same place, at the same angle and with the same size and shape as the plate, so that not one character of the original plate stays readable. `
      + `On that sign write this text and nothing else, in clean white letters, centred: "${firma}". `
      + `Spell it exactly like this, letter by letter, with no letter added, removed or exchanged: ${[...firma].map((z) => (z === ' ' ? 'SPACE' : z)).join('-')}. `
      + `Read your own result back before you finish and compare it letter by letter with that spelling; a dealer name with one wrong letter is worse than no sign at all, because it would stand on every photo of the listing. `
    : 'Your fourth task is the number plate: cover it completely with a plain dark rectangular sign, in the same place and at the same angle as the plate, so that not one character of it stays readable, and write no text on that sign. ')
  + 'Do not add people, other vehicles, plants, text, logos or watermarks, and return exactly one photorealistic image with the same dimensions as image 1. '
  + 'Before you finish, check the result once more: is any car, fence, tree, building, street or sky still visible through the windscreen, a side window or the rear window? '
  + 'If anything like that is still there, paint it over with the plain surfaces of this hall, because a showroom photograph in which the old surroundings show through the glass is the one mistake you must not make.';

/**
 * Nimmt das fertig zusammengesetzte Studiobild und laesst Gemini nur
 * Schatten, Licht und Scheiben verbessern.
 *
 * null heisst: nicht verwendbar — dann bleibt das Bild des Kompositors.
 */
/**
 * Warum eine Verfeinerung nicht benutzt wurde. Steht in der Antwort und
 * damit in der Konsole des Browsers — sonst raet man beim Testen, ob
 * Gemini lief, verworfen wurde oder gar nicht erst antwortete.
 */
export let letzterGrund = '';

/**
 * Rueckmeldung: "Google hat gerade ein Bild erzeugt."
 *
 * Abgerechnet wird je erzeugtes Bild, nicht je fertiges Foto. Ein
 * fertiges Foto braucht oft zwei bis drei: einen zweiten Anlauf, wenn die
 * Pruefung das erste Ergebnis verwirft, und den Verfeinerungslauf. Die
 * Route buchte nur die Bilder, die ANKAMEN — die verworfenen stehen
 * trotzdem auf der Google-Rechnung. Genau das war die Luecke zwischen
 * api_costs und der Monatsrechnung.
 *
 * Bewusst ein Rueckruf und kein modulweiter Zaehler: Schritt 2 schickt
 * drei Fotos gleichzeitig durch, und die liefen in derselben Instanz —
 * ein gemeinsamer Zaehler haette die Aufrufe untereinander vertauscht.
 */
export type Bildzaehler = (anzahl: number) => void | Promise<void>;

/** Welches Modell tatsaechlich gefragt wurde — zur Anzeige im Browser. */
export const GENUTZTES_MODELL = MODELL;

/**
 * Anteil geaenderter Bildpunkte in einem Ausschnitt, in Prozent.
 *
 * Gebraucht fuer die obere Haelfte des Fahrzeugs: Dort sitzen die
 * Scheiben. Ein Schatten auf dem Boden aendert das Gesamtbild, laesst
 * diesen Ausschnitt aber unberuehrt — nur so ist zu erkennen, ob Gemini
 * die Spiegelungen wirklich angefasst hat.
 */
export async function anteilGeaendertImKasten(
  a: Buffer,
  b: Buffer,
  kasten: { left: number; top: number; width: number; height: number },
): Promise<number> {
  const schneiden = (bild: Buffer) =>
    sharp(bild).extract(kasten).resize(192, 192, { fit: 'fill' }).greyscale().raw().toBuffer();
  const [ga, gb] = await Promise.all([schneiden(a), schneiden(b)]);
  let zaehler = 0;
  for (let i = 0; i < ga.length; i++) if (Math.abs(ga[i] - gb[i]) > 25) zaehler++;
  return (zaehler / ga.length) * 100;
}

export async function studioVerfeinernMitGemini(
  komponiert: Buffer,
  /** Name fuers Haendlerschild, nur zur Information fuer das Modell. */
  firma?: string | null,
  /** Wird nach jedem Bild aufgerufen, das Google berechnet hat. */
  gezaehlt?: Bildzaehler,
): Promise<StudioErgebnis | null> {
  letzterGrund = '';
  const key = process.env.GEMINI_API_KEY;
  if (!key) { letzterGrund = 'kein Schluessel'; return null; }

  const start = Date.now();
  try {
    const eingabe = await sharp(komponiert).resize(1536, 1536, { fit: 'inside' })
      .jpeg({ quality: 92 }).toBuffer();

    const antwort = await mitZeitlimit(fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODELL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: verfeinernText(firma) },
              { inline_data: { mime_type: 'image/jpeg', data: eingabe.toString('base64') } },
            ],
          }],
          /* Auch hier 2K: Das Eingabebild ist schon zusammengesetzt, und
             ein in 1K zurueckgerechneter Durchgang wuerde die Schaerfe
             wieder verlieren, die der Kompositor hatte. */
          generationConfig: {
            responseModalities: ['IMAGE'],
            imageConfig: { aspectRatio: '3:2', imageSize: BILD_GROESSE },
          },
        }),
      },
    ), ZEITLIMIT_MS);

    if (!antwort || !antwort.ok) {
      letzterGrund = antwort ? `Gemini antwortete ${antwort.status}` : 'Zeitlimit';
      console.warn('[gemini-verfeinern] Antwort nicht brauchbar:', antwort?.status);
      return null;
    }

    /* Ab hier hat Google geantwortet und damit ein Bild berechnet —
       das wird abgerechnet, auch wenn die Pruefung es gleich verwirft. */
    await gezaehlt?.(1);
    const daten = await antwort.json();
    const teile = daten?.candidates?.[0]?.content?.parts ?? [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const teil = teile.find((p: any) => p.inline_data?.data || p.inlineData?.data);
    const b64 = teil?.inline_data?.data ?? teil?.inlineData?.data;
    if (!b64) { letzterGrund = 'Gemini schickte kein Bild'; return null; }

    const masse = await sharp(komponiert).metadata();
    const bild = await sharp(Buffer.from(b64, 'base64'))
      .resize(masse.width, masse.height, { fit: 'fill' })
      .jpeg({ quality: 92 })
      .toBuffer();

    const aehnlich = await aehnlichkeit(komponiert, bild);
    const geaendert = await anteilGeaendert(komponiert, bild);
    console.info('[gemini-verfeinern] fertig in', Date.now() - start, 'ms, Aehnlichkeit', aehnlich.toFixed(3),
      'geaendert', geaendert.toFixed(1) + '%');
    if (geaendert < GEAENDERT_MIN) {
      letzterGrund = 'Gemini gab das Bild unveraendert zurueck ('
        + geaendert.toFixed(1) + '% statt mindestens ' + GEAENDERT_MIN + '%)';
      console.warn('[gemini-verfeinern]', letzterGrund);
      return null;
    }
    if (aehnlich < VERFEINERN_MIN) {
      letzterGrund = `verworfen, Aehnlichkeit ${aehnlich.toFixed(3)} unter ${VERFEINERN_MIN}`;
      console.warn('[gemini-verfeinern] verworfen: Bild weicht zu stark ab');
      return null;
    }
    /* Der Verfeinern-Weg fragt keine Befunde ab -- er bekommt ein
       fertig komponiertes Bild und putzt nur nach. */
    return { bild, aehnlich, geaendert, befunde: null, erhalten: null };
  } catch (err) {
    letzterGrund = 'Fehler: ' + (err instanceof Error ? err.message : String(err));
    console.error('[gemini-verfeinern] fehlgeschlagen:', err);
    return null;
  }
}
