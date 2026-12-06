/**
 * Hohlkehlen bauen: Studiohintergruende ohne Decke und ohne Kanten.
 *
 *   npx tsx scripts/hohlkehlen-bauen.ts
 *
 * ── Warum nicht raum_render.py ─────────────────────────────────────
 *
 * Fabian am 06.12.2026: "die waren alle mit decke ich brauche ohne
 * decke und die sahen gezeichnet aus." Beides stimmt. Ein geometrisch
 * gebauter Raum verraet sich an seinen Kanten: Deckenkante, Saeulen,
 * Zimmerecke. Je mehr Raum, desto mehr Stellen, an denen man sieht,
 * dass er gerechnet ist.
 *
 * Eine Hohlkehle hat keine Kante. Wand und Boden gehen ineinander
 * ueber, darauf ein paar weiche Lichtflecken. Da ist nichts, was
 * falsch aussehen koennte -- und es ist derselbe Aufbau, den Piranha
 * auf dem Referenzbild benutzt und den Octopus in seiner
 * Gecko-Galerie verkauft.
 *
 * Der Look ist nicht geschuetzt, die Dateien sind es. Deshalb
 * nachgebaut statt heruntergeladen. Siehe public/backgrounds/HERKUNFT.md.
 *
 * ── Warum die Lichtflecken hier und nicht in hintergrund.ts ───────
 *
 * Dort haengen die Strahler an der Decke: ihre Hoehe wird aus deckeH
 * gerechnet. Mit decke 0 landen sie bei y=0 und sind weg. Die
 * Lichtflecken auf der WAND brauchen keine Lampe -- nur den Fleck.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const BREITE = 2400, HOEHE = 1600;      // 3:2, wie das Studiobild
const WANDLINIE = 0.60;                 // wo Wand in Boden uebergeht
const HORIZONT = 0.50;                  // Kamera waagerecht, ohne Neigung

interface Entwurf {
  name: string; titel: string;
  wandOben: string; wandUnten: string;
  bodenUnten: string;
  lichter: number; lichtStaerke: number;
  /** Wie dunkel das Band ganz oben ist, 0 bis 1. Am Referenzbild gemessen. */
  bandStaerke: number;
  bodenglanz: number;
}

/*
 * Hell UND dunkel, weil die Fahrzeugfarbe entscheidet: Ein schwarzer
 * Seat verschwindet auf dunklem Boden, ein weisser Transporter auf
 * hellem. Gemessen am 05.12.2026 am Seat auf beton_blumen gegen
 * weiss_lamellen.
 */
const ENTWUERFE: Entwurf[] = [
  /* ── hell: fuer dunkle Fahrzeuge ──────────────────────────────── */
  { name: 'kehle_weiss',    titel: 'Weiß',             wandOben: '#f4f5f6', wandUnten: '#fbfbfc', bodenUnten: '#d6d8da', lichter: 3, lichtStaerke: 0.28, bandStaerke: 0.16, bodenglanz: 0.14 },
  { name: 'kehle_perl',     titel: 'Perlweiß',         wandOben: '#eef0f3', wandUnten: '#fafbfc', bodenUnten: '#cfd2d6', lichter: 5, lichtStaerke: 0.34, bandStaerke: 0.16, bodenglanz: 0.16 },
  { name: 'kehle_hell',     titel: 'Hellgrau',         wandOben: '#eceef1', wandUnten: '#f6f7f8', bodenUnten: '#c6c9cd', lichter: 3, lichtStaerke: 0.40, bandStaerke: 0.2, bodenglanz: 0.10 },
  { name: 'kehle_silber',   titel: 'Silber',           wandOben: '#e6eaee', wandUnten: '#f3f6f8', bodenUnten: '#c0c6cb', lichter: 4, lichtStaerke: 0.42, bandStaerke: 0.2, bodenglanz: 0.18 },
  { name: 'kehle_creme',    titel: 'Creme',            wandOben: '#f0ece5', wandUnten: '#faf8f4', bodenUnten: '#d5cfc5', lichter: 3, lichtStaerke: 0.32, bandStaerke: 0.16, bodenglanz: 0.12 },
  { name: 'kehle_warm',     titel: 'Warmgrau',         wandOben: '#e9e6e1', wandUnten: '#f4f2ee', bodenUnten: '#c6c1b9', lichter: 3, lichtStaerke: 0.38, bandStaerke: 0.16, bodenglanz: 0.10 },
  { name: 'kehle_sand',     titel: 'Sand',             wandOben: '#ebe4d8', wandUnten: '#f6f1e8', bodenUnten: '#cbc2b1', lichter: 4, lichtStaerke: 0.36, bandStaerke: 0.16, bodenglanz: 0.08 },

  /* ── mittel: fuer helle und bunte Fahrzeuge ───────────────────── */
  { name: 'kehle_mittel',   titel: 'Mittelgrau',       wandOben: '#d2d5d9', wandUnten: '#e2e4e7', bodenUnten: '#a9adb2', lichter: 4, lichtStaerke: 0.46, bandStaerke: 0.2, bodenglanz: 0.12 },
  { name: 'kehle_beton',    titel: 'Beton',            wandOben: '#cbcbc8', wandUnten: '#dcdcd8', bodenUnten: '#a4a49f', lichter: 3, lichtStaerke: 0.44, bandStaerke: 0.2, bodenglanz: 0.07 },
  { name: 'kehle_taube',    titel: 'Taubenblau',       wandOben: '#c6ccd4', wandUnten: '#dde2e8', bodenUnten: '#9ba3ad', lichter: 4, lichtStaerke: 0.48, bandStaerke: 0.2, bodenglanz: 0.14 },
  { name: 'kehle_salbei',   titel: 'Salbei',           wandOben: '#c8cec6', wandUnten: '#dde1da', bodenUnten: '#9ea69b', lichter: 3, lichtStaerke: 0.44, bandStaerke: 0.2, bodenglanz: 0.10 },
  { name: 'kehle_mittelwarm', titel: 'Mittel warm',    wandOben: '#d6d0c6', wandUnten: '#e6e1d9', bodenUnten: '#aba496', lichter: 4, lichtStaerke: 0.42, bandStaerke: 0.2, bodenglanz: 0.09 },
  { name: 'kehle_rauch',    titel: 'Rauchgrau',        wandOben: '#b9bdc1', wandUnten: '#cdd1d5', bodenUnten: '#8e9297', lichter: 4, lichtStaerke: 0.52, bandStaerke: 0.2, bodenglanz: 0.13 },

  /* ── dunkel: fuer helle Fahrzeuge ─────────────────────────────── */
  { name: 'kehle_stahl',    titel: 'Stahlblau',        wandOben: '#5b646f', wandUnten: '#737d89', bodenUnten: '#424a53', lichter: 4, lichtStaerke: 0.56, bandStaerke: 0.26, bodenglanz: 0.18 },
  { name: 'kehle_graphit',  titel: 'Graphit',          wandOben: '#4a4e54', wandUnten: '#60656b', bodenUnten: '#33363b', lichter: 4, lichtStaerke: 0.58, bandStaerke: 0.26, bodenglanz: 0.16 },
  { name: 'kehle_dunkel',   titel: 'Dunkelgrau',       wandOben: '#3d4147', wandUnten: '#52575e', bodenUnten: '#2a2d31', lichter: 4, lichtStaerke: 0.60, bandStaerke: 0.26, bodenglanz: 0.16 },
  { name: 'kehle_marine',   titel: 'Marineblau',       wandOben: '#2f3844', wandUnten: '#44505f', bodenUnten: '#1f262e', lichter: 4, lichtStaerke: 0.62, bandStaerke: 0.26, bodenglanz: 0.20 },
  { name: 'kehle_espresso', titel: 'Espresso',         wandOben: '#3a332e', wandUnten: '#4e463f', bodenUnten: '#272220', lichter: 3, lichtStaerke: 0.60, bandStaerke: 0.26, bodenglanz: 0.18 },
  { name: 'kehle_anthra',   titel: 'Anthrazit',        wandOben: '#2a2d32', wandUnten: '#3c4046', bodenUnten: '#1d1f22', lichter: 3, lichtStaerke: 0.66, bandStaerke: 0.26, bodenglanz: 0.20 },
  /* Einer mit nur einem Licht: Buehnenwirkung fuer teure Fahrzeuge. */
  { name: 'kehle_buehne',   titel: 'Bühne',            wandOben: '#1d1f23', wandUnten: '#2c3036', bodenUnten: '#141618', lichter: 1, lichtStaerke: 0.78, bandStaerke: 0.26, bodenglanz: 0.24 },
];


/*
 * Boden etwas dunkler als die Wand -- aber ohne Linie.
 *
 * Erster Versuch hatte an der Wandlinie eine harte Kante, weil Wand
 * und Boden verschiedene Farben hatten. Der zweite nahm den
 * Farbunterschied ganz heraus (bodenOben = wandUnten), und damit war
 * zwar die Kante weg, aber auch der Raum: Fabian am 06.12.2026, "bei
 * den meisten fehlt die wand". Ohne Helligkeitsunterschied liest das
 * Auge eine einzige Flaeche, kein Auto, das vor einer Wand steht.
 *
 * Zehn Prozent dunkler ist genug, damit der Boden als Boden lesbar
 * ist, und wenig genug, dass der Weichzeichner daraus einen Uebergang
 * macht statt einer Kante. So sieht eine echte Hohlkehle aus: Die
 * Wand bekommt Licht von oben, der Boden liegt im Streiflicht und ist
 * deshalb dunkler.
 */
function abdunkeln(hex: string, faktor: number): string {
  const n = parseInt(hex.slice(1), 16);
  const k = (v: number) => Math.max(0, Math.min(255, Math.round(v * faktor)));
  return '#' + [k((n >> 16) & 255), k((n >> 8) & 255), k(n & 255)]
    .map((v) => v.toString(16).padStart(2, '0')).join('');
}

/*
 * ── Am Referenzbild gemessen, 06.12.2026 ──────────────────────────
 *
 * Fabian: "sieht nicht aus wie ein showroom." Statt zu raten, woran
 * das liegt, ist das Bild von Piranha ausgemessen worden -- Spalte
 * x=60, wo kein Fahrzeug steht, Helligkeit von oben nach unten:
 *
 *    0 bis 10 %   51 bis  72   dunkles Band oben
 *   15 bis 45 %   78 bis 181   Wand, wird nach unten heller
 *   50 bis 55 %  182 bis 183   Wandfuss
 *   60 %                 215   BODEN, und zwar HELLER als die Wand
 *   65 bis 100 % 210 bis 175   Boden, nach vorn wieder dunkler
 *
 * Daraus drei Korrekturen, alle gegen das, was vorher drinstand:
 *
 *   1. Der Boden ist am Uebergang 17 Prozent HELLER als die Wand.
 *      Hier standen 10 Prozent dunkler -- genau verkehrt herum.
 *   2. Der Wandverlauf ist viel kraeftiger: oben 86 Prozent der
 *      Grundfarbe, unten voll. Vorher war er fast gleichmaessig.
 *   3. Oben ein dunkles Band ueber 26 Prozent der Hoehe, auslaufend.
 *      Das ist der eigentliche Showroom-Hinweis: eine Halle ist oben
 *      dunkel. Als Verlauf, nicht als gezeichnete Deckenkante -- es
 *      gibt also keine Linie, an der man die Zeichnung sieht.
 */
function svg(e: Entwurf): string {
  const wandH = Math.round(HOEHE * WANDLINIE);
  let flecken = '';
  for (let i = 0; i < e.lichter; i++) {
    const x = Math.round((BREITE * (i + 1)) / (e.lichter + 1));
    /* Der Fleck sitzt im oberen Drittel der Wand und laeuft nach unten
       aus -- so faellt Licht von oben auf eine Wand. Mittig waere es
       ein Scheinwerfer, der geradeaus leuchtet. */
    const y = Math.round(wandH * 0.30);
    const rx = Math.round(BREITE * 0.17);
    const ry = Math.round(wandH * 0.62);
    flecken += `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="url(#fleck)"/>`;
    /* Dazu der Widerschein auf dem Boden, blasser und breiter. */
    flecken += `<ellipse cx="${x}" cy="${wandH + Math.round(HOEHE * 0.10)}" rx="${Math.round(rx * 1.3)}" ry="${Math.round(HOEHE * 0.12)}" fill="url(#boden)"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BREITE}" height="${HOEHE}">
  <defs>
    <linearGradient id="wand" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${abdunkeln(e.wandOben, 0.86)}"/><stop offset="100%" stop-color="${e.wandUnten}"/>
    </linearGradient>
    <linearGradient id="bodenv" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${abdunkeln(e.wandUnten, 1.17)}"/><stop offset="100%" stop-color="${e.bodenUnten}"/>
    </linearGradient>
    <linearGradient id="oben" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="${e.bandStaerke.toFixed(2)}"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="fleck">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="${e.lichtStaerke.toFixed(2)}"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="boden">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="${(e.lichtStaerke * 0.35).toFixed(2)}"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="rand" cx="0.5" cy="0.45" r="0.78">
      <stop offset="60%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.18"/>
    </radialGradient>
  </defs>
  <rect width="${BREITE}" height="${wandH}" fill="url(#wand)"/>
  <rect y="${wandH}" width="${BREITE}" height="${HOEHE - wandH}" fill="url(#bodenv)"/>
  <rect width="${BREITE}" height="${Math.round(HOEHE * 0.26)}" fill="url(#oben)"/>
  ${flecken}
  <rect width="${BREITE}" height="${HOEHE}" fill="url(#rand)"/>
</svg>`;
}

(async () => {
  const ordner = 'public/backgrounds/raum';
  fs.mkdirSync(ordner, { recursive: true });
  for (const e of ENTWUERFE) {
    /* Der weiche Verlauf ueber die Wand-Boden-Kante: 1,2 Prozent der
       Bildhoehe. Eine harte Kante verraet die Zeichnung sofort, eine
       zu weiche laesst das Auto schweben. */
    const roh = await sharp(Buffer.from(svg(e))).png().toBuffer();
    /* Kraeftiger weichzeichnen als zuvor: Mit gleicher Farbe oben und
       unten bleibt an der Wandlinie nur noch der Helligkeitsabfall,
       und der darf keinen sichtbaren Knick haben. Eine echte
       Hohlkehle hat dort gar keine Linie. */
    const weich = await sharp(roh).blur(Math.round(HOEHE * 0.012)).toBuffer();
    /* Feines Korn: ohne das sieht jeder Verlauf nach Grafik aus,
       weil echte Fotos immer rauschen. */
    const korn = Buffer.alloc(BREITE * HOEHE);
    for (let i = 0; i < korn.length; i++) korn[i] = 128 + Math.round((Math.random() - 0.5) * 7);
    const bild = await sharp(weich)
      .composite([{ input: korn, raw: { width: BREITE, height: HOEHE, channels: 1 }, blend: 'overlay' }])
      .jpeg({ quality: 94 }).toBuffer();
    fs.writeFileSync(path.join(ordner, e.name + '.jpg'), bild);
    fs.writeFileSync(path.join(ordner, e.name + '.json'), JSON.stringify({
      titel: e.titel, breite: BREITE, hoehe: HOEHE,
      wandlinie: WANDLINIE, horizont: HORIZONT,
      kameraHoehe: 1.5, brennweite: 50,
      bodenglanz: e.bodenglanz, decke: 0,
    }, null, 2) + '\n');
    console.log(e.name.padEnd(16) + e.titel);
  }
  console.log('\n' + ENTWUERFE.length + ' Hohlkehlen in ' + ordner);
})();
