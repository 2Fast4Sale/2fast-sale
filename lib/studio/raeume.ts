/**
 * Verzeichnis der gerenderten Studioraeume.
 *
 * Die Bilder liegen unter public/backgrounds/raum und entstehen aus
 * tools/raum_render.py. Neben jedem Bild liegt eine .json mit den
 * Kameradaten — und die sind der Grund, warum es diese Datei gibt.
 *
 * Der Kompositor rechnet den Bodenschatten in Metern auf der
 * Bodenebene. Dafuer braucht er Horizontlage, Kamerahoehe und
 * Brennweite des Raums, in dem das Fahrzeug steht. Ohne diese Werte
 * faellt er auf Standardwerte zurueck, die zu einem beliebigen Raum
 * nicht passen — und dann liegt der Schatten falsch, ohne dass
 * irgendwo ein Fehler auftaucht.
 *
 * Gelesen wird nur beim ersten Zugriff; danach steht das Verzeichnis
 * im Speicher. Die Dateien aendern sich zur Laufzeit nicht.
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface Raum {
  /** Dateiname ohne Endung, zugleich die Kennung. */
  name: string;
  /** Anzeigename fuer die Auswahl. */
  titel: string;
  /** Oeffentlicher Pfad des Bildes. */
  pfad: string;
  /** Lage des Horizonts als Anteil der Bildhoehe. */
  horizont: number;
  /** Kante zwischen Boden und Wand als Anteil der Bildhoehe, falls bekannt. */
  wandlinie?: number;
  kameraHoehe: number;
  /** Brennweite in Millimetern, Kleinbild. */
  brennweite: number;
  /** Wie stark sich ein Fahrzeug in diesem Boden spiegelt, 0 bis 1. */
  bodenglanz: number;
  /**
   * Anteil der Bildhoehe, der oben Decke ist -- 0 heisst: keine Decke
   * im Bild.
   *
   * Nur fuer den Gemini-Weg. Das Modell malt die Vorlage nach, und
   * wenn darin eine Decke steckt, steht das Auto in einer Kiste: Am
   * 03.12.2026 war im Studiobild die Decke knapp ueber dem Dach und
   * die Rueckwand dicht hinter dem Heck. Ein Ausstellungsraum ohne
   * sichtbare Decke wirkt hoch, auch wenn er es nicht ist.
   *
   * Der eigene Kompositor rechnet weiter mit dem vollen Bild: Seine
   * Werte "horizont" und "wandlinie" sind Anteile DIESER Bildhoehe,
   * und ein Beschnitt wuerde den Schatten verschieben.
   */
  decke: number;
  breite: number;
  hoehe: number;
}

const ORDNER = join(process.cwd(), 'public', 'backgrounds', 'raum');

/**
 * Anzeigenamen fuer die Auswahlseite. Was hier fehlt, bekommt einen
 * Namen aus dem Dateinamen — ein neu gerenderter Raum erscheint also
 * sofort, nur eben mit einem schlichteren Titel.
 */
const TITEL: Record<string, string> = {
  /*
   * Leer seit dem 24.12.2026.
   *
   * Hier standen 21 Anzeigenamen -- weiss_klar, galerie_dunkel,
   * fenster_waben und so weiter. Keinen dieser Raeume gibt es noch;
   * sie sind am 22.12. auf Fabians Anweisung geloescht worden und
   * liegen nur noch in den Commits b9b2361, 1d13137 und 665d8c3.
   *
   * Der Titel kommt jetzt aus der Nebendatei des Raums. Diese
   * Tabelle ist nur noch der Rueckfall fuer einen Raum, dessen JSON
   * keinen Titel traegt -- dann greift titelAus() und macht aus dem
   * Dateinamen einen Namen.
   */
};

/** Aus "weiss_beton" wird "Weiss Beton". */
function titelAus(name: string): string {
  if (TITEL[name]) return TITEL[name];
  return name.split('_')
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1))
    .join(' ');
}

let zwischenspeicher: Raum[] | null = null;

export function raeume(): Raum[] {
  if (zwischenspeicher) return zwischenspeicher;

  const gefunden: Raum[] = [];
  try {
    for (const datei of readdirSync(ORDNER).sort()) {
      if (!/\.jpe?g$/i.test(datei)) continue;
      const name = datei.replace(/\.jpe?g$/i, '');
      const daten = join(ORDNER, `${name}.json`);

      /*
       * Ohne Nebendatei kein Raum. Das schliesst die Arbeitsdateien im
       * selben Ordner aus — das Ausgangsfoto und die Freistellung —,
       * und es schliesst gekaufte oder gefundene Bilder aus, bei denen
       * die Kamera unbekannt ist. Genau die waeren das Problem: Sie
       * saehen brauchbar aus und haetten einen falsch liegenden
       * Schatten.
       */
      if (!existsSync(daten)) continue;

      const m = JSON.parse(readFileSync(daten, 'utf-8'));
      gefunden.push({
        name,
        /*
         * Der Titel steht in der Nebendatei -- raum-aufnehmen.ts
         * schreibt ihn beim Aufnehmen dorthin. Bis zum 24.12.2026 hat
         * diese Stelle ihn nicht gelesen, sondern nur in der TITEL-
         * Tabelle nachgeschlagen. Die Tabelle kennt keinen der
         * aktuellen Raeume, also stand in der Auswahl "Showroom 01"
         * statt "Betonwand mit Lichtkegeln, Holzlamellen und
         * Fensterfront". Der Haendler konnte nicht sehen, was er waehlt.
         */
        titel: typeof m.titel === 'string' && m.titel.trim().length > 0
          ? m.titel.trim()
          : titelAus(name),
        pfad: `/backgrounds/raum/${datei}`,
        horizont:    typeof m.horizont    === 'number' ? m.horizont    : 0.45,
        wandlinie:   typeof m.wandlinie   === 'number' ? m.wandlinie   : undefined,
        kameraHoehe: typeof m.kameraHoehe === 'number' ? m.kameraHoehe : 1.55,
        brennweite:  typeof m.brennweite  === 'number' ? m.brennweite  : 55,
        bodenglanz:  typeof m.bodenglanz  === 'number' ? m.bodenglanz  : 0.08,
        decke:       typeof m.decke       === 'number' ? m.decke       : 0,
        breite:      typeof m.breite      === 'number' ? m.breite      : 1920,
        hoehe:       typeof m.hoehe       === 'number' ? m.hoehe       : 1280,
      });
    }
  } catch (err) {
    console.error('[raeume] Verzeichnis nicht lesbar:', err);
  }

  zwischenspeicher = gefunden;
  return gefunden;
}

/** Der Raum zu einer Kennung, oder der Standardraum. */
export function raum(name?: string | null): Raum | null {
  const alle = raeume();
  if (alle.length === 0) return null;
  return alle.find((r) => r.name === name) ?? alle.find((r) => r.name === STANDARD_RAUM) ?? alle[0];
}

/**
 * Die Vorlage fuer Gemini -- ohne Decke.
 *
 * Gemini bekommt dieses Bild als "image 2" und baut den Raum danach.
 * Was oben weggeschnitten ist, taucht im Ergebnis nicht auf, und der
 * Raum wirkt hoch statt wie eine Kiste. Fuer Raeume ohne Deckenanteil
 * ist es dasselbe Bild.
 *
 * Bewusst NICHT in raumBild(): Der eigene Kompositor legt das Auto
 * anhand von horizont und wandlinie in das volle Bild. Ein Beschnitt
 * dort wuerde den Schatten an die falsche Stelle setzen.
 */
export async function raumBildOhneDecke(r: Raum): Promise<Buffer> {
  const roh = raumBild(r);
  if (!r.decke || r.decke <= 0 || r.decke >= 0.9) return roh;
  const sharp = (await import('sharp')).default;
  const bild = sharp(roh);
  const m = await bild.metadata();
  const h = m.height ?? r.hoehe;
  const oben = Math.round(h * r.decke);
  if (oben < 1 || oben >= h) return roh;
  return bild.extract({ left: 0, top: oben, width: m.width ?? r.breite, height: h - oben })
    .jpeg({ quality: 92 }).toBuffer();
}

/** Bilddaten des Raums von der Platte. */
export function raumBild(r: Raum): Buffer {
  return readFileSync(join(ORDNER, `${r.name}.jpg`));
}

/*
 * Der Raum, den ein Haendler bekommt, solange er keinen gewaehlt hat.
 *
 * Stand bis zum 24.12.2026 auf weiss_klar. Den Raum gibt es seit dem
 * 22.12. nicht mehr -- raum() ist still auf alle[0] ausgewichen, der
 * Standard war also nur zufaellig richtig. Jetzt steht hier ein Raum,
 * der wirklich im Ordner liegt.
 */
export const STANDARD_RAUM = 'showroom_01';
