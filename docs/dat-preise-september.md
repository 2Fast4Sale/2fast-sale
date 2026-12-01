# Die DAT-Preise, durchgerechnet

Grundlage: Mail von Sebastian Weiermann (DAT) vom 22.09.2026.
Durchgerechnet am 01.12.2026. **Die Mail ist über zwei Monate alt —
bevor du etwas unterschreibst, lässt du dir die Zahlen bestätigen.**

---

## Was in der Mail wirklich steht

Drei Wege, nicht einer. Das ist der Punkt, den man beim ersten Lesen
übersieht, weil der dritte die Zahlen enthält.

| Weg | Was er kostet | Bedingung |
|---|---|---|
| 1. API-Datenpunkte als Schnittstellenpartner | „individuell, je nach Volumen" — keine Zahl genannt | Verhandlung |
| **2. Der Händler hat selbst eine DAT-Lizenz** | **nichts** | Kunde hat SilverDAT |
| 3. Bronze-Schnittstellenpartnerschaft | 950 € einmalig + 354 €/Monat | — |

Weg 3 im Wortlaut: *„Zusätzlich zu der SilverDAT 3 Lizenz für 154,00 €
+1,85 € würde eine Bronze Schnittstellenpartnerschaft 200,00 €
monatlich, zzgl. eines Schnittstellenworkshop (4 Tage) für 950,00 €
kosten."*

---

## Weg 3, durchgerechnet

Deckungsbeitrag je Inserat nach dem eigenen Preismodell
(`lib/preismodell.ts`): 7,50 € minus 2,32 € Bilder, 0,07 € Text,
0,36 € Stripe = **4,75 € übrig**.

| | |
|---|---|
| Fester Monatsbetrag | 200 € Bronze + 154 € SilverDAT = **354 €** |
| Einmalig | **950 €** Workshop (4 Tage) |
| Erstes Jahr | 950 + 12 × 354 = **5.198 €** |
| Break-even je Monat | 354 ÷ 4,75 = **75 Inserate** |

**75 Inserate im Monat, bevor der erste Euro bei dir bleibt.** Das sind
bei 20 Inseraten je Händler vier zahlende Händler — nur um die DAT zu
bezahlen. Du hast heute null.

### Die Zahl, die du nicht kennst

**Was ist „+1,85 €"?** Aus der Mail geht es nicht hervor. Zwei
Lesarten:

- **Je Monat oder je Nutzer:** dann stimmt die Rechnung oben.
- **Je Abruf:** dann fallen von 4,75 € noch einmal 1,85 € weg, der
  Deckungsbeitrag sinkt auf 2,90 €, und der Break-even steigt auf
  **122 Inserate im Monat**.

Der Unterschied ist Faktor 1,6. **Das ist die erste Frage in der Mail,
nicht die letzte.** Nicht ableiten, nachfragen — dieselbe Regel wie bei
den Fahrzeugdaten.

---

## Weg 2 kostet nichts — und er steht als zweiter Punkt in derselben Mail

*„Wenn der Dritte, also Ihr Kunde / der Händler selbst eine DAT-Lizenz
besitzt, können Sie Ihr System anbieten."*

Keine Partnerschaft, kein Workshop, kein Monatsbetrag. Der Händler
zahlt seine Lizenz ohnehin, du hängst dich dran.

Damit ist die Preisangst für den Start gegenstandslos: **Du musst gar
nichts bezahlen, solange deine Kunden eine Lizenz haben.** Ob sie eine
haben, weißt du nach fünf Telefonaten.

---

## Der Satz, der wirklich gefährlich ist

Er steht direkt hinter Weg 2 und hat mit Geld nichts zu tun:

> *„Allerdings ist in der SilverDAT 3 bereits eine Schnittstelle zu
> allen Fahrzeugbörsen vorhanden."*

Das heißt: **Ein Händler mit SilverDAT kann schon heute zu mobile.de
und AutoScout24 übertragen.** Die Datenübertragung, an der hier
monatelang gebaut wurde, ist bei genau den Händlern, die DAT-Daten
hätten, bereits im Produkt enthalten.

Dazu der erste Absatz:

> *„Die DAT achtet … darauf, dass sich die Funktionen ihrer Anwendung
> nicht mit unserem Produkt SilverDAT 3 PRO überschneiden."*

Sie dürfen dich ablehnen, wenn du zu nah an ihr Produkt kommst. Ein
Werkzeug, das Fahrzeugdaten holt und an Börsen überträgt, **ist**
SilverDAT.

### Was daraus folgt

Der Teil von 2Fast4Sale, den SilverDAT nicht hat, ist das **Fotostudio**
— freistellen, in die Halle stellen, Händlerschild, und die Prüfung,
was die Bearbeitung entfernt oder dazugemalt hat. Das ist kein
Zusatzmerkmal, das ist der Unterschied.

Bei den Händlergesprächen entscheidet sich damit nicht „wollen Sie
Fahrzeugdaten", sondern: **„Wer macht bei Ihnen die Fotos, und was
kostet Sie das?"**

---

## Reihenfolge

1. **Fünf Händler anrufen.** Erste Frage: „Haben Sie SilverDAT oder
   Schwacke?" Sagen drei von fünf ja, ist Weg 2 der Weg und die DAT
   kostet dich nichts. Sagen drei von fünf nein, brauchst du die
   DAT-Daten überhaupt nicht — dann tippen die Händler die Ausstattung
   ohnehin ab, und die Fahrzeugmappe reicht (Test 1 bestanden, rund
   2 Cent je Inserat).
2. **Erst danach die Rückfrage an Weiermann**, und zwar nur diese
   zwei Sätze: Was ist „+1,85 €", je Abruf oder je Monat? Und: Gilt
   Weg 2 auch, wenn mein System die Daten nur anzeigt und der Händler
   sie selbst bestätigt?
3. **Bronze erst, wenn 75 Inserate im Monat gesichert sind.** Nicht
   vorher. 950 € Workshop für ein Produkt ohne Kunden ist das
   Gegenteil von dem, was du dir leisten kannst.
