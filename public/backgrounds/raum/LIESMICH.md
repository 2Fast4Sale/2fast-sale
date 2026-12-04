# Hier lagen die 21 gerenderten Studioraeume

Geloescht am 04.12.2026 auf Fabians Anweisung ("loesche alle
hintergruende").

Sie sind nicht weg, sondern in der Git-Historie: der letzte Stand mit
allen Bildern und ihren .json-Kameradaten steht im Commit davor.
Zurueckholen:

    git checkout <commit> -- public/backgrounds/raum/

Die .json neben jedem Bild enthielt gemessene Werte -- Horizontlage,
Kamerahoehe, Brennweite, Bodenglanz und Deckenanteil. Die gehen beim
Neu-Rendern nicht von selbst wieder auf; deshalb ist die Historie
wichtiger als die Bilder.

Gerendert wurden sie mit tools/raum_render.py und den Skripten
daneben (raeume_bauen.ps1, raeume_echt.sh, raeume_rest.sh).

Diese Datei haelt den Ordner im Git. Ohne ihn faellt readdirSync() in
lib/studio/raeume.ts in den Fehlerzweig und schreibt bei jedem Aufruf
eine Zeile ins Log -- funktionieren wuerde es trotzdem, aber das Log
waere voll mit einem Fehler, der keiner ist.
