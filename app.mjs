import { ApiError, classifyDocument, types } from './documents.mjs';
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

export function createApp(options = { apiKey: process.env.OPENAI_API_KEY }) {
  return createServer(async (req, res) => {
    function send(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data) + '\n');
    }
    if (req.method === 'GET' && req.url === '/documents/types') return send(200, types);
    const documents = req.url === '/documents/classify';
    if (req.method !== 'POST' || (!documents && !['/train', '/classify'].includes(req.url)))
      return send(404, { error: 'Nieznany endpoint.' });
    if (req.headers.origin && req.headers.origin !== `http://127.0.0.1:${req.socket.localPort}`)
      return send(403, { error: 'Niedozwolone źródło żądania.' });
    const mime = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
    if (!documents && mime !== 'application/json')
      return send(415, { error: 'Wymagany format application/json.' });
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > (documents ? 10 * 1024 * 1024 : 4_000_000))
          return send(413, { error: 'Za dużo danych.' });
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      if (documents) return send(200, await classifyDocument(mime, body, options));
      const text = body.toString();
      if (text.length > 1_000_000) return send(413, { error: 'Za dużo danych.' });
      const data = JSON.parse(text);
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
      if (e instanceof ApiError) return send(e.status, { error: e.message });
      if (e.code || (documents && !(e instanceof SyntaxError))) return send(500, { error: 'Błąd serwera.' });
      send(400, { error: e instanceof SyntaxError ? 'Niepoprawny JSON.' : e.message });
    }
  });
}
