# PSN Gratis-Checkout

Userscript für **Tampermonkey** oder **Violentmonkey**. Es läuft nur im eigenen, bereits angemeldeten Browser-Tab und schließt den PlayStation-Store-Warenkorb ab, **wenn alles darin kostenlos ist**.

Die Installation erfolgt aus der Rohdatei:

`https://raw.githubusercontent.com/Robfreak/psn-free-checkout/main/psn-free-checkout.user.js`

Aktuelle Version: **1.4.1**

Das Skript funktioniert in **allen Regionen und Sprachen** des PlayStation Store (`store.playstation.com/<xx-yy>/…`), nicht nur in de-de. Geprüft wurde es bisher nur in einer angemeldeten de-DE-Sitzung.

## Warnung

Automatisierte Käufe können gegen die Nutzungsbedingungen von Sony Interactive Entertainment / PlayStation Network verstoßen und das Konto gefährden. Dieses Skript ist nur für den eigenen Account gedacht. Die Nutzung erfolgt auf eigenes Risiko.

Das Skript kauft nichts, solange der Auto-Modus aus ist. Nach der Installation bleibt der Auto-Modus **aus**, bis **Start** gedrückt wird.

## Installation

1. Tampermonkey oder Violentmonkey im Browser installieren.
2. Die Datei `psn-free-checkout.user.js` über die Roh-URL öffnen und die Installation bestätigen.
3. Unter Tampermonkey prüfen, dass das Skript auch in iframes laufen darf und für `checkout.playstation.com` erlaubt ist. Die Kasse liegt in einem iframe von `checkout.playstation.com`. Das Skript setzt `@match https://checkout.playstation.com/*`, kein `@noframes` und `@run-at document-idle`.
4. `https://store.playstation.com` öffnen und mit dem eigenen PlayStation-Konto anmelden.
5. Kostenlose Artikel mit den gewohnten Store-Funktionen in den Warenkorb legen.
6. Im schwebenden Panel **Start** drücken.

Aktualisierungen kommen über `@downloadURL` / `@updateURL` von derselben Roh-URL.

Die Adresse `https://checkout.playstation.com/unified/cart?...` als eigene Seite funktioniert nicht. Sie leitet auf eine Fehlerseite weiter. Der Warenkorb muss über die Schaltfläche in der Store-Kopfzeile geöffnet werden.

## Bedienung

Das Panel erscheint nur im obersten Fenster, auf `store.playstation.com` und auf der Bestellbestätigung von `checkout.playstation.com`. Standard ist Deutsch. **EN** schaltet die Oberfläche um.

- **Start / Stopp** — Auto-Modus ein oder aus
- **Status** — aus, laufend oder pausiert mit Grund
- **Intervall** — Standard 20 Sekunden, mindestens 15 Sekunden. Der tatsächliche Abstand schwankt etwas (bei 20 s etwa 17–25 s).
- **Max. Käufe** — Standard 1500 abgeschlossene Gratis-Checkouts pro Browser-Sitzung
- **Bestellungen** — Zähler der Sitzung
- **Letzte Bestellung** — zuletzt gezählte Auftragsnummer
- **Letzte Summe** — zuletzt gelesene Warenkorbsumme
- **Warenkorb-Fenster** — ob das Skript im Kassen-iframe innerhalb von 10 Sekunden nach dem Öffnen eine Meldung geschickt hat
- **Protokoll** — die letzten etwa 80 Einträge aus Store-Seite und iframe
- **Log kopieren** — kopiert das Protokoll in die Zwischenablage

Wenn das iframe nach 10 Sekunden keine Meldung schickt, zeigt das Panel:

`Script läuft nicht im Warenkorb-Fenster – in Tampermonkey prüfen, ob checkout.playstation.com erlaubt ist`

Jede Entscheidung steht zusätzlich in der Browser-Konsole mit dem Präfix `[PFC]`, zum Beispiel `[PFC] loaded in iframe https://checkout.playstation.com/unified/cart?...`.

Einstellungen, Protokoll und die iframe-Meldung liegen in `GM_setValue` / `GM_getValue`, damit Store-Seite und Kassen-iframe denselben Zustand sehen. Ohne diese APIs nutzt das Skript `localStorage`.

## Ablauf

Der Pfad `https://store.playstation.com/de-de/cart` ist nicht der Warenkorb. Er leitet auf `/de-de/pages/cart/` weiter, und diese Seite allein zeigt „nicht gefunden“. Der Warenkorb öffnet sich über die Schaltfläche in der Kopfzeile.

1. Im obersten Store-Fenster liest das Skript die Warenkorb-Schaltfläche. Bei gefülltem Warenkorb lautet die deutsche Beschriftung zum Beispiel `Du hast 10 Artikel in deinem Einkaufswagen.` Bei leerem Warenkorb steht dort nur `Einkaufswagen`.
2. Ist die Anzahl größer als 0 und noch kein Kassen-iframe offen, klickt das Skript diese Schaltfläche.
3. Der Klick öffnet das iframe `https://checkout.playstation.com/unified/cart?...`. Die Adresse des oberen Fensters wird dabei `/de-de/pages/cart/`. Die gesamte Kassenlogik läuft in diesem iframe.
4. Das iframe wartet bis zu 20 Sekunden auf die Artikelkacheln und die Summenzeile, prüft jeden Artikelpreis und nur die Summe in `payment-summary-total-line`. Die Zeile `Dein Guthaben` ist nicht die Bestellsumme.
5. Nur wenn Summe und jeder Artikel kostenlos sind, setzt das Skript das Pflichtkästchen `verification-oneCommerceSIEEWarnings` per Klick. Bleibt das Kästchen leer, klickt es zusätzlich die Beschriftung. Danach wartet es bis zu 5 Sekunden, bis die innere Schaltfläche in `confirm-purchase-button` aktiv ist, und klickt sie mit `click()`.
6. Die Bestätigung erscheint im oberen Fenster unter `/post-purchase/order-confirmation/<Nummer>`. Das Skript zählt jede Auftragsnummer einmal, schreibt sie ins Panel und geht nach kurzer Pause zurück in den Store.

Leerer Warenkorb: überspringen, Auto-Modus bleibt an.

### Anzeige „0“, obwohl etwas im Warenkorb ist (ab 1.4.0)

Manchmal zeigt die Kopfzeile 0 Artikel an, obwohl der Warenkorb gefüllt ist, oder die Warenkorb-Schaltfläche wird kurz nicht gefunden. Liest ein Durchlauf im Store-Fenster die Anzahl 0 oder kann sie nicht lesen, lädt das Skript die Seite neu und prüft nach dem Laden erneut. Im Protokoll steht dann `count 0 -> reload to recheck` bzw. `count unreadable -> reload to recheck`.

Vor dem Neuladen merkt sich das Skript in `sessionStorage` (`psn-free-checkout-zero-reload`), dass es gerade neu geladen hat. Direkt nach dem Neuladen wird eine 0 deshalb für diesen einen Durchlauf akzeptiert (`count 0 after reload -> trusted for this cycle`), damit keine Neulade-Schleife entsteht. Der nächste normale Durchlauf (etwa 20 Sekunden später) darf wieder neu laden. Eine Markierung, die älter als 60 Sekunden ist, wird ignoriert.

Neu geladen wird nur, wenn der Auto-Modus an ist, kein Kassen-iframe offen ist und kein Kauf gerade läuft. Ist `sessionStorage` nicht verfügbar, wird nicht neu geladen.

### Fehler im Warenkorb oder Warenkorb lädt nicht (ab 1.4.1)

Wird während des Öffnens ein weiterer Artikel in den Warenkorb gelegt, kann das Warenkorb-Fenster „Etwas ist schiefgelaufen“ anzeigen. Das Skript erkennt sichtbare Fehlermeldungen in vielen Sprachen (z. B. „Etwas ist schiefgelaufen“, „Something went wrong“, „Une erreur s'est produite“, 問題が発生しました), sichtbare Fehlerbereiche mit `data-testid` oder `data-qa` (z. B. `error-message`) sowie eine Weiterleitung auf `checkout.playstation.com/error`. Auch offene Shadow-DOM-Bereiche werden geprüft. Ausgeblendete Fehlermeldungen werden ignoriert.

Dasselbe gilt, wenn die Artikel im Warenkorb nach 20 Sekunden noch nicht geladen sind. Das Warenkorb-Fenster klickt dann nichts an und meldet den Fehler über denselben gemeinsamen Speicher wie die iframe-Meldung an das Store-Fenster. Dieses schließt das Warenkorb-Fenster, kehrt von `/pages/cart/` zur vorherigen Store-Seite zurück und lädt sie neu. Danach öffnet der normale Durchlauf den Warenkorb erneut und prüft alle Artikel noch einmal auf 0 €.

Wegen solcher Fehler wird höchstens alle 15 Sekunden neu geladen. Tritt vorher ein weiterer Fehler auf, wartet das Skript ohne zu klicken, bis diese Zeit vorbei ist. Erreicht die sofortige Benachrichtigung das Store-Fenster nicht, liest dessen nächster Durchlauf die gespeicherte Meldung. Für diese Neuladevorgänge gibt es eigene Markierungen, getrennt von der Markierung für die Anzeige „0“.

Das geschieht nur bei eingeschaltetem Auto-Modus. Nachdem „Bestellen und bezahlen“ geklickt wurde, unterbricht diese Funktion die Wartezeit auf die Bestellbestätigung nicht. Im Protokoll steht zum Beispiel `cart error detected: Etwas ist schiefgelaufen -> reload`.

## Die 0-€-Sperre

Ein Kauf wird nur bestätigt, wenn beides gilt:

- jeder Artikel ist kostenlos; die Summe wird zusätzlich geprüft, wenn der Warenkorb eine anzeigt (sie muss dann genau 0 sein). Zeigt der Warenkorb keine Summe, reicht die Prüfung aller Artikel (ab 1.3.0)
- jeder einzelne Artikelpreis in `item-price` bzw. `item-tile-price__final` ist genau 0 oder eine erkannte Gratis-Bezeichnung

Als kostenlos gelten ein Betrag von genau 0 in jeder Währung und jedem Format sowie die Gratis-Bezeichnungen der Store-Sprachen. Beispiele: `0,00 €`, `€0.00`, `$0.00`, `£0.00`, `¥0`, `0円`, `₩0`, `R$ 0,00`, `0,00 zł`, `0 kr`, `CHF 0.00`, `₹0.00`, `NT$0`, `HK$0.00`, `₺0,00`, `Free`, `Kostenlos`, `Gratis`, `Gratuit`, `Gratuito`, `Grátis`, `Darmowe`, `Бесплатно`, `無料`, `免費`, `免费`, `무료`, `Ücretsiz`, `Zdarma`, `Ingyenes`. Ein Betrag über 0 ist nie kostenlos, etwa `$0.99`, `0,99 €` oder `¥100`. Was nicht sicher gelesen werden kann, führt zum Abbruch.

Sofortiger Abbruch und Pause des Auto-Modus, wenn:

- die Summe oder ein Artikelpreis nicht sicher gelesen werden kann
- die Summe oder ein Artikel größer als 0 ist, zum Beispiel `0,01 €`
- ein Betrag negativ ist
- ein Artikel ein Abonnement ist
- keine Artikelpreise gefunden werden

Vor dem Klick auf die Bestätigung wird der Warenkorb erneut gelesen.

## Passwort, Zahlung, CAPTCHA

Version 1.0.0 hat fälschlich „Passwort benötigt“ gemeldet, weil sie allgemeinen Seitentext und versteckte Vorlagen gelesen hat. Seit 1.1.0 gilt ein Passwort-, Zahlungs- oder CAPTCHA-Stopp nur, wenn **nach** dem Kaufklick ein sichtbares Feld erscheint:

- ein sichtbares `input[type=password]`
- ein sichtbares Element, dessen `data-testid` `password` enthält
- ein sichtbares Formular zur Zahlungs- oder Karteneingabe
- ein sichtbares CAPTCHA

Allgemeiner Text wie „Passwort an Kasse“ und ausgeblendete Vorlagen lösen keinen Stopp aus. Das Skript füllt kein Passwort, keine Zahlungsdaten und keine 2FA aus.

## Was das Skript nie tut

- keine NPSSO- oder Token-Verarbeitung
- kein Lesen von Cookies
- keine Aufrufe undokumentierter APIs
- keine eigenen Netzwerkanfragen und kein Versand von Daten
- kein Ausfüllen von Zahlungsdaten, Passwörtern oder 2FA
- kein Klick auf Guthaben aufladen, Zahlungsmethode hinzufügen, Aktionscode oder Abonnements

## Selektoren anpassen

Die Selektoren stehen gesammelt in `src/selectors.ts`. Nach einer Änderung:

```bash
npm install
npm test
npm run build
```

Die gebaute Datei ist `psn-free-checkout.user.js` im Repo-Wurzelverzeichnis.

### Am 2026-12-29 in einer angemeldeten de-DE-Sitzung geprüft

- Kopfzeilen-Schaltfläche mit `aria-label` für den Warenkorb
- iframe `checkout.playstation.com/unified/cart`
- `data-testid="unified-cart-items-list"` und `unified-cart-item-tile`
- `item-price` und `item-tile-price__final`
- `payment-summary-total-line`, `payment-summary-line-label`, `payment-summary-line-value`
- Checkbox `input#verification-oneCommerceSIEEWarnings`
- Hülle `data-testid="confirm-purchase-button"` mit innerem `button[aria-label="Bestellen und bezahlen"]`
- Bestätigung: `data-qa="order-confirmation-greeting"`, `order-number-value`, `order-confirmation-screen`

Andere Sprachen und Store-Pfade `/xx-yy/` nutzen dieselben `data-testid`-Werte. Die Kaufschaltfläche wird primär über `confirm-purchase-button` (auch im Shadow DOM) gefunden; Beschriftungen in weiteren Sprachen sind nur ein Fallback. Die Warenkorb-Schaltfläche in der Kopfzeile wird über das Wort „Warenkorb“ in der jeweiligen Sprache erkannt, ersatzweise über ein `data-qa`/`data-testid` mit „cart“ in der Kopfzeile. Die Anzahl wird aus der Ziffer im Abzeichen oder in der `aria-label` gelesen. `@match` deckt `https://store.playstation.com/*` und `https://checkout.playstation.com/*` ab, also alle Regionen. Nach einer Bestellung geht das Skript über die `redirectUrl` oder den Locale-Pfad zurück in den Store; ist keine Locale bekannt, auf `https://store.playstation.com/`, das zur eigenen Region weiterleitet. Wenn Sony die Kasse ändert und ein Artikelpreis nicht mehr gelesen werden kann, bricht das Skript ab und pausiert. Eine fehlende Summenzeile allein führt seit 1.3.0 nicht mehr zum Abbruch.

## Entwicklung

```bash
npm install
npm test
npm run build
npm run test:e2e
```

Die Testhilfe lädt lokale Attrappen mit derselben iframe-Struktur. Das ausgelieferte Skript enthält keine `@match`-Zeilen für localhost. Die Attrappe eines kostenlosen Warenkorbs muss die Bestätigung auslösen, ein Warenkorb mit `0,01 €` muss abbrechen. Versteckte Passwortfelder auf der Attrappe dürfen keinen Passwort-Stopp auslösen.

## Lizenz und Haftung

Nur für den eigenen, angemeldeten Browser. Keine Gewähr, dass Sony-Seiten unverändert bleiben. Nutzung auf eigenes Risiko, einschließlich möglicher Verstöße gegen die PlayStation-Nutzungsbedingungen.
