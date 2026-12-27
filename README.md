# Classifier API

Lokalny klasyfikator tekstu oparty na naiwnym algorytmie Bayesa. Wymaga Node.js 20+ i nie ma zewnętrznych zależności.

Uruchom w katalogu projektu `node server.mjs`. Domyślny port 3000 można zmienić zmienną `PORT`.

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
