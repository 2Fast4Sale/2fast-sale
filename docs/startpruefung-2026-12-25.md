# Startprüfung 2Fast4Sale — 25.12.2026

Sechs unabhängige Prüfungen: Geld, Zugang, Kernfluss, Recht, Betrieb, Außenansicht.
Jeder Befund mit Datei und Zeile belegt. Die mit **nachgeprüft** markierten habe ich
danach selbst im Code gegengelesen.

**Ergebnis: nein.** Alle sechs Prüfungen sagen unabhängig voneinander nein.
Kein einziger Händler hat bis heute ein Foto durch das System geschickt
(`docs/plan.md:22-26`). Ein Start morgen mit Geldannahme ist nicht machbar.

---

## 1. Wer Geld oder Daten nehmen kann, der nicht soll

| # | Befund | Beleg |
|---|---|---|
| 1 | **Jeder Angemeldete bucht sich beliebig Guthaben.** `increment_listing_credits` ist `security definer`, in keiner der 27 Migrationen steht ein `revoke`. Postgres gibt EXECUTE an PUBLIC, Supabase stellt sie als RPC bereit. Ein Aufruf mit dem öffentlichen Anon-Key genügt. **nachgeprüft** | `supabase/migrations/011_listing_credits_fn.sql:2-10` |
| 2 | **Jeder Angemeldete macht sich zum Admin.** `update_own_profile` hat keine Spaltenbegrenzung und kein `with check`. Zehn spätere Migrationen hängten Spalten an `profiles`, darunter `is_admin` (013) und `listing_credits` (010). **nachgeprüft** | `supabase/migrations/001_vehicles.sql:118` |
| 3 | **Der Bilder-Bucket ist öffentlich und auflistbar.** `public = true`, Leserichtlinie prüft nur `bucket_id`. Ein Fremder ohne Konto listet alle Nutzer-UUIDs, dann alle Dateinamen (`foto-01`…`foto-30`), dann lädt er jedes Bild — auch aus unveröffentlichten Entwürfen. **nachgeprüft** | `supabase/migrations/002_storage.sql:3,14` |
| 4 | **Jeder schreibt in fremde Postfächer.** `with check (true)` auf `inquiries`. | `supabase/migrations/005_inquiries.sql:31` |

## 2. Geld, das nicht ankommt

| # | Befund | Beleg |
|---|---|---|
| 5 | **Jeder Abo-Kauf lässt den Webhook abstürzen.** `sub.current_period_end` gibt es in der genutzten Stripe-Version nicht mehr; der Cast `as unknown as` hat den Compiler stillgelegt. RangeError, kein try/catch, 500, Plan wird nie gesetzt. Der Händler zahlt 320–2.550 € und bleibt „free". **nachgeprüft** | `app/api/webhook/route.ts:79, :96` |
| 6 | Der erste Tarif der Preisseite („Ohne Paket", 50 €) ist nicht buchbar — `kein` fehlt in `PREIS_VARIABLEN`. | `pricing/page.tsx:37` → `checkout/route.ts:46` |
| 7 | Die fünf Preis-IDs der verkauften Produkte stehen in keiner `.env`-Vorlage. | `.env.example` |
| 8 | `STRIPE_SETUP.md:38` nennt `payment_intent.succeeded` nicht. Wer der Anleitung folgt, bucht nie Guthaben. Die Datei dokumentiert außerdem ein Preismodell von 29/79/199/499 €, das es nicht mehr gibt. | gegen `webhook/route.ts:117` |
| 9 | Der Kunde bekommt fast nie eine Rechnung: Webhook und Browser teilen dieselbe Sperre, der Webhook gewinnt, der Rechnungsblock läuft nie. | `credits/fulfill:84` vs. `webhook:139` |
| 10 | `quantity` beim Guthabenkauf ungeprüft, `fulfill` deckelt bei 500. Wer 600 schickt, zahlt 4.500 € und bekommt 500 Credits. | `checkout/private/route.ts:16` vs. `credits/fulfill:52` |
| 11 | Fehlt eine Preis-ID, wird jeder Kunde still auf „basic" gesetzt. Kein Log. | `webhook/route.ts:30` |
| 12 | Fehlt `NEXT_PUBLIC_APP_URL`, schickt Stripe den Kunden nach `http://localhost:3000`. | `checkout:88`, `private:61`, `probelauf:84`, `billing/portal:38` |
| 13 | `invoice.payment_failed` schreibt nur ins Log. Kein Plan-Entzug, keine Sperre, keine Mail. | `webhook/route.ts:165` |
| 14 | Keine Nachholung nach bezahlter Zahlung. Kein Cron, kein Abgleich. Beim Probelauf bucht der Webhook gar nichts. | kein `vercel.json` |

## 3. Routen, die Geld verbrennen

Kein `middleware.ts` im Projekt. Diese Routen prüfen weder Anmeldung noch Guthaben:

| Route | Was sie kostet |
|---|---|
| `app/api/ausstattung-nahaufnahme/route.ts:57` | Opus, 8 Bilder je Aufruf, **ohne Anmeldung**. Gerechnet mit `lib/apiCosts.ts:43`: ~600 €/Stunde je IP |
| `app/api/studio-eigen/verarbeiten/route.ts:55` | Gemini, `maxDuration = 120`, 1102 Zeilen ohne `getUser` |
| `app/api/studio-eigen/selbsttest/route.ts:22` | ein GET = ein Gemini-Bild |
| `app/api/scan-doc/route.ts:313` | zwei Opus-Läufe je Aufruf |
| `app/api/detect-equipment/route.ts:23` | Opus, bis 8 Bilder |

Guthaben wird einzig in `app/api/vehicles/route.ts:138` geprüft — **nach** allen Modellkosten.

## 4. Falsche Angaben im Inserat

| # | Befund | Beleg |
|---|---|---|
| 15 | **Jede erzeugte Beschreibung nennt eine falsche Leistung.** Schritt 3 rechnet PS in kW um und schickt die Zahl als `power`; die Route schreibt `${power} PS`. Aus 110 PS wird „81 PS" im Fließtext — während das Datenblatt daneben 110 PS zeigt. **nachgeprüft** | `step3/page.tsx:145` → `generate-description/route.ts:102` |
| 16 | „Einparkhilfe vorne+hinten" wird zu „Einparkhilfe hinten". Teilstring-Treffer über die ersten acht Zeichen. | `scan-doc/route.ts:494` |
| 17 | Schlüsselnummer AG (Pritsche/Pick-up) wird „SUV / Geländewagen" zugeordnet — gegen den eigenen Kommentar zwei Zeilen darüber. | `lib/aufbauZuordnen.ts:40` |
| 18 | `/api/ocr/scan-document` liefert mit Status 200 frei erfundene Fahrzeugdaten (BMW 320i, FIN, 75.000 km). Ruft zurzeit niemand auf. | `app/api/ocr/scan-document/route.ts:188` |

## 5. Der Kernfluss bricht

| # | Befund | Beleg |
|---|---|---|
| 19 | **Die Hälfte der Fotos erreicht das Inserat nie.** Nicht bearbeitete Fotos bleiben `blob:`-Adressen; `bildHochladen` reicht sie durch, Schritt 4 filtert sie weg. Bei 15 Fotos fehlen die 7 Innenraum- und Detailbilder. | `step2/page.tsx:1101`, `step4:842` |
| 20 | **„Zurück" in Schritt 2 löscht alle Fahrzeugdaten.** Schritt 1 liest `listing_step1` nicht; `entwurfNeu()` vergibt eine neue Nummer, die gebuchten Kosten verwaisen. | `step1/useEntwurf.ts:237-250` |
| 21 | **Ein einziger Gemini-Aufruf je Foto, keine Wiederholung, Rückfall abgeschaltet.** `/weg` meldet `gemini: true`, der Browser überspringt das eigene Freistellen — der Server läuft aber im Maskenweg. Bei 429 oder Zeitlimit: 503 und „bitte nochmal", was nichts bringt. | `studio-eigen/weg/route.ts:14`, `geminiFreisteller.ts:243` |
| 22 | Das Zeitbudget je Foto (45+35+45 s) liegt über `maxDuration = 120`. | `verarbeiten:23` |
| 23 | Tab zu = alle fertigen Studiobilder weg, Gemini aber bezahlt. Die Kostenzeilen bleiben herrenlos in `api_costs`. | `step2:1006-1051`, `verarbeiten:470` |
| 24 | **Das Wasserzeichen „2Fast4Sale" ist voreingestellt AN.** Ohne hinterlegten Firmennamen steht unser Name über den unteren 7 % jedes Händlerfotos — genau über Rädern und Bodenschatten. mobile.de und AutoScout24 weisen das zurück. | `step2:329`, `VehicleTools.tsx:270` |
| 25 | „Scheiben säubern" wird als Studio-Zusatzbild abgerechnet, ohne dass es vorher angezeigt wird. | `api/scheiben/route.ts:36`, `usageBilling.ts:178` |
| 26 | Die eigenen Kosten je Studiofoto sind etwa halbiert erfasst: zwei Gemini-Aufrufe, nur einer gebucht. Die Deckungsbeitragsrechnung hinter den 7,50 € rechnet mit der falschen Hälfte. | `lib/studio/geminiSchatten.ts` |
| 27 | Die Ausstattungserkennung bekommt nur die ersten drei Fotos — die Außenaufnahmen, auf denen nichts zu finden ist. | `step2:526` gegen `detect-equipment:229` |
| 28 | Der im Onboarding gewählte Hintergrund wirkt nicht: geschrieben nach `profiles.default_background`, gelesen aus drei localStorage-Schlüsseln. | `onboarding:73` vs. `step2:650` |
| 29 | **Es gibt keine Freigabe mit Original und Ergebnis nebeneinander.** Nur ein globaler Umschalter und eine Lightbox. Die Mängelquittung erscheint nur im Mal-Weg, der nicht läuft. | `step2:1458`, `:951` |

## 6. Recht

| # | Befund | Beleg |
|---|---|---|
| 30 | **Erfundene Adresse auf der Kontaktseite:** `'Musterstraße 1\n10115 Berlin'`. Keine Lücke, sondern eine falsche Pflichtangabe — § 5 UWG, von Mitbewerbern abmahnbar. | `app/kontakt/page.tsx:75` |
| 31 | Impressum ohne ladungsfähige Anschrift. | `app/impressum/page.tsx:41-51` |
| 32 | Sichtbare Platzhalter `[Straße, PLZ, Stadt]` in Datenschutz und AGB, dazu `[Stadt des Unternehmenssitzes]` als Gerichtsstand und ein „⚠️ PLATZHALTER"-Kommentar im ausgelieferten Text. | `datenschutz:36`, `agb:35`, `agb:214` |
| 33 | **Privatkunden werden ausdrücklich beworben**, die Widerrufsbelehrung ist unvollständig (kein Muster-Formular, keine Empfängeranschrift). Ohne korrekte Belehrung läuft die Frist nicht an: Widerruf bis 12 Monate und 14 Tage später. | `register:172`, `pricing:475`, `agb:131-146` |
| 34 | Der Widerrufs-Verzicht wird nur beim Einzelinserat serverseitig geprüft, nicht beim Abo und nicht beim Probelauf. | `checkout/private:28` vs. `checkout/route.ts`, `probelauf` |
| 35 | **Kein AVV nach Art. 28 DSGVO.** Der Händler ist Verantwortlicher für die Halterdaten, 2Fast4Sale sein Auftragsverarbeiter. Ohne AVV verstoßen beide. Jeder Händler mit Datenschutzbeauftragtem sagt ab. | `lib/kostenmodell.ts:98` kennt den Posten |
| 36 | Resend (USA) ist Empfänger, steht nicht in der Datenschutzerklärung. Kein Abschnitt zur Drittlandsübermittlung. | `lib/email.ts:14`, `datenschutz:78-112` |
| 37 | Rechnungen gehen ohne § 14 UStG-Pflichtangaben raus (nur `console.warn`). Die Rechnungsnummer ist nicht fortlaufend. Das PDF nennt den § 19-Hinweis nicht, die HTML-Mail weist dafür „Umsatzsteuer 0 %" aus. | `lib/email.ts:78`, `credits/fulfill:121`, `lib/rechnung.ts:255,413` |
| 38 | AGB versprechen Direktexport zu mobile.de und AutoScout24 ohne Vorbehalt — die Website sagt „in Vorbereitung". | `agb:49` vs. `page.tsx:73` |
| 39 | „182 Marken und 2.664 Modelle — direkt von mobile.de" suggeriert eine Partnerschaft, die es nicht gibt. | `ueber-uns:83` |
| 40 | Der Beta-Kasten im Impressum verspricht die Anschrift „ab Oktober 2026" — zwei Monate überfällig. AGB und Datenschutz tragen „Stand: Juni 2026". | `impressum:34`, `agb:29`, `datenschutz:28` |

## 7. Betrieb

| # | Befund | Beleg |
|---|---|---|
| 41 | **`BAUZAUN_SCHLUESSEL` steht noch in Vercel** — jeder Besucher sieht 503. Der eigene Keks gilt 90 Tage, deshalb fällt es nicht auf. | `proxy.ts:107`, `lib/bauzaun.ts:61` |
| 42 | **`robots.txt` und `sitemap.xml` liefern seit über 24 h 503 mit HTML-Inhalt**, ohne `Retry-After`. Das wirft die Domain aus dem Google-Index. | live gemessen, `age: 88899` |
| 43 | **Migration 027 fehlt in der Datenbank.** `/api/maengel-quittung` wirft 500, der Händler kann die Mängelübernahme nicht quittieren — und nichts hält ihn auf. Alle 12 Tabellen und Spalten sonst geprüft: keine weitere Lücke. | `027_maengel_quittungen.sql` |
| 44 | **Keine Fehlerüberwachung.** Kein Sentry, kein Log-Drain, kein Cron. Wirft nachts eine Route 500, merkt es nur der Kunde. | `package.json` |
| 45 | **Der OCR-Rohtext des Fahrzeugscheins geht ins Vercel-Log** — 300 und 500 Zeichen, mit FIN, Kennzeichen und je nach Dokument Halterdaten. In keiner Datenschutzerklärung. | `scan-doc/route.ts:349, :352` |
| 46 | `next.config.ts:19` hat `ignoreBuildErrors: true`. Der Build sagt wörtlich `Skipping validation of types`. | |
| 47 | Auf dem Handy (360 px) verdeckt das Cookie-Banner Impressum, Datenschutz und AGB, und die Seite scrollt nicht. Kein Schließen-Knopf. | live gemessen |
| 48 | Keine eigene 404- und keine Fehlerseite. Der Besucher bekommt Nexts englisches „This page could not be found". | `app/not-found.tsx` fehlt |
| 49 | Die Ratenbegrenzung steht in einer `Map` im Arbeitsspeicher — auf Vercel hat jede Instanz ihre eigene. `'/api/auth'` begrenzt eine Route, die es nicht gibt. | `proxy.ts:7, :10` |
| 50 | `jspdf`, `html2canvas`, `@fal-ai/client`, `openai`, `@stripe/stripe-js`, `@fontsource/inter` werden nirgends importiert. `jspdf` schleppt die einzige High-Lücke mit (`dompurify`). | `npm audit --omit=dev` |

---

## Was zuerst

**Ohne diese sieben darf kein Geld fließen:**

1. `revoke execute` auf `increment_listing_credits`, `consume_listing_credit`, `kosten_zuordnen`
2. `update_own_profile` streichen, `is_admin` und `listing_credits` aus dem Browser nehmen
3. Storage-Bucket auf `public: false`, Leserichtlinie auf den eigenen Ordner, signierte URLs
4. `webhook/route.ts:79` reparieren und den `switch` in ein `try/catch` legen
5. Anmeldung und Guthabenprüfung vor jede Modellroute
6. Anschrift in Impressum, Datenschutz, AGB; `Musterstraße 1` löschen
7. Entweder Privatkunden raus, oder vollständige Widerrufsbelehrung samt Muster-Formular

**Dann erst, damit der erste Händler kein falsches Inserat bekommt:**

8. PS-Umrechnung in `step3:145` entfernen
9. blob-Fotos vor dem Hochladen in Data-URLs wandeln
10. Wasserzeichen-Voreinstellung auf AUS
11. Migration 027 einspielen
12. OCR-Logzeilen löschen
13. `BAUZAUN_SCHLUESSEL` in Vercel löschen — zuletzt, nicht zuerst

---

## 8. Versprechen, die der Code nicht hält

Die Startseite ist weitgehend sauber nachgezogen — die Nebenseiten nicht.
Die mit **nachgeprüft** markierten habe ich selbst gegengelesen.

| # | Behauptung | Wirklichkeit | Beleg |
|---|---|---|---|
| 51 | „Für die Ausstattungserkennung gehen bis zu **drei** Fotos an den KI-Anbieter." | `const HOECHSTENS = 8;` — es sind acht. Die eigene Datenschutzerklärung sagt richtig „bis zu acht". Die Startseite widerspricht dem eigenen Rechtstext. **nachgeprüft** | `app/page.tsx:156` gegen `detect-equipment/route.ts:47` |
| 52 | „**7 Tage kostenlos** · keine Kreditkarte nötig" | `trial_period_days: 1` und `payment_method_types: ['card']`. Ein Tag, Karte Pflicht. **nachgeprüft** | `auth/register/page.tsx:155` gegen `checkout/route.ts:93-96` |
| 53 | Login-Seite: „Direkt auf mobile.de & AutoScout24" | `MOBILEDE_TRANSFER`/`AS24_TRANSFER` sind `false`, `zugangWaehlen()` gibt `null`. Die Login-Seite ist über den Bauzaun hinweg offen, wird also gelesen. | `auth/login/page.tsx:105` gegen `lib/portalZugang.ts:256-259` |
| 54 | `/backgrounds/HERKUNFT.md` wird öffentlich ausgeliefert und behauptet „Die Bilder unter `raum/` sind **eigene Renders** … aus `tools/raum_render.py` (Blender)" | Die Blender-Räume sind am 22.12.2026 gelöscht, die heutigen sechs kommen von Gemini. Die Datei nennt zusätzlich eine ambientCG-Lizenz, die auf keine heutige Datei zutrifft. **nachgeprüft** | `public/backgrounds/HERKUNFT.md:3-8` gegen `raum/LIESMICH.md:3-12` |
| 55 | „in einen **selbst gerenderten** Showroom gesetzt" | dieselbe Sache; auf der Startseite korrigiert, auf der Feature-Seite nicht | `features/page.tsx:53` |
| 56 | **Drei Funktionen werden als Paketvorteil verkauft und sind nirgends gesperrt:** Firmen-Wasserzeichen (`localStorage`, keine Planprüfung), Statistiken (149 Zeilen ohne Planabfrage), eigener Showroom (nur Host-Prüfung der URL). Wer dafür auf Paket M wechselt, zahlt für nichts. **nachgeprüft** | `pricing:75,681-683`, `abo:60,75`, `page.tsx:116,118` gegen `step2:330`, `analytics/page.tsx`, `verarbeiten:43-52` |
| 57 | „Fotos je Inserat gesamt: 20 / 20 / 30 / 45 / 60" | `const FOTO_OBERGRENZE = 60;`, in `:417` ohne Fallunterscheidung. Alle bekommen 60. **nachgeprüft** | `pricing:673` gegen `step2:37,417` |
| 58 | „Schlechte Fotos werden gemeldet" / „Misslungene Freistellungen werden gemeldet" / „Kein Fahrzeug auf dem Foto: keine Bearbeitung" | `fahrzeugKastenFinden()` und `freistellGuete()` liegen im `else if (vorab)`-Zweig — nur im Rückfall ohne Gemini. Im laufenden Maskenweg prüft niemand. | `page.tsx:355`, `features:78-79` gegen `verarbeiten:633-635,657,666` |
| 59 | „Alle Bilder sind unbearbeitete Ergebnisse aus der Anwendung." | Es gibt keine Bilder. `public/beispiele/` existiert nicht; der Satz steht außerhalb der Leer-Verzweigung und wird trotzdem gerendert. | `beispiele/page.tsx:104` |
| 60 | „133 Ausstattungsmerkmale, gegen beide Portale geprüft" | 134 gezählt. Und 96 gehen an beide, 1 nur AS24, 11 nur mobile.de, **25 an keines**. | `ueber-uns:83` gegen `lib/ausstattungPortale.ts:13-18` |
| 61 | „in 2 Minuten" / „auf 2 Minuten reduziert" / „Zwei Stunden pro Fahrzeug" | Keine dieser Zahlen ist gemessen. Gemessen ist: 17–33 s je Foto, bei 15 Studio-Bildern allein 4 bis 8 Minuten. `step3:38-41` hält selbst fest: „Keine Dauer wird versprochen." | `login:99`, `ueber-uns:73,76` gegen `components/Features.tsx:28-29` |
| 62 | Kontaktseite bewirbt „Enterprise-Lösung … White-Label, API-Zugang, dedizierter Support" und „Enterprise: < 4 Stunden" | Es gibt drei Pakete, kein Enterprise. `pricing:28-31` schreibt selbst: „nichts davon existiert". | `kontakt/page.tsx:76,95-97` gegen `lib/preismodell.ts:242-246` |
| 63 | „9 Features, komplett automatisiert" | Das `FEATURES`-Array hat sechs Einträge, zwei Punkte davon „in Vorbereitung". | `features/page.tsx:183` gegen `:34-138` |
| 64 | „Meist gewählt" / „Beliebt" auf der Dashboard-Preisseite | Null Kunden. Auf der Startseite ist genau dieses Abzeichen schon entfernt (`page.tsx:127` setzt `beliebt: false`) — im Dashboard steht es wieder. | `pricing:78`, `abo:68` |
| 65 | Über-uns: „2fast4sale ist noch nicht gestartet … Start geplant für Oktober 2026" | Oktober ist vorbei, der Verkauf ist scharf. Dieselbe Seite wechselt zwischen „Wir bauen Tools" und „Ich baue es allein". | `ueber-uns:53-54,81,83,97,111` |

**Was sauber ist, und das ist belegt:** Keine erfundenen Erfahrungsberichte, keine erfundenen Händlernamen, keine fremden Kundenlogos. Die früheren „34k+ Inserate" und „98 % Zufriedenheit" sind nachweislich entfernt. Kein Fremdbild auf irgendeiner öffentlichen Seite — der alte Fall mit dem Bild vom mobile.de-CDN ist bereinigt. 182 Marken und 2.664 Modelle stimmen, nachgezählt. Alle Preise auf allen Seiten stimmen mit `lib/preismodell.ts` überein.

**Offen und nirgends dokumentiert:** Für `showroom_01` bis `showroom_06` steht in keinem Commit und keiner Datei, mit welchem Werkzeug und auf welcher Grundlage sie entstanden sind. `HERKUNFT.md` beschreibt noch die gelöschten Blender-Räume. Auf eine Lizenzfrage von außen gibt es damit keine Antwort im Projekt.
