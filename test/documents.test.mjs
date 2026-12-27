import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createApp } from '../app.mjs';
import { classifyDocument, types } from '../documents.mjs';

const examples = {
  faktura: 'Faktura VAT 1/04. Nabywca Beta. Netto 100 zł, VAT 23 zł, brutto 123 zł.',
  korekta: 'Korekta do faktury 1/04. Przed korektą 123 zł, po korekcie 98,40 zł.',
  pro_forma: 'PRO FORMA nr 32. Po wpłacie zaliczki wystawimy fakturę VAT.',
  paragon: 'PARAGON FISKALNY. Chleb 1 x 5,00. SUMA PLN 5,00. GOTÓWKA.',
  zamowienie: 'Zamawiamy 20 krzeseł po 150 zł. Dostawa do 12 maja do magazynu nr 4.',
  wydanie_wz: 'WZ 4/26. Magazyn A. Wydano 20 krzeseł. Podpis odbiorcy.',
  umowa: 'Umowa najmu. Wynajmujący oddaje lokal w najem. Najemca zapłaci czynsz.',
  protokol_odbioru: 'Komisja odebrała prace z umowy 42 bez zastrzeżeń. Podpisy stron.',
  potwierdzenie_przelewu: 'Przelew wykonany. Nadawca Alfa, odbiorca Beta, tytuł FV 4, kwota 123 zł.',
  wyciag_bankowy: 'Historia rachunku 01–30 kwietnia. Saldo otwarcia 1000 zł. Saldo zamknięcia 1490 zł.'
};

const choice = (value, confidence = 0.95) => ({
  type: 'choice', name: 'document_type', choice: value, confidence
});
const mock = answer => ({ apiKey: 'test', request: async () => Response.json({ answers: [answer] }) });
const decide = opts => classifyDocument('text/plain', Buffer.from('Test'), opts);

test('HTTP: katalog i wszystkie odpowiedzi symulowanego Decisions API', async t => {
  let sent, answer;
  const app = createApp({ apiKey: 'test', request: async (url, opts) => {
    sent = { url, headers: opts.headers, ...JSON.parse(opts.body) };
    return Response.json({ answers: [answer] });
  }}).listen(0, '127.0.0.1');
  t.after(() => app.close());
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}/documents`;
  assert.deepEqual(await (await fetch(base + '/types')).json(), types);
  assert.deepEqual(Object.keys(types), Object.keys(examples));
  for (const [label, text] of Object.entries(examples)) {
    answer = choice(label);
    const res = await fetch(base + '/classify', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { label, review: false, confidence: 0.95, reason: null });
    assert.equal(sent.url, 'https://api.openai.com/v1/decisions');
    assert.equal(sent.headers.Authorization, 'Bearer test');
    assert.equal(sent.model, 'gpt-6-luna');
    assert.equal(sent.input, text);
    assert.equal(sent.questions[0].type, 'choice');
    assert.deepEqual(sent.questions[0].choices.map(c => c.value), [...Object.keys(types), 'inne']);
  }
});

test('niepewność, dokument spoza katalogu i odmowa wymagają weryfikacji', async () => {
  for (const [answer, reason] of [[choice('umowa', 0.79), 'low_confidence'], [choice('inne'), 'other'],
    [{ type: 'refusal', name: 'document_type' }, 'refusal']]) {
    const result = await decide(mock(answer));
    assert.equal(result.label, null);
    assert.equal(result.review, true);
    assert.equal(result.reason, reason);
  }
  assert.equal((await decide(mock(choice('umowa', 0.8)))).label, 'umowa');
});

test('błędne dane i brak klucza nie wywołują OpenAI', async () => {
  const options = { apiKey: 'test', request: () => assert.fail() };
  await assert.rejects(decide({ ...options, apiKey: '' }), { status: 503 });
  for (const [mime, status] of [['image/png', 400], ['text/plain', 400], ['text/html', 415]])
    await assert.rejects(classifyDocument(mime, Buffer.from(' '), options), { status });
});

test('nieznane etykiety, błędna pewność i limit żądań', async () => {
  for (const value of [choice('spoza'), choice('umowa', 1.1), null])
    await assert.rejects(decide(mock(value)), { status: 502 });
  await assert.rejects(decide({ apiKey: 'test', request: () => new Response(null, { status: 429 }) }), { status: 429 });
});

test('obie strony PDF są obrazami JPEG w jednym żądaniu', async () => {
  const pdf = await readFile(new URL('wyciag.pdf', import.meta.url));
  let input;
  await classifyDocument('application/pdf', pdf, { apiKey: 'test', request: (_, opts) => {
    input = JSON.parse(opts.body).input;
    return Response.json({ answers: [choice('wyciag_bankowy')] });
  }});
  const pages = input[0].content;
  assert.equal(pages.length, 2);
  assert.notEqual(pages[0].image_url, pages[1].image_url);
  for (const p of pages) {
    assert.equal(p.type, 'input_image');
    assert.ok(p.image_url.startsWith('data:image/jpeg;base64,/9j/'));
  }
});
