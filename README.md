# PSN Gratis-Checkout

Userscript für **Tampermonkey** oder **Violentmonkey**. Es läuft nur im eigenen, bereits angemeldeten Browser-Tab und schließt den PlayStation-Store-Warenkorb ab, **wenn alles darin kostenlos ist**.

Die Installation erfolgt aus der Rohdatei:

`https://raw.githubusercontent.com/Robfreak/psn-free-checkout/main/psn-free-checkout.user.js`

## Warnung

Automatisierte Käufe können gegen die Nutzungsbedingungen von Sony Interactive Entertainment / PlayStation Network verstoßen und das Konto gefährden. Dieses Skript ist nur für den eigenen Account gedacht. Die Nutzung erfolgt auf eigenes Risiko.

Das Skript kauft nichts, solange der Auto-Modus aus ist. Nach der Installation bleibt der Auto-Modus **aus**, bis **Start** gedrückt wird.

## Installation

1. Tampermonkey oder Violentmonkey im Browser installieren.
2. Die Datei `psn-free-checkout.user.js` über die Roh-URL öffnen und die Installation bestätigen.
3. `https://store.playstation.com` öffnen und mit dem eigenen PlayStation-Konto anmelden.
4. Kostenlose Artikel mit den gewohnten Store-Funktionen in den Warenkorb legen.
5. Im schwebenden Panel **Start** drücken.

Aktualisierungen kommen über `@downloadURL` / `@updateURL` von derselben Roh-URL.

## Bedienung

Das Panel ist standardmäßig auf Deutsch. **EN** schaltet die Oberfläche um.

- **Start / Stopp** — Auto-Modus ein oder aus
- **Status** — aus, laufend oder pausiert mit Grund
- **Intervall** — Standard 20 Sekunden, mindestens 15 Sekunden. Der tatsächliche Abstand schwankt etwas (bei 20 s etwa 17–25 s).
- **Max. Käufe** — Standard 50 abgeschlossene Gratis-Checkouts pro Browser-Sitzung
- **Gratis-Checkouts** — Zähler der Sitzung
- **Letzte Summe** — zuletzt gelesener Warenkorb- oder Bestellbetrag
- **Protokoll** — die letzten etwa 20 Einträge

Einstellungen liegen in `GM_setValue` und zusätzlich unter dem localStorage-Schlüssel `psn-free-checkout-v1`.

Ablauf, grob alle 20 Sekunden:

1. Leerer Warenkorb: überspringen, Auto-Modus bleibt an.
2. Warenkorb und Summe im Seiten-DOM lesen.
3. Nur wenn die Summe genau 0 ist **und** jeder Artikel 0 bzw. kostenlos ist, die vorhandene Store-Schaltfläche klicken.
4. Danke-Seite erkennen, Zähler erhöhen, zurück zum Warenkorb.

Der Warenkorb der Web-Kasse liegt auf `https://checkout.playstation.com/cart` (ältere und vereinheitlichte Pfade wie `/unified/cart` sind über denselben Host abgedeckt). Das Skript navigiert dorthin oder klickt die sichtbare Warenkorb-Schaltfläche. Es arbeitet nur mit dem DOM der eigenen Sitzung.

## Die 0-€-Sperre

Ein Kauf wird nur bestätigt, wenn beides gilt:

- die gelesene Summe ist genau 0
- jeder einzelne Artikel ist genau 0 oder eine erkannte Gratis-Bezeichnung

Als kostenlos gelten unter anderem `0,00 €`, `€0.00`, `Free`, `Kostenlos`, `Gratis`, `Inbegriffen`, `Enthalten` und `Included`.

Sofortiger Abbruch und Pause des Auto-Modus, wenn:

- die Summe oder ein Artikelpreis nicht sicher gelesen werden kann
- die Summe oder ein Artikel größer als 0 ist, zum Beispiel `0,01 €`
- ein Betrag negativ ist
- der Warenkorb ein Abonnement erwähnt
- keine Artikelpreise gefunden werden

Vor dem Klick auf die Bestätigung wird der Warenkorb ein zweites Mal gelesen.

## Was das Skript nie tut

- keine NPSSO- oder Token-Verarbeitung
- kein Lesen von Cookies
- keine Aufrufe undokumentierter APIs
- keine eigenen Netzwerkanfragen und kein Versand von Daten
- kein Ausfüllen von Zahlungsdaten, Passwörtern oder 2FA
- kein Klick auf Guthaben aufladen, Zahlungsmethode hinzufügen oder Abonnements

Verlangt die Seite ein Passwort, eine Zahlungsmethode, eine Guthaben-Aufladung oder ein CAPTCHA, stoppt das Skript, schreibt den Grund ins Panel und kann `GM_notification` zeigen.

## Selektoren anpassen

Sony ändert Warenkorb und Kasse ohne Vorankündigung. Die Selektoren und Button-Texte stehen gesammelt in `src/selectors.ts`. Nach einer Änderung:

```bash
npm install
npm test
npm run build
```

Die gebaute Datei ist `psn-free-checkout.user.js` im Repo-Wurzelverzeichnis.

### Herkunft und Grenzen der Selektoren

Öffentlich geprüft (Dezember 2026), **nicht** an einer angemeldeten Kasse:

- Hosts: `store.playstation.com`, `checkout.playstation.com` mit Weiterleitung auf `/cart`
- Checkout-JavaScript: Klasse `confirm-purchase__button`, `data-testid` unter anderem `unified-cart-item-tile`, `unified-cart-items-list`, `item-price`, `item-tile-price__final`, `password-form`, `password-form__input`
- Sichtbare Texte aus dem öffentlichen Übersetzungskatalog der Kasse, Deutsch und Englisch: `Kauf bestätigen`, `Bestellen und bezahlen`, `Weiter zur Kasse`, `Confirm Purchase`, `Order & Pay`, `Continue to Checkout`, `Kostenlos`, `Free`
- Zusätzliche Fallback-Texte: `Bestellung aufgeben`, `Kaufen bestätigen`, `Place order`, `Zur Kasse`, `Checkout`

**Best-effort, nicht an einer angemeldeten Sitzung verifiziert:** die genaue Kombination aus Summe-Element, Warenkorb-Symbol im Store-Header und einem möglichen eingebetteten Kassen-iframe. Wenn die Summe nicht gelesen werden kann, bricht das Skript ab und pausiert.

Zum Nachziehen im Browser: Warenkorb öffnen, Element untersuchen, Selektor in `src/selectors.ts` ergänzen, neu bauen.

## Entwicklung

```bash
npm install
npm test
npm run build
npm run test:e2e
```

`npm run test:e2e` öffnet lokale HTML-Attrappen (`mock/free-cart.html`, `mock/paid-cart.html`). Ein kostenloser Warenkorb muss die Bestätigung auslösen, ein Warenkorb mit `0,01 €` muss abbrechen.

## Lizenz und Haftung

Nur für den eigenen, angemeldeten Browser. Keine Gewähr, dass Sony-Seiten unverändert bleiben. Nutzung auf eigenes Risiko, einschließlich möglicher Verstöße gegen die PlayStation-Nutzungsbedingungen.
