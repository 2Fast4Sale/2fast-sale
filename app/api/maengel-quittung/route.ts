/**
 * Der Haendler bestaetigt, dass er den Hinweis gesehen hat.
 *
 * ── Warum es diese Route gibt ──────────────────────────────────────
 *
 * In den AGB steht, dass der Haendler fuer sein Inserat haftet. Diese
 * Klausel traegt nur so weit, wie er die Sache auch gesehen hat.
 * Gemini entfernt beim Malen Dinge vom Fahrzeug -- am 30.11.2026
 * "Aufkleber Frontscheibe rechts" und "Verschmutzung Reifen vorne
 * links" -- und seit dem steht das rot am Foto. Ein Warnhinweis, den
 * niemand quittiert hat, laesst sich spaeter aber nicht belegen.
 *
 * Darum diese Quittung: Was gezeigt wurde, wer es bestaetigt hat, und
 * wann.
 *
 * ── Zwei Entscheidungen, die hier drinstecken ──────────────────────
 *
 * Den Zeitstempel setzt die DATENBANK (`default now()`), nicht der
 * Browser. Eine Uhrzeit vom Rechner des Haendlers waere beliebig --
 * die Systemuhr laesst sich stellen.
 *
 * Geschrieben wird mit der Service-Rolle, nicht aus dem Browser. Eine
 * Quittung, die der Browser selbst in die Tabelle legen koennte,
 * belegt nichts: Dann haette sie auch jemand erzeugen koennen, ohne
 * je hingesehen zu haben. Die Zeile entsteht nur, wenn dieser Weg
 * gelaufen ist.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { currentUserId } from '../../../lib/apiCosts';

export const runtime = 'nodejs';

/** Hoechstens so viele Eintraege je Liste, damit niemand die Tabelle vollschreibt. */
const MAX_EINTRAEGE = 40;
/** Hoechstlaenge je Eintrag. "Kratzer Stossstange vorne links" sind 30 Zeichen. */
const MAX_LAENGE = 200;

function liste(x: unknown): string[] {
  if (!Array.isArray(x)) return [];
  return x
    .filter((e): e is string => typeof e === 'string')
    .map((e) => e.trim().slice(0, MAX_LAENGE))
    .filter((e) => e.length > 0)
    .slice(0, MAX_EINTRAEGE);
}

export async function POST(req: Request) {
  try {
    const userId = await currentUserId();
    /*
     * Ohne Konto keine Quittung. Das ist kein Schoenheitsfehler: Eine
     * Bestaetigung ohne Person belegt nichts, und sie waere im Streit
     * das erste, was auseinanderfaellt.
     */
    if (!userId) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const entfernt = liste(body?.entfernt);
    const gefunden = liste(body?.gefunden);

    /*
     * Nichts entfernt, nichts zu quittieren. Sonst saehe die Tabelle
     * voll aus und waere leer: lauter Zeilen ohne Aussage.
     */
    if (entfernt.length === 0) {
      return NextResponse.json({ error: 'Nichts zu bestaetigen' }, { status: 400 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      console.error('[maengel-quittung] Supabase nicht eingerichtet');
      return NextResponse.json({ error: 'Nicht gespeichert' }, { status: 500 });
    }

    const supabase = createClient(url, key);
    const { data, error } = await supabase
      .from('maengel_quittungen')
      .insert({
        user_id: userId,
        draft_id: typeof body?.draftId === 'string' ? body.draftId.slice(0, 200) : null,
        foto_nr: Number.isInteger(body?.fotoNr) ? body.fotoNr : null,
        entfernt,
        gefunden,
        modell: typeof body?.modell === 'string' ? body.modell.slice(0, 100) : null,
      })
      .select('bestaetigt_am')
      .single();

    if (error) {
      console.error('[maengel-quittung] Einfuegen fehlgeschlagen:', error.message);
      return NextResponse.json({ error: 'Nicht gespeichert' }, { status: 500 });
    }

    /* Die Uhrzeit zurueck an den Browser -- sie steht danach am Foto,
       damit der Haendler sieht, dass wirklich etwas festgehalten wurde
       und nicht nur ein Haken umgesprungen ist. */
    return NextResponse.json({ bestaetigtAm: data?.bestaetigt_am ?? null });
  } catch (err) {
    console.error('[maengel-quittung] Unerwarteter Fehler:', err);
    return NextResponse.json({ error: 'Nicht gespeichert' }, { status: 500 });
  }
}
