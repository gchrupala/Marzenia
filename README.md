# Marzenia ✦

Listy życzeń na Boże Narodzenie — czysta aplikacja HTML, bez serwera i bez kont.

Zapisujesz życzenia (link do konkretnej rzeczy albo sam opis, np. „czarne buty, rozmiar 42”) i wysyłasz bliskim link. **Cała lista jest zapisana w linku** (skompresowana, po znaku `#`), a wszystko inne — w przeglądarce.

## Jak to działa

- **Właściciel** tworzy listę; zapisuje się ona w jego przeglądarce. Przycisk „Wyślij bliskim” daje link z listą. Po zmianach trzeba wysłać link ponownie (aplikacja przypomina).
- **Gość** otwiera link, klika „Kupię to” → „Gotowe ✓”. Rezerwacje zapisują się na jego urządzeniu.
- **Żeby inni wiedzieli, co jest zajęte**, gość wysyła dalej link „Daj znać innym” — zawiera listę i wszystkie znane mu rezerwacje. Kto go otworzy, zobaczy je i może dodać swoje.
- Właściciel, który otworzy taki link na swoim urządzeniu, nie zobaczy rezerwacji (bez spoilerów).
- „Przenieś na inne urządzenie” — link do edycji tej samej listy na telefonie/komputerze (kopia, bez synchronizacji).

**Wspólne rezerwacje (Firebase).** Gdy w `js/config.js` jest wpisany projekt Firebase, rezerwacje są wspólne: kto ma link, od razu widzi, co jest zajęte, bez przesyłania linków dalej. W Firestore leżą tylko rezerwacje (imię gościa, co rezerwuje), pod losowym kluczem z linku — bez linku nie da się ich odczytać; samej listy tam nie ma. Właściciel ich nie pobiera (bez spoilerów). Bez projektu w `js/config.js` rezerwacje rozchodzą się linkami jak wcześniej.

### Jak założyć Firebase

1. https://console.firebase.google.com → **Utwórz projekt** (np. `marzenia`; Google Analytics niepotrzebne).
2. **Build → Firestore Database → Utwórz bazę danych**: lokalizacja w Europie (np. `eur3`), tryb **produkcyjny**.
3. Zakładka **Reguły**: wklej zawartość pliku `firestore.rules` → **Opublikuj**.
4. **Ustawienia projektu → Ogólne → Identyfikator projektu** wpisz w `js/config.js` (`firebaseProject`) i podbij `VERSION` w `sw.js`.

Darmowy plan (Spark) z dużym zapasem wystarcza na rodzinne listy.

## Języki

Polski, English, Nederlands, Español, فارسی (od prawej do lewej). Aplikacja wybiera język urządzenia (inny niż te — polski); można go zmienić przyciskiem z globusem na górze. Teksty są w `js/i18n.js`; brakujące tłumaczenie zastępuje angielskie.

**Tłumaczenie list.** Na górze każdej listy — własnej i cudzej — jest wybór „Tłumaczenie”: oryginał albo jeden z pięciu języków. Tłumaczy Tłumacz Google; trafiają do niego tylko teksty życzeń, a tłumaczenia zostają w przeglądarce (działają też offline). Każda lista pamięta swój wybór; listy od innych dostają automatycznie ostatnio wybrany język. Kod: `js/translate.js`.

## Uruchomienie

Wystarczy otworzyć `index.html` w przeglądarce. Żeby wysyłać linki innym i instalować aplikację, trzeba ją umieścić w internecie, np. **GitHub Pages**: Settings → Pages → Deploy from a branch → wybierz gałąź i katalog `/ (root)`.

Lokalnie z instalacją i offline:

```sh
python3 -m http.server 8000   # http://localhost:8000
```

## Aplikacja (PWA)

- **Android / Chrome / Edge**: przycisk „Zainstaluj” na górze.
- **iPhone / iPad**: Safari → Udostępnij → „Do ekranu początkowego”.

Działa offline. Po zmianie dowolnego pliku podbij `VERSION` w `sw.js` — otwarte i zainstalowane kopie same się zaktualizują i przeładują. Ikony generuje `node tools/make-icons.js` (wymaga Playwright).

## Struktura

- `index.html`, `css/style.css` — wygląd (zieleń, biel, złoto, czerwień; EB Garamond)
- `js/app.js` — aplikacja (listy, linki, rezerwacje)
- `js/i18n.js` — teksty interfejsu we wszystkich językach
- `js/translate.js` — automatyczne tłumaczenie życzeń (Tłumacz Google)
- `js/sync.js`, `js/config.js`, `firestore.rules` — wspólne rezerwacje w Firebase
- `js/tree.js` — delikatna choinka z lampkami w tle kartki
- `sw.js`, `manifest.webmanifest`, `icons/` — instalacja i offline
- `fonts/` — EB Garamond i Vazirmatn (perski), oba na SIL Open Font License: `OFL-EBGaramond.txt`, `OFL-Vazirmatn.txt`
