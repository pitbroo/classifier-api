# Classifier API

Klasyfikacja dokumentów biznesowych przez [OpenAI Decisions API](https://developers.openai.com/api/docs/guides/decisions) oraz osobny lokalny klasyfikator tekstu. Node.js 20.6+ bez pakietów npm. Serwer nasłuchuje na 127.0.0.1, domyślnie na porcie 3000 (zmienna `PORT`).

## Dokumenty

W katalogu projektu utwórz ignorowany przez Git plik `.env.local` ze zmienną `OPENAI_API_KEY`. Uruchom serwer poleceniem `node --env-file=.env.local server.mjs`. Jeśli klucz jest już w środowisku, wystarczy `node server.mjs`.

Do PDF-ów potrzebujesz `pdftoppm` w PATH (macOS `brew install poppler`, Ubuntu `sudo apt install poppler-utils`). Tekst i zdjęcia działają bez tego programu.

```sh
curl -sS http://127.0.0.1:3000/documents/types

curl -sS http://127.0.0.1:3000/documents/classify \
  --json '{"text":"Faktura korygująca do FV/12/2026. Zwrot towaru. Przed korektą 123 zł, po korekcie 0 zł."}'

curl -sS http://127.0.0.1:3000/documents/classify \
  -H 'Content-Type: application/pdf' --data-binary @test/wyciag.pdf
```

`GET /documents/types` zwraca opisy 10 kategorii z pliku [documents.mjs](documents.mjs). Są to faktura, korekta, pro forma, paragon, zamówienie, wydanie zewnętrzne (WZ), umowa, protokół odbioru, potwierdzenie przelewu i wyciąg bankowy.

`POST /documents/classify` przyjmuje jeden dokument w JSON jako pole `text` lub surową treść z nagłówkiem `text/plain`, `application/pdf`, `image/jpeg` albo `image/png`. Limit wynosi 10 MiB na żądanie, 50 000 znaków tekstu i 6 stron PDF. Dłuższy PDF zwróci HTTP 413.

Każde poprawne żądanie klasyfikacji wysyła tekst lub obrazy do OpenAI (model `gpt-6-luna`) i może generować koszt. Serwer zamienia strony PDF na obrazy JPEG lokalnie i usuwa pliki tymczasowe po konwersji. Używaj wyłącznie dokumentów, które możesz przekazać do OpenAI. Serwer lokalny nie wymaga logowania.

Przykładowa odpowiedź dla korekty

```json
{"label":"korekta","confidence":0.95,"review":false,"reason":null}
```

Przy `review: true` etykieta jest pusta (`null`). Powodem może być dokument spoza katalogu lub nieczytelny (`other`), niska pewność (`low_confidence`) lub odmowa (`refusal`). Próg 0,80 jest wstępny. Przed automatyzacją sprawdź go na własnym zbiorze oznaczonych dokumentów. Brak klucza zwraca HTTP 503.

Uruchom `node --test` z zainstalowanym Popplerem. Testy korzystają z lokalnego serwera i symulują odpowiedzi OpenAI. Sprawdzają integrację i konwersję PDF, bez pomiaru trafności modelu.

## Lokalny klasyfikator tekstu

Osobny model Naive Bayes działa bez klucza. Uruchom `node server.mjs`, jeśli serwer jeszcze nie działa. Trening dotyczy tylko ścieżki `/classify`.

W drugim terminalu wytrenuj model na własnych przykładach z co najmniej dwiema etykietami.

```sh
curl -sS http://127.0.0.1:3000/train --json '{"examples":[
  {"text":"proszę o fakturę","label":"płatności"},
  {"text":"błędna kwota na fakturze","label":"płatności"},
  {"text":"nie działa logowanie","label":"techniczne"},
  {"text":"aplikacja nie działa","label":"techniczne"}
]}'
```

Sklasyfikuj nowy tekst.

```sh
curl -sS http://127.0.0.1:3000/classify --json '{"text":"Dzisiaj nie działa logowanie"}'
# {"label":"techniczne"}
```

Model rozpoznaje pełne słowa bez rozróżniania wielkości liter. Zwraca `{"label":null}` przy remisie lub braku znanych słów. Każdy udany trening zastępuje poprzedni model w lokalnym pliku `model.json`. API działa tylko na adresie lokalnym i nie wymaga logowania.
