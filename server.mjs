import { createServer } from 'node:http';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const file = 'model.json';
let model = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

function tokenize(text) {
  const tokens = typeof text === 'string' && text.normalize().toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!tokens) throw new Error('Podaj tekst zawierający litery lub cyfry.');
  return tokens;
}

function train(examples) {
  if (!Array.isArray(examples)) throw new Error('Podaj tablicę examples.');
  const classes = new Map();
  const vocabulary = new Set();
  for (const row of examples) {
    const label = typeof row?.label === 'string' && row.label.trim();
    if (!label) throw new Error('Każdy przykład wymaga etykiety label.');
    const group = classes.get(label) ?? { label, docs: 0, total: 0, counts: Object.create(null) };
    group.docs++;
    for (const word of tokenize(row.text)) {
      vocabulary.add(word);
      group.total++;
      group.counts[word] = (group.counts[word] ?? 0) + 1;
    }
    classes.set(label, group);
  }
  if (classes.size < 2) throw new Error('Podaj co najmniej dwie różne etykiety.');
  return { classes: [...classes.values()], size: vocabulary.size };
}

function classify(text) {
  const words = tokenize(text).filter(w => model.classes.some(c => Object.hasOwn(c.counts, w)));
  if (!words.length) return { label: null };
  // Multinomial Naive Bayes z wygładzaniem Laplace’a.
  const score = c => words.reduce((sum, w) => {
    const count = Object.hasOwn(c.counts, w) ? c.counts[w] : 0;
    return sum + Math.log((count + 1) / (c.total + model.size));
  }, Math.log(c.docs));
  const scores = model.classes.map(score);
  const best = Math.max(...scores);
  return { label: scores.indexOf(best) === scores.lastIndexOf(best)
    ? model.classes[scores.indexOf(best)].label : null };
}

createServer(async (req, res) => {
  function send(status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data) + '\n');
  }
  if (req.method !== 'POST' || !['/train', '/classify'].includes(req.url))
    return send(404, { error: 'Użyj POST /train lub POST /classify.' });
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    return send(415, { error: 'Wymagany format application/json.' });
  try {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) {
      body += chunk;
      if (body.length > 1_000_000) return send(413, { error: 'Za dużo danych.' });
    }
    const data = JSON.parse(body);
    if (req.url === '/train') {
      const next = train(data?.examples);
      writeFileSync(file + '.tmp', JSON.stringify(next));
      renameSync(file + '.tmp', file);
      model = next;
      return send(200, { labels: model.classes.map(c => c.label) });
    }
    if (!model) return send(409, { error: 'Najpierw wytrenuj model.' });
    send(200, classify(data?.text));
  } catch (e) {
    if (e.code) return send(500, { error: 'Błąd serwera.' });
    send(400, { error: e instanceof SyntaxError ? 'Niepoprawny JSON.' : e.message });
  }
}).listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
