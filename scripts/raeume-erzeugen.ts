/**
 * Showroom-Hintergruende von Gemini erzeugen lassen.
 *
 *   npx tsx scripts/raeume-erzeugen.ts <anzahl> [ordner]
 *
 * ── Warum Gemini und kein Abo ──────────────────────────────────────
 *
 * Fabian am 07.12.2026, zu einem 19-Euro-Abo fuer ein Bildwerkzeug:
 * "gemini kann doch auch machen oder nicht". Kann er. Es ist
 * derselbe Schluessel und dasselbe Modell, das in Schritt 2 die
 * Freistellung macht -- also kein zweiter Vertrag, keine zweite
 * Lizenzfrage, kein Abo, das man zu kuendigen vergisst.
 *
 * Kosten: 0,067 Euro je Bild (lib/apiCosts.ts). Zwanzig Raeume sind
 * 1,34 Euro, einmalig.
 *
 * ── Lizenz ────────────────────────────────────────────────────────
 *
 * Ein erzeugter Raum ist ein neues Bild, kein fremdes. Das ist der
 * Unterschied zu den drei Dateien, die am 05.12.2026 aus dem
 * Konfigurator von Octopus kamen und wieder entfernt wurden.
 *
 * ── Was danach passiert ───────────────────────────────────────────
 *
 * Nichts davon geht ungeprueft in die Auswahl. Jedes Bild bekommt
 * seine Wandlinie gemessen (wandlinie-messen.ts) und dann ein
 * Testfahrzeug (kehlen-bogen.ts). Ein Hintergrund mit schiefer
 * Wandlinie ist unbrauchbar: Der Kompositor stellt das Fahrzeug auf
 * eine waagerechte Standlinie, und dann steht es schief im Raum.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

try {
  for (const zeile of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = zeile.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
} catch { /* ohne Datei zaehlt nur die Umgebung */ }

const MODELL = process.env.GEMINI_BILD_MODELL || 'gemini-3.1-flash-image';

/*
 * Die Anweisung. Die Zahlen darin sind am Referenzbild von Piranha
 * gemessen (Spalte ohne Fahrzeug, 06.12.2026): Wandlinie bei 58
 * Prozent der Bildhoehe, Boden heller als die Wand, dunkles Band
 * oben ueber rund zehn Prozent.
 *
 * "No vehicle" steht dreimal drin, weil ein Bildmodell in einen
 * Showroom von selbst ein Auto stellt -- und dann waere der
 * Hintergrund unbrauchbar.
 */
const ANWEISUNG =
  'Empty car showroom interior, photographed as an empty backplate for compositing. No vehicle, no people, no text, no signage, no logos.\n\n'
  + 'Camera: full-frame, 50 mm lens, tripod at 1.2 m height, perfectly level, no tilt, shooting straight at the back wall from about 9 metres away. Horizon line exactly in the middle of the frame. Landscape 3:2.\n\n'
  + 'Composition: the back wall fills the upper part of the frame and meets the floor in a straight horizontal line at 58 % of the image height. The whole centre of the frame is completely empty and unobstructed. Nothing stands on the floor. No pillars, no furniture, no plants, no barriers.\n\n'
  + 'Back wall: smooth light grey painted plaster, fine even texture, no panels, no joints, no doors, no windows.\n\n'
  + 'Floor: polished light concrete, slightly brighter than the wall, soft wide sheen, barely visible seams, no painted lines, no markings, no tiles.\n\n'
  + 'Lighting: four recessed ceiling spotlights in a row, throwing four distinct cones of light down the back wall. Each cone is narrow at the ceiling and spreads wider toward the floor, leaving darker V-shaped gaps between them. Soft pools of reflected light on the floor beneath each cone.\n\n'
  + 'Ceiling: dark grey, visible only as a band across the top 10 % of the frame, falling away into shadow toward the back.\n\n'
  + 'Overall: clean, neutral, slightly cool white balance, no colour cast, soft shadows, photographic, sharp throughout, no vignette, no lens flare, no motion blur.\n\n'
  + 'Again: the showroom must be completely empty. There must be no car in the picture.';

const anzahl = Math.max(1, Math.min(30, Number(process.argv[2] || '4')));
const ordner = process.argv[3] || 'tools/proben/raeume_ki';

(async () => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) { console.error('GEMINI_API_KEY fehlt.'); process.exit(1); }
  fs.mkdirSync(ordner, { recursive: true });
  console.log(anzahl + ' Bilder, geschaetzte Kosten ' + (anzahl * 0.067).toFixed(2) + ' Euro\n');

  let gut = 0;
  for (let i = 1; i <= anzahl; i++) {
    const antwort = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODELL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: ANWEISUNG }] }],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
      },
    );
    if (!antwort.ok) {
      console.log(String(i).padStart(2) + '  HTTP ' + antwort.status + '  ' + (await antwort.text()).slice(0, 120));
      continue;
    }
    const daten = await antwort.json();
    const teile: Array<{ inlineData?: { data?: string } }> = daten?.candidates?.[0]?.content?.parts ?? [];
    const b64 = teile.find((t) => t.inlineData?.data)?.inlineData?.data;
    if (!b64) { console.log(String(i).padStart(2) + '  kein Bild in der Antwort'); continue; }

    const roh = Buffer.from(b64, 'base64');
    const m = await sharp(roh).metadata();
    const ziel = path.join(ordner, 'ki_' + String(i).padStart(2, '0') + '.jpg');
    await sharp(roh).jpeg({ quality: 94 }).toFile(ziel);

    /* Wandlinie gleich mitmessen: die staerkste waagerechte Kante.
       Dieselbe Rechnung wie in wandlinie-messen.ts. */
    const h = m.height ?? 0, b = m.width ?? 0;
    const spalte = await sharp(roh).grayscale().resize(1, h, { fit: 'fill' }).raw().toBuffer();
    let zeile = -1, sprung = 0;
    for (let y = Math.round(h * 0.15); y < Math.round(h * 0.85); y++) {
      const d = Math.abs(spalte[y + 1] - spalte[y - 1]);
      if (d > sprung) { sprung = d; zeile = y; }
    }
    const wl = zeile / h;
    const quer = b >= h;
    const passt = quer && wl > 0.45 && wl < 0.72;
    if (passt) gut++;
    console.log(String(i).padStart(2) + '  ' + b + 'x' + h
      + '  Wandlinie ' + wl.toFixed(3) + ' (Sprung ' + sprung + ')  '
      + (passt ? 'brauchbar' : quer ? 'Wandlinie liegt falsch' : 'kein Querformat'));
  }
  console.log('\n' + gut + ' von ' + anzahl + ' brauchbar. Dateien in ' + ordner);
})();
