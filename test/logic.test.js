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
