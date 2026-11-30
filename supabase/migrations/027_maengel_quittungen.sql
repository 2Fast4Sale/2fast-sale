-- Wer hat wann bestaetigt, dass die Bildbearbeitung etwas entfernt hat?
--
-- ── Wozu diese Tabelle ─────────────────────────────────────────────
--
-- Gemini malt beim Studiobild ueber 70 Prozent der Flaeche neu und
-- raeumt dabei auf. Am 30.11.2026 waren "Aufkleber Frontscheibe rechts"
-- und "Verschmutzung Reifen vorne links" im Ergebnis nicht mehr da.
--
-- Bildliche Darstellungen werden nach Paragraf 5 Absatz 4 UWG wie
-- Textangaben behandelt: Ein Foto, das einen Mangel verschwinden
-- laesst, ist eine irrefuehrende Angabe.
--
-- In den AGB steht, dass der Haendler fuer das Inserat haftet. Diese
-- Klausel traegt aber nur so weit, wie er die Sache auch gesehen hat.
-- Ein Warnhinweis, den niemand quittiert hat, ist im Streit die
-- Haelfte wert: Es laesst sich spaeter nicht zeigen, dass er je auf
-- dem Bildschirm stand.
--
-- Darum wird jede Uebernahme einzeln festgehalten -- mit dem, was
-- entfernt wurde, und mit der Uhrzeit.
--
-- ── Was hier bewusst NICHT steht ───────────────────────────────────
--
-- Kein Bild, keine Bilddaten, keine URL zum Foto. Die Quittung soll
-- belegen, WAS gezeigt und WANN bestaetigt wurde -- nicht das Fahrzeug
-- dokumentieren. Je weniger personenbezogene Daten darin liegen, desto
-- einfacher ist die Loeschung nach Vertragsende.
--
-- Die Liste `entfernt` stammt aus lib/studio/maengelPruefen.ts und ist
-- die Aussage eines Modells, kein Befund. Genau das gehoert
-- festgehalten: Dem Haendler wurde dieser Text gezeigt.

create table if not exists public.maengel_quittungen (
  id          uuid primary key default gen_random_uuid(),

  -- Wer bestaetigt hat. Ohne Konto keine Quittung.
  user_id     uuid not null references auth.users(id) on delete cascade,

  -- Zu welchem Entwurf das Foto gehoerte. Text, weil die Entwurfs-ID
  -- im Browser entsteht und nicht immer eine UUID ist (siehe 019).
  draft_id    text,

  -- Welches Foto im Schritt 2. Die laufende Nummer reicht; der
  -- Dateiname des Haendlers gehoert nicht in die Datenbank.
  foto_nr     integer,

  -- Was laut Pruefung im Studiobild fehlte, Eintrag fuer Eintrag.
  entfernt    text[] not null default '{}',

  -- Was im Originalfoto ueberhaupt gefunden wurde. Zeigt im Streitfall,
  -- dass nicht nur die Treffer, sondern die ganze Pruefung lief.
  gefunden    text[] not null default '{}',

  -- Welches Modell das gesagt hat. Modelle aendern sich; ohne diese
  -- Spalte laesst sich eine alte Quittung spaeter nicht einordnen.
  modell      text,

  -- Der Zeitstempel. Setzt die Datenbank, nicht der Browser -- eine
  -- Uhrzeit vom Rechner des Haendlers waere beliebig.
  bestaetigt_am timestamptz not null default now()
);

create index if not exists maengel_quittungen_user_idx
  on public.maengel_quittungen (user_id, bestaetigt_am desc);

create index if not exists maengel_quittungen_draft_idx
  on public.maengel_quittungen (draft_id);

-- Jede Quittung gehoert ihrem Haendler. Lesen darf er sie -- er muss
-- im Streitfall zeigen koennen, was er wann gesehen hat.
alter table public.maengel_quittungen enable row level security;

drop policy if exists "eigene quittungen lesen" on public.maengel_quittungen;
create policy "eigene quittungen lesen"
  on public.maengel_quittungen for select
  using (auth.uid() = user_id);

-- Geschrieben wird nur ueber den Server (Service-Rolle). Eine Quittung,
-- die der Browser selbst anlegen koennte, belegt nichts: Dann haette
-- sie auch jemand ohne Hinsehen erzeugen koennen.
drop policy if exists "keine quittungen aus dem browser" on public.maengel_quittungen;

-- Aendern und loeschen gibt es nicht. Eine nachtraeglich korrigierte
-- Quittung waere als Beleg wertlos.
