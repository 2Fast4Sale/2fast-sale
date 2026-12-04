import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { logApiCost, imageCostMicros, currentUserId } from '../../../../lib/apiCosts';
import { komponieren, STANDARD, type KompositorEinstellungen } from '../../../../lib/studio/kompositor';
import { schattenMitGemini } from '../../../../lib/studio/geminiSchatten';
import { studioHintergrund, raumAusCode, type StudioHintergrund } from '../../../../lib/studio/hintergrund';
import { raum, raumBild, raumBildOhneDecke } from '../../../../lib/studio/raeume';
import { ersetzeKennzeichen, ersetzeKennzeichenImKasten, istEchtesKennzeichen, type KennzeichenKasten } from '../../../../lib/studio/kennzeichen';
import { kennzeichenAufServerFinden, fahrzeugKastenFinden } from '../../../../lib/studio/kennzeichenModell';
import { freistellGuete } from '../../../../lib/studio/freistellGuete';
import { freistellenMitGemini, freistellGrund } from '../../../../lib/studio/geminiFreisteller';
import { formatPruefen, type Eingangsbefund } from '../../../../lib/studio/eingangPruefen';
import { nahaufnahmePruefen, hintergrundTauschen } from '../../../../lib/studio/nahaufnahme';
import { studioBildMitGemini, studioVerfeinernMitGemini, letzterGrund, GENUTZTES_MODELL, anteilGeaendertImKasten, ECHTE_BREITE } from '../../../../lib/studio/geminiStudio';
import { maengelVergleichen } from '../../../../lib/studio/maengelPruefen';

export const dynamic = 'force-dynamic';
/*
 * Beim ersten Bild nach einem Kaltstart laedt die Kennzeichen-Erkennung
 * ihr Modell (151 MB). Das braucht Zeit; ohne hoeheres Limit brach die
 * Funktion vorher ab.
 */
export const maxDuration = 120;

/**
 * Ein Fahrzeugfoto zum fertigen Studiobild — der Weg fuer Schritt 2.
 *
 * Gemini macht hier alles: freistellen, in die Halle setzen, Schatten,
 * Licht, Scheiben. Das war die Entscheidung vom 19.10.2026, und seit
 * dem 28.10. ist PhotoRoom ganz raus — Schluessel, Kontingent,
 * Sandbox, der Plus-Weg und der Freistell-Aufruf.
 *
 * Was bleibt, wenn Gemini kein Bild liefert: der eigene Kompositor,
 * aber nur mit einem bereits freigestellten Fahrzeug (eigener
 * Freistell-Server oder das Modell im Browser). Ohne eines davon gibt
 * es eine ehrliche Fehlermeldung statt eines schlechten Bildes.
 *
 * Nur der eigene Supabase-Speicher ist als Hallenfoto erlaubt — sonst
 * liesse sich der Server ueber eine untergeschobene Adresse dazu
 * bringen, beliebige Ziele abzurufen.
 */

function hintergrundErlaubt(adresse: string): boolean {
  try {
    const ziel = new URL(adresse);
    if (ziel.protocol !== 'https:') return false;
    const erlaubt = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!erlaubt) return false;
    return ziel.host === new URL(erlaubt).host;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const { image, draftId, code, raum: raumName, firma, kompositor, hintergrund, hintergrundUrl, hallenHorizont, freigestellt: reqFreigestellt, breite, kennzeichen: reqKennzeichen, kennzeichenModus, kurzeAnweisung } =
      await req.json() as {
        /** Bodenlinie im eigenen Hallenfoto, Anteil der Bildhoehe von oben. */
        hallenHorizont?: number;
        /**
         * Schon freigestelltes Fahrzeug vom eigenen Freistell-Server
         * (server/freisteller), als Data-URL mit Alphakanal. Ist es da,
         * wird PhotoRoom gar nicht angefragt.
         */
        freigestellt?: string;
        image?: string;
        draftId?: string | null;
        code?: string;
        raum?: string;
        /** Firmenname des Haendlers — kommt auf das Ersatzschild. */
        firma?: string;
        kennzeichenModus?: 'name' | 'neutral' | 'original';
        /** Kurze statt langer Anweisung an Gemini — zum Vergleichen. */
        kurzeAnweisung?: boolean;
        kompositor?: Partial<KompositorEinstellungen>;
        hintergrund?: Partial<StudioHintergrund>;
        hintergrundUrl?: string;
        breite?: number;
        /** Kasten um das Kennzeichen vom Browser-Modell, relativ (0 bis 1). */
        kennzeichen?: unknown;
      };

    if (!image && !reqFreigestellt) return NextResponse.json({ error: 'Kein Bild geliefert' }, { status: 400 });

    /*
     * Vom eigenen Freistell-Server geliefert? Dann entfaellt PhotoRoom
     * vollstaendig: kein Schluessel noetig, nichts zu buchen, kein
     * Kontingent. Eingefuehrt, als die kostenlosen PhotoRoom-Bilder
     * aufgebraucht waren und Schritt 2 unter jedem Foto "Fehler" zeigte.
     */
    const vorab = typeof reqFreigestellt === 'string' && reqFreigestellt.startsWith('data:image/')
      ? Buffer.from(reqFreigestellt.replace(/^data:image\/\w+;base64,/, ''), 'base64')
      : null;

    /*
     * PhotoRoom ist raus.
     *
     * Hier stand eine Pruefung auf den PhotoRoom-Schluessel, die ohne
     * ihn mit 503 abbrach — auch dann, wenn Gemini das Bild haette
     * machen koennen. Mit dem Dienst ist auch sein Schluessel, sein
     * Kontingent und sein Sandbox-Modus verschwunden.
     */


    /*
     * ── Welcher Weg ────────────────────────────────────────────────
     *
     * "plus"     PhotoRoom macht alles: freistellen, Hintergrund,
     *            KI-Schatten. 0,10 EUR je Bild.
     * "eigenbau" PhotoRoom stellt nur frei (Basic, 0,02 EUR), Schatten
     *            und Hintergrund rechnet der Server selbst.
     *
     * Plus ist der Standard, und das ist eine bewusste Entscheidung
     * gegen die guenstigere Variante. Der Eigenbau war fertig und
     * funktioniert — sein Schatten ist nur sichtbar schlechter. Beide
     * wurden am selben Foto vermessen: PhotoRooms Schatten endet
     * innerhalb von zehn Pixeln, der eigene laeuft ueber vierzig aus,
     * und der Wagen sieht dadurch aufgesetzt aus.
     *
     * Die Kontingente in studioQuota.ts sind ohnehin gegen 10 Cent je
     * Bild gerechnet; der Eigenbau war ein Bonus, keine Grundlage.
     *
     * Ueber STUDIO_WEG=eigenbau laesst sich zurueckschalten, falls der
     * Schatten spaeter besser wird oder PhotoRoom die Preise anhebt.
     */
    /*
     * Standard ist der EIGENBAU. Plus nur, wenn STUDIO_WEG=plus gesetzt ist.
     *
     * Hier stand es andersherum: Ohne Variable lief alles ueber Plus zu
     * 0,10 EUR je Bild — obwohl der Eigenbau als Standard gedacht und so
     * auch angekuendigt war. Aufgefallen ist es an einem Testbild, auf dem
     * das Fahrzeug mit PhotoRooms Raendern fast das ganze Bild fuellte.
     * Ein teurer Weg darf nie der sein, auf den man ohne Einstellung faellt.
     */


    /*
     * Mit vorab freigestelltem Bild kommt KEIN Originalfoto mehr mit. Beide
     * zusammen lagen ueber den 4,5 MB, die Vercel je Anfrage annimmt — und
     * jedes Foto endete in Schritt 2 als "Fehler". Das Original wird dann
     * auch nicht gebraucht: Das Kennzeichen wird am freigestellten Auto
     * ersetzt.
     */
    let roh: Buffer = image
      ? Buffer.from(image.replace(/^data:image\/\w+;base64,/, ''), 'base64')
      : Buffer.alloc(0);

    /*
     * ── EXIF-Drehung anwenden, bevor irgendetwas anderes passiert ───
     *
     * Ein iPhone speichert die Bildpunkte fast immer liegend und
     * vermerkt die Drehung nur als Zahl im EXIF. Jeder Betrachter
     * dreht beim Anzeigen mit. sharp NICHT -- es liest die rohen
     * Bildpunkte, solange man nicht ausdruecklich .rotate() aufruft.
     *
     * In dieser ganzen Bildverarbeitung stand .rotate() an keiner
     * einzigen Stelle. Gemessen am 14. November 2026 am ersten echten
     * iPhone-Foto: Das Auto stand im fertigen Studiobild auf der Nase,
     * um 90 Grad gekippt -- und die Guetepruefung meldete
     * "ohne Auffaelligkeit".
     *
     * Das ist kein Sonderfall. Es haette JEDES Hochkant-Foto getroffen,
     * also das erste Foto des ersten Haendlers.
     *
     * .rotate() ohne Argument wendet genau die EXIF-Drehung an und
     * entfernt den Vermerk danach, damit kein spaeterer Schritt ein
     * zweites Mal dreht.
     */
    if (roh.length > 0) {
      try {
        roh = await sharp(roh).rotate().toBuffer();
      } catch {
        /* Unlesbares Bild faellt weiter unten ohnehin auf. */
      }
    }

    /*
     * ── Eingangspruefung, Stufe 1: das Format ─────────────────────
     *
     * Hier, und nicht spaeter: Vor dieser Zeile ist noch kein Cent
     * ausgegeben. Seit das Fahrzeug nicht mehr neu gemalt, sondern aus
     * dem Foto ausgeschnitten wird, entscheidet das Eingangsfoto ueber
     * das Ergebnis -- was darin fehlt, fehlt auch im Studiobild.
     *
     * Der Befund wird mitgeschickt, nicht durchgesetzt. Das Bild laeuft
     * weiter. Begruendung steht in lib/studio/eingangPruefen.ts.
     *
     * Gemessen an 81 echten Fotos: 5 beanstandet, alle fuenf
     * tatsaechlich hochkant (scripts/eingang-probe.ts).
     */
    let eingang: Eingangsbefund = { maengel: [], tauglich: true };
    if (roh.length > 0) {
      try {
        const em = await sharp(roh).metadata();
        eingang = formatPruefen(em.width ?? 0, em.height ?? 0);
        if (!eingang.tauglich) {
          console.info('[verarbeiten] Eingangsfoto beanstandet: '
            + eingang.maengel.map((m) => m.code).join(', '));
        }
      } catch {
        /* Ohne Masse keine Pruefung -- lieber keine als eine falsche. */
      }
    }

    /*
     * Kennzeichen ersetzen — VOR allem anderen.
     *
     * Ein Kennzeichen ist ein personenbezogenes Datum des Halters. Wer
     * es im Inserat stehen laesst, veroeffentlicht es; das ist der
     * Haendler, und wir liefern ihm das Problem mit, wenn unser Werkzeug
     * es stehen laesst.
     *
     * Hier und nicht am fertigen Bild, aus zwei Gruenden: Das
     * Originalfoto hat die volle Aufloesung, das Schild ist also
     * groesser und sicherer zu finden. Und alles, was danach kommt —
     * Freistellen, Skalieren, Schatten — traegt den Ersatz automatisch
     * mit, ohne dass ihn ein Pfad vergessen kann.
     */
    /*
     * Laeuft der Gemini-Weg, setzt GEMINI das Haendlerschild — so steht
     * es in seiner Anweisung. Dann darf es hier nicht vorher gesetzt
     * werden, sonst malt Gemini ein Schild auf ein Schild.
     *
     * Lehnt Gemini spaeter ab, wird es weiter unten nachgeholt. Ein
     * echtes Kennzeichen darf unter keinen Umstaenden im Inserat landen.
     */
    /*
     * Verfeinern laeuft, sobald ein Schluessel hinterlegt ist.
     *
     * Vorher musste zusaetzlich STUDIO_WEG=gemini gesetzt sein. Genau
     * daran ist es zweimal gescheitert: Der Schluessel lag bereit, die
     * Variable stand aber auf dem alten Wert, und im Bild blieben die
     * Spiegelungen stehen — ohne dass man es dem Ergebnis ansah.
     *
     * Abschalten geht weiterhin, mit STUDIO_WEG=aus.
     */
    const geminiWeg = !!process.env.GEMINI_API_KEY && process.env.STUDIO_WEG !== 'aus';

    /*
     * Zwei Arten, Gemini zu benutzen — und sie unterscheiden sich in
     * genau dem Punkt, auf den es bei einem Inserat ankommt.
     *
     *   'maske'  (Voreinstellung)  Gemini sagt nur, welche Bildpunkte
     *            zum Fahrzeug gehoeren. Die Farbe kommt aus dem
     *            Originalfoto, Punkt fuer Punkt. Hinstellen, Schatten
     *            und Spiegelung rechnet der Kompositor mit den
     *            Kameradaten des Raums.
     *
     *   'malen'  Gemini baut das ganze Bild. Sitzt sauber im Raum, aber
     *            das Auto darin ist eine Nachzeichnung: Lack neu
     *            gerechnet, Felgen neu gerechnet, Spiegelungen
     *            erfunden. Genau das sah im ersten echten Versuch
     *            (Audi Q7) unecht aus, und es ist auch rechtlich die
     *            schlechtere Seite — ein nachgemaltes Auto kann einen
     *            Kratzer verlieren, fuer den der Haendler haftet.
     *
     * Fabian hat am 19.10.2026 entschieden: In Schritt 2 macht Gemini
     * alles allein. Der Einwand — das Fahrzeug ist danach eine
     * Nachzeichnung — stand dabei auf dem Tisch; es blieb bei 'malen'.
     *
     * ── Umgedreht am 04.12.2026 ────────────────────────────────────
     *
     * "es darf nicht neu gemalt werden."
     *
     * Vorausgegangen sind acht Laeufe mit demselben Foto und derselben
     * Anweisung (dunkelblaue E-Klasse, erstes echtes Haendlerfoto).
     * Ergebnis: in etwa jedem dritten Lauf gespiegelt, zur Limousine
     * gestreckt, Rost erfunden oder Wasserflecken wegpoliert. Vier
     * automatische Pruefungen sollten die schlechten Laeufe
     * aussortieren -- die Anweisung selbst, der Spiegelbildvergleich,
     * ein lesendes Modell und die Fahrzeugform. Alle vier sind
     * gemessen worden und alle vier haben die Gruppen nicht getrennt
     * (scripts/spiegel-probe.ts, seite-probe.ts, form-probe.ts).
     *
     * Ein Weg, bei dem jedes dritte Bild falsch ist und sich nicht
     * erkennen laesst, welches, ist bei 7,50 Euro je Inserat und
     * Haftung beim Haendler nicht zu halten. Deshalb steht hier jetzt
     * 'maske': Gemini bekommt weiter das Originalfoto und sagt, welche
     * Bildpunkte zum Fahrzeug gehoeren -- die Farbe kommt Punkt fuer
     * Punkt aus der Datei des Haendlers. Das Auto kann so nicht
     * gespiegelt werden und keinen Mangel verlieren.
     *
     * 'malen' bleibt ueber STUDIO_GEMINI_WEG=malen erreichbar, damit
     * sich die beiden Wege weiter vergleichen lassen.
     */
    /*
     * ── Zurueck auf 'malen' am Abend des 04.12.2026 ────────────────
     *
     * "schritt 2 gehoert ganz alleine gemini" -- und auf die
     * Rueckfrage, wie sich das mit "es darf nicht neu gemalt werden"
     * vertraegt: "gemini macht alles aber malt nix neu nix neues
     * erfinden."
     *
     * Damit ist die Entscheidung klar und sie kennt den Einwand. Der
     * Einwand bleibt trotzdem richtig und steht hier, damit er nicht
     * verlorengeht: Acht Laeufe mit demselben Foto und derselben
     * Anweisung ergaben in etwa jedem dritten Lauf ein gespiegeltes,
     * gestrecktes oder nachtraeglich verschmutztes Fahrzeug. Vier
     * automatische Pruefungen sollten die schlechten Laeufe finden
     * (Spiegelbildvergleich, lesendes Modell, Fahrzeugform, die
     * Anweisung selbst) -- alle vier sind gemessen worden und keine
     * trennt die Gruppen.
     *
     * Die Anweisung in geminiStudio.ts ist damit die einzige
     * Sicherung. Ihr erster Satz ist jetzt Fabians Satz.
     *
     * Der Maskenweg bleibt vollstaendig erhalten und ist ueber
     * STUDIO_GEMINI_WEG=maske erreichbar.
     */
    /*
     * ── Am Abend des 04.12.2026 wieder auf 'maske' ────────────────
     *
     * Der Mal-Weg lief ein paar Stunden. In dieser Zeit ist an zwei
     * Laeufen belegt worden, was er kostet:
     *
     *   Seat, Nahaufnahme einer eingedellten Tuer mit Klebeband
     *     -> zurueck kam eine vollstaendige Seitenansicht eines
     *        UNBESCHAEDIGTEN Ibiza. Delle weg, Klebeband weg, Front
     *        und Heck erfunden. Die Maengelpruefung hatte die Delle
     *        im Original gefunden und meldete danach
     *        "verschwunden: keine".
     *   Seat, ganzes Fahrzeug
     *     -> der fremde VW Golf vom Hof kam mitsamt Kennzeichen in
     *        die Halle.
     *
     * Das ist keine Bildqualitaet mehr, das ist Haftung. Bildliche
     * Darstellungen zaehlen nach § 5 Abs. 4 UWG wie Textangaben; ein
     * Foto, das einen dokumentierten Schaden verschwinden laesst, ist
     * eine irrefuehrende Angabe, und der Haendler haftet. Bei 4,75
     * Euro Deckungsbeitrag je Inserat steht dem eine Abmahnung
     * gegenueber.
     *
     * Deshalb wieder 'maske': Gemini sagt nur, wo das Fahrzeug
     * aufhoert, die Farbe kommt Punkt fuer Punkt aus der Datei des
     * Haendlers. Das Ergebnis sieht schlechter aus. Es kann aber
     * nichts verschwinden lassen.
     *
     * 'malen' bleibt ueber STUDIO_GEMINI_WEG=malen erreichbar, und
     * die Anweisung dort ist auf dem Stand von heute abend.
     */
    const geminiMalt = geminiWeg && (process.env.STUDIO_GEMINI_WEG || 'maske') === 'malen';

    /*
     * Das Kennzeichen deckt IMMER der eigene Code ab.
     *
     * Gemini bekam die Aufgabe dreimal ausdruecklich in seiner Anweisung
     * und hat sie dreimal uebergangen: Im Live-Test stand das Kennzeichen
     * unveraendert im Bild, einmal sogar mit der Werbeadresse eines
     * fremden Autohauses. Ein lesbares Kennzeichen ist ein
     * personenbezogenes Datum — das ist keine Stelle fuer "meistens".
     */

    /* Wo das Schild im freigestellten Bild sitzt, relativ 0 bis 1. */
    let schildKasten: KennzeichenKasten | null = null;

    /*
     * Drei Moeglichkeiten, aus Schritt 2 gewaehlt:
     *
     *   name      Haendlerschild mit Firmennamen (Voreinstellung)
     *   neutral   dunkles Schild ohne Text
     *   original  das Kennzeichen bleibt stehen
     *
     * Fehlt die Angabe, gilt wie bisher der Haendlername. Alte
     * Aufrufe verhalten sich damit unveraendert.
     */
    const schildModus = kennzeichenModus ?? 'name';
    const schildName = schildModus === 'name' ? (firma ?? null) : null;

    let kennzeichenErsetzt = false;
    // Welcher Weg das Schild gesetzt hat — zur Fehlersuche im Browser.
    let kennzeichenQuelle: 'modell' | 'farbregel' | 'gemini' | null = null;
    try {
      if (roh.length > 0 && schildModus !== 'original') {
        const fund = gueltigerKasten(reqKennzeichen) ?? await kennzeichenAufServerFinden(roh);
        const kasten = fund && fund !== 'keins' ? fund : null;
        /*
         * 'keins' heisst: Das Modell hat sauber gesucht und nichts gefunden.
         * Dann NICHT die Farbregel — die klebte beim Urus einen Balken auf
         * den Kotfluegel. Nur wenn das Modell gar nicht lief, bleibt sie.
         */
        const kz = kasten
          ? await ersetzeKennzeichenImKasten(roh, kasten, schildName)
          : fund === 'keins'
            ? { bild: roh, ersetzt: false }
            : await ersetzeKennzeichen(roh, schildName);
        roh = kz.bild;
        kennzeichenErsetzt = kz.ersetzt;
        kennzeichenQuelle = kz.ersetzt ? (kasten ? 'modell' : 'farbregel') : null;
      }
    } catch (err) {
      /*
       * Ein Fehler beim Ersetzen darf das Bild nicht kosten. Dann bleibt
       * das Kennzeichen stehen — und `kennzeichenErsetzt: false` in der
       * Antwort sagt der Oberflaeche, dass sie warnen muss.
       */
      console.error('[verarbeiten] Kennzeichenersatz fehlgeschlagen:', err);
    }

    /*
     * Hoechstens so breit, wie Gemini das Bild wirklich liefert.
     *
     * Stand hier 2400, wurde ein 1K-Ergebnis (gemessen 1264 Punkte) auf
     * fast das Doppelte hochgerechnet — und hochgerechnet heisst weicher
     * Lack, verwaschene Spaltmasse und Felgenspeichen ohne Kante. Genau
     * das sah im Inserat "wie gemalt" aus.
     *
     * ECHTE_BREITE kommt aus der eingestellten Bildgroesse, ist also
     * gemessen und nicht geraten. Ein echtes Bild mit 1264 Punkten ist
     * schaerfer als dasselbe Bild auf 2000 aufgeblasen.
     */
    const zielBreite = Math.max(600, Math.min(ECHTE_BREITE, Math.round(breite ?? 2000)));
    const zielHoehe  = Math.round(zielBreite / 1.5);

    /*
     * Der Raum. Er geht in BEIDE Wege ein — beim Eigenbau als
     * Hintergrund fuer den Kompositor, bei Plus als Datei, die
     * PhotoRoom hinter das Fahrzeug legt.
     *
     * Das ist der Grund, warum die eigenen Renders auch bei Plus
     * bleiben: Wir kaufen Freistellung und Schatten, nicht den Raum.
     * Die acht Hallen gehoeren uns, sind lizenzsauber und sehen bei
     * allen Fahrzeugen eines Haendlers gleich aus.
     */
    const halle = raum(raumName);

    /*
     * ── Gemini macht ALLES ────────────────────────────────────────
     *
     * Auf ausdruecklichen Wunsch erledigt das Modell in einem Schritt:
     * freistellen, in den Raum setzen, Groesse waehlen, auf den Boden
     * stellen, Schatten, Licht, Scheiben und Haendlerschild. Daneben
     * laeuft kein eigener Rechenschritt mehr, der etwas korrigiert —
     * alles steht in der Anweisung in geminiStudio.ts.
     *
     * Der eigene Weg unten bleibt als Rueckfall, wenn Gemini zweimal
     * kein Bild liefert. Ohne ihn bekaeme der Haendler gar nichts.
     */
    /*
     * Jedes Bild buchen, das Google berechnet — auch ein verworfenes.
     * Der Rueckruf laeuft in diesem Request und ist damit auch dann
     * richtig, wenn Schritt 2 drei Fotos gleichzeitig schickt.
     */
    const bildGebucht = async (anzahl: number) => {
      await logApiCost({
        userId: await currentUserId(),
        draftId: draftId ?? null,
        service: 'gemini_bild',
        operation: 'studio-bild',
        unitsIn: anzahl,
        costMicros: imageCostMicros('gemini_bild', anzahl),
      });
    };

    if (geminiMalt && halle) {

      const quelle = roh.length > 0 ? roh : vorab;
      if (quelle && quelle.length > 0) {
        /*
         * Keine eigene Vorpruefung mehr, welches Foto ins Studio darf.
         *
         * Hier stand eine Sperre: Findet der eigene Erkenner kein
         * Fahrzeug von aussen — oder einen Kasten, der das ganze Bild
         * fuellt, wie bei einem Innenraumfoto —, ging das Foto gar
         * nicht erst an Gemini.
         *
         * Fabian hat das am 29.10.2026 abgeraeumt: Gemini soll die
         * Arbeit machen, nicht unser Erkenner. Die Entscheidung kennt
         * den Einwand — im Live-Test kamen Innenraumfotos mit bis zu
         * 77 Prozent neu gemalter Flaeche zurueck —, und sie steht.
         * Schritt 0 der Anweisung verlangt dasselbe von Gemini; ob es
         * sich daran haelt, zeigt das Bild.
         */
        /* Die Vorlage fuer Gemini ohne Decke -- sonst steht das Auto in
           einer Kiste. Der eigene Kompositor weiter unten bekommt
           weiter das volle Bild, weil seine Schattenrechnung auf der
           vollen Bildhoehe beruht. */
        const hallenFuerGemini = await raumBildOhneDecke(halle);

        let ki = await studioBildMitGemini(quelle, hallenFuerGemini, zielBreite, zielHoehe, schildName, bildGebucht, schildModus, Boolean(kurzeAnweisung));
        if (!ki) {
          console.info('[verarbeiten] erster Gemini-Versuch nicht verwendbar (' + letzterGrund + '), zweiter Anlauf');
          ki = await studioBildMitGemini(quelle, hallenFuerGemini, zielBreite, zielHoehe, schildName, bildGebucht, schildModus, Boolean(kurzeAnweisung));
        }
        if (ki) {
          /*
           * ── Das Schild zum Schluss noch einmal selbst setzen ──────
           *
           * Gemini malt das ganze Bild neu, also auch das Schild, das
           * der eigene Code vorher aufs Kennzeichen gelegt hat. Dabei
           * schreibt es die Beschriftung ab — und verschreibt sich: Am
           * Q7 stand "VIBa Automobile" statt "ViBa Automobile", der
           * Punkt auf dem i war weg. In der Anweisung steht die
           * Buchstabierung Zeichen fuer Zeichen; es hat trotzdem nicht
           * gereicht, und das wird es auch nicht, denn das Modell malt
           * Buchstaben, es setzt sie nicht.
           *
           * Ein falsch geschriebener Haendlername steht auf jedem Foto
           * des Inserats. Deshalb kommt das Schild hier noch einmal
           * drueber, gezeichnet statt gemalt. Gesucht wird es auf dem
           * FERTIGEN Bild, weil Gemini den Wagen verschoben und in der
           * Groesse veraendert haben kann.
           */
          let fertig = ki.bild;
          let schildQuelle: 'modell' | 'gemini' = 'gemini';
          try {
            /* Bei 'original' bleibt das Kennzeichen stehen — dann wird
               hier auch nichts gesucht und nichts gezeichnet. */
            const fund = schildModus === 'original' ? 'keins' as const : await kennzeichenAufServerFinden(fertig);
            if (fund && fund !== 'keins') {
              const kz = await ersetzeKennzeichenImKasten(fertig, fund, schildName);
              if (kz.ersetzt) { fertig = kz.bild; schildQuelle = 'modell'; }
            }
          } catch (err) {
            /* Misslingt es, bleibt Geminis Schild stehen — verdeckt ist
               das Kennzeichen dann trotzdem, nur der Name kann falsch
               geschrieben sein. */
            console.warn('[verarbeiten] Schild nachtraeglich setzen misslang:', err);
          }

          /*
           * ── Was ist beim Malen verlorengegangen? ─────────────────
           *
           * Gemini malt ueber 70 Prozent der Flaeche neu. Was dabei
           * verschwindet, sieht niemand: Am 30.11.2026 waren "Aufkleber
           * Frontscheibe rechts" und "Verschmutzung Reifen vorne links"
           * im Ergebnis nicht mehr da, ohne dass irgendwo etwas stand.
           *
           * Das ist nicht bloss Kosmetik. Bildliche Darstellungen
           * werden nach Paragraf 5 Absatz 4 UWG wie Textangaben
           * behandelt: Ein Foto, das einen Mangel verschwinden laesst,
           * ist eine irrefuehrende Angabe. Eine AGB-Klausel "der
           * Haendler haftet" hilft dagegen nur, wenn der Haendler die
           * Sache auch gesehen hat -- sonst steht in der Akte, dass
           * unsere Software den Mangel entfernt und niemand gewarnt
           * hat. Darum geht die Liste an die Oberflaeche.
           *
           * Es wird nichts verworfen und nichts blockiert. Der
           * Haendler kennt sein Auto, wir nicht; er entscheidet.
           *
           * Schlaegt die Abfrage fehl, bleibt die Liste leer und das
           * Bild geht trotzdem raus. Lieber kein Hinweis als kein Bild.
           */
          let maengelWeg: string[] = [];
          let maengelGesehen: string[] = [];
          let maengelNeu: string[] = [];
          try {
            const bericht = await maengelVergleichen(quelle, fertig);
            if (bericht) {
              maengelWeg = bericht.verschwunden;
              maengelGesehen = bericht.gefunden;
              /*
               * Die Gegenrichtung, seit dem 30.11.2026: Gemini erfindet
               * Dreck. Am Q7 kamen "Schlammspritzer Tuer vorne links",
               * "Schmutzflecken Motorhaube" und "Schmutz Frontstossstange"
               * dazu, die auf dem Foto nicht sind.
               *
               * Das ist die mildere Richtung -- es macht das Auto
               * schlechter statt besser, der Kaeufer wird also nicht
               * getaeuscht. Falsch ist es trotzdem: Der Haendler bekommt
               * Fragen zu einem Schaden, den es nicht gibt, und ein
               * Inserat, das sein sauberes Auto dreckig zeigt, kostet ihn
               * Geld.
               */
              maengelNeu = bericht.hinzugekommen;
              if (maengelWeg.length > 0) {
                console.warn('[verarbeiten] Gemini hat entfernt:', maengelWeg.join('; '));
              }
              if (maengelNeu.length > 0) {
                console.warn('[verarbeiten] Gemini hat hinzugefuegt:', maengelNeu.join('; '));
              }
            }
          } catch (err) {
            console.warn('[verarbeiten] Maengelpruefung misslang:', err);
          }

          /*
           * Keine Buchung mehr an dieser Stelle: bildGebucht hat jedes
           * erzeugte Bild einzeln gebucht, auch die verworfenen.
           */
          return NextResponse.json({
            maengelWeg,
            maengelGesehen,
            maengelNeu,
            result: `data:image/jpeg;base64,${fertig.toString('base64')}`,
            eingangMaengel: eingang.maengel,
            kennzeichenErsetzt: true,
            kennzeichenQuelle: schildQuelle,
            gemini: true,
            verfeinert: Number(ki.aehnlich.toFixed(3)),
            geaendert: Number(ki.geaendert.toFixed(1)),
            fahrzeugGeaendert: 0,
            modell: GENUTZTES_MODELL,
            anweisung: kurzeAnweisung ? 'kurz' : 'lang',
            verfeinertGrund: '',

          });
        }
        console.warn('[verarbeiten] Gemini lieferte kein Bild, eigener Weg springt ein:', letzterGrund);
      }
    }

    /* ── Weg 2: nur freistellen, Rest selbst rechnen ── */
    const form = new FormData();
    form.append('image_file', new Blob([new Uint8Array(roh)], { type: 'image/jpeg' }), 'auto.jpg');
    // PNG, weil nur PNG einen Alphakanal hat. Der Kompositor braucht die
    // Freistellungskante als Teiltransparenz, sonst harte Raender.
    form.append('format', 'png');

    /*
     * ── Gemini als Freisteller ────────────────────────────────────
     *
     * Die eine Aufgabe, die Gemini wirklich besser kann als jedes
     * Modell im Browser: erkennen, welche Bildpunkte zum Fahrzeug
     * gehoeren. Im Stapel ueber 65 Fotos liess der eigene Weg bei zwoelf
     * nur Bruchstuecke uebrig — dunkles Auto auf dunklem Pflaster.
     *
     * Zurueck kommt das ORIGINALFOTO mit Alphakanal, nicht ein neu
     * gemaltes Auto. Die Farbe stammt Punkt fuer Punkt aus der Datei
     * des Haendlers; aus Geminis Antwort wird nur gelesen, wo das
     * Fahrzeug aufhoert.
     */
    /* Nur mit dem Originalfoto: Was aus dem Browser kommt, ist bereits
     * freigestellt, dort ist nichts mehr zu trennen. */
    const geminiFrei = geminiWeg && !geminiMalt && roh.length > 0
      ? await freistellenMitGemini(roh, bildGebucht)
      : null;
    if (geminiWeg && !geminiMalt && roh.length > 0 && !geminiFrei) {
      console.warn('[verarbeiten] Gemini-Freisteller nicht verwendbar:', freistellGrund());
    }

    let freigestellt: Buffer;
    if (geminiFrei) {
      freigestellt = geminiFrei;
    } else if (vorab) {
      /*
       * Erst pruefen, ob die Freistellung ueberhaupt etwas taugt.
       *
       * Das kostenlose Freistellen im Browser scheitert an manchen Fotos,
       * besonders an dunklen Autos auf dunklem Pflaster: Dann bleibt ein
       * Rechteck Originalfoto stehen, und aus dessen Unterkante wird ein
       * schwarzer Schattenbalken quer durchs Bild. Im Live-Test an einem
       * schwarzen Golf genau so passiert.
       *
       * Ein Haendler zahlt fuer dieses Bild. Eine ehrliche Meldung ist
       * besser als ein sichtbar falsches Ergebnis.
       */
      /*
       * Ist ueberhaupt ein Fahrzeug auf dem Foto?
       *
       * Im Stapel ueber 64 Fotos lief ein Portraitfoto eines Mannes
       * klaglos durch die ganze Kette: freigestellt, in die Halle
       * gesetzt, Schatten darunter. So etwas darf ein Haendler nie
       * geliefert bekommen — und im Alltag passiert es, wenn jemand
       * versehentlich das falsche Bild hochlaedt.
       */
      const fahrzeug = await fahrzeugKastenFinden(vorab);
      if (fahrzeug === 'keins') {
        console.warn('[verarbeiten] Kein Fahrzeug auf dem Foto erkannt');
        return NextResponse.json({
          error: 'Auf diesem Foto ist kein Fahrzeug zu erkennen. Bitte ein Foto des Autos hochladen.',
          keinFahrzeug: true,
        }, { status: 422 });
      }

      const guete = await freistellGuete(vorab);
      if (!guete.brauchbar) {
        console.warn('[verarbeiten] Freistellung unbrauchbar:',
          guete.grund, JSON.stringify(guete));
        return NextResponse.json({
          error: `${guete.grund} Bitte ein anderes Foto nehmen — am besten mit hellem, ruhigem Untergrund und etwas Abstand zum Fahrzeug.`,
          freistellenGescheitert: true,
        }, { status: 422 });
      }

      /*
       * Das Kennzeichen wurde oben am Originalfoto ersetzt — der
       * Freistell-Server hat aber das unveraenderte Foto bekommen. Deshalb
       * hier noch einmal am freigestellten Fahrzeug.
       */
      try {
        /*
         * Mit Kasten aus dem Browser-Modell: das Schild dort, schraeg
         * eingepasst. Ohne Kasten die Farbregel — die findet schraege
         * Schilder aber nicht zuverlaessig. Ohne Kasten vom Browser sucht
         * der Server selbst (kennzeichenModell.ts) — im Browser laeuft das
         * Modell nicht.
         */
        if (geminiMalt) throw new Error('Gemini setzt das Schild');
        if (schildModus === 'original') throw new Error('Kennzeichen bleibt stehen');
        const fund = gueltigerKasten(reqKennzeichen) ?? await kennzeichenAufServerFinden(vorab);
        const kasten = fund && fund !== 'keins' ? fund : null;
        /*
         * 'keins' heisst: Das Modell hat sauber gesucht und nichts gefunden.
         * Dann NICHT die Farbregel — die klebte beim Urus einen Balken auf
         * den Kotfluegel. Nur wenn das Modell gar nicht lief, bleibt sie.
         */
        const kz = kasten
          ? await ersetzeKennzeichenImKasten(vorab, kasten, schildName)
          : fund === 'keins'
            ? { bild: vorab, ersetzt: false }
            : await ersetzeKennzeichen(vorab, schildName);
        freigestellt = kz.bild;
        kennzeichenErsetzt = kz.ersetzt;
        kennzeichenQuelle = kz.ersetzt ? (kasten ? 'modell' : 'farbregel') : null;
        /* Fuer das Nachziehen nach der Verfeinerung, siehe unten. */
        if (kz.ersetzt && kasten) schildKasten = kasten;
      } catch (err) {
        console.error('[verarbeiten] Kennzeichenersatz am Vorab-Bild fehlgeschlagen:', err);
        freigestellt = vorab;
      }
    } else {
      /*
       * Hier stand der Freistell-Aufruf bei PhotoRoom. Der Dienst ist
       * raus, und damit gibt es an dieser Stelle nichts mehr, was ein
       * Fahrzeug aus einem Foto schneiden koennte: Gemini hat es schon
       * versucht, der eigene Freistell-Server ebenfalls (er liefert das
       * Vorab-Bild), und das Modell im Browser ist der Rueckfall davon.
       *
       * Eine ehrliche Meldung ist besser als ein Bild, in dem das halbe
       * Pflaster mitgekommen ist — der Haendler zahlt dafuer.
       */
      console.error('[verarbeiten] Kein freigestelltes Bild vorhanden und kein Weg mehr, eines zu bekommen');
      return NextResponse.json({
        error: 'Dieses Foto ließ sich nicht bearbeiten. Bitte noch einmal versuchen; '
             + 'bleibt es dabei, hilft meist ein Foto mit mehr Abstand zum Fahrzeug und ruhigem Untergrund.',
      }, { status: 503 });
    }

    /* ── In den Raum setzen (kostet nichts) ── */
    const gerechnet: StudioHintergrund = { ...raumAusCode(code ?? 'W02B02'), ...(hintergrund ?? {}) };

    /*
     * Die Kameradaten des Raums gehen in die Schattenrechnung ein —
     * Horizontlage, Kamerahoehe und Brennweite. Ohne sie greifen
     * Standardwerte, die zu keinem bestimmten Raum passen: Der
     * gerechnete Verlaufshintergrund hat seinen Horizont bei 0,74 statt
     * 0,50, und ein gegen 0,45 gerechneter Schatten liegt darin
     * sichtbar falsch.
     */
    const eigeneHalle = !!hintergrundUrl && hintergrundErlaubt(hintergrundUrl);

    let ausRaum: Partial<KompositorEinstellungen> = halle ? {
      horizont:          halle.horizont,
      wandlinie:         halle.wandlinie,
      kameraHoehe:       halle.kameraHoehe,
      brennweite:        halle.brennweite,
      spiegelungStaerke: halle.bodenglanz,
    } : {};

    /*
     * Eigenes Hallenfoto des Haendlers.
     *
     * Hier galten bisher die Kameradaten des GEWAEHLTEN gerenderten
     * Raums — also Werte, die mit dem hochgeladenen Foto nichts zu tun
     * haben. Der Schatten wurde gegen eine fremde Bodenlinie gerechnet,
     * und das Auto schwebte oder steckte im Boden.
     *
     * Die Bodenlinie markiert der Haendler jetzt selbst mit einem Klick
     * auf der Hintergrundseite. Kamerahoehe und Brennweite sind fuer ein
     * Handyfoto auf Kotfluegelhoehe geschaetzt; die Linie ist der Wert,
     * der den Unterschied macht. Spiegelung aus: Ein fremder Boden
     * koennte alles sein.
     */
    if (eigeneHalle) {
      const h = typeof hallenHorizont === 'number' && hallenHorizont > 0.1 && hallenHorizont < 0.9
        ? hallenHorizont : 0.5;
      ausRaum = { horizont: h, kameraHoehe: 1.2, brennweite: 30, spiegelungStaerke: 0 };
    }

    let hg: Buffer;
    if (eigeneHalle) {
      try {
        const eigenes = await fetch(hintergrundUrl);
        if (!eigenes.ok) throw new Error('HTTP ' + eigenes.status);
        hg = await sharp(Buffer.from(await eigenes.arrayBuffer()))
          .resize(zielBreite, zielHoehe, { fit: 'cover', position: 'centre' })
          .jpeg({ quality: 92 }).toBuffer();
      } catch (err) {
        console.warn('[verarbeiten] Hallenfoto nicht ladbar, nehme gerenderten Raum:', err);
        hg = halle
          ? await sharp(raumBild(halle)).resize(zielBreite, zielHoehe, { fit: 'cover' }).jpeg({ quality: 92 }).toBuffer()
          : await studioHintergrund(gerechnet, zielBreite, zielHoehe);
      }
    } else if (halle) {
      hg = await sharp(raumBild(halle))
        .resize(zielBreite, zielHoehe, { fit: 'cover', position: 'centre' })
        .jpeg({ quality: 92 })
        .toBuffer();
    } else {
      hg = await studioHintergrund(gerechnet, zielBreite, zielHoehe);
    }

    /*
     * ── Nahaufnahme: nur Hintergrund tauschen ─────────────────────
     *
     * Bei einem Detailfoto -- Delle in der Tuer, Felge, Kratzer --
     * waere komponieren() falsch: Es skaliert das Fahrzeug auf die
     * halbe Bildbreite und stellt es auf die Standlinie des Raums.
     * Eine einzelne Tuer wuerde dann klein in einer Halle schweben.
     *
     * Fabian am 04.12.2026: "nur hintergrund wechseln gleiche
     * perspektive." Also bleibt das Fahrzeug, wo es ist, und es
     * werden nur die Bildpunkte drumherum getauscht.
     */
    const nah = await nahaufnahmePruefen(freigestellt);
    if (nah.nah) {
      console.info('[verarbeiten] Nahaufnahme (' + Math.round(nah.anteil * 100)
        + ' % Flaeche, ' + nah.raender + ' Raender) -- nur Hintergrund getauscht');
      const nurHintergrund = await hintergrundTauschen(freigestellt, hg);
      return NextResponse.json({
        result: `data:image/jpeg;base64,${nurHintergrund.toString('base64')}`,
        kennzeichenErsetzt,
        kennzeichenQuelle,
        eigenbau: true,
        nahaufnahme: true,
        eingangMaengel: eingang.maengel,
        modell: GENUTZTES_MODELL,
      });
    }

    let ergebnis = await komponieren(freigestellt, hg, {
      ...STANDARD, ...ausRaum, ...(kompositor ?? {}),
    });

    /*
     * ── Gemini verfeinert das fertige Bild ─────────────────────────
     *
     * Nur mit STUDIO_WEG=gemini. Gemini bekommt das Bild, in dem der
     * Wagen schon an der richtigen Stelle und in der richtigen Groesse
     * steht, und verbessert daran Schatten, Licht und die Spiegelungen
     * in den Scheiben.
     *
     * Der Weg davor liess Gemini das ganze Bild bauen. Das Ergebnis war
     * unbrauchbar: Das Auto fuellte fast das ganze Bild, die Halle sah
     * winzig aus, und zweimal wurde der Wagen sogar gespiegelt. An
     * Groessenangaben im Text haelt sich das Modell nicht.
     */
    let verfeinert: false | number = false;
    /* Wie viel Prozent des Bildes Gemini wirklich angefasst hat. */
    let geaendert = 0;
    /* Anteil geaenderter Punkte an der oberen Fahrzeughaelfte (Scheiben). */
    let fahrzeugGeaendert = 0;
    if (geminiMalt) {
      const vorherBild = ergebnis.bild;
      let fein = await studioVerfeinernMitGemini(ergebnis.bild, schildName, bildGebucht);
      /*
       * Ein zweiter Versuch, wenn das erste Ergebnis verworfen wurde.
       *
       * Gemini antwortet nicht zweimal gleich: Im Live-Test wurde dasselbe
       * Foto einmal mit 0,987 angenommen und ein anderes mit 0,857
       * abgelehnt. Ein zweiter Anlauf kostet 3 Cent und rettet etwa jedes
       * zweite abgelehnte Bild — sonst bekommt der Haendler ohne Not das
       * schlechtere Ergebnis.
       */
      if (!fein) {
        console.info('[verarbeiten] erster Versuch verworfen (' + letzterGrund + '), zweiter Anlauf');
        fein = await studioVerfeinernMitGemini(ergebnis.bild, schildName, bildGebucht);

      }
      /*
       * Kein Gemini-Bild: Dann hat auch niemand das Kennzeichen
       * abgedeckt. Das holt der eigene Code nach, sonst stuende ein
       * fremdes Kennzeichen im Inserat.
       */
      if (!fein && schildModus !== 'original') {
        try {
          const fund = await kennzeichenAufServerFinden(ergebnis.bild);
          const kasten = fund && fund !== 'keins' ? fund : null;
          if (kasten) {
            const kz2 = await ersetzeKennzeichenImKasten(ergebnis.bild, kasten, schildName);
            if (kz2.ersetzt) {
              ergebnis = { ...ergebnis, bild: kz2.bild };
              kennzeichenErsetzt = true;
              kennzeichenQuelle = 'modell';
            }
          }
        } catch (err) {
          console.error('[verarbeiten] Schild nachholen fehlgeschlagen:', err);
        }
      }
      /*
       * Zweiter Anlauf, wenn die Scheiben ausgelassen wurden.
       *
       * Gemini pickt sich manchmal nur den Schatten heraus: Das Bild
       * aendert sich dann um mehrere Prozent, die obere Haelfte des
       * Fahrzeugs aber so gut wie gar nicht. Gemessen an gelungenen
       * Durchlaeufen liegt dieser Wert bei 7 Prozent, bei uebergangener
       * Aufgabe nahe null.
       *
       * Dann bekommt es dieselbe Aufgabe noch einmal — auf dem bereits
       * verbesserten Bild, damit Schatten und Licht erhalten bleiben.
       * Das kostet nur in diesem Fall einen zweiten Aufruf.
       */
      if (fein && fahrzeugGeaendert < 1.5) {
        console.warn('[verarbeiten] Scheiben kaum veraendert (' + fahrzeugGeaendert + '%), zweiter Anlauf');
        const zweiter = await studioVerfeinernMitGemini(fein.bild, firma ?? null, bildGebucht);
        if (zweiter) {
          try {
            const em2 = await sharp(ergebnis.fahrzeugEbene.bild).metadata();
            const breit2 = Math.max(8, Math.min(em2.width ?? 0, ergebnis.breite - ergebnis.fahrzeugEbene.left));
            const hoch2 = Math.max(8, Math.round((em2.height ?? 0) * 0.55));
            const neuWert = await anteilGeaendertImKasten(vorherBild, zweiter.bild, {
              left: Math.max(0, ergebnis.fahrzeugEbene.left),
              top: Math.max(0, ergebnis.fahrzeugEbene.top),
              width: breit2,
              height: Math.min(hoch2, ergebnis.hoehe - Math.max(0, ergebnis.fahrzeugEbene.top)),
            });
            if (neuWert > fahrzeugGeaendert) {
              fein.bild = zweiter.bild;
              fahrzeugGeaendert = Number(neuWert.toFixed(1));
              verfeinert = Number(zweiter.aehnlich.toFixed(3));
            }
          } catch (err) {
            console.warn('[verarbeiten] zweiter Anlauf nicht messbar:', err);
          }
        }
      }
      /*
       * Das Schild macht Gemini — so gewuenscht.
       *
       * Vorher wurde im fertigen Bild noch einmal nach einem Kennzeichen
       * gesucht und ein eigenes Schild darueber gezeichnet. Das ist
       * jetzt raus. Der eigene Weg springt nur noch ein, wenn Gemini
       * GAR KEIN Bild liefert; sonst stuende im Inserat ein echtes
       * Kennzeichen.
       */
      /*
       * Letzte Sicherung: Ist wirklich noch ein Kennzeichen zu sehen?
       *
       * Gemini setzt das Schild, und im Stapeltest ueber zehn Fotos hat
       * es das zehnmal getan — kein einziges echtes Kennzeichen blieb
       * stehen. Verlassen darf man sich darauf trotzdem nicht: Ein
       * Kennzeichen ist ein personenbezogenes Datum.
       *
       * Unterschieden wird an der blauen EU-Leiste links, die jedes
       * Kennzeichen hat und kein Haendlerschild. Nur wenn sie da ist,
       * greift der eigene Code ein — so bleibt Gemini zustaendig und
       * der Fehlalarm (Schild sieht aus wie Kennzeichen) faellt weg.
       */
      if (fein) {
        kennzeichenErsetzt = true;
        kennzeichenQuelle = 'gemini';
        try {
          const fund = await kennzeichenAufServerFinden(fein.bild);
          if (fund && fund !== 'keins' && await istEchtesKennzeichen(fein.bild, fund)) {
            console.warn('[verarbeiten] Gemini hat das Kennzeichen offen gelassen, decke es ab');
            const kz = await ersetzeKennzeichenImKasten(fein.bild, fund, firma ?? null);
            if (kz.ersetzt) {
              fein.bild = kz.bild;
              kennzeichenQuelle = 'modell';
            }
          }
        } catch (err) {
          console.error('[verarbeiten] Kennzeichen-Nachkontrolle fehlgeschlagen:', err);
        }
      }

      /*
       * Helligkeit festziehen.
       *
       * Gemessen ueber zehn Fotos: Gemini gibt das Bild im Schnitt drei
       * Punkte dunkler zurueck (131 -> 128), obwohl in seiner Anweisung
       * steht, es solle nicht abdunkeln. Drei Punkte sind wenig, aber
       * sie summieren sich ueber zwoelf Fotos zu einem Inserat, das
       * duesterer wirkt als der Raum, den der Haendler gewaehlt hat.
       */
      if (fein) {
        try {
          const vorher = (await sharp(vorherBild).stats()).channels[0].mean;
          const nachher = (await sharp(fein.bild).stats()).channels[0].mean;
          if (nachher > 1 && vorher / nachher > 1.01 && vorher / nachher < 1.25) {
            fein.bild = await sharp(fein.bild)
              .linear(vorher / nachher, 0)
              .jpeg({ quality: 92 })
              .toBuffer();
          }
        } catch (err) {
          console.warn('[verarbeiten] Helligkeit nicht angeglichen:', err);
        }
      }
      if (fein) {
        ergebnis = { ...ergebnis, bild: fein.bild };
        verfeinert = Number(fein.aehnlich.toFixed(3));
        geaendert = Number(fein.geaendert.toFixed(1));
        /*
         * Getrennt messen, wie viel sich an der oberen Haelfte des
         * Fahrzeugs geaendert hat. Dort sitzen die Scheiben. Bleibt der
         * Wert nahe null, hat Gemini nur Schatten und Licht gemacht und
         * die Spiegelungen ausgelassen — genau der Fall, der im Bild
         * aussieht, als waere nichts passiert.
         */
        try {
          const em = await sharp(ergebnis.fahrzeugEbene.bild).metadata();
          const breit = Math.max(8, Math.min(em.width ?? 0, ergebnis.breite - ergebnis.fahrzeugEbene.left));
          const hoch = Math.max(8, Math.round((em.height ?? 0) * 0.55));
          fahrzeugGeaendert = Number((await anteilGeaendertImKasten(vorherBild, fein.bild, {
            left: Math.max(0, ergebnis.fahrzeugEbene.left),
            top: Math.max(0, ergebnis.fahrzeugEbene.top),
            width: breit,
            height: Math.min(hoch, ergebnis.hoehe - Math.max(0, ergebnis.fahrzeugEbene.top)),
          })).toFixed(1));
        } catch (err) {
          console.warn('[verarbeiten] Fahrzeugbereich nicht messbar:', err);
        }
      }
    }

    /*
     * Schatten von Gemini, falls ein Schluessel gesetzt ist. Gemini bekommt
     * das Bild ohne eigenen Schatten; das Originalfahrzeug wird danach
     * wieder obenauf gelegt (geminiSchatten.ts). Geht es schief, bleibt
     * das Ergebnis oben mit dem eigenen Schatten.
     */
    /*
     * Der aeltere Schatten-Schritt laeuft NUR NOCH, wenn die
     * Verfeinerung nicht zustande kam.
     *
     * Vorher lief er immer — und er hat alles zunichtegemacht: Er baut
     * das Bild neu zusammen und legt danach das Originalfahrzeug
     * pixelgenau wieder obenauf. Damit waren saubere Scheiben und das
     * Haendlerschild aus der Verfeinerung wieder weg, und im Ergebnis
     * standen erneut das echte Kennzeichen und das fremde Auto hinter
     * der Frontscheibe. Auf dem Merkzettel stand trotzdem "Gemini
     * 0.981", weil die Verfeinerung ja stattgefunden hatte.
     *
     * Nebenbei kostete das jedes Foto einen zweiten Gemini-Aufruf.
     */
    let geminiSchatten = false;
    if (!verfeinert && geminiWeg && process.env.STUDIO_SCHATTEN !== 'eigen') {
      const ohne = await komponieren(freigestellt, hg, {
        ...STANDARD, ...ausRaum, ...(kompositor ?? {}),
        schattenStaerke: 0, kontaktStaerke: 0, spiegelungStaerke: 0,
      });
      const ki = await schattenMitGemini(ohne.bild, ohne.fahrzeugEbene, ohne.breite, ohne.hoehe);
      if (ki) {
        ergebnis = { ...ergebnis, bild: ki };
        geminiSchatten = true;
      }
    }

    return NextResponse.json({
      result: `data:image/jpeg;base64,${ergebnis.bild.toString('base64')}`,
      kennzeichenErsetzt,
      kennzeichenQuelle,
      eigenbau: true,
      /*
       * Befund zum Eingangsfoto. Leer, wenn nichts zu beanstanden war.
       * Das Bild ist trotzdem fertig -- der Haendler entscheidet, ob
       * er neu fotografiert.
       */
      eingangMaengel: eingang.maengel,
      /* false: Gemini lief nicht oder wurde verworfen. Sonst die Aehnlichkeit. */
      verfeinert,
      /* Warum nicht verfeinert wurde — fuer die Fehlersuche im Browser. */
      verfeinertGrund: verfeinert === false ? (letzterGrund || 'Gemini aus') : '',
      /*
       * ── Wer hat freigestellt? ────────────────────────────────────
       *
       * Das muss getrennt stehen. Der Aufkleber unter dem Foto hat am
       * 04.12.2026 "eigen · Gemini aus" gezeigt, OBWOHL Gemini die
       * Freistellung gemacht hatte -- `verfeinert` beschreibt naemlich
       * das Nachbessern des fertigen Bildes, einen ganz anderen
       * Schritt, der nur mit STUDIO_WEG=gemini laeuft.
       *
       * Fabian hat daraus geschlossen, Gemini sei abgeschaltet. Genau
       * so entstehen falsche Schluesse: nicht aus fehlenden Angaben,
       * sondern aus Angaben, die etwas anderes messen, als ihr Name
       * sagt.
       */
      freisteller: geminiFrei ? 'gemini' : (vorab ? 'browser' : 'eigen'),
      freistellerGrund: geminiFrei ? '' : (geminiWeg ? freistellGrund() : 'Gemini aus'),
      /* Welches Bildmodell gefragt wurde — sonst raet man, ob das grosse oder das kleine lief. */
      modell: GENUTZTES_MODELL,
      /* Anteil wirklich geaenderter Bildpunkte in Prozent. */
      geaendert,
      /* Davon an der oberen Fahrzeughaelfte, wo die Scheiben sitzen. */
      fahrzeugGeaendert,
      geminiSchatten,

    });
  } catch (err) {
    console.error('[verarbeiten] Fehler:', err);
    return NextResponse.json({ error: 'Unerwarteter Fehler bei der Studio-Bearbeitung.' }, { status: 500 });
  }
}

/**
 * Prueft den Kennzeichen-Kasten aus dem Browser. Er kommt vom Client und
 * wird deshalb nicht blind uebernommen: nur Zahlen zwischen 0 und 1, in
 * der richtigen Reihenfolge, und nicht groesser als ein Kennzeichen sein
 * kann.
 */
function gueltigerKasten(k: unknown): KennzeichenKasten | null {
  if (!k || typeof k !== 'object') return null;
  const { x0, y0, x1, y1 } = k as Record<string, unknown>;
  const zahlen = [x0, y0, x1, y1];
  if (!zahlen.every((z) => typeof z === 'number' && Number.isFinite(z) && z >= 0 && z <= 1)) return null;
  const [a, b, c, d] = zahlen as number[];
  if (c <= a || d <= b || c - a > 0.35 || d - b > 0.2) return null;
  return { x0: a, y0: b, x1: c, y1: d };
}
