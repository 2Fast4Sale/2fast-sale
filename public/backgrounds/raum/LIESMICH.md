# Hier liegen die Studio-Hintergründe

Leer am 22.12.2026: Fabian schickt neue und wollte die alten weg.

Was hier lag, ist nicht verloren, sondern in der Git-Historie:

| Commit | Inhalt |
|---|---|
| `b9b2361` | 18 Showrooms, einer von Fabian, 17 von Gemini erzeugt |
| `1d13137` | 20 gerechnete Hohlkehlen |
| `665d8c3` | 21 in Blender gerenderte Räume mit gemessenen Kameradaten |

Zurückholen:

    git checkout <commit> -- public/backgrounds/raum/

## Ein neues Bild aufnehmen

    npx tsx scripts/raum-aufnehmen.ts <bild> <name> "Titel"

Misst die Wand-Boden-Kante, leitet den Bodenglanz aus dem Bild ab,
schreibt die `.json` und legt beides hier ab. Abgelehnt werden
Hochformat und eine Wandlinie außerhalb von 0,45 bis 0,72 — beides
lässt sich nachträglich nicht geradebiegen.

## Solange hier nichts liegt

`raeume()` findet nichts, `raum()` gibt null, und die Route fällt auf
`studioHintergrund()` zurück: einen gerechneten Verlauf statt einer
Halle. Schritt 2 läuft weiter, die Raumauswahl im Browser ist leer.

Diese Datei hält den Ordner im Git. Ohne sie fällt `readdirSync()` in
`lib/studio/raeume.ts` in den Fehlerzweig und schreibt bei jedem
Aufruf eine Zeile ins Log — funktionieren würde es trotzdem, aber das
Log wäre voll mit einem Fehler, der keiner ist.
