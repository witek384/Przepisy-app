const test = require('node:test');
const assert = require('node:assert');
const { synchronizuj } = require('../app/src/main/assets/sync.js');

function dysk() {
  const pliki = new Map();
  let nr = 0;
  const json = d => ({ ok: true, json: async () => d });
  async function fetch(url, o = {}) {
    assert.strictEqual(o.headers.Authorization, 'Bearer t');
    const u = new URL(url);
    const id = u.pathname.split('/files/')[1];
    if (u.pathname.startsWith('/upload/')) {
      const granica = o.headers['Content-Type'].split('boundary=')[1];
      const [, a, b] = (await o.body.text()).split('--' + granica);
      const meta = JSON.parse(a.slice(a.indexOf('\r\n\r\n') + 4));
      const dane = b.slice(b.indexOf('\r\n\r\n') + 4, -2);
      const klucz = id || 'f' + ++nr;
      pliki.set(klucz, { ...pliki.get(klucz), id: klucz, ...meta, dane });
      return json({ id: klucz });
    }
    if (o.method === 'DELETE') { pliki.delete(id); return { ok: true }; }
    if (o.method === 'POST') { const k = 'f' + ++nr; pliki.set(k, { id: k, ...JSON.parse(o.body) }); return json({ id: k }); }
    if (id) { const d = pliki.get(id).dane; return { ok: true, json: async () => JSON.parse(d), blob: async () => new Blob([d]) }; }
    return json({ files: [...pliki.values()] });
  }
  return { fetch, pliki };
}

function telefon(d) {
  const lista = [], zdjecia = new Map();
  const sync = () => synchronizuj({
    fetch: d.fetch, token: 't', przepisy: () => lista,
    maPlik: async n => zdjecia.has(n), czytajPlik: async n => new Blob([zdjecia.get(n)]),
    zapiszPlik: async (n, b) => zdjecia.set(n, await b.text()),
    zastosuj: p => { const i = lista.findIndex(x => x.id === p.id); if (i < 0) lista.push(p); else lista[i] = p; }
  });
  return { lista, zdjecia, sync };
}

test('dwa telefony: dodanie, edycja, konflikt i usunięcie', async () => {
  const d = dysk(), a = telefon(d), b = telefon(d);
  a.zdjecia.set('x.jpg', 'obraz');
  a.lista.push({ id: 'p1', nazwa: 'Sernik', pliki: ['x.jpg'], zmieniono: 1 });
  assert.deepStrictEqual(await a.sync(), { pobrane: 0, wyslane: 1 });
  assert.deepStrictEqual(await b.sync(), { pobrane: 1, wyslane: 0 });
  assert.strictEqual(b.zdjecia.get('x.jpg'), 'obraz');
  assert.deepStrictEqual(await b.sync(), { pobrane: 0, wyslane: 0 });

  a.lista[0] = { ...a.lista[0], nazwa: 'starsza', zmieniono: 2 };
  b.lista[0] = { ...b.lista[0], nazwa: 'nowsza', zmieniono: 3 };
  await b.sync(); await a.sync();
  assert.strictEqual(a.lista[0].nazwa, 'nowsza');

  a.lista[0] = { ...a.lista[0], trwale: true, zmieniono: 4 };
  await a.sync(); await b.sync();
  assert.strictEqual(b.lista[0].trwale, true);
  assert.ok(![...d.pliki.values()].some(f => f.name === 'x.jpg'));
});

test('OCR Google: wgrywa jako Dokument, czyści tekst i kasuje plik tymczasowy', async () => {
  const { ocr } = require('../app/src/main/assets/sync.js');
  const wywolania = [];
  const fetch = async (url, o = {}) => {
    wywolania.push([o.method || 'GET', url]);
    if (url.includes('/upload/')) {
      assert.ok((await o.body.text()).includes('application/vnd.google-apps.document'));
      return { ok: true, json: async () => ({ id: 'x1' }) };
    }
    return { ok: true, text: async () => '\uFEFF________________\r\n\r\nSernik\r\n\r\n\r\n\r\n1 kg sera\r\n' };
  };
  assert.strictEqual(await ocr({ fetch, token: 't' }, new Blob(['x'])), 'Sernik\n\n1 kg sera');
  assert.deepStrictEqual(wywolania.map(w => w[0]), ['POST', 'GET', 'DELETE']);
  assert.ok(wywolania[0][1].includes('ocrLanguage=pl'));
});
