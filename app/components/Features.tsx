'use client';

import {
  Zap,
  Layers,
  BarChart3,
  Clock,
  Shield,
  TrendingUp,
} from 'lucide-react';
import './features.css';

export default function Features() {
  /*
   * ── Jede Zeile hier ist gegen den Code geprueft, 05.12.2026 ──────
   *
   * Vorher standen hier sechs Versprechen, von denen fuenf nicht
   * stimmten:
   *
   *   "Alle Daten automatisch erfasst"     Die Felder C.1.1 bis C.1.3
   *                                        des Fahrzeugscheins sind
   *                                        Name und Anschrift des
   *                                        Halters. Die werden
   *                                        ABSICHTLICH nicht
   *                                        uebernommen. "Alle" war
   *                                        falsch -- und das Gegenteil
   *                                        ist das Argument.
   *   "Freisteller in Millisekunden"       Gemessen 17 bis 33 Sekunden
   *                                        je Foto. Faktor tausend.
   *   "3 Premium-Hintergruende"            Die Zahl stand auch da, als
   *                                        es 21 waren. Sie wurde nie
   *                                        nachgezogen, also steht
   *                                        jetzt keine mehr.
   *   "AutoScout24, eBay Motors ... mit    eBay Motors kommt im ganzen
   *   einem Klick"                         Code nicht vor. Der
   *                                        Direktversand an die Portale
   *                                        ist ueber MOBILEDE_TRANSFER
   *                                        und AS24_TRANSFER
   *                                        abgeschaltet, bis die
   *                                        Freigaben schriftlich da
   *                                        sind. "Ein Klick" gibt es
   *                                        nicht.
   *   "99.9% Uptime"                       Nirgends gemessen, und
   *                                        Paragraf 9 der eigenen AGB
   *                                        sagt 99 %. Die Startseite
   *                                        versprach mehr als der
   *                                        Vertrag.
   *
   * Der Haendler haftet fuer sein Inserat. Wer ihm auf der Startseite
   * etwas verspricht, das die Software nicht kann, hat den Kunden
   * schon verloren, bevor der erste Fehler auffaellt.
   *
   * Regel fuer jede neue Zeile hier: Es muss eine Stelle im Code oder
   * eine Messung geben, auf die man zeigen kann.
   */
  const features = [
    {
      icon: <Zap size={32} />,
      title: 'Fahrzeugschein auslesen',
      description: 'Schein fotografieren, die Felder stehen im Formular. Name und Anschrift des Halters werden nicht übernommen.',
    },
    {
      icon: <Layers size={32} />,
      title: 'Freistellen statt neu malen',
      description: 'Das Fahrzeug wird aus deinem Foto ausgeschnitten. Kein Kratzer verschwindet, kein Schaden wird wegretuschiert.',
    },
    {
      icon: <BarChart3 size={32} />,
      title: 'Showroom-Hintergrund',
      description: 'Dein Auto steht in einer Halle statt auf dem Hof, mit deinem Händlerschild im Bild.',
    },
    {
      icon: <Clock size={32} />,
      title: 'Vorschau für die Portale',
      description: 'Du siehst dein Inserat so, wie es bei mobile.de und AutoScout24 aussieht, und kopierst es hinüber.',
    },
    {
      icon: <Shield size={32} />,
      title: 'Datenschutz',
      description: 'Kennzeichen werden abgedeckt, Halterdaten nicht gespeichert, Übertragung verschlüsselt.',
    },
    {
      icon: <TrendingUp size={32} />,
      title: 'Was auf dem Foto ist, bleibt drauf',
      description: 'Jedes Studiobild wird gegen das Original geprüft und die Liste der Mängel angezeigt. Du entscheidest, ob sie stimmt.',
    },
  ];

  return (
    <section id="features" className="features">
      <div className="features-container">
        <div className="section-header">
          <h2>Was Sie bekommen</h2>
          <p>Alles was Sie für professionelle Fahrzeug-Inserate brauchen</p>
        </div>

        <div className="features-grid">
          {features.map((feature, idx) => (
            <div key={idx} className="feature-card">
              <div className="feature-icon">{feature.icon}</div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
