const test = require('node:test');
const assert = require('node:assert');
const L = require('../app/src/main/assets/logic.js');

const p = (nazwa, tekst, dodano = 1) => ({ nazwa, tekst, opis: '', hasla: '', kategoria: '', dodano });
const baza = [p('Babka', '2 szklanki mąki, 4 jajek'), p('Drugie', 'posypać mąką'), p('Inne', 'makaron i pomidory')];
const nazwy = q => L.szukaj(baza, q).map(x => x.nazwa).sort();

test('odmiana słów', () => {
  assert.deepStrictEqual(nazwy('mąka'), ['Babka', 'Drugie']);
  assert.deepStrictEqual(nazwy('jajka, mąki'), ['Babka']);
  assert.deepStrictEqual(nazwy('pomidor'), ['Inne']);
  assert.deepStrictEqual(nazwy('czekolada'), []);
});

test('kategorie', () => {
  assert.strictEqual(L.kategoria('Sernik babci', ''), 'Ciasta i desery');
  assert.strictEqual(L.kategoria('x', 'Rosół\nkurczak, makaron'), 'Zupy');
  assert.strictEqual(L.kategoria('IMG', 'nieczytelne'), '');
});

require('node:test')('duplikaty: ten sam adres albo ta sama treść', () => {
  const assert = require('node:assert');
  const L = require('../app/src/main/assets/logic.js');
  const lista = [{ tekst: 'Źródło: https://www.przyklad.pl/sernik/\n\nser' }, { tekst: 'Zupa pomidorowa: pomidory, bulion, śmietana i makaron.' }];
  assert.strictEqual(L.duplikat(lista, { tekst: 'Źródło: http://przyklad.pl/sernik?utm_source=fb&fbclid=x\nnowa treść' }), lista[0]);
  assert.strictEqual(L.duplikat(lista, { tekst: 'zupa POMIDOROWA - pomidory, bulion, smietana i makaron' }), lista[1]);
  assert.strictEqual(L.duplikat(lista, { tekst: 'Źródło: https://przyklad.pl/?p=12' }), undefined);
  assert.strictEqual(L.duplikat([{ tekst: '' }], { tekst: '' }), undefined);
});

require('node:test')('YouTube: różne linki, opis filmu, duplikaty', () => {
  const assert = require('node:assert');
  const L = require('../app/src/main/assets/logic.js');
  for (const a of ['https://youtu.be/AbC_dEf-123?si=x', 'https://m.youtube.com/watch?app=m&v=AbC_dEf-123', 'https://www.youtube.com/shorts/AbC_dEf-123']) {
    assert.strictEqual(L.youtube(a), 'AbC_dEf-123');
  }
  assert.strictEqual(L.youtube('https://przyklad.pl/watch?v=AbC_dEf-123'), '');
  const opis = 'Składniki:\n- "ser" 1 kg \\ masło';
  const doc = {
    title: 'Sernik babci - YouTube',
    querySelector: () => null,
    querySelectorAll: () => [{ textContent: 'var a=1;' }, { textContent: 'var ytInitialPlayerResponse = ' + JSON.stringify({ videoDetails: { shortDescription: opis, x: 'y' } }) }]
  };
  const w = L.zeStrony(doc, 'https://youtu.be/AbC_dEf-123');
  assert.strictEqual(w.nazwa, 'Sernik babci');
  assert.ok(w.tekst.endsWith(opis));
  assert.strictEqual(L.duplikat([w], { tekst: 'Źródło: https://www.youtube.com/watch?v=AbC_dEf-123' }), w);
  assert.strictEqual(L.duplikat([w], { tekst: 'Źródło: https://youtu.be/abc_def-123' }), undefined);
});

require('node:test')('YouTube: opis bez linków, spisu czasów i hashtagów', () => {
  const assert = require('node:assert');
  const L = require('../app/src/main/assets/logic.js');
  const opis = 'Pyszny makowiec.\n\nZobaczcie też inne filmy:\n"Makownik" - https://youtu.be/-6H2g7mZM0w\n\nNA SKRÓTY:\n01:07 – składniki\n16:20 – i gotowe\n\nZapraszam na profil: https://instagram.com/x/\n\nSKŁADNIKI:\n500 g maku https://sklep.pl/mak\n2 jajka\n\n#menu #kuchnia';
  const doc = { title: 'M - YouTube', querySelector: () => null, querySelectorAll: () => [{ textContent: '"shortDescription":' + JSON.stringify(opis) }] };
  assert.strictEqual(L.zeStrony(doc, 'https://youtu.be/YfPIvWRXSg8').tekst,
    'Źródło: https://youtu.be/YfPIvWRXSg8\n\nPyszny makowiec.\n\nSKŁADNIKI:\n500 g maku\n2 jajka');
});
