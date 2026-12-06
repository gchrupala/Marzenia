# Marzenia ✦

Listy życzeń na Boże Narodzenie. Zapisujesz życzenia (link do konkretnej rzeczy albo sam opis, np. „czarne buty, rozmiar 42”), wysyłasz link bliskim, a oni rezerwują prezenty („Kupię to” → „Gotowe ✓”). Właściciel listy domyślnie nie widzi rezerwacji.

## Uruchomienie

Wymaga Node 18+. Brak zależności.

```sh
npm start            # http://localhost:3000
```

Zmienne środowiskowe: `PORT` (domyślnie 3000), `DATA_DIR` (domyślnie `./data`; tam trafia `lists.json`).

Docker:

```sh
docker build -t marzenia .
docker run -p 3000:3000 -v marzenia-data:/data marzenia
```

## Aplikacja (PWA)

Marzenia instaluje się jak zwykła aplikacja:

- **Android / Chrome / Edge**: przycisk „Zainstaluj” na górze (albo menu przeglądarki → „Zainstaluj aplikację”).
- **iPhone / iPad**: Safari → Udostępnij → „Do ekranu początkowego” (przycisk „Zainstaluj” pokazuje instrukcję).

Działa offline: otwiera się bez internetu i pokazuje ostatnio oglądane listy (tylko do odczytu). Na stronie głównej można wkleić link do listy — przydatne w zainstalowanej aplikacji, która nie ma paska adresu.

Instalacja wymaga HTTPS (poza `localhost`).

Po zmianie plików w `public/` podbij `VERSION` w `public/sw.js` — użytkownicy zobaczą „Jest nowa wersja aplikacji · Odśwież”. Ikony generuje `node tools/make-icons.js` (wymaga Playwright).

## Jak to działa

- **Link dla rodziny**: `/l/<id>` — podgląd i rezerwacje.
- **Link do edycji**: `/l/<id>#k=<klucz>` — klucz zapisuje się w przeglądarce właściciela i znika z paska adresu, żeby nie wysłać go przez przypadek.
- Goście są rozpoznawani po losowym identyfikatorze w `localStorage` — tylko osoba, która zarezerwowała, może zwolnić rezerwację.
- Dane: jeden plik JSON, zapisywany atomowo. Wystarczy dla rodziny i znajomych.

## Struktura

- `server.js` — serwer HTTP + API (`/api/lists/...`)
- `public/index.html`, `public/css/style.css` — wygląd (zieleń, biel, złoto, czerwień; EB Garamond)
- `public/js/app.js` — aplikacja
- `public/js/tree.js` — delikatna choinka z lampkami w tle kartki
- `public/js/music.js` — cicha pozytywka grająca „Cichą noc” (Web Audio, bez plików audio)
- `public/sw.js`, `public/manifest.webmanifest`, `public/icons/` — aplikacja instalowalna i offline
- `public/fonts/` — EB Garamond (SIL Open Font License, `OFL.txt`)
