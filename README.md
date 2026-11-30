# شبكة أولاد كشيش – SAS Plus

Verwaltung von Mitgliedern, Türmen, Zahlungen und Tickets. Die App läuft als **Cloudflare Worker**:
derselbe Worker liefert die Oberfläche aus und stellt die Schnittstelle `/api` bereit. Die Daten liegen in
einer **Cloudflare-D1-Datenbank**.

## So funktioniert die Datenspeicherung

- **Login und Rechte prüft der Server.** Passwörter der Mitarbeiter liegen nur verschlüsselt (PBKDF2) in der Datenbank
  und kommen nie im Browser an. Nach 10 falschen Versuchen ist ein Benutzername 15 Minuten gesperrt.
- **Automatische Synchronisation:** Jede Änderung wird etwa eine Sekunde später hochgeladen. Änderungen anderer Geräte
  holt die App alle 15 Sekunden, beim Zurückkehren ins Fenster und sobald wieder Internet da ist.
- **Ohne Internet weiterarbeiten:** Alle Daten bleiben zusätzlich im Browser gespeichert. Fällt das Internet aus,
  sammelt die App die Änderungen und lädt sie später hoch. Die Anzeige unten links zeigt den Stand
  („محفوظ على الخادم“ = gespeichert, „بدون إنترنت“ = wartet). Zum **Anmelden** braucht man Internet.
- **Gleichzeitige Änderungen:** Ändern zwei Geräte denselben Datensatz, gilt die zuletzt hochgeladene Änderung.
  Doppelte Beleg- und Ticketnummern vergibt der Server automatisch neu.
- **Rechte (vom Server erzwungen):**
  | | Admin | Buchhalter | Techniker |
  |---|---|---|---|
  | Mitglieder anlegen/ändern | ✓ | ✓ | ✓ |
  | Mitglieder löschen, Belege löschen | ✓ | – | – |
  | Schulden kassieren (mit Beleg) | ✓ | ✓ | ✓ |
  | Schulden ändern oder erlassen | ✓ | – | – |
  | Anbieter und Türme | ✓ | ✓ | – |
  | Einstellungen, Mitarbeiter | ✓ | – | – |
  | Ausgaben erfassen/ändern | ✓ | ✓ | – |
  | Ausgaben löschen | ✓ | – | – |
  | Kunden archivieren, Ratenpläne, Protokoll | ✓ | – | – |
  | Paketpreise ändern | ✓ | ✓ | – |

## Als App installieren

| Gerät | So geht's |
|---|---|
| **Android** | Adresse in **Chrome** öffnen → Knopf **„تثبيت التطبيق“** oben in der App (oder Chrome-Menü ⋮ → *App installieren*). |
| **iPhone / iPad** | Adresse in **Safari** öffnen → Teilen-Symbol → **„Zum Home-Bildschirm“** → *Hinzufügen*. |
| **Windows** | Entweder in **Edge/Chrome** auf „تثبيت التطبيق“ klicken, oder den Installer `AwladKushish-Setup-x.y.z.exe` aus den GitHub-Releases ausführen (Workflow *Build Windows App*). |

Die installierte App startet ohne Browserleiste, hat ein eigenes Symbol, öffnet sich auch ohne Internet
(mit den zuletzt gespeicherten Daten) und aktualisiert sich bei jedem Deploy automatisch.
Der Windows-Installer ist eine Electron-Hülle (`desktop/`) um dieselbe Adresse.

## Bedienung

- **Startseite (einfacher Modus):** Begrüßung nach Tageszeit mit Datum, daneben „أضف مشتركاً“. Darunter die Suche und
  vier Kacheln, die zugleich Überblick und Filter sind: „يحتاج متابعة“, „منتهي“, „عليهم ديون“, „كل المشتركين“ mit Zahl.
  Farben haben eine feste Bedeutung: Rot nur für abgelaufen, Gelb für bald ablaufend oder Schulden, Grün für aktiv.
- **Einfacher Modus (Standard):** eine einzige Seite mit großer Suche („البحث عن مشترك“), drei Filtern
  (يحتاج متابعة / منتهي / كل المشتركين) und pro Kunde nur drei große, beschriftete Knöpfe: تجديد, واتساب, الملف.
  Alles andere (Schulden, Quittung, Bearbeiten, Störung) steckt im Kundenprofil („الملف“). Oben führt „كل الأقسام“
  zur vollständigen Ansicht, von dort zurück über „الوضع البسيط“ (Handy: unter „المزيد“). Die Wahl wird pro
  Benutzer auf dem Gerät gespeichert.
- **Schnellsuche:** Lupe oben oder `Strg+K` (bzw. `/`). Findet Kunden nach Name, Telefon (mit oder ohne 0, auch arabische Ziffern),
  Benutzername oder IP. „احمد“ findet auch „أحمد“. `Enter` öffnet direkt die Verlängerung.
- **Handy:** kompakte Kopfzeile, Leiste unten mit den wichtigsten Bereichen, alles Weitere unter „المزيد“.
- **Kundenliste:** 25 pro Seite (umstellbar), sortierbar nach Name, Ablauf, Schulden oder neueste.
- **Erinnerungen:** nach Dringlichkeit sortiert, Suche und Turmfilter; „heute gesendet“ bleibt bis Mitternacht markiert.
- **Übersicht:** „ملخص اليوم“ zeigt heutige Einnahmen nach Zahlungsart, Verlängerungen und wer heute oder morgen abläuft.
- **Rückgängig (nur Admin):** Nach jeder Aktion (Verlängerung, Zahlung, Schulden ändern, Kunde löschen/bearbeiten,
  Archiv, Türme, Störungen, Ausgaben, Excel-Import …) erscheint unten der Knopf „تراجع عن: …“. Nach einer Rückfrage wird
  nur dieser Schritt zurückgenommen, wiederholbar bis zu 30 Schritte. Es werden nur die betroffenen Datensätze
  zurückgesetzt; Änderungen anderer Geräte bleiben, und die App warnt, falls ein Datensatz inzwischen geändert wurde.
  Die Liste bleibt nach dem Neuladen erhalten und endet beim Schließen des Tabs oder beim Abmelden. Einstellungen und
  Benutzerkonten sind nicht enthalten. Buchhalter und Techniker sehen den Knopf nicht.
- **Glas-Design:** Karten, Chips und Fenster sind halbtransparent über einem sanft bewegten Farbverlauf; Kopfzeile, untere
  Leiste und Fenster haben echten Weichzeichner. Hauptknöpfe haben einen Farbverlauf. Das Raster ist entfallen, die
  Menüleiste am Computer nutzt Kurznamen und passt in eine Zeile. Bei „Transparenz reduzieren“ am Gerät und beim
  Drucken sind die Flächen deckend.
- **Groß-/Kleinschreibung bei Benutzernamen:** „Ali“, „ali“ und „ALI“ sind drei verschiedene Zugänge. Excel-Import und
  Datenprüfung halten sie auseinander (nur derselbe Benutzername exakt gilt als doppelt). In der Suche findet eine
  kleingeschriebene Eingabe alle, eine Eingabe mit Großbuchstaben nur den exakten Benutzernamen. Die Handy-Tastatur
  schreibt in Benutzername, Passwort und Suchfeldern nichts mehr automatisch groß. Anmeldenamen der Mitarbeiter sind
  weiterhin nicht schreibungsabhängig.
- **Zurück:** Jedes Fenster hat oben den Knopf „رجوع“. Die Zurück-Taste des Handys oder Browsers schließt das oberste
  Fenster, statt die App zu verlassen; ohne offenes Fenster geht sie zum vorherigen Bereich.
- **Animationen:** Fenster gleiten beim Öffnen sanft hinein und blenden beim Schließen aus (am Handy als Blatt von unten).
  Beim Bereichswechsel kommt der neue Bereich von der Seite seines Tabs, die Karten erscheinen nacheinander, und der
  Markierungsbalken gleitet zum neuen Tab. Ist am Gerät „Bewegung reduzieren“ eingeschaltet, laufen keine Animationen.

## Angemeldet bleiben und Benachrichtigungen im Hintergrund

- **Warum sich die App abmeldete:** Die App merkte sich die Anmeldung nur, solange die Seite offen war. Beendet das Handy
  die App nach ein paar Minuten im Hintergrund, war sie beim Öffnen wieder gesperrt. Dazu kam eine Sperre nach 60 Minuten
  ohne Bedienung.
- **Jetzt:** Beim Anmelden gibt es den Haken „تذكرني على هذا الجهاز“ (standardmäßig an). Dann bleibt die Anmeldung bis zu
  60 Tage bestehen (verlängert sich bei jeder Nutzung) und die Untätigkeits-Sperre entfällt. „خروج“ meldet weiterhin ab.
  Auf einem fremden oder geteilten Gerät den Haken ausschalten: dann gilt wie bisher 24 Stunden und 60 Minuten Sperre.
- **Benachrichtigungen auch bei geschlossener App:** Einmal pro Gerät auf den Glockenknopf tippen („فعّل الإشعارات“, im
  einfachen Modus oben). Danach schickt der Server jeden Morgen um 7 Uhr (Bagdad) eine Nachricht, wenn Kunden bald
  ablaufen oder gerade abgelaufen sind, z. B. „ينتهي قريباً: 3 • انتهى مؤخراً: 1 • ديون: 405,000 د.ع (5 مدين)“. Es stehen
  nur Zahlen drin, keine Namen. Die Glocke sendet auch sofort eine Testnachricht.
- **Wer bekommt sie:** nur Admin und Buchhalter. **iPhone/iPad:** nur wenn die App über „Zur Home-Bildschirm hinzufügen“
  installiert ist und von dort geöffnet wird.
- **Einrichtung:** nichts von Hand. Die Schlüssel legt der Server beim ersten Mal selbst an, die neue Tabelle entsteht
  automatisch, und der tägliche Zeitplan steht in `wrangler.jsonc` (wird beim normalen Deploy mit angelegt).

## Kundenprofil, Ratenpläne und Kundenbewegung

- **Kundenprofil:** Auf den Namen tippen (Liste, Erinnerungen) oder in der Schnellsuche „الملف“. Zeigt alle Daten, Kunde seit,
  Gesamtzahlungen, letzte Zahlung, Ratenplan und den kompletten Verlauf (Belege, Schuldenänderungen, Störungen) mit allen Aktionen.
- **Teilzahlung von Schulden** (Profil → „الدين والتقسيط“ → „تسديد الدين (كله أو جزء منه)“): Jeder Betrag bis zur
  vollen Schuld geht. Schnellknöpfe für die halbe Schuld und runde Beträge, die Restschuld wird sofort angezeigt, die
  Zahlungsart wählt man per Knopf. Auf Wunsch geht eine WhatsApp an den Kunden mit dem erhaltenen Betrag und dem Rest.
- **Ratenpläne für alte Schulden** (im Schuldenfenster): Der Admin wählt 2–12 Monatsraten und das Datum der ersten Rate.
  Jede Schuldenzahlung zählt automatisch als Rate. Die App zeigt Fortschritt, nächste Rate und Rückstand; Erinnerungen
  schicken dann die Raten-Nachricht statt der ganzen Schuld. Anlegen und Aufheben nur durch den Admin (vom Server erzwungen),
  Raten kassieren darf jeder.
- **Kundenbewegung** (Finanzbericht und KI-Berater): pro Monat neue, verlängerte, zurückgewonnene und verlorene Kunden,
  Nettowachstum und Bindungsquote, dazu pro Turm. „Verloren“ = abgelaufen und 30 Tage nicht verlängert.
  Aus Excel importierte Kunden zählen nicht als neu.

## Übersicht (لوحة المؤشرات)

- **Heute:** Einnahmen nach Zahlungsart, Verlängerungen, wer heute/morgen abläuft, Netto des Monats, Ratenpläne.
- **Dieser Monat bis heute** mit Vergleich zum gleichen Zeitraum des Vormonats (↑/↓ in % ): Einnahmen, echter Nettogewinn,
  Verlängerungen, neue Kunden, Durchschnittszahlung pro Kunde, Belege.
- **Monatsziel:** Fortschrittsbalken mit Markierung „wo du heute sein müsstest“, Hochrechnung zum Monatsende und nötiger
  Tagesbetrag. Das Ziel setzt der Admin („تحديد الهدف“), sonst gilt ein Monatsbeitrag aller nicht gesperrten Kunden.
- **Diagramme:** 12-Monats-Verlauf (Einnahmen und Nettogewinn), erwartete Verlängerungen der nächsten 30 Tage pro Tag und
  Woche, Kundenstatus, Pakete nach Umsatz und Gewinn, Zahlungsarten, Kassieren pro Mitarbeiter, Support (offene Tickets,
  durchschnittliche Lösungszeit, pro Turm). Trend und Prognose auch als Tabelle.

## Archiv, Datenprüfung, Protokoll und Preisänderung

- **Archiv (nur Admin, vom Server erzwungen):** Kunden, die gegangen sind, verschwinden aus Listen, Kopfzahlen, Erinnerungen,
  Türmen und KI-Berater, bleiben aber mit allen Belegen und Schulden erhalten (Filter „مؤرشف“, Schnellsuche, Profil).
  Archivieren über das Profil, die Auswahl in der Liste oder „Datenprüfung“. **Eine Verlängerung holt den Kunden automatisch zurück.**
- **Datenprüfung („جودة البيانات“ in der Übersicht):** lange abgelaufene Kunden (3/6/12 Monate, mit „alle archivieren“),
  doppelte Benutzernamen oder Telefonnummern, fehlende Telefonnummer oder fehlender Turm, Platzhalter-Benutzernamen aus dem Import,
  Verkaufspreis unter Einkaufspreis – jeweils mit Profil- und Bearbeiten-Knopf.
- **Protokoll („سجل العمليات“, nur Admin, unter „المستخدمون والمشرفون“):** jede Anlage, Änderung und Löschung mit Mitarbeiter,
  Zeit und geänderten Feldern (alte → neue Werte). Wird ein Jahr auf dem Server aufbewahrt. Passwörter werden nie mitgeschrieben.
- **Preisänderung pro Paket („تغيير السعر“ bei den Anbietern):** Der neue Preis gilt für jeden Kunden des Pakets ab seiner
  **nächsten Verlängerung** (laufende Periode und Schulden bleiben unverändert), zeigt den Mehrumsatz und liefert einen
  fertigen WhatsApp-Ankündigungstext.

## Aufbau der App: 5 Bereiche

- **الرئيسية (Heute):** Startseite mit 3 Zahlen (heute kassiert, laufen diese Woche ab, Schulden) und einer Liste
  „ما يجب فعله اليوم“: kürzlich abgelaufen → „جدّد“, läuft in 3 Tagen ab → „ذكّره“, Schulden → „طالِب“, offene Meldungen → „افتح“.
  Techniker sehen keine Geldzahlen.
- **المشتركون**, **المال** (Schulden, Kasse, Berichte, Kennzahlen als Umschalter), **التسويق** (Plan/Angebote und
  Verlängerungs-Erinnerungen), **المزيد** (Meldungen, Türme, KI-Berater, Anbieter, Benutzer, Einstellungen, Excel, einfacher
  Modus, Benachrichtigungen, App installieren, Benutzer wechseln, Abmelden).
- Kopfzeile: Logo, die 5 Bereiche (am Handy unten), Suche, Glocke, „+ مشترك“, Konto. Alle früheren Seiten sind noch da.

## Angebote und Marketing („العروض والتسويق“, Admin und Buchhalter)

- **Planung („التخطيط“, erster Reiter):** Eine Bibliothek fertiger Marketing-Ideen zum Lesen (Ziel, wann sinnvoll, was die
  App tut, Wirkung), die nächsten Anlässe (Ramadan, Eid al-Fitr, Eid al-Adha, Schulbeginn; islamische Daten nach
  Umm-al-Qura, können um einen Tag abweichen) mit passenden Vorschlägen, und „meine Planung“ mit laufenden, kommenden,
  beendeten und gestrichenen Punkten. Bei Angebots-Ideen legt die App auf Wunsch das Angebot für genau diesen Zeitraum an
  und zeigt danach Nutzungen, Einnahmen und Kosten. Bei Kampagnen öffnet „افتح الحملة“ direkt die richtige Zielgruppe.
  Punkte, die in den nächsten 3 Tagen beginnen, erscheinen als Erinnerung und als Zahl am Menüpunkt „التسويق“.
  Den Plan bearbeitet der Admin, der Buchhalter kann ihn lesen.
- **Fertiger Jahresplan („خطة جاهزة لسنة …“):** Ab Oktober bietet die Planung den Plan fürs nächste Jahr an (Ziele +
  rund 20 Punkte). Er beginnt mit der Dezember-Aktion für Neukunden und Wechsler, danach: Januar 3+1 und Rückholaktion,
  Ramadan 3+1 und Grüße, nach Eid Rückholaktion, April Frühverlängerung, Sommer 6+2 und Upgrade, Schulbeginn Neukunden-Angebot
  und Upgrade, November Frühverlängerung, Dezember wieder Neukunden, „Freunde werben“ ganzjährig, Quartals-Rückblicke.
  „أضف الخطة كاملة“ fügt nur fehlende Punkte hinzu (keine Doppelten). Die Angebote gelten jeweils nur in ihrem Zeitraum.
- **Neukunden-Preis („سعر للجدد“):** Angebot mit eigenem Preis pro Paket für den ersten Monat (z. B. Economy 25.000,
  Economy+ 35.000). Es erscheint nur beim Anlegen eines Kunden, nicht bei der Verlängerung; ab dem zweiten Monat gilt der
  normale Preis. Der Rabatt steht als `cycleDiscount` beim Kunden und auf der ersten Quittung. Hinweis, wenn der Preis keinen
  Gewinn lässt. Häkchen „انتقل إلينا من شبكة أخرى“ (+ Name der alten Firma) speichert Wechsler (`switchedFrom`), sichtbar
  im Profil. Der Server prüft bei Buchhaltern, dass der Rabatt genau zum Angebot passt.
- **Angebote:** Der Admin legt Angebote an (oder tippt eine Vorlage an): Gratis-Monate („3 Monate + 1 gratis“), Rabatt in
  Dinar oder in Prozent, mit Mindestlaufzeit, Zeitraum und optional „nur bei Verlängerung vor Ablauf“. Gratis-Monate
  verlängern das Ablaufdatum, der Kunde zahlt nur die bezahlten Monate. Pro Angebot zeigt die App Nutzungen, Einnahmen und
  was es gekostet hat.
- **Im Verlängerungsfenster** erscheinen passende Angebote zum Antippen (das beste ist vorgewählt, „بدون عرض“ geht immer),
  dazu ein Tipp wie „جدّد 3 أشهر واحصل على …“. Neue Laufzeiten 6 und 12 Monate. Die Quittung nennt das Angebot.
- **Sicherheit:** Der Server nimmt von Buchhaltern nur Rabatte an, die genau einem Angebot entsprechen, und lehnt
  Verlängerungen ab, die alte Schulden verschwinden lassen würden. Der Admin ist davon ausgenommen.
- **WhatsApp-Kampagnen:** Zielgruppen „Verlorene zurückholen“ (über 30 Tage abgelaufen), „Treue Kunden“ (6+ Monate im Jahr,
  keine Schulden), „Upgrade“ (zuverlässige Zahler mit höherem Paket) und „Nachricht an einen Turm“ (Wartung, Störung).
  Text mit Platzhaltern wie {الاسم} und {العرض}, Vorschau, Versand einzeln nacheinander. Tageslimit (Standard 30) schützt die
  Nummer, dieselbe Kampagne geht frühestens nach 7 Tagen wieder an denselben Kunden. Bei „Verlorene“ zählt die App, wer
  danach wieder verlängert hat. Der Versandverlauf wird nur auf dem jeweiligen Gerät gespeichert.
- **Werbe-Sperre:** Im Kundenprofil „لا يرغب بالعروض“: dieser Kunde bekommt keine Werbung mehr (Turm-Nachrichten schon).
- **Kunden werben Kunden:** Beim neuen Kunden „جاء عن طريق“ wählen. Hat der Neue bezahlt, bekommt der Werber bei seiner
  nächsten Verlängerung automatisch Gratis-Tage (Standard 10 pro Freund). Rangliste der besten Werber.

## Schuldenseite („الديون والمطالبات“, Admin und Buchhalter)

- **Oben:** Gesamtschuld, Zahl der Schuldner, in 30 Tagen bezahlte Schulden und Schulden mit 3+ Monaten Rückstand.
- **Drei Ansichten:** „للمطالبة اليوم“ (wen man heute mahnt), „مؤجّل“ (Zahlungsversprechen oder Rate noch nicht fällig),
  „الكل“. Die Liste ist nach Priorität sortiert: gebrochenes Versprechen, überfällige Rate, dann Höhe und Alter der Schuld.
- **Wer gerade gemahnt wurde**, verschwindet für 3 Tage aus „heute“ (nur auf diesem Gerät gemerkt), damit niemand doppelt
  angeschrieben wird.
- **Pro Schuldner drei Knöpfe:** „طالب“ (WhatsApp, mit Vorschlag „Teilzahlung X reicht jetzt“ und Erinnerung an das
  Versprechen), „سدّد“ (Schuldenfenster) und „وعد“ (Datum des Zahlungsversprechens; bis dahin wird nicht gemahnt, danach
  steht der Kunde ganz oben). Jede Zahlung nach dem Versprechen hebt es auf.
- **Schuldenfenster:** Zahlen steht oben; Ratenplan und Schuld ändern/löschen liegen hinter „خيارات أخرى“ (nur Admin).
- Die Seite „التذكيرات“ ist jetzt nur noch für Verlängerungen. Im einfachen Modus gibt es den Filter „عليهم ديون“.

## Kasse und Ausgaben („الصندوق والمصاريف“, Admin und Buchhalter)

- **Kassenabschluss pro Tag:** Was jeder Mitarbeiter kassiert hat, getrennt nach Bar, Zain Cash, Qi Card und Überweisung,
  abzüglich der Ausgaben, die er bar bezahlt hat = Betrag, den er abgeben muss. Per WhatsApp teilen oder kopieren.
- **Ausgaben:** Miete, Generator, Strom, Wartung, Geräte, Gehälter, Leitung, Werbung … optional einem Turm zugeordnet.
  „Monatlich fest“ markierte Ausgaben schlägt die App im nächsten Monat zur Übernahme mit einem Klick vor.
- **Echter Nettogewinn** = Gewinn aus Belegen (nach Großhandelskosten) − Ausgaben. Erscheint in der Übersicht, bei den Türmen
  (Netto pro Turm), im Finanzbericht und beim KI-Berater.
- Rechte: Admin und Buchhalter erfassen und ändern, **löschen nur der Admin**. Techniker sehen Ausgaben nicht (der Server schickt sie ihnen gar nicht).
- **Serienversand bei Erinnerungen:** „إرسال متتالي“ geht die Liste Kunde für Kunde durch (Senden und weiter / Überspringen).
- **Backup-Erinnerung:** Der Admin wird wöchentlich an eine JSON-Sicherung erinnert (zusätzlich zur 30-Tage-Sicherung von Cloudflare D1).

## Bon drucken (Xprinter im Netzwerk)

Der Beleg ist ein Thermo-Bon (80 oder 58 mm). Standard sind **2 Kopien**: «نسخة المشترك» für den Kunden und «نسخة المحل» für Sie.

- **Windows-App (empfohlen):** druckt mit einem Klick, **ohne Druckfenster**. Im Bon-Fenster auf «الطابعة: … ضبط» tippen:
  - **طابعة شبكة (IP):** IP-Adresse des Xprinters eintragen, Port 9100. Kein Treiber nötig. Der Bon wird als Bild gesendet
    (Arabisch sauber) und nach jeder Kopie automatisch geschnitten. Die IP steht auf dem Selbsttest-Zettel: Drucker aus,
    FEED gedrückt halten, einschalten. PC und Drucker müssen am selben Router hängen. Es sind nur lokale Adressen erlaubt (192.168.x.x, 10.x.x.x, 172.16-31.x.x).
  - **طابعة ويندوز:** falls der Xprinter mit Treiber in Windows installiert ist; stumm auf den gewählten Drucker.
  - Die Einstellung wird pro Gerät gespeichert. Für die Funktion braucht es die Windows-App ab Version 1.1.0 (neuer Installer aus den GitHub-Releases).
- **Browser:** Browser erlauben kein Drucken ohne Fenster. Alle Kopien kommen in **einem** Druckfenster; dort den Xprinter wählen
  und „Kopf- und Fußzeilen“ ausschalten. Mit Chrome/Edge-Start-Option `--kiosk-printing` druckt der Browser ohne Fenster auf den Standarddrucker.

## Automatische Datensicherung

Jede Nacht (07:00 Bagdad) speichert der Server eine komplette, komprimierte Sicherung (Abonnenten, Belege, Tickets, Türme,
Ausgaben, Einstellungen) in der Datenbank; die letzten 14 bleiben erhalten. Unter **Einstellungen → «نسخ تلقائية على الخادم»**:
Liste der Sicherungen, «نزّل» (JSON-Datei, mit «استعادة نسخة احتياطية» einspielbar) und «خذ نسخة الآن».
Passwörter der Mitarbeiter sind nicht enthalten.

## Kundenseite (persönlicher Link)

Jeder Kunde hat eine eigene Seite ohne Anmeldung: Paket, «gültig bis», Restschuld, Bezahlen über Super Qi (QR, Empfangsnummer,
Kopieren) und ein WhatsApp-Knopf zum Laden. Der Link steht automatisch in den Erinnerungen (Platzhalter `{رابط_الحساب}`).
Er ist vom Server signiert (nicht erratbar) und zeigt weder Telefon noch Benutzername. Unter «رسائل المشتركين» kann der Admin mit
«ألغِ كل روابط الحساب القديمة» alle bisher verschickten Links ungültig machen.

Auf der Kundenseite gibt es **«الإنترنت لا يعمل؟ بلّغ عن عطل»**: Der Kunde wählt «kein Internet / langsam / anderes» und
kann eine Notiz schreiben. Daraus entsteht sofort ein Ticket (mit Turm) in der App, und Admin/Buchhalter bekommen einen Push.
Pro Kunde ist nur ein offenes Ticket möglich (höchstens 3 pro Tag).

## Turm-Überwachung

Beim Turm (Bearbeiten) das **lokale IP des Turm-Geräts** eintragen (z. B. 192.168.88.1, Router oder Sektor). Die **Windows-App
ab 1.2.0** im Laden prüft alle 2 Minuten, ob das Gerät antwortet. Fällt ein Turm zweimal hintereinander aus: Meldung in der App,
Eintrag in der Glocke, roter Status auf der Turm-Seite und ein **Push aufs Handy** von Admin und Buchhalter. Kommt er zurück,
gibt es eine Entwarnung in der App. Die Überwachung läuft nur, solange die Windows-App im Laden geöffnet ist.

## Anmeldung mit zwei Schritten (2FA)

Unter **Einstellungen → «الدخول بخطوتين»**: «فعّل» → QR mit Google/Microsoft Authenticator scannen → 6-stelligen Code
eingeben → **8 Wiederherstellungscodes aufschreiben** (erscheinen nur einmal). Danach wird beim Login nach dem Passwort
ein Code verlangt; bei verlorenem Handy einen Wiederherstellungscode eingeben (jeder nur einmal). Ein anderer Admin kann
in der Benutzerliste mit «إلغاء الخطوتين» zurücksetzen. Ausschalten mit dem eigenen Passwort.

## Geräte und Lager («الأجهزة والمخزن», unter المزيد)

Router, Antennen usw. mit Modell, Seriennummer, MAC und Kosten. Mehrere gleiche Geräte ohne Seriennummer auf einmal ins Lager.
«سلّم لمشترك» (als **Leihgabe** oder **verkauft**), «أرجع للمخزن», als defekt markieren. Im Kundenprofil stehen seine Geräte;
beim Archivieren eines Kunden erinnert die App an geliehene Geräte, die zurückmüssen.

## Interessenten («المهتمون بالاشتراك», im Bereich المشتركون)

Jeder, der nach Internet fragt: Name, Telefon, Gegend, nächster Turm, Installationstermin. Anrufen/WhatsApp direkt aus der Liste,
fällige Termine stehen oben und in der Glocke. «حوّل إلى مشترك» öffnet das Formular für einen neuen Abonnenten schon ausgefüllt.
Die Übersicht «أين يكثر الطلب» zeigt, in welcher Gegend sich ein neuer Turm lohnt.

## Karte («الخريطة», unter المزيد)

Beim Kunden und beim Turm (Bearbeiten) **«موقعي الحالي»** antippen (GPS des Handys, am besten beim Installieren) oder einen
Google-Maps-Link bzw. Koordinaten einfügen. Die Karte zeigt Türme (rot = antwortet nicht), Kunden in Statusfarben
(grün aktiv, gelb läuft bald ab, rot abgelaufen) und einen roten Ring bei offenem Ticket. Antippen → «الملف» (Profil) oder
«الطريق» (Navigation mit Google Maps). Ebenen lassen sich ein- und ausblenden.

## Monatsbericht per Push

Am 1. jedes Monats (07:00 Bagdad) bekommen Admin und Buchhalter statt der täglichen Meldung einen Push mit den Zahlen des
Vormonats: Einnahmen und Anzahl Belege, Reingewinn (Einnahmen − Einkaufskosten − Ausgaben), Ausgaben, neue Kunden und offene
Schulden. Den ausführlichen Bericht zum Drucken gibt es weiter unter المال → التقارير.

## Kunden-Nachrichten (WhatsApp) anpassen

Unter **Einstellungen → «رسائل المشتركين (واتساب)»** stehen alle Texte, die Kunden bekommen: Erinnerung vor Ablauf, abgelaufen,
Schulden, Rate, Zahlungsbeleg, Zugangsdaten, Qi-Card-Überweisung und die Fußzeile. Platzhalter wie `{الاسم}`, `{الدين}` oder
`{كي_كارد}` per Antippen einfügen; rechts sieht man sofort die fertige Nachricht. Eine Zeile mit leerem Platzhalter verschwindet
automatisch (z. B. die Schuldenzeile bei Kunden ohne Schulden). «استرجع النص الأصلي» stellt den Standardtext wieder her.

## Bezahlen per Qi Card (QR-Code)

Unter **Einstellungen → «الدفع بالتحويل (كي كارد)»** (nur Admin): **Empfangsnummer aus Super Qi** (nur Ziffern, z. B. 10-stellig;
die 16-stellige Kartennummer wird nicht mehr gebraucht), Name des Kontoinhabers und den **offiziellen QR-Code aus der Super-Qi-App** hochladen (Screenshot, um den Code zugeschnitten;
wird automatisch schwarz-weiß und klein gemacht). Danach erscheinen QR und Nummer:
- im Fenster **«ادفع بكي كارد (QR)»** (Menü «⋯» beim Abonnenten und im Profil): großer QR zum Scannen, Betrag, Kopieren-Knopf, Details per WhatsApp,
- auf dem **Bon** (Block «ادفع بكي كارد»),
- in den **WhatsApp-Erinnerungen** (Empfangsnummer, Name, Benutzername als Verwendungszweck).

Die App liest den hochgeladenen Super-Qi-Code aus und speichert nur dessen Inhalt (eine Ziffernfolge); daraus zeichnet sie den QR
gestochen scharf für Bildschirm und Bon. Den Inhalt kann man auch direkt eintippen; tauschen jederzeit über «غيّر الرمز».
Der Code enthält keinen Betrag; den tippt der Kunde selbst (im Bezahl-Fenster gibt es dafür «انسخ» beim Betrag).

Wichtig: Super Qi akzeptiert nur **seinen eigenen** Empfangs-QR. Ein selbst erzeugter QR mit nur der Kartennummer zeigt beim Scannen
„الرمز غير متاح“; die App lehnt solche Codes ab (wo der Browser QR lesen kann) und markiert sie rot. Ohne QR bleibt die Überweisung per Empfangsnummer.

Ablaufdatum und Sicherheitscode (CVV) der Karte werden nie gebraucht und haben kein Feld. Nach Eingang des Geldes die Zahlung wie
gewohnt mit Zahlungsart «كي كارد» erfassen.

## Der KI-Berater („المستشار الذكي“)

Ein Reiter für Admin und Buchhalter: Er beantwortet Fragen zu Marketing, Preisen, Zuschlägen, Schulden und dazu,
welche Türme sich lohnen. Grundlage sind die aktuellen Zahlen der App.

- **Datenschutz:** Gesendet wird nur eine Zahlenübersicht (Türme, Pakete, Preise, Gewinne, Schulden, Einnahmen pro Monat, Tickets).
  Keine Namen, Telefonnummern, Benutzernamen oder Passwörter. In der App zeigt der Knopf „البيانات المرسلة“ genau, was gesendet wird.
- **Pro Person höchstens 40 Fragen am Tag.** Fehlgeschlagene Fragen werden nicht gezählt.
- **„معلومات عملي“** (nur der Admin bearbeitet): Kosten pro Turm, Kapazität, Preise der Konkurrenz, Ziele. Der Berater
  rechnet bei jeder Frage damit. Keine Kundennamen oder Telefonnummern eintragen.
- **„خطة رفع برج“**: Turm wählen → der Berater vergleicht ihn mit dem Netz und erstellt einen Monatsplan mit Ziel nach 3 Monaten
  und fertigen WhatsApp-Texten.
- Pro Turm bekommt der Berater u. a. ARPU, Marge pro Kunde, Verlängerungsquote, Rückgewinnungs-Potenzial
  (in den letzten 90 Tagen abgelaufen), Schulden im Verhältnis zum Umsatz und Störungsmeldungen pro 10 Kunden.

**KI-Motoren** (der Admin wählt oben im Berater unter „المحرك“):

| Motor | Kosten | Einrichtung |
|---|---|---|
| **Automatisch** (Standard) | kostenlos | Erst Google Gemini, bei Fehler oder Limit automatisch Cloudflare AI. |
| **Google Gemini** (Flash) | kostenlos im Rahmen der Google-Limits | Secret `GEMINI_API_KEY` (siehe unten). |
| **Cloudflare AI** (Workers AI) | kostenlos bis 10.000 „Neurons“ pro Tag (Reset 00:00 UTC) | Nichts, ist über `wrangler.jsonc` (`"ai"`) schon verbunden. |
| **Claude** (Opus 5.5) | ca. 0,05–0,20 US-$ pro Frage bei Anthropic, nur mit Guthaben | Secret `ANTHROPIC_API_KEY` (optional). |

**Gemini-Schlüssel einrichten (einmalig):**

1. Auf <https://aistudio.google.com> mit einem Google-Konto anmelden → **Get API key** → **Create API key** → Schlüssel kopieren.
2. Im Cloudflare-Dashboard unter *Workers & Pages → sas-plus-zubair → Settings → Variables and Secrets* auf **Add**,
   Typ **Secret**, Name `GEMINI_API_KEY`, Schlüssel als Wert, dann **Deploy**.
   Der Schlüssel bleibt nur auf dem Server und übersteht alle späteren Deploys.
   Auch die Namen `Gemini_Key` oder `GEMINI_KEY` werden erkannt. Schlüssel von Google AI Studio (`AIza…`)
   und von Vertex AI Express (`AQ.…`) funktionieren beide.

Für Claude geht es genauso mit einem Schlüssel von <https://console.anthropic.com> und dem Namen `ANTHROPIC_API_KEY`.
Optional lassen sich die Modelle über die Variablen `GEMINI_MODEL` und `WORKERS_AI_MODEL` ändern.
Die grünen Punkte neben der Motor-Auswahl zeigen, welche Motoren auf dem Server eingerichtet sind.

## Einmalige Einrichtung bei Cloudflare

1. Kostenloses Konto auf <https://dash.cloudflare.com> anlegen.
2. **Account-ID** kopieren: Dashboard → rechts „Account ID“ (oder unter *Workers & Pages*).
3. **API-Token** erstellen: *My Profile → API Tokens → Create Token → Vorlage „Edit Cloudflare Workers“*,
   dann zusätzlich die Berechtigungen **Account → D1 → Edit** und **Account → Workers AI → Edit** hinzufügen.
4. Im GitHub-Repo unter *Settings → Secrets and variables → Actions* zwei Secrets anlegen:
   `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID`.
5. Den Workflow **Deploy to Cloudflare** starten (*Actions* → Workflow → *Run workflow*). Danach läuft er bei jedem Push auf `main`
   automatisch. Beim ersten Deploy legt Wrangler die Datenbank `sas-plus-db` an; die Tabellen erstellt der Worker selbst.
6. Die Adresse steht am Ende des Deploy-Logs, z. B. `https://sas-plus-zubair.<konto>.workers.dev`.
7. Beim ersten Öffnen fragt die App nach dem **Admin-Konto** (Name, Benutzername, Passwort ≥ 8 Zeichen). Das geht nur einmal.
8. Danach als Admin die Excel-Liste importieren oder eine JSON-Sicherung einspielen. Auf allen Geräten erscheinen die Daten nach dem Anmelden.

Neue Mitarbeiter legt der Admin unter „المستخدمين“ an. Das vergebene Passwort ist vorläufig, der Mitarbeiter muss es beim ersten Login ändern.

**Datensicherung:** Cloudflare D1 kann die Datenbank bis zu 30 Tage zurücksetzen (*Time Travel*). Zusätzlich kann der Admin
in den Einstellungen jederzeit eine JSON-Sicherung herunterladen.

## Lokal entwickeln

```bash
npm install
npm run build          # Oberfläche bauen (dist/)
npm run dev:api        # Worker + lokale D1 auf http://localhost:8787 (liefert auch dist/ aus)
npm run dev            # optional: Vite mit Hot Reload auf :3000, leitet /api an :8787 weiter
npm run lint           # Typprüfung für App und Worker
npm test               # Tests der Geldrechnung (Schulden, Verlängerung, Teilzahlung)
```

Manuelles Deploy ohne GitHub: `npx wrangler login` und dann `npm run deploy`.
