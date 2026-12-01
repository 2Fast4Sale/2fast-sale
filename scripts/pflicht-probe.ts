/**
 * Schlaegt die Pflichtausstattung nur dann vor, wenn sie wirklich Pflicht ist?
 *
 *   npx tsx scripts/pflicht-probe.ts
 *
 * Die wichtigen Faelle sind die, in denen NICHTS herauskommen darf.
 * Ein Haekchen zu viel ist eine falsche Zusicherung im Inserat, fuer
 * die der Haendler haftet -- ein Haekchen zu wenig kostet ihn zwei
 * Sekunden.
 *
 * Kostet nichts, ruft niemanden.
 */

import { pflichtausstattung, erstzulassungAlsZeit } from '../lib/ausstattungPflicht';

interface Fall {
  was: string;
  eingabe: unknown;
  schon?: string[];
  erwartet: string[];
}

const FAELLE: Fall[] = [
  // ── Was vorgeschlagen werden MUSS ────────────────────────────────
  { was: '11/2016, klar nach dem Stichtag',        eingabe: '11/2016', erwartet: ['esp', 'reifendruck'] },
  { was: '01/2015, Jahr nach dem Stichtag',        eingabe: '01/2015', erwartet: ['esp', 'reifendruck'] },
  { was: '11/2014, genau der Stichtagsmonat',      eingabe: '11/2014', erwartet: ['esp', 'reifendruck'] },
  { was: 'ISO-Schreibweise 2019-03',               eingabe: '2019-03', erwartet: ['esp', 'reifendruck'] },
  { was: 'volles deutsches Datum',                 eingabe: '23.07.2018', erwartet: ['esp', 'reifendruck'] },
  { was: 'volles ISO-Datum',                       eingabe: '2020-01-15', erwartet: ['esp', 'reifendruck'] },

  // ── Was NICHT vorgeschlagen werden darf ──────────────────────────
  { was: '10/2014, ein Monat zu frueh',            eingabe: '10/2014', erwartet: [] },
  { was: '06/2012, nur neue Typen betroffen',      eingabe: '06/2012', erwartet: [] },
  { was: '2006, lange davor',                      eingabe: '03/2006', erwartet: [] },
  { was: 'nur ein Jahr -- zu ungenau',             eingabe: '2014',    erwartet: [] },
  { was: 'nur ein Jahr, auch wenn spaet',          eingabe: '2019',    erwartet: [] },
  { was: 'leeres Feld',                            eingabe: '',        erwartet: [] },
  { was: 'nicht gelesen (null)',                   eingabe: null,      erwartet: [] },
  { was: 'Unsinn im Feld',                         eingabe: 'keine Angabe', erwartet: [] },
  { was: 'Monat 13 gibt es nicht',                 eingabe: '13/2018', erwartet: [] },
  { was: 'Zahl statt Text',                        eingabe: 2016,      erwartet: [] },

  // ── Nichts doppelt vorschlagen ───────────────────────────────────
  { was: 'ESP ist schon angehakt',   eingabe: '11/2016', schon: ['esp'], erwartet: ['reifendruck'] },
  { was: 'beide sind schon angehakt', eingabe: '11/2016', schon: ['esp', 'reifendruck'], erwartet: [] },
];

let durchgefallen = 0;

for (const f of FAELLE) {
  const ergebnis = pflichtausstattung(f.eingabe, f.schon ?? []);
  const gleich = ergebnis.ids.length === f.erwartet.length
    && ergebnis.ids.every((id, i) => id === f.erwartet[i]);
  const zeigt = ergebnis.ids.length ? ergebnis.ids.join(', ') : '(nichts)';
  const soll = f.erwartet.length ? f.erwartet.join(', ') : '(nichts)';

  if (gleich) {
    console.log('  OK   ' + f.was.padEnd(38) + zeigt);
  } else {
    durchgefallen++;
    console.log('  FEHL ' + f.was.padEnd(38) + zeigt + '   erwartet: ' + soll);
  }
}

/* Der Grund gehoert nur dann in die Oberflaeche, wenn auch etwas
   vorgeschlagen wird -- sonst steht dort ein Satz ohne Haekchen. */
const ohne = pflichtausstattung('03/2006');
if (ohne.grund !== null) {
  durchgefallen++;
  console.log('  FEHL Begruendung steht da, obwohl nichts vorgeschlagen wird');
} else {
  console.log('  OK   keine Begruendung, wenn nichts vorgeschlagen wird');
}

/* Die Datumserkennung einzeln, weil sie der Teil ist, der still
   falsch sein kann. */
if (erstzulassungAlsZeit('11/2014') !== Date.UTC(2014, 10, 1)) {
  durchgefallen++;
  console.log('  FEHL 11/2014 wird nicht auf den 1. November 2014 gelegt');
} else {
  console.log('  OK   11/2014 ist der 1. November 2014');
}

console.log('');
if (durchgefallen > 0) {
  console.log(durchgefallen + ' Faelle durchgefallen.');
  process.exit(1);
}
console.log('Bestanden.');
