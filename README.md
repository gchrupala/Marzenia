# Marzenia ✦

Listy życzeń na różne okazje — Mikołajki, Boże Narodzenie, Nouruz, urodziny — czysta aplikacja HTML, bez serwera i bez kont.

Zapisujesz życzenia (link do konkretnej rzeczy albo sam opis, np. „czarne buty, rozmiar 42”) i wysyłasz bliskim link. **Cała lista jest zapisana w linku** (skompresowana, po znaku `#`), a wszystko inne — w przeglądarce. Późniejsze zmiany listy i rezerwacje docierają do wszystkich same (patrz niżej).

## Jak to działa

- **Właściciel** tworzy listę; zapisuje się ona w jego przeglądarce. Przycisk „Wyślij bliskim” daje link z listą. Link wysyła się raz: goście widzą każdą późniejszą zmianę, gdy otworzą listę (patrz „Lista aktualna u gości” niżej).
- **Gość** otwiera link, klika „Kupię to” → „Gotowe ✓”. Inni goście widzą to od razu (patrz „Wspólne rezerwacje” niżej); nie trzeba nic wysyłać dalej. Link można przekazać kolejnym gościom przyciskiem „Wyślij dalej”.
- Właściciel nie widzi rezerwacji, także gdy otworzy link gościa na swoim urządzeniu (bez spoilerów).
- „Przenieś na inne urządzenie” — link do edycji tej samej listy na telefonie/komputerze; urządzenia właściciela same się synchronizują (wygrywa nowsza zmiana). Tego linku nie wysyła się nikomu: kto go ma, może zmieniać listę.

**Wspólne rezerwacje.** Kto ma link, od razu widzi, co jest zajęte — bez kont, bez zakładania czegokolwiek i bez własnego serwera. Każde urządzenie gościa publikuje swoje rezerwacje jako jedną małą notatkę na kilku publicznych przekaźnikach Nostr (niezależne serwery, z których może korzystać każdy). Notatka jest zaszyfrowana (AES-GCM) kluczem wyliczonym z identyfikatora listy, który jest w każdym linku — także w starych, więc nic nie trzeba wysyłać ponownie. Klucz powstaje celowo wolno (PBKDF2, 300 000 rund), żeby z etykiet na przekaźnikach nie dało się odgadnąć list; przekaźniki widzą tylko szum. Notatkę podpisuje losowy klucz urządzenia. Każde urządzenie czyta notatki wszystkich i ustala, kto co ma: wygrywa wcześniejsza rezerwacja. Właściciel ich nie pobiera (bez spoilerów).

**Lista aktualna u gości.** Każda lista ma własną parę kluczy. Urządzenie właściciela publikuje po każdej zmianie nową wersję listy na tych samych przekaźnikach — zaszyfrowaną tak samo i podpisaną kluczem listy. Link dla gości zawiera klucz publiczny (`p`), więc goście przyjmują tylko wersje podpisane przez właściciela; link „Przenieś na inne urządzenie” zawiera też klucz prywatny (`s`). Goście ze starymi linkami (bez `p`) przyjmują pierwszego autora, którego zobaczą, i odtąd tylko jego. Wersje rozróżnia czas zmiany; wygrywa najnowsza.

## Okazje

Lista jest na jedną lub więcej okazji: Mikołajki (6 grudnia; po niderlandzku Sinterklaas), Boże Narodzenie (24 grudnia), Nouruz (20 marca) i urodziny (z datą albo bez). Okazje wybiera się przy tworzeniu listy i zmienia pod tytułem; jadą w linku razem z listą (`oc`, data urodzin `bd`). Dopóki nie wybierze się ich ręcznie, podążają za tytułem („Urodziny Ani”, „Narouz Wishlist”). Listy sprzed okazji i linki ze starszych wersji dostają okazję z tytułu, a jeśli tytuł żadnej nie wymienia — Boże Narodzenie.

**Wygląd zależy od okazji.** Każda ma swoje kolory i swój obrazek w tle kartki: choinka z lampkami; but z prezentami w padającym śniegu; sabzeh, kwitnący migdałowiec, jabłko i złota rybka; tort ze świeczkami, balony i konfetti. Lista na kilka okazji wygląda jak najbliższa z nich (urodziny bez daty — na końcu). Strona główna ubiera się na święto, które się zbliża (kilka tygodni przed), a poza tym na urodziny.

**W sam dzień** na górze kartki pojawiają się życzenia („Sto lat, Ania!”, „Wesołych Świąt!”…), a po stronie spada konfetti (urodziny), śnieg (Mikołajki, Boże Narodzenie) albo płatki kwiatów (pierwsze dni Nouruz). Kliknięcie życzeń — jeszcze raz. W dniu urodzin z własnej listy także strona główna jest urodzinowa. Kto ma w systemie ograniczone animacje, nie zobaczy spadających rzeczy.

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

- `index.html`, `css/style.css` — wygląd: osobne kolory dla każdej okazji (`html[data-occ]`); EB Garamond
- `js/app.js` — aplikacja (listy, okazje, linki, rezerwacje)
- `js/i18n.js` — teksty interfejsu we wszystkich językach
- `js/translate.js` — automatyczne tłumaczenie życzeń (Tłumacz Google)
- `js/sync.js` — wspólne rezerwacje i aktualna lista u gości (przekaźniki Nostr, szyfrowanie, podpisy)
- `js/vendor/secp256k1.js` — podpisy Schnorra (noble-secp256k1, MIT)
- `js/motifs.js` — obrazki w tle kartki, po jednym na okazję
- `js/party.js` — konfetti, śnieg i płatki w dniu okazji
- `sw.js`, `manifest.webmanifest`, `icons/` — instalacja i offline
- `fonts/` — EB Garamond i Vazirmatn (perski), oba na SIL Open Font License: `OFL-EBGaramond.txt`, `OFL-Vazirmatn.txt`
