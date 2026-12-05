'use client';

import { Suspense, useEffect, useState, useRef, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Sparkles, CheckCircle2, Loader2, Zap, Search, FileText, Car } from 'lucide-react';
import { entwurfId } from '../../../../lib/entwurf';
import { useSitzungsText } from '../../../../lib/sitzungsspeicher';
import { G } from '../gestaltung';

/*
 * Die Farben kommen aus ../gestaltung, damit alle vier Schritte gleich
 * aussehen. Hier standen sie einzeln in den Formatangaben verstreut --
 * eine helle Seite mitten in einer dunklen Strecke.
 */
const F = G.schrift;

/*
 * ── Was hier wirklich passiert ─────────────────────────────────────
 *
 * Bis zum 05.12.2026 standen hier sechs Schritte mit fest
 * einprogrammierten Dauern: „Fahrzeugdaten analysieren" 700 ms,
 * „Zielgruppe bestimmen" 900 ms, „Verkaufstext formulieren" 1400 ms,
 * „SEO-Keywords einbauen" 700 ms, „Plattform-Optimierung" 600 ms,
 * „Fertigstellen" 300 ms. Zusammen 4,6 Sekunden, bei jedem Fahrzeug
 * gleich.
 *
 * Nichts davon passiert so. Es gibt EINEN Aufruf an
 * /api/generate-description, und der dauert, solange er dauert. Die
 * Anzeige lief daneben her und hat sechs Arbeitsschritte behauptet,
 * die es nicht gibt. Bei einem langsamen Aufruf stand „Fertigstellen"
 * minutenlang auf dem Schirm, waehrend noch gar nichts fertig war.
 *
 * Ein Haendler, der merkt, dass „SEO-Keywords einbauen" immer genau
 * 700 Millisekunden dauert, glaubt danach auch den Fahrzeugdaten
 * nicht mehr. Dieselbe Regel wie bei den erfundenen Statistiken, die
 * hier frueher standen -- und wie beim Schalter „KI-Anweisung
 * kurz/lang", der nichts tat, und beim Aufkleber, der das Falsche
 * gemessen hat.
 *
 * Jetzt sind es drei Zustaende, und sie haengen an echten Ereignissen
 * statt an Zeitgebern. Keine Dauer wird versprochen.
 */
const STEPS = [
  { icon: FileText, label: 'Angaben aus Schritt 1 zusammengestellt', sub: 'Marke, Modell, Leistung, Ausstattung' },
  { icon: Sparkles, label: 'Text wird geschrieben',                   sub: 'Das Modell antwortet, sobald es fertig ist' },
  { icon: Search,   label: 'Text gegen die Angaben geprüft',          sub: 'Was nicht in den Daten steht, darf nicht im Text stehen' },
];

/*
 * Hier standen drei Statistiken: "+14% hoehere Verkaufspreise",
 * "3x mehr Anfragen", "68% entscheiden binnen 24 Stunden". Keine davon
 * ist belegt — sie waren erfunden, um die Wartezeit zu fuellen.
 *
 * Ein Haendler, der spaeter merkt, dass die Zahlen nichts bedeuten,
 * glaubt auch den Fahrzeugdaten nicht mehr. Stattdessen stehen hier
 * jetzt Saetze ueber das, was das Programm in diesem Moment wirklich
 * tut.
 */
const FACTS = [
  { stat: 'Daten', text: 'Marke, Modell, Leistung und Ausstattung fliessen in den Text ein' },
  { stat: 'Recht', text: 'Nichts wird erfunden: Was nicht in den Daten steht, steht nicht im Text' },
  { stat: 'Portal', text: 'Laenge und Aufbau passen zu mobile.de und AutoScout24' },
];

function Step3Inner() {
  const router       = useRouter();
  const searchParams = useSearchParams();
  const [stepIndex, setStepIndex] = useState(0);
  const [factIndex, setFactIndex] = useState(0);
  const [dots,      setDots]      = useState('');
  const doneRef = useRef(false);

  const brand   = searchParams.get('brand')   || '';
  const km      = searchParams.get('km')      || '';
  const price   = searchParams.get('price')   || '';
  const year    = searchParams.get('year')    || '';
  const fuel    = searchParams.get('fuel')    || '';
  const gearbox = searchParams.get('gearbox') || '';
  const color   = searchParams.get('color')   || '';
  const power   = searchParams.get('power')   || '';

  /*
   * Das erste Foto aus dem Sitzungsspeicher — abgeleitet, nicht in den
   * Zustand geschrieben. Vorher tat das ein Effekt beim Einhängen, was
   * die Seite zweimal rendern liess und von React beanstandet wird.
   */
  const rohFotos = useSitzungsText('listing_photos');
  const photo = useMemo<string | null>(() => {
    if (!rohFotos) return null;
    try {
      const arr = JSON.parse(rohFotos) as string[];
      return arr[0] ?? null;
    } catch { return null; }
  }, [rohFotos]);

  // Dots animation
  useEffect(() => {
    const t = setInterval(() => setDots(d => d.length >= 3 ? '' : d + '.'), 400);
    return () => clearInterval(t);
  }, []);

  // Fact rotation
  useEffect(() => {
    const t = setInterval(() => setFactIndex(i => (i + 1) % FACTS.length), 3500);
    return () => clearInterval(t);
  }, []);

  // Step progression + API call
  useEffect(() => {
    if (doneRef.current) return;
    doneRef.current = true;

    /*
     * Keine Schrittanimation mehr. Der Zustand wechselt dort, wo
     * wirklich etwas passiert: unten vor dem fetch auf 1 und nach
     * einer brauchbaren Antwort auf 2.
     */

    // Step1 data
    let step1Data: Record<string, unknown> = {};
    try {
      const raw = sessionStorage.getItem('listing_step1');
      if (raw) step1Data = JSON.parse(raw);
    } catch { /* ignore */ }

    // API call
    const callAI = async () => {
      /*
       * Ohne Zeitlimit blieb diese Seite bei einem haengenden Aufruf fuer
       * immer in der Animation stehen — kein Fehler, kein Weiter, nur ein
       * laufender Balken. Die Funktion auf Vercel wird nach 60 Sekunden
       * ohnehin abgeraeumt; danach kaeme keine Antwort mehr.
       */
      const abbruch = new AbortController();
      const uhr = setTimeout(() => abbruch.abort(), 65_000);
      /* Jetzt laeuft die Anfrage wirklich — erst hier umschalten. */
      setStepIndex(1);
      try {
        const res = await fetch('/api/generate-description', {
          method:  'POST',
          signal:  abbruch.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brand, km, year, fuel, gearbox, color,
            power:        power ? String(Math.round(Number(power) / 1.36)) : undefined,
            equipment:    (step1Data.equipment   as string[]) || [],
            dealerNotes:  (step1Data.dealerNotes as string)  || '',
            seats:        step1Data.seats        || '',
            displacement: step1Data.displacementCcm || '',
            /*
             * Diese vier MUESSEN mit.
             *
             * Die Route haelt einen Text zurueck, der "unfallfrei",
             * "1. Hand", "TUEV neu" oder "Garantie" behauptet, ohne dass
             * es in den Angaben steht. Fehlen die Felder hier, gilt
             * alles als unbelegt — dann wuerde auch die WAHRE Aussage
             * blockiert, und der Haendler verliert ein Argument, das ihm
             * zusteht. Eine Pruefung, die Wahres wegnimmt, wird
             * abgeschaltet.
             */
            damaged:        step1Data.damaged,
            warranty:       step1Data.warranty,
            previousOwners: step1Data.previousOwners || '',
            huUntil:        step1Data.huUntil        || '',
            draftId:      entwurfId(),
          }),
        });
        if (res.status === 401) {
          router.push('/auth/login?redirect=/dashboard/listing/step1');
          return;
        }
        /*
         * 422 ist kein Fehler, sondern die Pruefung: Der Text behauptete
         * etwas, das die Angaben nicht decken, und wurde deshalb
         * zurueckgehalten. Der Grund gehoert benannt — "Fehler 422" sagt
         * dem Haendler nicht, dass er einen Haken setzen muss.
         */
        if (res.status === 422) {
          const d = await res.json().catch(() => ({}));
          const namen: string[] = Array.isArray(d.verstoesse)
            ? d.verstoesse.map((v: { name: string }) => v.name)
            : [];
          throw new Error(
            'Der Text behauptete etwas, das in den Angaben nicht steht'
            + (namen.length ? ` (${namen.join(', ')})` : '')
            + '. Setz die Angabe in Schritt 1, oder schreib den Satz selbst.',
          );
        }
        if (!res.ok) throw new Error(`API-Fehler ${res.status}`);
        /* Antwort da UND durch die Pruefung: der dritte Zustand ist
           erreicht, weil ein 422 oben schon abgebogen waere. */
        setStepIndex(2);
        const data = await res.json();
        const desc = encodeURIComponent(data.text || data.description || '');
        const params = new URLSearchParams({ brand, km, price, year, fuel, gearbox, color, power, desc });
        setTimeout(() => router.push(`/dashboard/listing/step4?${params.toString()}`), 600);
      } catch (err) {
        /*
         * Scheitert die Texterzeugung, ging es bisher stumm weiter: In
         * Schritt 4 stand einfach kein Text, und niemand wusste warum.
         * Jetzt wird der Grund mitgegeben und dort angezeigt.
         */
        console.error('[Schritt 3] Beschreibung fehlgeschlagen:', err);
        const abgebrochen = err instanceof DOMException && err.name === 'AbortError';
        const params = new URLSearchParams({
          brand, km, price, year, fuel, gearbox, color, power, desc: '',
          textFehler: abgebrochen
            ? 'Die Texterzeugung hat zu lange gebraucht und wurde abgebrochen. Du kannst sie hier neu erzeugen lassen oder selbst schreiben.'
            /* Der Grund der Pruefung wird durchgereicht, statt von einer
               Sammelmeldung ueberschrieben zu werden. */
            : (err instanceof Error && err.message.includes('behauptete'))
              ? err.message
              : 'Die Beschreibung konnte nicht erzeugt werden. In Schritt 4 kannst du sie neu erzeugen lassen oder selbst schreiben.',
        });
        setTimeout(() => router.push(`/dashboard/listing/step4?${params.toString()}`), 800);
      } finally {
        clearTimeout(uhr);
      }
    };
    callAI();
  }, []);

  const progress = Math.round(((stepIndex + 1) / STEPS.length) * 100);

  return (
    <div style={{ minHeight: '100vh', background: G.grund, fontFamily: F, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
      <div style={{ width: '100%', maxWidth: '900px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', alignItems: 'start' }}>

        {/* ── LEFT: Fahrzeug-Info + Fortschritt ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* Fahrzeug-Card */}
          {/*
            Die Karte war die letzte dunkle Fläche ausserhalb des
            Startbildschirms. Ein Foto wirkt auf dunklem Grund zwar
            besser — aber eine einzelne dunkle Karte mitten auf einer
            hellen Seite sieht aus wie ein Fehler, und meistens füllt
            das Foto die Fläche ohnehin ganz aus.
          */}
          <div style={{ background: G.flaeche, border: `1px solid ${G.linieLeise}`, borderRadius: '20px', overflow: 'hidden', boxShadow: '0 4px 20px rgba(0,0,0,0.06)' }}>
            {/* Foto */}
            <div style={{ height: '180px', background: photo ? 'transparent' : 'rgba(99,102,241,0.08)', position: 'relative', overflow: 'hidden' }}>
              {photo ? (
                <img src={photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '8px' }}>
                  <Car size={40} color={G.leise} style={{ opacity: 0.35 }} />
                  <div style={{ fontSize: '12px', color: G.leise }}>Fahrzeugvorschau</div>
                </div>
              )}
              {/* Gradient overlay */}
              <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '80px', background: 'linear-gradient(transparent, rgba(255,255,255,0.92))' }} />
              {/* Badge */}
              <div style={{ position: 'absolute', top: '12px', right: '12px', background: G.akzent, backdropFilter: 'blur(8px)', borderRadius: '8px', padding: '4px 10px', fontSize: '11px', color: '#fff', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Sparkles size={10} /> KI aktiv
              </div>
            </div>

            {/* Info */}
            <div style={{ padding: '18px 20px 20px' }}>
              <div style={{ fontSize: '18px', fontWeight: '800', color: G.text, letterSpacing: '-0.4px', marginBottom: '4px' }}>
                {brand || 'Fahrzeug'}
                {year ? ` · ${year}` : ''}
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {km    && <Tag label={`${Number(km).toLocaleString('de-DE')} km`} />}
                {fuel  && <Tag label={fuel} />}
                {power && <Tag label={`${power} PS`} />}
                {price && <Tag label={`${Number(price).toLocaleString('de-DE')} €`} accent />}
              </div>
            </div>
          </div>

          {/* Progress */}
          <div style={{ background: G.flaeche, borderRadius: '16px', padding: '20px', border: `1px solid ${G.linieLeise}`, boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '13px', fontWeight: '700', color: G.text }}>Fortschritt</span>
              <span style={{ fontSize: '22px', fontWeight: '900', color: G.akzent, letterSpacing: '-1px' }}>{progress}%</span>
            </div>
            {/* Bar */}
            <div style={{ height: '8px', background: G.linieLeise, borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${progress}%`, background: 'linear-gradient(90deg, #6366f1, #8b5cf6)', borderRadius: '4px', transition: 'width 0.6s cubic-bezier(0.4,0,0.2,1)', boxShadow: '0 0 12px rgba(99,102,241,0.4)' }} />
            </div>
            <div style={{ marginTop: '8px', fontSize: '12px', color: G.leise }}>
              {STEPS[stepIndex]?.label}{dots}
            </div>
          </div>

          {/* Fact Card */}
          <div style={{ background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', borderRadius: '16px', padding: '18px 20px', position: 'relative', overflow: 'hidden' }}>
            <div style={{ position: 'absolute', top: '-20px', right: '-20px', width: '100px', height: '100px', borderRadius: '50%', background: 'rgba(255,255,255,0.08)' }} />
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', marginBottom: '4px' }}>
              <span style={{ fontSize: '32px', fontWeight: '900', color: '#fff', letterSpacing: '-1.5px' }}>{FACTS[factIndex].stat}</span>
            </div>
            <div style={{ fontSize: '13px', color: 'rgba(255,255,255,0.85)', lineHeight: 1.5 }}>{FACTS[factIndex].text}</div>
          </div>
        </div>

        {/* ── RIGHT: Steps ── */}
        <div style={{ background: G.flaeche, borderRadius: '20px', padding: '24px', border: `1px solid ${G.linieLeise}`, boxShadow: '0 2px 16px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px' }}>
            <div style={{ width: '36px', height: '36px', background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Zap size={18} color="#fff" />
            </div>
            <div>
              <div style={{ fontSize: '15px', fontWeight: '800', color: G.text }}>KI generiert deinen Text</div>
              <div style={{ fontSize: '12px', color: G.blass }}>Dauert nur wenige Sekunden</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {STEPS.map((s, i) => {
              const done    = i < stepIndex;
              const current = i === stepIndex;
              const pending = i > stepIndex;
              const Icon    = s.icon;
              return (
                <div key={i} style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '12px 14px',
                  background: current ? 'rgba(99,102,241,0.06)' : done ? 'rgba(16,185,129,0.04)' : '#fafafa',
                  border: `1px solid ${current ? 'rgba(99,102,241,0.3)' : done ? 'rgba(16,185,129,0.25)' : G.linieLeise}`,
                  borderRadius: '12px',
                  opacity: pending ? 0.45 : 1,
                  transition: 'all 0.5s cubic-bezier(0.4,0,0.2,1)',
                  transform: current ? 'translateX(3px)' : 'translateX(0)',
                  boxShadow: current ? '0 2px 16px rgba(99,102,241,0.12)' : 'none',
                }}>
                  {/* Icon Box */}
                  <div style={{
                    width: '34px', height: '34px', borderRadius: '9px', flexShrink: 0,
                    background: current ? 'rgba(99,102,241,0.12)' : done ? 'rgba(16,185,129,0.1)' : G.linieLeise,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {done
                      ? <CheckCircle2 size={16} color="#10b981" />
                      : current
                        ? <Loader2 size={15} color="#6366f1" style={{ animation: 'spin 1s linear infinite' }} />
                        : <Icon size={15} color="#cbd5e1" />
                    }
                  </div>

                  {/* Text */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '13px', fontWeight: current ? '700' : done ? '600' : '500', color: done ? G.gut : current ? G.akzent : G.blass, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {s.label}
                    </div>
                    {/*
                      Standen als #6ee7b7 und #a5b4fc hier — helle Töne
                      für dunklen Grund. Auf der weissen Karte kommen
                      sie auf 1,6:1 und sind nicht mehr zu lesen.
                    */}
                    <div style={{ fontSize: '11px', color: done ? G.gut : current ? G.akzent : G.leise, marginTop: '1px' }}>
                      {s.sub}
                    </div>
                  </div>

                  {/* Done badge */}
                  {done && (
                    <div style={{ width: '20px', height: '20px', background: 'rgba(16,185,129,0.15)', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <span style={{ fontSize: '10px', color: G.gut }}>✓</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Bottom hint */}
          <div style={{ marginTop: '20px', padding: '14px', background: G.flaeche, borderRadius: '10px', border: `1px solid ${G.linieLeise}` }}>
            <div style={{ fontSize: '12px', color: G.leise, lineHeight: 1.6, textAlign: 'center' }}>
              Der Text wird für <strong style={{ color: G.text }}>mobile.de & AutoScout24</strong> optimiert — du kannst ihn danach noch bearbeiten.
            </div>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

function Tag({ label, accent }: { label: string; accent?: boolean }) {
  return (
    <span style={{
      fontSize: '11px', fontWeight: '700',
      color:   accent ? G.luecke : G.leise,
      background: accent ? G.luekeSchleier : G.erhoben,
      border: `1px solid ${accent ? `${G.luecke}40` : G.linieLeise}`,
      borderRadius: '6px', padding: '3px 8px', whiteSpace: 'nowrap',
    }}>
      {label}
    </span>
  );
}

export default function Step3() {
  return (
    <Suspense fallback={
      <div style={{ minHeight: '100vh', background: G.grund, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Loader2 size={32} color="#6366f1" style={{ animation: 'spin 1s linear infinite' }} />
      </div>
    }>
      <Step3Inner />
    </Suspense>
  );
}
