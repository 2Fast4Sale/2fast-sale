'use client';

import { useState, useRef, useCallback, Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Upload, X, ChevronRight, ChevronLeft, Camera,
  CheckCircle2, Loader2,
  Wand2, Eye, AlertCircle, AlertTriangle, Droplets, Lock, Download, RotateCcw,
} from 'lucide-react';
import { addWatermark } from '../../../../components/VehicleTools';
import GuidedCapture, { SHOTS } from '../../../components/GuidedCapture';
import { studioAufteilung, studioInklusive, centAlsEuro, PREIS_EXTRA_BILD_CENT } from '../../../../lib/studioQuota';
import { studioZusatzCent } from '../../../../lib/preismodell';
import { createClient } from '../../../../lib/supabase/client';
import { G } from '../gestaltung';
import { useDauerText } from '../../../../lib/sitzungsspeicher';
import { entwurfId } from '../../../../lib/entwurf';

/*
 * Obergrenze fuer Fotos je Inserat — Studio und normale zusammen.
 *
 * Eine Zahl fuer alle, nicht je Paket gestaffelt. Zwei Gruende:
 *
 * Ein normales Foto kostet nur Speicher. Teuer ist allein die
 * Studio-Bearbeitung, und die begrenzt bereits das Kontingent in
 * studioQuota — darueber kostet jedes Bild den Satz aus studioQuota. Die Menge zweimal zu
 * deckeln bringt nichts ein, sperrt aber den Haendler aus.
 *
 * Und beim groessten Paket gab es kein Upgrade mehr. Wer dort an die
 * Grenze stiess, bekam "Upgrade fuer mehr Fotos" angezeigt und landete
 * auf einer Seite, auf der nichts Groesseres steht — eine Sackgasse mit
 * Aufforderung.
 *
 * 60, weil mobile.de bei etwa 56 Fotos liegt. Wer ein Fahrzeug dort
 * vollstaendig einstellen will, soll es hier vorbereiten koennen.
 */
const FOTO_OBERGRENZE = 60;

/*
 * Die Farben kommen aus ../gestaltung, damit alle vier Schritte gleich
 * aussehen. Vorher standen sie hier als eigene Konstanten und ergaben
 * eine helle Seite mitten in einer dunklen Strecke — wer sie durchlaeuft,
 * hatte das Gefuehl, die Anwendung gewechselt zu haben.
 *
 * Die alten Namen bleiben als Zuweisung stehen: Sie kommen in dieser
 * Datei ueber hundertmal vor, und ein Umbenennen brauchte kein Mensch.
 */
const F    = G.schrift;
const BG   = G.grund;
const CARD = G.flaeche;
const BORD = G.linieLeise;
const TH   = G.text;
const TS   = G.leise;
const TD   = G.blass;

/* --- Bildqualitäts-Analyse (läuft im Browser, kostenlos) --- */

// Laplacian-Varianz: misst Schärfe. Niedriger Wert = unscharf
function measureBlur(imageUrl: string): Promise<number> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const size = 200; // Downscale für Geschwindigkeit
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);

      // Grauwerte berechnen
      const gray: number[] = [];
      for (let i = 0; i < data.length; i += 4) {
        gray.push(0.299 * data[i] + 0.587 * data[i+1] + 0.114 * data[i+2]);
      }

      // Laplacian-Kernel: Schärfe = Varianz der zweiten Ableitung
      let sum = 0, sum2 = 0, n = 0;
      for (let y = 1; y < size - 1; y++) {
        for (let x = 1; x < size - 1; x++) {
          const lap =
            -gray[(y-1)*size+x] - gray[(y+1)*size+x]
            - gray[y*size+(x-1)] - gray[y*size+(x+1)]
            + 4 * gray[y*size+x];
          sum += lap; sum2 += lap * lap; n++;
        }
      }
      const mean = sum / n;
      const variance = sum2 / n - mean * mean;
      resolve(variance);
    };
    img.onerror = () => resolve(999);
    img.src = imageUrl;
  });
}

// Durchschnittshelligkeit messen
function measureBrightness(imageUrl: string): Promise<number> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 100; c.height = 100;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, 100, 100);
      const { data } = ctx.getImageData(0, 0, 100, 100);
      let total = 0;
      for (let i = 0; i < data.length; i += 4) {
        total += (data[i] + data[i+1] + data[i+2]) / 3;
      }
      resolve(total / (data.length / 4));
    };
    img.onerror = () => resolve(128);
    img.src = imageUrl;
  });
}

type QualityIssue = 'blurry' | 'dark' | 'bright' | 'tiny';

async function analyzeImageQuality(file: File, previewUrl: string): Promise<QualityIssue[]> {
  const issues: QualityIssue[] = [];

  // Zu klein?
  if (file.size < 50_000) issues.push('tiny'); // unter 50 KB

  const [blur, brightness] = await Promise.all([
    measureBlur(previewUrl),
    measureBrightness(previewUrl),
  ]);

  if (blur < 80)  issues.push('blurry');  // Schärfe-Schwellenwert
  if (brightness < 30)  issues.push('dark');
  if (brightness > 240) issues.push('bright');

  return issues;
}

const ISSUE_LABELS: Record<QualityIssue, { text: string; color: string }> = {
  blurry: { text: 'Unscharf',               color: G.fehler },
  dark:   { text: 'Zu dunkel',              color: G.luecke },
  bright: { text: 'Überbelichtet',          color: G.luecke },
  tiny:   { text: 'Niedrige Auflösung',     color: G.luecke },
};

interface Photo {
  id: string;
  file: File;
  preview: string;
  processed: string | null;
  processing: boolean;
  error: boolean;
  /* Klartext des Fehlers, damit unter dem Foto nicht nur "Fehler" steht. */
  fehlerText?: string;
  /* Welcher Weg das Bild gemacht hat — steht als Merkzettel auf dem Foto. */
  wegText?: string;
  /**
   * Was am Fahrzeug im Originalfoto zu sehen war und im Studiobild
   * nicht mehr ist.
   *
   * Gemini malt über 70 Prozent der Fläche neu und räumt dabei auf.
   * Bildliche Darstellungen werden nach § 5 Abs. 4 UWG wie Textangaben
   * behandelt — ein Foto, das einen Mangel verschwinden lässt, ist eine
   * irreführende Angabe. Deshalb steht die Liste am Foto und nicht nur
   * im Serverlog: Der Händler kennt sein Auto und entscheidet.
   */
  /**
   * Was an dem HOCHGELADENEN Foto nicht stimmt.
   *
   * Seit das Fahrzeug ausgeschnitten statt neu gemalt wird, entscheidet
   * das Eingangsfoto ueber das Ergebnis: Was darin fehlt, fehlt auch im
   * Studiobild. Der Befund kommt aus lib/studio/eingangPruefen.ts.
   */
  eingangMaengel?: { code: string; was: string; tun: string; gewicht: 'schwer' | 'leicht' }[];
  maengelWeg?: string[];
  /** Was die Prüfung im Originalfoto überhaupt gefunden hat — für die Quittung. */
  maengelGesehen?: string[];
  /**
   * Umgekehrt: Was das Studiobild zeigt und das Original nicht.
   *
   * Gemini erfindet Dreck. Am 30.11.2026 kamen Schlammspritzer an der
   * Tür und Schmutzflecken auf der Motorhaube dazu, die auf dem Foto
   * nicht sind. Das täuscht keinen Käufer — es macht das Auto
   * schlechter, nicht besser —, kostet den Händler aber Geld.
   */
  maengelNeu?: string[];
  /**
   * Wann der Händler den Hinweis quittiert hat, als ISO-Zeit aus der
   * Datenbank.
   *
   * Nicht aus dem Browser: Die Systemuhr lässt sich stellen, und eine
   * Uhrzeit, die der Rechner des Händlers gesetzt hat, belegt nichts.
   */
  maengelBestaetigtAm?: string;
  /** Läuft gerade das Speichern der Quittung. */
  maengelSpeichert?: boolean;
  issues: QualityIssue[];
  analyzing: boolean;
  /**
   * Soll dieses Foto in den Studio-Hintergrund gesetzt werden?
   *
   * Nur Aussenaufnahmen profitieren davon. Bei Cockpit, Tacho, Motorraum oder
   * Serviceheft waere ein freigestellter Studio-Hintergrund sogar falsch —
   * und jede Freistellung kostet bares Geld. Deshalb standardmaessig nur die
   * ersten Fotos, den Rest kann der Haendler manuell dazuschalten.
   */
  studio: boolean;
  /** Scheiben weichgezeichnet (Innenraumfoto). Laeuft nur auf Knopfdruck. */
  scheibenLaeuft?: boolean;
  scheibenFertig?: boolean;
  scheibenGrund?: string;
}

/** So viele Fotos werden per Voreinstellung freigestellt. */
const STUDIO_VORAUSWAHL = 8;

const PERSPECTIVES = [
  'Vorne links', 'Hinten rechts', 'Seite links', 'Seite rechts',
  'Armaturenbrett', 'Rücksitze', 'Motor', 'Kofferraum', 'Felgen',
];

// 2400px für bessere Cutout-Kanten bei Rädern/Karosserie
const resizeImage = (b64: string, max = 2400): Promise<string> =>
  new Promise(res => {
    const img = new Image();
    img.src = b64;
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.92)); // höhere Qualität
    };
    img.onerror = () => res(b64);
  });

/**
 * Bild so weit verkleinern, bis es sicher durch Vercel passt.
 *
 * Vercel weist Anfragen ueber 4,5 MB ab. Ein Handyfoto und erst recht ein
 * freigestelltes Bild mit Alphakanal liegen leicht darueber — im Studio
 * stand dann "Foto zu gross" unter dem Bild. Deshalb wird vor jedem
 * Senden geprueft und notfalls in Stufen verkleinert: erst die Qualitaet,
 * dann die Kantenlaenge. Lieber ein etwas kleineres Bild als gar keines.
 */
const GRENZE_BYTES = 2_400_000;

const aufGrenzeBringen = async (b64: string, grenze = GRENZE_BYTES): Promise<string> => {
  if (b64.length <= grenze) return b64;
  let kante = 2400;
  let guete = 0.9;
  let aktuell = b64;
  for (let versuch = 0; versuch < 5 && aktuell.length > grenze; versuch++) {
    kante = Math.round(kante * 0.8);
    guete = Math.max(0.72, guete - 0.05);
    aktuell = await new Promise<string>(res => {
      const img = new Image();
      img.src = b64;
      img.onload = () => {
        const faktor = Math.min(1, kante / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * faktor);
        cv.height = Math.round(img.height * faktor);
        const ctx = cv.getContext('2d');
        if (!ctx) { res(b64); return; }
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        /*
         * Freigestellte Bilder haben einen Alphakanal. Als JPEG waere er
         * weg und das Auto hinge auf schwarzem Grund — deshalb WebP,
         * sobald die Vorlage PNG oder WebP ist.
         */
        const mitAlpha = b64.startsWith('data:image/png') || b64.startsWith('data:image/webp');
        res(cv.toDataURL(mitAlpha ? 'image/webp' : 'image/jpeg', guete));
      };
      img.onerror = () => res(b64);
    });
  }
  return aktuell;
};

const fileToBase64 = (file: File): Promise<string> =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = e => res(e.target?.result as string);
    r.onerror = rej;
    r.readAsDataURL(file);
  });

function Step2Inner() {
  const router       = useRouter();
  const searchParams = useSearchParams();
  const fileRef      = useRef<HTMLInputElement>(null);

  const brand   = searchParams.get('brand') || '';
  const km      = searchParams.get('km') || '';
  const price   = searchParams.get('price') || '';
  const year    = searchParams.get('year') || '';
  const fuel    = searchParams.get('fuel') || '';
  const gearbox = searchParams.get('gearbox') || '';
  const color   = searchParams.get('color') || '';
  const power   = searchParams.get('power') || '';

  const [photos, setPhotos]           = useState<Photo[]>([]);
  const [dragging, setDragging]       = useState(false);
  /*
   * Zeigt alle Bilder als Original statt als Studiobild.
   *
   * Der frühere Schieberegler pro Bild war bei wenigen Fotos nett und
   * bei dreiundvierzig eine Zumutung.
   */
  const [zeigeOriginale, setZeigeOriginale] = useState(false);
  const [bulkProcessing, setBulk]     = useState(false);
  /* Fortschritt beim Hochladen der fertigen Fotos: null = laeuft nicht. */
  const [hochladen, setHochladen] = useState<{ fertig: number; gesamt: number } | null>(null);
  /*
   * Anzeige waehrend der Studio-Bearbeitung: erst der einmalige
   * Modell-Download, dann "Foto 2 von 5, noch etwa 40 Sekunden". Die Restzeit
   * kommt aus der gemessenen Dauer der bisherigen Fotos, nicht aus einer
   * Schaetzung — auf einem Handy dauert ein Foto ein Vielfaches.
   */
  const [fortschritt, setFortschritt] = useState<
    | { art: 'laden'; geladen: number; gesamt: number }
    | { art: 'foto'; nummer: number; von: number; restSek: number | null }
    | null
  >(null);
  const [lightbox, setLightbox]       = useState<string | null>(null);
  const [equipState, setEquipState]   = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [equipFound, setEquipFound]   = useState<string[]>([]);
  const equipTimerRef                 = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [watermarkOn, setWatermarkOn] = useState(() =>
    typeof window !== 'undefined' ? localStorage.getItem('watermark_enabled') !== 'false' : true
  );
  /* Der Plan aus dem Browserspeicher, den das Layout aktuell haelt. */
  const plan = useDauerText('dealer_plan', 'free');
  const [captureOpen, setCaptureOpen] = useState(false);

  // Auf dem Handy sitzt die Dashboard-Navigation unten fest (56 px hoch).
  // Die Weiter-Leiste muss darueber liegen, sonst ist sie nicht antippbar.
  /*
   * Herunterladen gibt es nur fuer den Betreiber.
   *
   * Ein Inserat wird erst beim Speichern in Schritt 4 abgerechnet. Die
   * Studio-Bilder entstehen aber schon hier — und sie kosten uns bei
   * Google echtes Geld, rund 14 Cent das Stueck. Mit einem
   * Download-Knopf koennte jeder Fotos hochladen, durchs Studio
   * schicken, die fertigen Bilder mitnehmen und nie ein Inserat
   * anlegen. Bezahlt haette er nichts, bezahlt haetten wir.
   *
   * Deshalb zeigt die Oberflaeche den Knopf nur bei is_admin. Das ist
   * eine Bequemlichkeitssperre, keine Mauer: Wer die Bilder sonstwie
   * aus dem Browser holen will, kann das (Rechtsklick, Screenshot).
   * Die eigentliche Loesung waere, die Studio-Bilder selbst
   * abzurechnen statt erst das Inserat.
   */
  /*
   * Was mit dem Kennzeichen geschieht.
   *
   *   'name'     Haendlerschild mit dem hinterlegten Firmennamen
   *   'neutral'  dunkles Schild ohne Text
   *   'original' das Kennzeichen bleibt stehen
   *
   * Die ersten beiden sind der Normalfall im Handel. 'original' gibt es,
   * weil es Faelle gibt, in denen das Kennzeichen ins Bild gehoert — das
   * eigene Fahrzeug, ein Foto fuer die eigenen Unterlagen.
   *
   * Dabei ein Hinweis, der in der Oberflaeche steht und hier auch:
   * Ein lesbares Kennzeichen ist ein personenbezogenes Datum. In einem
   * oeffentlichen Inserat gehoert es abgedeckt, erst recht bei einem
   * Fahrzeug, das jemand anderem gehoert.
   */
  type KennzeichenModus = 'name' | 'neutral' | 'original';
  const [kennzeichenModus, setKennzeichenModus] = useState<KennzeichenModus>('name');
  useEffect(() => {
    const gespeichert = localStorage.getItem('kennzeichen_modus_v1');
    if (gespeichert === 'name' || gespeichert === 'neutral' || gespeichert === 'original') {
      setKennzeichenModus(gespeichert);
    }
  }, []);

  /*
   * Kurze oder lange Anweisung an Gemini.
   *
   * Die lange ist ueber Wochen gewachsen, Absatz fuer Absatz nach
   * jedem misslungenen Bild. Ob sie wirklich besser ist als drei
   * klare Saetze, weiss man erst, wenn man beide am selben Foto
   * sieht — deshalb der Schalter und nicht eine Umgebungsvariable,
   * die einen Deploy braucht.
   */
  /* `kurzeAnweisung` ist am 04.12.2026 entfallen — siehe den Kommentar
     an der Stelle, wo der Schalter stand. */

  const [istChef, setIstChef] = useState(false);
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user: u } }) => {
      if (!u) return;
      const { data } = await supabase.from('profiles').select('is_admin').eq('id', u.id).single();
      setIstChef(data?.is_admin === true);
    });
  }, []);

  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  /*
   * Welches Paket ist gebucht? Das Konto speichert den Plan als Text;
   * die Pakete heissen s/m/l. Alles andere — auch der alte "free"-Wert
   * aus dem abgeloesten Abo-Modell — gilt als "kein Paket" und bekommt
   * das kleinste Kontingent.
   */
  const paketId = (['s', 'm', 'l'] as const).find(id => id === plan) ?? null;

  const photoLimit = FOTO_OBERGRENZE;

  /*
   * Stand der Studio-Bilder. An zwei Stellen gebraucht — in der
   * Kopfzeile und im Hinweis unter dem Raster — und beide muessen
   * dieselbe Zahl nennen.
   */
  const studioStand = (() => {
    const gesamt = photos.filter(p => p.studio).length;
    const auf = studioAufteilung(gesamt, paketId);
    /*
     * Der Preis der Zusatzbilder kommt aus dem Preismodell, nicht aus
     * "Anzahl mal Einzelpreis": Ab zehn zusaetzlichen greift eine Stufe,
     * und die ist guenstiger. Rechnete diese Anzeige weiter einzeln,
     * stuende hier ein hoeherer Betrag als auf der Rechnung.
     */
    return { gesamt, ...auf, extraCent: studioZusatzCent(auf.extra) };
  })();

  const processedCount = photos.filter(p => p.processed).length;
  const totalCount     = photos.length;

  /**
   * Die fertigen Bilder auf den eigenen Rechner speichern.
   *
   * Gespeichert wird je Foto das Studio-Bild, wo es eines gibt, sonst
   * das Original — so fehlt keines, auch wenn die Verarbeitung bei
   * einem Bild nicht gelaufen ist.
   *
   * Die Bilder kommen als Data-URL aus dem Speicher des Browsers.
   * `fetch` darauf ist der kurze Weg zu einem Blob, ohne Base64 von
   * Hand zu zerlegen.
   *
   * Zwischen den Klicks liegt eine kurze Pause: Browser halten eine
   * Folge sofortiger Downloads fuer einen Missbrauchsversuch und
   * blocken alles nach dem ersten. 350 ms reichen.
   */
  /**
   * Scheiben weichzeichnen — fuer Innenraumfotos.
   *
   * Durch die Frontscheibe sieht man den ganzen Hof: fremde Fahrzeuge
   * mit lesbaren Kennzeichen, das Firmenschild des Nachbarn samt
   * Anschrift, manchmal Leute. Gemini markiert, was durch eine Scheibe
   * nach draussen zeigt; weichgezeichnet wird danach das Original.
   * Innenraum, Armaturenbrett und jeder Kratzer bleiben unveraendert.
   *
   * Je Foto eine Gemini-Anfrage, deshalb nur auf Knopfdruck am
   * einzelnen Bild.
   */
  const scheibenSaeubern = useCallback(async (id: string) => {
    const foto = photos.find(x => x.id === id);
    const quelle = foto?.processed || foto?.preview;
    if (!foto || !quelle) return;

    setPhotos(list => list.map(x => x.id === id
      ? { ...x, scheibenLaeuft: true, scheibenGrund: undefined } : x));
    try {
      const antwort = await fetch('/api/scheiben', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: quelle, draftId: entwurfId() }),
      });
      const daten = await antwort.json().catch(() => ({}));

      if (!antwort.ok || (!daten.geaendert && !daten.bild)) {
        setPhotos(list => list.map(x => x.id === id ? {
          ...x, scheibenLaeuft: false,
          scheibenGrund: daten.grund || daten.error || 'Nichts gefunden',
        } : x));
        return;
      }
      setPhotos(list => list.map(x => x.id === id ? {
        ...x, scheibenLaeuft: false, scheibenFertig: true, processed: daten.bild,
      } : x));
    } catch (fehler) {
      console.error('[scheiben]', fehler);
      setPhotos(list => list.map(x => x.id === id
        ? { ...x, scheibenLaeuft: false, scheibenGrund: 'Verbindung gestört' } : x));
    }
  }, [photos]);

  const bilderHerunterladen = useCallback(async () => {
    const liste = photos.map(p => p.processed || p.preview).filter(Boolean) as string[];
    for (const [i, quelle] of liste.entries()) {
      try {
        const blob = await (await fetch(quelle)).blob();
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href = url;
        a.download = `foto-${String(i + 1).padStart(2, '0')}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        /* Erst freigeben, wenn der Browser die Datei geholt hat. */
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } catch (fehler) {
        console.error('[step2] Bild konnte nicht gespeichert werden:', fehler);
      }
      if (i < liste.length - 1) await new Promise(ok => setTimeout(ok, 350));
    }
  }, [photos]);

  /* ---- Ausstattung aus Fotos erkennen ---- */
  const detectEquipmentFromPhotos = useCallback(async (currentPhotos: Photo[]) => {
    if (currentPhotos.length === 0) return;
    setEquipState('loading');
    try {
      // Bis zu 3 Fotos als Base64 konvertieren
      const base64Images = await Promise.all(
        currentPhotos.slice(0, 3).map(async p => {
          const b64 = await fileToBase64(p.file);
          return resizeImage(b64, 800); // kleiner für schnellere Analyse
        })
      );
      const res = await fetch('/api/detect-equipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: base64Images, draftId: entwurfId() }),
      });
      if (!res.ok) throw new Error('Fehler');
      const data = await res.json();
      const found: string[] = data.equipment || [];
      if (found.length > 0) {
        setEquipFound(found);
        setEquipState('done');
        // In sessionStorage mergen damit Step 3 es bekommt
        try {
          const raw = sessionStorage.getItem('listing_step1');
          const step1 = raw ? JSON.parse(raw) : {};
          const existing: string[] = step1.equipment || [];
          step1.equipment = [...new Set([...existing, ...found])];
          sessionStorage.setItem('listing_step1', JSON.stringify(step1));
        } catch { /* ignore */ }
      } else {
        setEquipState('idle');
      }
    } catch {
      setEquipState('error');
    }
  }, []);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const remaining = photoLimit - photos.length;
    if (remaining <= 0) return;
    const arr = Array.from(files).filter(f => f.type.startsWith('image/')).slice(0, remaining);

    // Erstmal sofort anzeigen (analyzing = true)
    const bereitsStudio = photos.filter(p => p.studio).length;
    const newPhotos: Photo[] = arr.map((file, i) => {
      // Aus der gefuehrten Aufnahme kennen wir den Winkel am Dateinamen und
      // wissen sicher, ob es eine Aussenaufnahme ist. Sonst greift die
      // Voreinstellung: die ersten Fotos sind erfahrungsgemaess die Aussenbilder.
      const shot = SHOTS.find(s => file.name === `${s.id}.jpg`);
      const studio = shot
        ? shot.rotation === true
        : bereitsStudio + i < STUDIO_VORAUSWAHL;
      return {
        id:         Math.random().toString(36).slice(2),
        file,
        preview:    URL.createObjectURL(file),
        processed:  null,
        processing: false,
        error:      false,
        issues:     [],
        analyzing:  true,
        studio,
      };
    });
    setPhotos(p => [...p, ...newPhotos]);

    // Dann im Hintergrund Qualität analysieren
    for (const photo of newPhotos) {
      analyzeImageQuality(photo.file, photo.preview).then(issues => {
        setPhotos(p => p.map(x => x.id === photo.id ? { ...x, issues, analyzing: false } : x));
      });
    }

    // Ausstattungserkennung mit 2s Verzögerung (falls noch mehr Fotos kommen)
    if (equipTimerRef.current) clearTimeout(equipTimerRef.current);
    const allPhotos = [...photos, ...newPhotos];
    equipTimerRef.current = setTimeout(() => {
      detectEquipmentFromPhotos(allPhotos);
    }, 2000);
  }, [photos, photoLimit, detectEquipmentFromPhotos]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragging(false);
    addFiles(e.dataTransfer.files);
  };

  const removePhoto = (id: string) => {
    setPhotos(p => {
      const photo = p.find(x => x.id === id);
      if (photo) URL.revokeObjectURL(photo.preview);
      return p.filter(x => x.id !== id);
    });
  };

  const processOne = async (photo: Photo): Promise<void> => {
    setPhotos(p => p.map(x => x.id === photo.id ? { ...x, processing: true, error: false } : x));
    try {
      const b64 = await fileToBase64(photo.file);
      const verkleinert = await resizeImage(b64);
      /*
       * Pruefen, dass das Verkleinern wirklich etwas getan hat.
       *
       * `resizeImage` gibt im Fehlerfall die Datei unveraendert zurueck
       * (img.onerror → res(b64)). Die Oberflaeche nennt HEIC
       * ausdruecklich als erlaubtes Format, und auf einem iPhone geht
       * das auch gut: Safari kann HEIC in einem Image-Element
       * zeichnen, das Canvas gibt danach ein JPEG heraus.
       *
       * Auf einem Windows-Rechner mit Chrome kann es das nicht. Dann
       * kaeme die HEIC-Datei unveraendert hier an, ginge roh an die
       * Verarbeitung und scheiterte dort — mit einer Meldung ueber die
       * Bildgroesse oder einem allgemeinen Fehler, der nicht sagt,
       * woran es wirklich liegt. Genau diese Art stiller Weitergabe war
       * der PDF-Fehler in Schritt 1.
       *
       * Ein erfolgreiches Verkleinern liefert immer JPEG oder WebP.
       */
      const lesbar = verkleinert.startsWith('data:image/jpeg')
        || verkleinert.startsWith('data:image/webp')
        || verkleinert.startsWith('data:image/png');
      if (!lesbar) {
        throw new Error(
          'Dieses Bildformat kann dieser Browser nicht öffnen (meist HEIC auf einem Windows-Rechner). '
          + 'Lade das Foto als JPG hoch, oder stelle am iPhone unter Einstellungen › Kamera › Formate '
          + 'auf „Maximale Kompatibilität".',
        );
      }
      const compressed = await aufGrenzeBringen(verkleinert);
      const backgroundId = typeof window !== 'undefined'
        ? localStorage.getItem('dealer_background') || 'studio_infinity'
        : 'studio_infinity';

      // Eigenes Showroom-Foto des Haendlers. Wurde bisher gespeichert, aber nie
      // mitgeschickt — dadurch bekam der Haendler trotz Upload den Standard.
      const customBackgroundUrl = backgroundId === 'custom' && typeof window !== 'undefined'
        ? localStorage.getItem('dealer_custom_background_url')
        : null;

      /*
       * Seit dem Umstieg auf den eigenen Kompositor laeuft das ueber
       * /api/studio-eigen/verarbeiten statt ueber /api/pixelcut.
       *
       * Der Unterschied ist der Tarif: Dort wurde PhotoRoom Plus
       * benutzt (0,10 EUR je Bild, Hintergrund und Schatten inklusive),
       * hier nur Basic zum Freistellen (0,02 EUR) und der Rest wird
       * gerechnet. Bei zwoelf Bildern je Inserat sind das 1,20 EUR
       * gegen 0,24 EUR.
       *
       * /api/pixelcut bleibt bestehen, damit sich beides vergleichen
       * laesst — aber nichts faellt automatisch darauf zurueck. Ein
       * stiller Rueckfall waere bequem und wuerde jedes Bild
       * unbemerkt verfuenffachen.
       */
      const raumCode = typeof window !== 'undefined'
        ? (localStorage.getItem('studio_raum_code') || 'W02B02')
        : 'W02B02';

      /*
       * Der gerenderte Studioraum. Er loest die gerechneten Verlaeufe
       * ab: Wand, Ecke, Sockelleiste und Boden kommen aus Blender
       * (tools/raum_render.py), mit echtem Material statt Farbverlauf.
       *
       * Wichtiger als das Aussehen sind die Kameradaten, die daneben in
       * einer .json liegen. Der Kompositor rechnet den Bodenschatten
       * damit in Metern auf der Bodenebene, statt ihn im Bild zu
       * schaetzen — und das geht nur, wenn er weiss, WELCHER Raum es ist.
       */
      const raumName = typeof window !== 'undefined'
        ? (localStorage.getItem('studio_raum') || 'weiss_klar')
        : 'weiss_klar';

      /*
       * Der Firmenname kommt auf das Ersatzschild am Fahrzeug.
       *
       * Das Kennzeichen wird serverseitig ueberdeckt — es ist ein
       * personenbezogenes Datum des Halters und hat in einem Inserat
       * nichts zu suchen. Statt eines schwarzen Balkens kommt das
       * Haendlerschild darauf, so wie es die Haendler ohnehin
       * anschrauben. Ohne hinterlegten Namen bleibt das Schild leer,
       * aber es wird trotzdem ueberdeckt.
       */
      const firma = typeof window !== 'undefined'
        ? (localStorage.getItem('dealer_company') || '').trim()
        : '';

      let studioWerte: Record<string, number> | undefined;
      try {
        const roh = localStorage.getItem('studio_einstellungen_v1');
        if (roh) studioWerte = JSON.parse(roh)?.werte;
      } catch { /* kaputter Eintrag darf die Verarbeitung nicht kippen */ }

      /*
       * Eigener Freistell-Server (server/freisteller), wenn eingerichtet.
       *
       * Der Browser schickt das Foto DIREKT dorthin, nicht ueber unsere
       * Website: Das Freistellen dauert auf dem kostenlosen Server ein bis
       * zwei Minuten, und so lange darf eine Vercel-Funktion nicht laufen.
       * Zurueck kommt nur das freigestellte Fahrzeug, und das geht dann an
       * /api/studio-eigen/verarbeiten fuer Raum, Schatten und Kennzeichen.
       */
      let vorab: string | undefined;
      let kennzeichenKasten: { x0: number; y0: number; x1: number; y1: number } | null = null;

      /*
       * Macht Gemini alles, wird hier gar nicht freigestellt.
       *
       * Das Modell schneidet das Fahrzeug selbst aus — ein eigener
       * Freistellschritt davor waere verlorene Rechenzeit und wuerde
       * Gemini ein bereits beschnittenes Bild geben statt des Fotos.
       * Der Server sagt ueber /api/studio-eigen/weg, was gilt.
       */
      let geminiMachtAlles = false;
      try {
        const wegAntwort = await fetch('/api/studio-eigen/weg');
        geminiMachtAlles = !!(await wegAntwort.json()).gemini;
      } catch { /* im Zweifel den eigenen Weg gehen */ }

      const freistellerUrl = process.env.NEXT_PUBLIC_FREISTELLER_URL;
      if (geminiMachtAlles) {
        vorab = undefined;
      } else if (freistellerUrl) {
        const foto = await (await fetch(compressed)).blob();
        const antwort = await fetch(`${freistellerUrl.replace(/\/$/, '')}/freistellen`, {
          method: 'POST',
          headers: { 'Content-Type': foto.type || 'image/jpeg' },
          body: foto,
        });
        if (!antwort.ok) throw new Error(`Freisteller antwortet mit ${antwort.status}`);
        const ergebnis = await antwort.blob();
        vorab = await new Promise<string>((fertig, fehler) => {
          const leser = new FileReader();
          leser.onload = () => fertig(String(leser.result));
          leser.onerror = () => fehler(leser.error);
          leser.readAsDataURL(ergebnis);
        });
      } else {
        /*
         * Freistellen auf unserem Server mit U-2-Net (Apache-2.0),
         * kostenlos.
         *
         * Bis hierher lief das im Browser mit ormbg — einem Modell fuer
         * MENSCHEN. Im Stapeltest ueber 64 echte Fahrzeugfotos war
         * deshalb rund ein Drittel unbrauchbar: stehengebliebener
         * Untergrund oder nur Bruchstuecke des Autos. Mit U-2-Net
         * bestanden dieselben Fotos die Guetepruefung.
         *
         * Der Browser bleibt als Rettungsanker: Faellt der Server aus,
         * bekommt der Haendler lieber ein mittelmaessiges Bild als gar
         * keines.
         */
        try {
          const antwort = await fetch('/api/studio-eigen/freistellen', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image: compressed, draftId: entwurfId() }),
          });
          const daten = await antwort.json().catch(() => ({}));
          if (!antwort.ok || !daten.freigestellt) {
            throw new Error(daten.error || `Server ${antwort.status}`);
          }
          vorab = daten.freigestellt;
        } catch (err) {
          console.warn('[freistellen] Server nicht verfuegbar, weiche in den Browser aus:', err);
          const { freistellenMitKennzeichen } = await import('../../../../lib/studio/browserFreistellen');
          const frei = await freistellenMitKennzeichen(compressed);
          vorab = frei.bild;
          kennzeichenKasten = frei.kennzeichen;
        }
      }

      // Das Kennzeichen sucht der Server (kennzeichenModell.ts) — im
      // Browser scheitert das Modell am WASM-Rechenkern.

      const res = await fetch('/api/studio-eigen/verarbeiten', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // Nicht beides schicken — zusammen liegen sie ueber dem Limit von
          // Vercel. Mit freigestelltem Auto wird das Original nicht gebraucht.
          image: vorab ? undefined : compressed,
          freigestellt: vorab ? await aufGrenzeBringen(vorab) : undefined,
          // Vom Modell im Browser gefunden; ohne Kasten nimmt der Server
          // die Farbregel.
          kennzeichen: kennzeichenKasten ?? undefined,
          draftId: entwurfId(),
          code: raumCode,
          raum: raumName,
          firma: kennzeichenModus === 'name' ? (firma || undefined) : undefined,
          kennzeichenModus,
          hintergrundUrl: customBackgroundUrl || undefined,
          // Die vom Haendler markierte Bodenlinie seines Hallenfotos.
          hallenHorizont: customBackgroundUrl
            ? Number(localStorage.getItem('dealer_custom_background_horizont') || '') || undefined
            : undefined,
          kompositor: studioWerte,
        }),
      });
      if (!res.ok) {
        // Den echten Grund weitergeben statt nur "fehlgeschlagen" — sonst
        // steht unter dem Foto "Fehler", und niemand weiss, woran es lag.
        const text = await res.text().catch(() => '');
        let meldung = text.slice(0, 200);
        let daten: { keinFahrzeug?: boolean; innenraum?: boolean } = {};
        try {
          daten = JSON.parse(text);
          meldung = (daten as { error?: string }).error ?? meldung;
        } catch { /* kein JSON, z.B. 413 von Vercel */ }

        /*
         * Innenraum- oder Detailfoto: Das ist kein Fehler des Haendlers
         * und auch keiner der Software. Das Foto bleibt, wie es ist, und
         * wird aus der Studio-Auswahl genommen — damit erscheint an ihm
         * der Knopf "Scheiben", der hier wirklich hilft.
         */
        if (daten.innenraum) {
          setPhotos(p => p.map(x => x.id === photo.id
            ? { ...x, processing: false, studio: false, scheibenGrund: 'Kein Studio — Innenraumfoto' }
            : x));
          return;
        }
        throw new Error(`Server ${res.status}: ${meldung}`);
      }
      const data = await res.json();
      /*
       * Sichtbar machen, welcher Weg gelaufen ist. Ohne das raet man beim
       * Testen, ob Gemini ueberhaupt drankam oder verworfen wurde.
       */
      console.info(
        '[Studio] Weg:',
        data.verfeinert ? 'Gemini verfeinert ' + data.verfeinert : 'nur eigener Kompositor',
        '| Schild:', data.kennzeichenQuelle ?? 'keins',
        data.verfeinertGrund ? '| Grund: ' + data.verfeinertGrund : '',
      );

      // Wasserzeichen drauf wenn aktiviert
      let result = data.result as string;
      if (watermarkOn) {
        const dealerName = localStorage.getItem('dealer_company') || '2Fast4Sale';
        try { result = await addWatermark(result, dealerName); } catch { /* ignorieren */ }
      }

      /*
       * Den gelaufenen Weg sichtbar aufs Foto schreiben.
       *
       * Ohne das war beim Testen nicht zu erkennen, ob Gemini das Bild
       * verbessert hat oder ob nur der eigene Kompositor lief — beide
       * Ergebnisse sehen auf den ersten Blick gleich aus. Das hat uns
       * einen ganzen Abend gekostet.
       */
      const kurz = String(data.modell || '').replace('gemini-3.1-', '').replace('-image', '');
      const weg = data.verfeinert
        ? 'Gemini ' + data.verfeinert + (kurz ? ' · ' + kurz : '') + (data.anweisung ? ' · ' + data.anweisung : '') + ' · ' + (data.geaendert ?? '?') + '% Bild / ' + (data.fahrzeugGeaendert ?? '?') + '% Scheiben'
        /*
         * Seit dem 04.12.2026 steht hier zuerst, WER FREIGESTELLT hat.
         *
         * Vorher stand „eigen · Gemini aus", obwohl Gemini die
         * Freistellung gemacht hatte: `verfeinert` beschreibt das
         * Nachbessern des fertigen Bildes, einen anderen Schritt, der
         * nur mit STUDIO_WEG=gemini läuft. Der Aufkleber hat damit
         * etwas anderes gemessen, als sein Text sagte — und genau so
         * zieht man falsche Schlüsse.
         *
         * Jetzt: „Freistellen: Gemini · nicht nachgebessert".
         */
        : 'Freistellen: ' + (data.freisteller === 'gemini' ? 'Gemini'
            : data.freisteller === 'browser' ? 'Browser-Modell' : 'eigener Code')
          + (data.freistellerGrund ? ' (' + String(data.freistellerGrund).slice(0, 30) + ')' : '')
          /*
           * „· nicht nachgebessert" stand hier und ist am 04.12.2026
           * wieder raus: Fabian will keine Kommentare auf dem Bild, die
           * sagen, was NICHT passiert ist. Richtig ist das auch — der
           * Aufkleber soll den gelaufenen Weg nennen, nicht jeden
           * Schritt aufzählen, der ausgelassen wurde.
           */
          + (data.nahaufnahme ? ' · Nahaufnahme' : '');
      setPhotos(p => p.map(x => x.id === photo.id
        ? { ...x, processed: result, processing: false, wegText: weg,
            eingangMaengel: Array.isArray(data.eingangMaengel) ? data.eingangMaengel as Photo['eingangMaengel'] : [],
            maengelWeg: Array.isArray(data.maengelWeg) ? data.maengelWeg as string[] : [],
            maengelGesehen: Array.isArray(data.maengelGesehen) ? data.maengelGesehen as string[] : [],
            maengelNeu: Array.isArray(data.maengelNeu) ? data.maengelNeu as string[] : [],
            maengelBestaetigtAm: undefined }
        : x));
    } catch (err) {
      // In der Konsole (F12) steht der genaue Grund. Ohne diese Zeile wurde
      // der Fehler verschluckt, und "Fehler" unter dem Foto war alles.
      console.error('[Studio] Foto fehlgeschlagen:', err);
      /*
       * Der Grund gehoert unter das Foto, nicht nur in die Konsole. Wer
       * "Fehler" liest, kann nichts tun; wer "Kontingent aufgebraucht"
       * liest, weiss Bescheid.
       */
      const roh = err instanceof Error ? err.message : String(err);
      const klartext =
        /* Der Formatfehler behaelt seinen vollen Text: Er ist der
           einzige, bei dem der Haendler selbst etwas umstellen kann,
           und die Anleitung dazu passt nicht in 60 Zeichen. */
        /Bildformat/i.test(roh)        ? roh
        : /Kontingent/i.test(roh)        ? 'Kontingent aufgebraucht'
        : /kein Fahrzeug|keinFahrzeug/i.test(roh) ? 'Kein Fahrzeug erkannt'
        : /Freistell|Guete|Qualitaet/i.test(roh)  ? 'Freistellen misslungen'
        : /50[0-9]|Unerwartet/i.test(roh)         ? 'Serverfehler, bitte nochmal'
        : /413|too large|gross/i.test(roh)        ? 'Foto zu gross'
        : /Failed to fetch|NetworkError|aborted/i.test(roh) ? 'Verbindung abgebrochen'
        : roh.replace(/^Server d+: /, '').slice(0, 60);
      setPhotos(p => p.map(x => x.id === photo.id
        ? { ...x, processing: false, error: true, fehlerText: klartext }
        : x));
    }
  };

  /**
   * Der Händler bestätigt, dass er gesehen hat, was im Studiobild fehlt.
   *
   * ── Warum das mehr ist als ein Haken ───────────────────────────────
   *
   * In den AGB steht, dass der Händler für sein Inserat haftet. Diese
   * Klausel trägt nur so weit, wie er die Sache auch gesehen hat.
   * Bildliche Darstellungen werden nach § 5 Abs. 4 UWG wie Textangaben
   * behandelt — ein Foto, das einen Mangel verschwinden lässt, ist eine
   * irreführende Angabe. Ohne Quittung steht im Streit nur, dass unsere
   * Software etwas entfernt hat und niemand gewarnt wurde.
   *
   * Den Zeitstempel setzt die Datenbank, nicht dieser Browser: Eine
   * Uhrzeit vom Rechner des Händlers wäre beliebig.
   *
   * Scheitert das Speichern, bleibt der rote Hinweis stehen und der
   * Knopf bleibt klickbar. Lieber zweimal fragen als eine Quittung
   * vortäuschen, die es nicht gibt.
   */
  const maengelQuittieren = async (photo: Photo, nr: number) => {
    if (!photo.maengelWeg || photo.maengelWeg.length === 0) return;
    if (photo.maengelBestaetigtAm || photo.maengelSpeichert) return;

    setPhotos(p => p.map(x => x.id === photo.id ? { ...x, maengelSpeichert: true } : x));
    try {
      const res = await fetch('/api/maengel-quittung', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId: entwurfId(),
          fotoNr: nr,
          entfernt: photo.maengelWeg,
          gefunden: photo.maengelGesehen ?? [],
          modell: 'gemini-3.8-flash',
        }),
      });
      if (!res.ok) throw new Error('Server ' + res.status);
      const daten = await res.json();
      setPhotos(p => p.map(x => x.id === photo.id
        ? { ...x, maengelSpeichert: false, maengelBestaetigtAm: daten.bestaetigtAm ?? new Date().toISOString() }
        : x));
    } catch (err) {
      console.error('[Mängel] Quittung nicht gespeichert:', err);
      setPhotos(p => p.map(x => x.id === photo.id ? { ...x, maengelSpeichert: false } : x));
      alert('Die Bestätigung wurde nicht gespeichert. Bitte noch einmal klicken.');
    }
  };

  /**
   * Ein fertiges Foto noch einmal rechnen lassen.
   *
   * Bisher ging das nicht: processAll ueberspringt alles, was schon
   * ein Ergebnis hat. Beim Vergleich der kurzen gegen die lange
   * Anweisung ist das aufgefallen — der Schalter wurde umgelegt, das
   * Foto lief nicht neu, und das alte Ergebnis sah aus wie das neue.
   *
   * Auch im Alltag gebraucht: Gemini antwortet nicht zweimal gleich.
   * Ist ein Bild misslungen, ist der zweite Versuch oft gut. Dass er
   * 14 Cent kostet, steht am Knopf.
   */
  const nochmalRechnen = async (id: string) => {
    const foto = photos.find(x => x.id === id);
    if (!foto || foto.processing) return;
    setPhotos(list => list.map(x => x.id === id
      /* Die alte Mängelliste gehört zum alten Bild. Bliebe sie stehen,
         warnte sie vor etwas, das im neuen Bild vielleicht wieder da
         ist — oder sie verschwiege etwas Neues. */
      ? { ...x, processed: null, wegText: undefined, maengelWeg: undefined,
          maengelGesehen: undefined, maengelNeu: undefined, maengelBestaetigtAm: undefined, error: false, fehlerText: undefined }
      : x));
    /* Mit dem alten Zustand rechnen: processOne nimmt die Datei, nicht das Ergebnis. */
    await processOne({ ...foto, processed: null });
  };

  const processAll = async () => {
    setBulk(true);
    // Nur was auch ins Studio soll — der Rest bleibt unangetastet und kostet nichts
    const pending = photos.filter(p => p.studio && !p.processed && !p.processing);
    // Parallel in 3er-Batches  schneller, aber API nicht überlasten
    /*
     * Im Browser eins nach dem anderen. Drei Fotos gleichzeitig durch das
     * Modell zu schicken ist auf demselben Geraet nicht schneller, braucht
     * aber den dreifachen Speicher — auf einem Handy bricht das ab. Ueber
     * einen eigenen Freistell-Server bleiben es drei parallel.
     */
    const imBrowser = !process.env.NEXT_PUBLIC_FREISTELLER_URL;
    const BATCH = imBrowser ? 1 : 3;

    if (imBrowser) {
      const { beiModellDownload } = await import('../../../../lib/studio/browserFreistellen');
      beiModellDownload((geladen, gesamt) => {
        // Unter 99 % ist es noch der Download; danach laeuft schon das Foto.
        if (gesamt > 0 && geladen < gesamt * 0.99) setFortschritt({ art: 'laden', geladen, gesamt });
      });
    }

    const dauern: number[] = [];
    for (let i = 0; i < pending.length; i += BATCH) {
      const schnitt = dauern.length ? dauern.reduce((a, b) => a + b, 0) / dauern.length : null;
      const offen = pending.length - i;
      setFortschritt({
        art: 'foto', nummer: i + 1, von: pending.length,
        // Vor dem ersten gemessenen Foto lieber keine Zahl als eine falsche.
        restSek: schnitt === null ? null : Math.round((schnitt * offen) / BATCH),
      });
      const start = performance.now();
      await Promise.all(pending.slice(i, i + BATCH).map(p => processOne(p)));
      const sek = (performance.now() - start) / 1000;
      // Das erste Foto enthaelt beim ersten Mal den Modell-Download und
      // wuerde die Restzeit viel zu hoch ansetzen — es zaehlt nur halb.
      dauern.push(i === 0 ? sek * 0.5 : sek);
    }

    setFortschritt(null);
    if (imBrowser) {
      const { beiModellDownload } = await import('../../../../lib/studio/browserFreistellen');
      beiModellDownload(null);
    }
    setBulk(false);
  };

  /**
   * Ein Bild in den Speicher hochladen und die Adresse zurueckgeben.
   *
   * Schlaegt es fehl, kommt das Bild selbst zurueck. Lieber ein Inserat
   * mit Bildern im Speicher des Browsers als eines ohne Bilder.
   */
  /**
   * Wie viele Fotos beim Hochladen haengen geblieben sind.
   *
   * Vorher fiel das nirgends auf: Ein gescheitertes Foto kam als
   * Bilddaten zurueck, landete im Sitzungsspeicher, und Schritt 4 warf es
   * beim Zuordnen stillschweigend weg. Der Haendler sah "30 Fotos" und
   * hatte am Ende 22 am Inserat.
   */
  const nichtGeladen = useRef(0);

  const bildHochladen = async (bild: string, name: string): Promise<string> => {
    if (!bild.startsWith('data:')) return bild;
    try {
      const antwort = await fetch('/api/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64: bild, filename: name, folder: 'inserate/' + entwurfId() }),
      });
      if (!antwort.ok) throw new Error('Server ' + antwort.status);
      const { url } = await antwort.json();
      return url || bild;
    } catch (err) {
      console.warn('[Fotos] Hochladen fehlgeschlagen:', err);
      nichtGeladen.current += 1;
      return bild;
    }
  };

  const handleNext = async () => {
    /*
     * Die Fotos wandern in den Speicher, nicht in den Sitzungsspeicher.
     *
     * Vorher standen sie als vollstaendige Bilddaten in sessionStorage.
     * Der fasst je nach Browser rund 5 MB — bei zwoelf Studiobildern ist
     * das schon knapp, bei dreissig Fotos wirft er einen Fehler, und der
     * Knopf "Weiter" tat dann gar nichts mehr.
     *
     * Zweiter Grund, der schwerer wiegt: Was nur im Browser liegt, fehlt
     * dem gespeicherten Inserat. Bisher hatte jedes fertige Fahrzeug in
     * der Datenbank null Bilder — Galerie, PDF und ZIP waren leer.
     */
    nichtGeladen.current = 0;
    const alle = photos.map(p => p.processed || p.preview);
    setHochladen({ fertig: 0, gesamt: alle.length });

    const adressen: string[] = [];
    for (let i = 0; i < alle.length; i += 3) {
      const teil = alle.slice(i, i + 3);
      const geladen = await Promise.all(
        teil.map((bild, k) => bildHochladen(bild, `foto-${String(i + k + 1).padStart(2, '0')}`)),
      );
      adressen.push(...geladen);
      setHochladen({ fertig: Math.min(alle.length, i + teil.length), gesamt: alle.length });
    }
    setHochladen(null);

    const previews = adressen;
    try {
      sessionStorage.setItem('listing_photos', JSON.stringify(previews));
    } catch (err) {
      /* Selbst Adressen koennen den Speicher sprengen, wenn sehr viele. */
      console.warn('[Fotos] Sitzungsspeicher voll, nur die ersten zwoelf:', err);
      sessionStorage.setItem('listing_photos', JSON.stringify(previews.slice(0, 12)));
    }
    // Anzahl der freigestellten Bilder mitgeben — davon haengen die
    // Zusatzposten auf der Rechnung ab.
    /*
     * Gescheiterte Hochladungen mitgeben, damit Schritt 4 es sagen kann.
     * Ohne das sah der Haendler "30 Fotos" und hatte 22 am Inserat.
     */
    sessionStorage.setItem('listing_photos_fehler', String(nichtGeladen.current));
    sessionStorage.setItem(
      'listing_studio_count',
      String(photos.filter(p => p.studio && p.processed).length)
    );
    const params = new URLSearchParams({ brand, km, price, year, fuel, gearbox, color, power });
    router.push(`/dashboard/listing/step3?${params.toString()}`);
  };

  const handleBack = () => {
    const params = new URLSearchParams({ brand, km, price, year, fuel, gearbox, color, power });
    router.push(`/dashboard/listing/step1?${params.toString()}`);
  };

  return (
    <div style={{ minHeight: '100vh', background: BG, fontFamily: F }}>

      {/* ---- Top Progress Bar ---- */}
      <div style={{ background: G.rahmenFlaeche, borderBottom: `1px solid ${G.rahmenLinie}`, padding: '0 40px', height: '60px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, zIndex: 10 }}>
        <button onClick={handleBack} style={{ background: 'none', border: 'none', color: G.rahmenLeise, cursor: 'pointer', fontSize: '13px', fontFamily: F, display: 'flex', alignItems: 'center', gap: '6px' }}>
          <ChevronLeft size={14} /> Zurück
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {['Fahrzeugdaten', 'Fotos', 'KI-Text', 'Fertigstellen'].map((s, i) => (
            <div key={s} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <div style={{
                  width: '24px', height: '24px', borderRadius: '50%',
                  background: i < 1 ? G.rahmenGut : i === 1 ? G.rahmenAkzent : 'rgba(255,255,255,0.07)',
                  border: `2px solid ${i < 1 ? G.rahmenGut : i === 1 ? G.rahmenAkzent : G.rahmenLinie}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: i <= 1 ? G.grund : G.rahmenLeise, fontSize: '11px', fontWeight: '700',
                }}>
                  {i < 1 ? <CheckCircle2 size={12} /> : i + 1}
                </div>
                <span style={{ fontSize: '13px', fontWeight: i === 1 ? '700' : '500', color: i === 1 ? G.rahmenAkzent : i < 1 ? G.rahmenGut : G.rahmenLeise, whiteSpace: 'nowrap' }}>{s}</span>
              </div>
              {i < 3 && <div style={{ width: '24px', height: '1px', background: i < 1 ? G.rahmenGut : G.rahmenLinie }} />}
            </div>
          ))}
        </div>
        <div style={{ width: '100px' }} />
      </div>

      {/* Unten Platz fuer die Weiter-Leiste, auf dem Handy zusaetzlich fuer
          die Navigation darunter. */}
      <div style={{ maxWidth: G.breite, margin: '0 auto', padding: isMobile ? '16px 14px 200px' : '20px 24px 100px' }}>

        {/* ---- Header ---- */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '32px', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h1 className="page-title">Fahrzeugfotos</h1>
            <p style={{ color: TS, fontSize: '13px', margin: '4px 0 0' }}>
              {brand && <strong style={{ color: TH }}>{brand}</strong>}
              {km && ` · ${Number(km).toLocaleString('de-DE')} km`}

            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Wasserzeichen Toggle */}
            <button
              onClick={() => {
                const next = !watermarkOn;
                setWatermarkOn(next);
                localStorage.setItem('watermark_enabled', String(next));
              }}
              style={{
                display: 'flex', alignItems: 'center', gap: '7px',
                padding: '10px 16px',
                background: watermarkOn ? 'rgba(16,185,129,0.1)' : '#f8fafc',
                border: `1px solid ${watermarkOn ? 'rgba(16,185,129,0.3)' : 'rgba(0,0,0,0.07)'}`,
                borderRadius: '10px', color: watermarkOn ? G.gut : G.leise,
                fontSize: '13px', fontWeight: '700', cursor: 'pointer', fontFamily: F,
                whiteSpace: 'nowrap',
              }}
            >
              <Droplets size={14} />
              Wasserzeichen {watermarkOn ? 'AN' : 'AUS'}
            </button>

          {photos.length > 0 && photos.some(p => p.studio && !p.processed) && (
            <button
              onClick={processAll}
              disabled={bulkProcessing}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                padding: '12px 22px', background: bulkProcessing ? 'rgba(124,58,237,0.4)' : '#7c3aed',
                border: 'none', color: '#fff', borderRadius: '10px',
                fontSize: '13px', fontWeight: '700', cursor: bulkProcessing ? 'not-allowed' : 'pointer',
                fontFamily: F, boxShadow: '0 4px 18px rgba(124,58,237,0.35)',
                whiteSpace: 'nowrap',
              }}
            >
              {bulkProcessing
                ? <><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> Verarbeite... ({processedCount}/{totalCount})</>
                : <><Wand2 size={15} /> KI-Studio starten ({photos.filter(p => p.studio && !p.processed).length} Fotos)</>
              }
            </button>
          )}
          </div>{/* Ende Buttons-div */}
        </div>{/* Ende Header-div */}

        {/* ---- Qualitäts-Warnung Banner ---- */}
        {photos.some(p => !p.analyzing && p.issues.length > 0 && !p.processed) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'rgba(248,113,113,0.07)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: '12px', padding: '14px 18px', marginBottom: '16px' }}>
            <AlertCircle size={18} color="#f87171" style={{ flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: '13px', fontWeight: '700', color: G.fehler }}>
                {photos.filter(p => !p.analyzing && p.issues.length > 0 && !p.processed).length} Foto{photos.filter(p => !p.analyzing && p.issues.length > 0 && !p.processed).length > 1 ? 's' : ''} mit Qualitätsproblemen
              </div>
              <div style={{ fontSize: '13px', color: G.leise, marginTop: '2px' }}>
                Unscharfe oder zu dunkle Fotos können trotzdem verwendet werden  für bessere Ergebnisse ersetze sie.
              </div>
            </div>
          </div>
        )}

        {/* ---- KI-Studio Progress ---- */}
        {photos.length > 0 && (
          <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: '12px', padding: '16px 20px', marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px' }}>
                <span style={{ fontSize: '13px', color: TS, fontWeight: '600' }}>
                  {processedCount === totalCount && totalCount > 0
                    ? 'Alle Fotos verarbeitet!'
                    : `KI-Studio: ${processedCount}/${totalCount} Fotos`
                  }
                </span>
                <span style={{ fontSize: '13px', fontWeight: '700', color: processedCount === totalCount && totalCount > 0 ? '#10b981' : '#3b82f6' }}>
                  {Math.round((processedCount / Math.max(totalCount, 1)) * 100)}%
                </span>
              </div>
              <div style={{ height: '5px', background: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
                <div style={{ width: `${(processedCount / Math.max(totalCount, 1)) * 100}%`, height: '100%', background: processedCount === totalCount && totalCount > 0 ? 'linear-gradient(90deg, #10b981, #34d399)' : 'linear-gradient(90deg, #7c3aed, #3b82f6)', borderRadius: '3px', transition: 'width 0.5s' }} />
              </div>
            </div>
            <div style={{ fontSize: '12px', color: TD, whiteSpace: 'nowrap' }}>
              {photos[0]?.processed ? 'Titelbild bereit' : 'Titelbild ausstehend'}
            </div>
          </div>
        )}

        {/* ---- Ausstattungs-Erkennungs-Banner ---- */}
        {equipState === 'loading' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.25)', borderRadius: '12px', padding: '12px 18px', marginBottom: '12px' }}>
            <Loader2 size={15} color="#a78bfa" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }} />
            <span style={{ fontSize: '14px', color: G.akzent, fontWeight: '600' }}>KI erkennt Ausstattungsmerkmale aus den Fotos...</span>
          </div>
        )}
        {equipState === 'done' && equipFound.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', background: 'rgba(16,185,129,0.07)', border: '1px solid rgba(16,185,129,0.25)', borderRadius: '12px', padding: '12px 18px', marginBottom: '12px' }}>
            <CheckCircle2 size={15} color="#10b981" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <div style={{ fontSize: '14px', color: G.gut, fontWeight: '700', marginBottom: '6px' }}>
                {equipFound.length} Ausstattungsmerkmale aus Fotos erkannt  zu Schritt 1 hinzugefügt
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                {equipFound.slice(0, 8).map((e, i) => (
                  <span key={i} style={{ fontSize: '12px', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.2)', color: G.gut, padding: '2px 9px', borderRadius: '20px' }}>{e}</span>
                ))}
                {equipFound.length > 8 && <span style={{ fontSize: '12px', color: G.leise }}>+{equipFound.length - 8} weitere</span>}
              </div>
            </div>
          </div>
        )}

        {/* ---- Fotolimit Banner ---- */}
        {/*
          Die weisse Flaeche stand hier als fester Wert '#ffffff', die
          Schrift darauf kam aus den Farbwerten. Solange die hell waren
          — sie waren fuer dunklen Grund gemacht —, stand heller Text
          auf weissem Kasten und war nicht zu lesen. Genau das war an
          "60 Fotos" zu sehen.
        */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: G.flaeche, border: `1px solid ${G.linieLeise}`, borderRadius: '12px', padding: '14px 20px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ fontSize: '13px', color: TS }}>
              <span style={{ fontWeight: '700', color: photos.length >= photoLimit ? G.fehler : G.text, fontSize: '13px' }}>{photos.length}</span>
              <span style={{ color: G.leise }}> / </span>
              <span style={{ fontWeight: '700', color: TH }}>{photoLimit} Fotos</span>
              {/*
                Hier stand "({plan}-Plan)". Mit den Paketen ergab das
                "S-Plan" oder "M-Plan". Und die Grenze haengt gar nicht
                mehr am Paket, die Angabe war also doppelt falsch.
              */}
              <span style={{ color: G.leise, marginLeft: '8px' }}>
                davon {studioStand.gesamt} im Studio
              </span>
            </div>
            {/* Fortschrittsbalken */}
            <div style={{ width: '120px', height: '6px', background: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
              <div style={{ width: `${Math.min((photos.length / photoLimit) * 100, 100)}%`, height: '100%', background: photos.length >= photoLimit ? '#ef4444' : 'linear-gradient(90deg,#3b82f6,#8b5cf6)', borderRadius: '3px', transition: 'width 0.3s' }} />
            </div>
          </div>
          {/*
            Vorher: "Upgrade fuer mehr Fotos" mit Link auf die Preisseite.
            Beim groessten Paket gab es dort nichts Groesseres — eine
            Sackgasse. Die Grenze ist jetzt fuer alle gleich und wird
            schlicht benannt.

            Stattdessen zeigen wir, was tatsaechlich Geld kostet: die
            Studio-Bilder ueber dem Kontingent.
          */}
          {studioStand.extra > 0 ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.2)', color: G.akzent, padding: '6px 14px', borderRadius: '8px', fontSize: '13px', fontWeight: '700' }}>
              {studioStand.extra} Studio-Bilder über dem Kontingent
              {' '}= {centAlsEuro(studioStand.extraCent)}
            </span>
          ) : photos.length >= photoLimit ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(148,163,184,0.12)', border: '1px solid rgba(148,163,184,0.25)', color: TS, padding: '6px 14px', borderRadius: '8px', fontSize: '13px', fontWeight: '700' }}>
              Mehr als {photoLimit} Fotos nimmt auch mobile.de nicht an
            </span>
          ) : null}
        </div>

        {/* ---- Geführte Aufnahme ---- */}
        {photos.length < photoLimit && (
          <button
            onClick={() => setCaptureOpen(true)}
            style={{
              width: '100%', boxSizing: 'border-box', marginBottom: '12px',
              display: 'flex', alignItems: 'center', gap: '14px', textAlign: 'left',
              padding: '16px 18px', borderRadius: '12px', cursor: 'pointer',
              background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
              border: 'none', color: '#fff', fontFamily: F,
              boxShadow: '0 4px 18px rgba(99,102,241,0.35)',
            }}
          >
            <div style={{
              width: '42px', height: '42px', borderRadius: '11px', flexShrink: 0,
              background: 'rgba(255,255,255,0.18)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Camera size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '14px', fontWeight: '800', marginBottom: '2px' }}>
                Geführte Aufnahme starten
              </div>
              <div style={{ fontSize: '12.5px', color: 'rgba(255,255,255,0.85)', lineHeight: 1.45 }}>
                Schritt für Schritt, wo du stehen musst.
              </div>
            </div>
          </button>
        )}

        {captureOpen && (
          <GuidedCapture
            maxShots={photoLimit - photos.length}
            onClose={() => setCaptureOpen(false)}
            onDone={files => {
              setCaptureOpen(false);
              if (files.length) addFiles(files);
            }}
          />
        )}

        {/* ---- Upload Zone ---- */}
        <div
          onDragOver={e => { e.preventDefault(); if (photos.length < photoLimit) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={photos.length < photoLimit ? onDrop : e => e.preventDefault()}
          onClick={() => photos.length < photoLimit && fileRef.current?.click()}
          style={{
            border: `2px dashed ${photos.length >= photoLimit ? 'rgba(239,68,68,0.2)' : dragging ? '#3b82f6' : 'rgba(59,130,246,0.3)'}`,
            borderRadius: '12px', padding: '20px',
            textAlign: 'center', cursor: photos.length >= photoLimit ? 'not-allowed' : 'pointer',
            background: photos.length >= photoLimit ? 'rgba(239,68,68,0.03)' : dragging ? 'rgba(59,130,246,0.07)' : 'rgba(59,130,246,0.02)',
            transition: 'all 0.2s', marginBottom: '24px',
            opacity: photos.length >= photoLimit ? 0.6 : 1,
          }}
        >
          <div style={{ width: '60px', height: '60px', background: photos.length >= photoLimit ? 'rgba(239,68,68,0.1)' : 'rgba(59,130,246,0.12)', border: `1px solid ${photos.length >= photoLimit ? 'rgba(239,68,68,0.25)' : 'rgba(59,130,246,0.25)'}`, borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
            {photos.length >= photoLimit ? <Lock size={26} color="#f87171" /> : <Upload size={26} color="#60a5fa" />}
          </div>
          <div style={{ fontSize: '13px', fontWeight: '700', color: G.rahmenText, marginBottom: '5px' }}>
            {photos.length >= photoLimit ? `Limit erreicht (${photoLimit} Fotos)` : 'Fotos hier reinziehen oder klicken'}
          </div>
          <div style={{ fontSize: '13px', color: G.rahmenLeise, marginBottom: '14px' }}>
            {/*
              Hier stand "Upgrade auf Pro oder Business fuer mehr Fotos".
              Beide Plaene gibt es nicht mehr, und die Grenze haengt auch
              nicht mehr am Paket — es gaebe also nichts zu buchen. Die
              Grenze ist jetzt einfach die Grenze.
            */}
            {photos.length >= photoLimit
              ? `Mehr als ${photoLimit} Fotos nimmt auch mobile.de nicht an.`
              : `JPG, PNG, WEBP, HEIC · Mehrere gleichzeitig · Max. ${photoLimit} Fotos`
            }
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {['Frontal', 'Seite', 'Heck', 'Innenraum', 'Details', 'Motor'].map(t => (
              <span key={t} style={{ fontSize: '13px', color: G.rahmenAkzent, background: 'rgba(124,138,255,0.13)', border: '1px solid rgba(124,138,255,0.28)', padding: '3px 10px', borderRadius: '20px', fontWeight: '600' }}>{t}</span>
            ))}
          </div>
          <input
            ref={fileRef} type="file" multiple accept="image/*"
            style={{ display: 'none' }}
            onChange={e => e.target.files && addFiles(e.target.files)}
          />
        </div>

        {/* ---- Photo Grid ---- */}
        {photos.length > 0 && (
          <div style={{ marginBottom: '24px' }}>
            {/*
              Auf dem Handy bricht diese Leiste um, statt sich zu quetschen.
              Vorher stand links 'Erste Bild = Titelbild' in vier Zeilen
              untereinander und die Knoepfe rechts liefen aus dem Bild.
            */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <span style={{ fontSize: '13px', fontWeight: '600', color: TS }}>
                {photos.length} Foto{photos.length !== 1 ? 's' : ''} · erstes Bild ist das Titelbild
              </span>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                {/*
                  Vergleich für alle Bilder auf einmal.

                  Vorher hatte jedes bearbeitete Foto einen eigenen
                  Schieberegler. Bei zwei Fotos ist das nett, bei
                  dreiundvierzig ist es Arbeit: Der Händler will wissen,
                  ob die Bearbeitung insgesamt getaugt hat, und nicht
                  dreiundvierzigmal einen Regler ziehen.

                  Ein Klick stellt alle um. Für den Blick auf ein
                  einzelnes Bild genügt es, mit der Maus darüberzugehen.
                */}
                {photos.some(p => p.processed) && (
                  <button onClick={() => setZeigeOriginale(!zeigeOriginale)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '6px',
                      fontSize: '13px', fontWeight: '600', fontFamily: F, cursor: 'pointer',
                      padding: '6px 12px', borderRadius: '8px',
                      background: zeigeOriginale ? G.akzentSchleier : 'transparent',
                      border: `1px solid ${zeigeOriginale ? G.akzent : G.linieLeise}`,
                      color: zeigeOriginale ? G.akzent : G.leise,
                    }}>
                    <Eye size={14} />
                    {zeigeOriginale ? 'Studio-Bilder zeigen' : 'Originale zeigen'}
                  </button>
                )}

                {/*
                  Hier stand ein Schalter „KI-Anweisung: kurz / lang".

                  Er hat seit dem 30.11.2026 nichts mehr getan: Ab da gab
                  es nur noch eine Fassung der Anweisung, und `kurz` wurde
                  in geminiStudio.ts ohne Wirkung durchgereicht. Seit dem
                  04.12.2026 läuft diese Datei überhaupt nicht mehr im
                  Betrieb — Schritt 2 schneidet aus, statt zu malen.

                  Ein Knopf, der nichts tut, ist schlimmer als kein Knopf:
                  Man probiert ihn aus, meint einen Unterschied zu sehen,
                  den es nicht gibt, und zieht daraus Schlüsse.
                */}

                {/*
                  Kennzeichen: drei Moeglichkeiten, eine Zeile.

                  Die Wahl merkt sich der Browser, weil sie fuer einen
                  Haendler immer dieselbe ist — er stellt sie einmal ein
                  und nie wieder.
                */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '12px', color: G.leise, fontFamily: F }}>Kennzeichen:</span>
                  {([
                    ['name',     'Mit Firmenname'],
                    ['neutral',  'Abdecken'],
                    ['original', 'So lassen'],
                  ] as const).map(([wert, text]) => (
                    <button key={wert}
                      onClick={() => {
                        setKennzeichenModus(wert);
                        localStorage.setItem('kennzeichen_modus_v1', wert);
                      }}
                      title={wert === 'original'
                        ? 'Das Kennzeichen bleibt lesbar im Bild. Für ein öffentliches Inserat ist das nicht zulässig — ein Kennzeichen ist ein personenbezogenes Datum.'
                        : undefined}
                      style={{
                        fontSize: '12px', fontWeight: '600', fontFamily: F, cursor: 'pointer',
                        padding: '5px 10px', borderRadius: '8px',
                        background: kennzeichenModus === wert ? G.akzentSchleier : 'transparent',
                        border: `1px solid ${kennzeichenModus === wert ? G.akzent : G.linieLeise}`,
                        color: kennzeichenModus === wert ? G.akzent : G.leise,
                      }}>
                      {text}
                    </button>
                  ))}
                </div>

                {/*
                  Herunterladen.

                  Die fertigen Bilder lagen bisher nur im Browser und gingen
                  von dort an die Portale. Wer sie sonst wo braucht — eine
                  eigene Anzeige, eine Mail an einen Kaeufer, das eigene
                  Fahrzeug —, kam nicht an sie heran.

                  Gespeichert wird das Studio-Bild, wo es eines gibt, sonst
                  das Original. Die Nummerierung haelt die Reihenfolge fest:
                  01 ist das Titelbild.
                */}
                {istChef && photos.some(p => p.processed) && (
                  <button onClick={bilderHerunterladen}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '6px',
                      fontSize: '13px', fontWeight: '600', fontFamily: F, cursor: 'pointer',
                      padding: '6px 12px', borderRadius: '8px',
                      background: 'transparent', border: `1px solid ${G.linieLeise}`,
                      color: G.leise,
                    }}>
                    <Download size={14} />
                    {`${photos.filter(p => p.processed).length} Bilder herunterladen`}
                  </button>
                )}

                <button onClick={() => setPhotos([])} style={{ fontSize: '13px', color: G.fehler, background: 'none', border: 'none', cursor: 'pointer', fontFamily: F }}>
                  Alle entfernen
                </button>
              </div>
            </div>

            {fortschritt && (
              <div role="status" aria-live="polite" style={{
                padding: '12px 14px', marginBottom: '12px', borderRadius: '10px',
                background: 'rgba(37,99,235,0.06)', border: '1px solid rgba(37,99,235,0.22)',
              }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: TH, marginBottom: '8px' }}>
                  {fortschritt.art === 'laden'
                    ? `Studio wird vorbereitet (nur beim ersten Mal): ${Math.round(fortschritt.geladen / 1048576)} von ${Math.round(fortschritt.gesamt / 1048576)} MB`
                    : `Foto ${fortschritt.nummer} von ${fortschritt.von}${
                        fortschritt.restSek === null
                          ? ' · Restzeit wird gemessen …'
                          : fortschritt.restSek < 60
                            ? ` · noch etwa ${Math.max(5, Math.round(fortschritt.restSek / 5) * 5)} Sekunden`
                            : ` · noch etwa ${Math.round(fortschritt.restSek / 60)} Minuten`
                      }`}
                </div>
                <div style={{ height: '6px', borderRadius: '3px', background: 'rgba(37,99,235,0.15)', overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', borderRadius: '3px', background: '#2563eb',
                    transition: 'width .4s ease',
                    width: `${fortschritt.art === 'laden'
                      ? Math.round((fortschritt.geladen / Math.max(1, fortschritt.gesamt)) * 100)
                      : Math.round(((fortschritt.nummer - 1) / fortschritt.von) * 100)}%`,
                  }} />
                </div>
              </div>
            )}

            {/* Erklaert, warum nicht alle Fotos ins Studio kommen */}
            <div style={{
              display: 'flex', alignItems: 'flex-start', gap: '9px',
              padding: '11px 14px', marginBottom: '12px',
              background: 'rgba(124,58,237,0.05)', border: '1px solid rgba(124,58,237,0.18)',
              borderRadius: '10px',
            }}>
              <Wand2 size={14} style={{ color: G.akzent, marginTop: '2px', flexShrink: 0 }} />
              <div style={{ fontSize: '12.5px', color: TS, lineHeight: 1.6 }}>
                <strong style={{ color: TH }}>
                  {photos.filter(p => p.studio).length} von {photos.length} Fotos
                </strong>{' '}
                kommen ins Studio. Außenaufnahmen profitieren davon — bei Cockpit,
                Tacho oder Motorraum wirkt ein Studio-Hintergrund unnatürlich.
                Du kannst das pro Foto umschalten.
                {/*
                  * Das Kontingent haengt am gebuchten Paket (lib/studioQuota.ts),
                  * derzeit 8 ohne Paket bis 12. Vorher stand hier fest der kleinste
                  * Wert; ein Haendler mit Paket L haette also 18 Bilder als
                  * kostenpflichtig angezeigt bekommen, die er laengst bezahlt
                  * hat, und sie aus Sparsamkeit weggelassen.
                  *
                  * studioStand kommt von weiter oben, damit Kopfzeile und
                  * dieser Hinweis nicht getrennt rechnen und verschiedene
                  * Zahlen nennen koennen.
                  */}
                {studioStand.extra > 0 ? (
                  <div style={{ marginTop: '6px', color: G.akzent, fontWeight: '600' }}>
                    {studioInklusive(paketId)} inklusive · {studioStand.extra} zusätzlich
                    {' '}= {centAlsEuro(studioStand.extraCent)} extra
                  </div>
                ) : (
                  <div style={{ marginTop: '6px', color: TS }}>
                    {studioInklusive(paketId)} Studio-Bilder sind im Inseratspreis enthalten.
                    {' '}Jedes weitere kostet {PREIS_EXTRA_BILD_CENT} Cent. Gewöhnliche Fotos
                    {' '}ohne Studio-Hintergrund kosten nichts.
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '14px' }}>
              {photos.map((p, i) => {
                const hasIssues = p.issues.length > 0;
                const borderColor = hasIssues && !p.processed
                  ? p.issues.includes('blurry') ? '#f87171' : '#fb923c'
                  : i === 0 ? '#f59e0b'
                  : p.processed ? 'rgba(16,185,129,0.5)'
                  : BORD;
                return (
                <div key={p.id} style={{
                  position: 'relative', aspectRatio: '4/3', borderRadius: '12px',
                  overflow: 'hidden',
                  border: `2px solid ${borderColor}`,
                  background: '#0f1e30', cursor: 'pointer',
                }}
                  onClick={() => setLightbox(p.processed || p.preview)}
                >
                  {/*
                    Bearbeitete Fotos zeigen den Vergleich, nicht nur das
                    Ergebnis. Der Unterschied zwischen Hoffoto und Studiobild
                    ist das, wofuer der Haendler zahlt — er war bisher
                    nirgends zu sehen, weil das Original nach der Bearbeitung
                    einfach verschwand.
                  */}
                  {/*
                    Ein Bild, kein Schieberegler.

                    Gezeigt wird das Studiobild; das Original erscheint
                    nur, wenn der Schalter oben auf "Originale" steht.
                    Das funktioniert bei dreiundvierzig Fotos genauso wie
                    bei zweien.
                  */}
                  <img
                    /* Kein Wechsel beim Ueberfahren mehr: Beim Zeigen auf ein
                       Bild sprang es auf das Original, und man sah das fertige
                       Ergebnis nicht. Vergleichen geht ueber den Schalter
                       "Originale" oben. */
                    src={p.processed && !zeigeOriginale ? p.processed : p.preview}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', filter: hasIssues && !p.processed ? 'brightness(0.75)' : 'none' }}
                    alt="" />

                  {/* Sagt, was man gerade sieht — sonst rät man beim Vergleichen. */}
                  {p.processed && zeigeOriginale && (
                    <div style={{
                      position: 'absolute', top: '8px', left: '8px',
                      background: 'rgba(0,0,0,0.72)', color: '#fff',
                      fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em',
                      padding: '3px 8px', borderRadius: '5px', textTransform: 'uppercase',
                    }}>Original</div>
                  )}

                  {/* Analysiere... */}
                  {p.analyzing && (
                    <div style={{ position: 'absolute', bottom: '6px', left: '6px', display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(0,0,0,0.7)', padding: '3px 8px', borderRadius: '6px' }}>
                      <Loader2 size={9} color="#7a9cbc" style={{ animation: 'spin 1s linear infinite' }} />
                      <span style={{ fontSize: '9px', color: G.leise, fontWeight: '700' }}>Analyse...</span>
                    </div>
                  )}

                  {/* Qualitäts-Warnungen */}
                  {!p.analyzing && hasIssues && !p.processed && (
                    <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '4px', padding: '8px' }}>
                      {p.issues.map(issue => (
                        <div key={issue} style={{ display: 'flex', alignItems: 'center', gap: '5px', background: `${ISSUE_LABELS[issue].color}ee`, padding: '4px 10px', borderRadius: '8px', fontSize: '11px', fontWeight: '700', color: '#fff' }}>
                          {ISSUE_LABELS[issue].text}
                        </div>
                      ))}
                      <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.7)', marginTop: '4px', textAlign: 'center' }}>
                        Trotzdem nutzbar  besser ersetzen
                      </div>
                    </div>
                  )}

                  {/* Loading overlay */}
                  {p.processing && (
                    <div style={{ position: 'absolute', inset: 0, background: 'rgba(10,20,35,0.85)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                      <Loader2 size={22} color="#a78bfa" style={{ animation: 'spin 1s linear infinite' }} />
                      <span style={{ fontSize: '11px', color: G.akzent, fontWeight: '700' }}>KI...</span>
                    </div>
                  )}

                  {/* Error */}
                  {p.error && (
                    <div style={{ position: 'absolute', bottom: '6px', left: '6px', display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(239,68,68,0.85)', padding: '3px 8px', borderRadius: '6px' }}>
                      <AlertCircle size={11} color="#fff" />
                      <span
                        title={p.fehlerText || 'Fehler'}
                        style={{ fontSize: '10px', color: '#fff', fontWeight: '700', maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {p.fehlerText || 'Fehler'}
                      </span>
                    </div>
                  )}

                  {p.wegText && !p.processing && (
                    <div
                      title={p.wegText}
                      style={{ position: 'absolute', bottom: '6px', left: '6px', maxWidth: '85%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        background: p.wegText.startsWith('Gemini') ? 'rgba(16,185,129,0.85)' : 'rgba(100,116,139,0.85)',
                        color: '#fff', fontSize: '10px', fontWeight: '700', padding: '3px 7px', borderRadius: '6px' }}
                    >
                      {p.wegText}
                    </div>
                  )}

                  {/*
                    Was beim Malen verlorengegangen ist.

                    Bewusst auffällig und bewusst nicht wegklickbar: Das
                    ist die einzige Stelle, an der der Händler erfährt,
                    dass sein Kratzer im Studiobild fehlt. Er haftet für
                    das Inserat — also muss er es sehen, bevor er das
                    Bild übernimmt. Blockiert wird nichts; er kennt sein
                    Auto, wir nicht.
                  */}
                  {/*
                    Die andere Richtung: Gemini hat etwas dazugemalt, das
                    am Auto nicht dran ist. Orange statt rot, weil es den
                    Käufer nicht täuscht — es macht das Auto schlechter.
                    Der Händler soll es trotzdem sehen: Ein Inserat, das
                    sein sauberes Auto verdreckt zeigt, kostet ihn Geld,
                    und er bekommt Fragen zu einem Schaden, den es nicht
                    gibt. Hier wird nichts quittiert — er lässt das Foto
                    einfach noch einmal rechnen.
                  */}
                  {p.maengelNeu && p.maengelNeu.length > 0 && !p.processing && (
                    <div
                      title={'Im Studiobild dazugekommen, am Auto nicht vorhanden: ' + p.maengelNeu.join('; ')
                        + '\nWenn das stört: Foto noch einmal rechnen lassen.'}
                      style={{ position: 'absolute', bottom: '34px', right: '7px', maxWidth: '88%',
                        background: '#f59e0b', color: '#000', fontSize: '10px', fontWeight: '700',
                        padding: '3px 7px', borderRadius: '6px', lineHeight: 1.3,
                        display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <AlertCircle size={10} />
                      {p.maengelNeu.length === 1 ? 'Dazugemalt: ' + p.maengelNeu[0] : p.maengelNeu.length + ' Dinge dazugemalt'}
                    </div>
                  )}

                  {/*
                    * Befund zum Eingangsfoto.
                    *
                    * Unten links, damit er nicht mit den Mängeln oben
                    * rechts kollidiert. Gelb statt rot: Das Bild ist
                    * fertig und nutzbar, es wäre nur besser geworden.
                    *
                    * Der Satz sagt, was zu TUN ist, nicht nur was falsch
                    * ist. "Hochkant aufgenommen" hilft niemandem;
                    * "Handy quer halten" schon.
                    */}
                  {p.eingangMaengel && p.eingangMaengel.length > 0 && !p.processing && (
                    <div
                      title={p.eingangMaengel.map((m) => m.was + ' ' + m.tun).join('\n')}
                      style={{ position: 'absolute', bottom: '7px', left: '7px', maxWidth: '88%',
                        background: '#b45309', color: '#fff', fontSize: '10px', fontWeight: '700',
                        padding: '3px 7px', borderRadius: '6px', lineHeight: 1.3,
                        display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <AlertCircle size={10} />
                      {p.eingangMaengel[0].tun}
                      {p.eingangMaengel.length > 1 ? ' (+' + (p.eingangMaengel.length - 1) + ')' : ''}
                    </div>
                  )}

                  {p.maengelWeg && p.maengelWeg.length > 0 && !p.processing && (
                    <div
                      style={{ position: 'absolute', top: '7px', right: '7px', maxWidth: '88%',
                        display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}
                    >
                      <div
                        title={'Im Studiobild nicht mehr zu sehen: ' + p.maengelWeg.join('; ')
                          + '\nBitte gegen das Fahrzeug prüfen — du haftest für das Inserat.'}
                        style={{ maxWidth: '100%',
                          background: p.maengelBestaetigtAm ? 'rgba(100,116,139,0.9)' : '#dc2626',
                          color: '#fff', fontSize: '10px', fontWeight: '700',
                          padding: '3px 7px', borderRadius: '6px', lineHeight: 1.3,
                          display: 'flex', alignItems: 'center', gap: '4px' }}
                      >
                        <AlertTriangle size={10} />
                        {p.maengelWeg.length === 1 ? 'Entfernt: ' + p.maengelWeg[0] : p.maengelWeg.length + ' Dinge entfernt'}
                      </div>

                      {/*
                        Die Quittung. Vor dem Klick rot und fordernd, danach
                        grau mit Uhrzeit — der Händler soll sehen, dass
                        wirklich etwas festgehalten wurde und nicht nur ein
                        Haken umgesprungen ist.
                      */}
                      {p.maengelBestaetigtAm ? (
                        <span
                          title={'Bestätigt am ' + new Date(p.maengelBestaetigtAm).toLocaleString('de-DE')
                            + '\nFestgehalten: ' + p.maengelWeg.join('; ')}
                          style={{ background: 'rgba(16,185,129,0.9)', color: '#fff', fontSize: '9px',
                            fontWeight: '700', padding: '2px 6px', borderRadius: '5px',
                            display: 'flex', alignItems: 'center', gap: '3px' }}
                        >
                          <CheckCircle2 size={9} />
                          Bestätigt {new Date(p.maengelBestaetigtAm).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      ) : (
                        <button
                          onClick={(e) => { e.stopPropagation(); maengelQuittieren(p, i + 1); }}
                          disabled={p.maengelSpeichert}
                          title={'Du bestätigst, dass du gesehen hast, was im Studiobild fehlt:\n'
                            + p.maengelWeg.join('; ')
                            + '\n\nDas wird mit Uhrzeit gespeichert. Du haftest für das Inserat.'}
                          style={{ background: '#fff', color: '#dc2626', fontSize: '9px', fontWeight: '800',
                            padding: '3px 7px', borderRadius: '5px', border: '1px solid #dc2626',
                            cursor: p.maengelSpeichert ? 'wait' : 'pointer', whiteSpace: 'nowrap' }}
                        >
                          {p.maengelSpeichert ? 'speichert …' : 'Gesehen & übernommen'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Badges */}
                  <div style={{ position: 'absolute', top: '7px', left: '7px', display: 'flex', gap: '4px' }}>
                    {i === 0 && <span style={{ fontSize: '10px', fontWeight: '700', background: '#f59e0b', color: '#000', padding: '2px 7px', borderRadius: '5px' }}>TITEL</span>}
                    {p.processed && <span style={{ fontSize: '10px', fontWeight: '700', background: '#10b981', color: '#fff', padding: '2px 7px', borderRadius: '5px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                      <Wand2 size={8} /> STUDIO
                    </span>}
                  </div>

                  {/* Number */}
                  <div style={{ position: 'absolute', bottom: '7px', left: '7px', background: 'rgba(0,0,0,0.65)', color: TS, fontSize: '11px', fontWeight: '700', padding: '2px 7px', borderRadius: '5px' }}>
                    #{i + 1}
                  </div>

                  {/*
                    Scheiben säubern — für Fotos, die NICHT ins Studio
                    gehen, also Innenraum, Cockpit, Motorraum. Dort ist
                    durch die Frontscheibe der ganze Hof zu sehen.
                  */}
                  {!p.studio && !p.processing && (
                    <button
                      title={p.scheibenFertig
                        ? 'Scheiben sind gesäubert'
                        : 'Weichzeichnen, was durch die Scheiben zu sehen ist (fremde Kennzeichen, Firmenschilder). Kostet eine KI-Anfrage.'}
                      disabled={p.scheibenLaeuft || p.scheibenFertig}
                      onClick={e => { e.stopPropagation(); scheibenSaeubern(p.id); }}
                      style={{
                        position: 'absolute', bottom: '7px', right: '7px',
                        display: 'flex', alignItems: 'center', gap: '4px',
                        background: p.scheibenFertig ? 'rgba(16,185,129,0.92)' : 'rgba(0,0,0,0.6)',
                        border: 'none', borderRadius: '6px', color: '#fff',
                        fontSize: '10px', fontWeight: '700', fontFamily: F,
                        padding: '3px 7px',
                        cursor: p.scheibenLaeuft || p.scheibenFertig ? 'default' : 'pointer',
                      }}
                    >
                      {p.scheibenLaeuft
                        ? <><Loader2 size={9} style={{ animation: 'spin 1s linear infinite' }} /> SCHEIBEN</>
                        : p.scheibenFertig
                          ? <><CheckCircle2 size={9} /> SCHEIBEN</>
                          : <><Droplets size={9} /> SCHEIBEN</>}
                    </button>
                  )}

                  {p.scheibenGrund && (
                    <div style={{ position: 'absolute', bottom: '30px', right: '7px', background: 'rgba(180,83,9,0.9)', color: '#fff', fontSize: '9px', fontWeight: '700', padding: '2px 6px', borderRadius: '5px', maxWidth: '70%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.scheibenGrund}
                    </div>
                  )}

                  {/* Studio an/aus — nur solange noch nicht verarbeitet */}
                  {!p.processed && !p.processing && (
                    <button
                      title={p.studio
                        ? 'Wird ins Studio gesetzt — klicken zum Abwählen'
                        : 'Bleibt wie es ist — klicken um es ins Studio zu setzen'}
                      onClick={e => {
                        e.stopPropagation();
                        setPhotos(list => list.map(x => x.id === p.id ? { ...x, studio: !x.studio } : x));
                      }}
                      style={{
                        position: 'absolute', top: '7px', right: '7px',
                        display: 'flex', alignItems: 'center', gap: '4px',
                        background: p.studio ? 'rgba(124,58,237,0.92)' : 'rgba(0,0,0,0.6)',
                        border: `1px solid ${p.studio ? 'rgba(167,139,250,0.7)' : 'rgba(255,255,255,0.25)'}`,
                        color: p.studio ? '#fff' : 'rgba(255,255,255,0.75)',
                        padding: '3px 8px', borderRadius: '6px',
                        fontSize: '10px', fontWeight: '700', cursor: 'pointer', fontFamily: F,
                      }}
                    >
                      <Wand2 size={9} /> {p.studio ? 'Studio' : 'Original'}
                    </button>
                  )}

                  {/* Process button (hover) */}
                  {!p.processed && !p.processing && (
                    <button
                      onClick={e => { e.stopPropagation(); processOne(p); }}
                      style={{ position: 'absolute', bottom: '7px', right: '7px', display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(124,58,237,0.9)', border: 'none', color: '#fff', padding: '4px 8px', borderRadius: '6px', fontSize: '10px', fontWeight: '700', cursor: 'pointer', fontFamily: F }}
                    >
                      <Wand2 size={10} /> KI
                    </button>
                  )}

                  {/* Noch einmal rechnen — links neben dem Speichern-Knopf. */}
                  {p.processed && !p.processing && (
                    <button
                      title="Dieses Foto noch einmal durchs Studio schicken (kostet 14 Cent)"
                      onClick={e => { e.stopPropagation(); nochmalRechnen(p.id); }}
                      style={{ position: 'absolute', top: '7px', right: istChef ? '67px' : '37px', background: 'rgba(0,0,0,0.7)', border: 'none', borderRadius: '6px', color: '#fff', cursor: 'pointer', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <RotateCcw size={12} />
                    </button>
                  )}

                  {/* Einzelnes Bild speichern — neben dem Entfernen-Knopf. */}
                  {istChef && p.processed && (
                    <button
                      title="Dieses Bild speichern"
                      onClick={async e => {
                        e.stopPropagation();
                        try {
                          const blob = await (await fetch(p.processed!)).blob();
                          const url  = URL.createObjectURL(blob);
                          const a    = document.createElement('a');
                          a.href = url;
                          a.download = `foto-${String(i + 1).padStart(2, '0')}.jpg`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          setTimeout(() => URL.revokeObjectURL(url), 10_000);
                        } catch (fehler) {
                          console.error('[step2] Bild konnte nicht gespeichert werden:', fehler);
                        }
                      }}
                      style={{ position: 'absolute', top: '7px', right: '37px', background: 'rgba(0,0,0,0.7)', border: 'none', borderRadius: '6px', color: '#fff', cursor: 'pointer', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Download size={12} />
                    </button>
                  )}

                  {/* Delete */}
                  <button
                    onClick={e => { e.stopPropagation(); removePhoto(p.id); }}
                    style={{ position: 'absolute', top: '7px', right: '7px', background: 'rgba(0,0,0,0.7)', border: 'none', borderRadius: '6px', color: '#fff', cursor: 'pointer', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <X size={12} />
                  </button>
                </div>
                );
              })}

              {/* Add more tile */}
              <label style={{ aspectRatio: '4/3', borderRadius: '12px', border: `2px dashed ${BORD}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: '#f8fafc', gap: '6px', transition: 'all 0.2s' }}>
                <input type="file" hidden multiple accept="image/*" onChange={e => e.target.files && addFiles(e.target.files)} />
                <Upload size={18} color={TD} />
                <span style={{ fontSize: '11px', color: TD, fontWeight: '600' }}>Mehr hinzufügen</span>
              </label>
            </div>
          </div>
        )}

        {/* ---- Perspektiven Checklist ---- */}
        <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: '14px', padding: '20px 24px', marginBottom: '24px' }}>
          <div style={{ fontSize: '13px', fontWeight: '700', color: TS, textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '14px' }}>Empfohlene Perspektiven</div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {PERSPECTIVES.map((label, i) => {
              const covered = i < photos.length;
              return (
                <div key={label} style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  padding: '6px 13px', borderRadius: '20px',
                  background: covered ? 'rgba(16,185,129,0.1)' : '#f8fafc',
                  border: `1px solid ${covered ? 'rgba(16,185,129,0.3)' : BORD}`,
                  fontSize: '13px', color: covered ? '#6ee7b7' : TS,
                  transition: 'all 0.2s',
                }}>
                  {covered && <CheckCircle2 size={12} color="#10b981" />}
                  {label}
                </div>
              );
            })}
          </div>
        </div>

        {/*
          Aus drei Ratgeberkarten wurde eine Zeile.

          Sie standen als Kaesten mit Symbol, Ueberschrift und
          Beschreibung da und nahmen ein Drittel des leeren
          Bildschirms ein -- bevor der Haendler ein Foto abgelegt
          hatte. Der Inhalt passt in einen Satz.
        */}
        {photos.length === 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '24px',
                        fontSize: '13px', color: G.rahmenLeise }}>
            <Camera size={14} style={{ flexShrink: 0 }} />
            Vorne, Seite und Heck aus gleicher Höhe · Tageslicht, kein Gegenlicht
          </div>
        )}

        {/* ---- Lightbox ---- */}
        {lightbox && (
          <div onClick={() => setLightbox(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.95)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
            <button onClick={() => setLightbox(null)} style={{ position: 'absolute', top: '20px', right: '20px', background: 'rgba(0,0,0,0.07)', border: 'none', borderRadius: '10px', color: '#fff', cursor: 'pointer', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <X size={18} />
            </button>
            <img src={lightbox} style={{ maxWidth: '90vw', maxHeight: '85vh', objectFit: 'contain', borderRadius: '12px' }} alt="" onClick={e => e.stopPropagation()} />
          </div>
        )}
      </div>

      {/* ---- Sticky Bottom Bar ---- */}
      {/* Auf dem Handy ueber die Dashboard-Navigation (56 px, zIndex 200)
          heben, sonst liegt die Leiste darunter und ist nicht antippbar. */}
      <div style={{ position: 'fixed', bottom: isMobile ? '56px' : 0, left: 0, right: 0, background: `${G.rahmenFlaeche}f0`, backdropFilter: 'blur(12px)', borderTop: `1px solid ${G.rahmenLinie}`, padding: isMobile ? '12px 16px' : '14px 40px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', zIndex: 50 }}>
        <div style={{ fontSize: '13px', color: G.rahmenLeise }}>
          {photos.length === 0
            ? (isMobile ? '' : 'Mindestens 1 Foto hochladen')
            : <span style={{ color: G.rahmenGut, fontWeight: '600', display: 'flex', alignItems: 'center', gap: '5px' }}><CheckCircle2 size={14} /> {photos.length} Foto{photos.length !== 1 ? 's' : ''} bereit{processedCount > 0 ? ` · ${processedCount} im Studio bearbeitet` : ''}</span>
          }
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={handleBack} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '12px 20px', background: 'rgba(255,255,255,0.06)', border: `1px solid ${G.rahmenLinie}`, borderRadius: '9px', color: G.rahmenLeise, fontSize: '13px', fontWeight: '600', cursor: 'pointer', fontFamily: F }}>
            <ChevronLeft size={16} /> Zurück
          </button>
          <button
            onClick={handleNext}
            disabled={photos.length === 0 || hochladen !== null}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              padding: '12px 26px', background: photos.length > 0 && !hochladen ? '#2563eb' : '#64748b',
              border: 'none', color: '#fff', borderRadius: '9px',
              fontSize: '13px', fontWeight: '700',
              cursor: photos.length > 0 && !hochladen ? 'pointer' : 'not-allowed',
              fontFamily: F,
              boxShadow: photos.length > 0 && !hochladen ? '0 4px 18px rgba(37,99,235,0.4)' : 'none',
            }}
          >
            {hochladen
              ? `Fotos werden gesichert … ${hochladen.fertig} von ${hochladen.gesamt}`
              : (isMobile ? 'Beschreibung' : 'KI-Beschreibung generieren')}
            {hochladen
              ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
              : <ChevronRight size={16} />}
          </button>
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export default function Step2() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: '#f0f2f5', display: 'flex', alignItems: 'center', justifyContent: 'center' }} />}>
      <Step2Inner />
    </Suspense>
  );
}





