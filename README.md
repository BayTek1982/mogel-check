# Bayazit Mogel-Check

Web-App gegen Mogelpackungen: https://mogel.kompassapps.de

Barcode scannen oder Namen suchen und sehen, wie sich Füllmenge, Preis, Grundpreis und Zutaten verändert haben.

| Datei | Inhalt |
|---|---|
| `logik.js` | Rechenlogik: Mengen lesen, Prüfziffer, Verläufe, Zutatenvergleich |
| `app.js` | Oberfläche, Speicher, Datenabruf, Scanner |
| `stil.css` | Aussehen (Kompass Dark), Farben stehen in `index.html` |
| `sw.js` | Offline-Speicher. Bei jeder Änderung die Nummer in `CACHE` und hinter `?v=` in `index.html` gemeinsam erhöhen |

Wichtig zu wissen:
- Open Food Facts erlaubt 15 Produktabfragen pro Minute. Darum lädt der Verlauf langsam nach (`TEMPO` in `app.js`). Nicht beschleunigen, sonst werden Abfragen abgelehnt.
- Eigene Einträge liegen nur im Browser (`own_`, `eigen_`, `merk`). `rv_` und `p_` sind nachladbar.
- Neue Datenquellen müssen in die Sicherheitsregel (CSP) in `index.html`.
- Daten: Open Food Facts, Open Beauty Facts, Open Products Facts, Open Pet Food Facts, Open Prices (Lizenz ODbL).
- Barcode-Scanner: html5-qrcode 2.3.8 (Apache-2.0). Schrift: JetBrains Mono (OFL).
