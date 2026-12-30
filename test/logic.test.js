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
