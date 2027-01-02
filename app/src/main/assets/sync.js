// Synchronizacja przez Dysk Google. Jeden plik JSON na przepis + zdjęcia; wygrywa nowsza zmiana.
(function (cel) {
  'use strict';
  const API = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const FOLDER = 'application/vnd.google-apps.folder';

  /**
   * o.fetch, o.token, o.przepisy() -> lista, o.maPlik(nazwa) -> Promise<bool>, o.czytajPlik(nazwa) -> Promise<Blob>,
   * o.zapiszPlik(nazwa, Blob), o.zastosuj(przepis). Zwraca {pobrane, wyslane}.
   */
  async function synchronizuj(o) {
    async function api(url, opcje = {}) {
      const r = await o.fetch(url, { ...opcje, headers: { ...opcje.headers, Authorization: 'Bearer ' + o.token } });
      if (!r.ok) throw new Error('Dysk Google odpowiedział błędem ' + r.status);
      return r;
    }

    const pliki = [];
    let strona = '';
    do {
      const q = new URLSearchParams({ q: 'trashed=false', pageSize: '1000', orderBy: 'createdTime', fields: 'nextPageToken,files(id,name,mimeType,appProperties)' });
      if (strona) q.set('pageToken', strona);
      const d = await (await api(API + '?' + q)).json();
      pliki.push(...d.files);
      strona = d.nextPageToken || '';
    } while (strona);

    let folder = (pliki.find(f => f.mimeType === FOLDER && f.name === 'Przepisy') || {}).id;
    if (!folder) {
      folder = (await (await api(API, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Przepisy', mimeType: FOLDER })
      })).json()).id;
    }

    const zdjecia = new Map(), zdalne = new Map();
    for (const f of pliki) {
      const m = /^przepis-([a-z0-9]+)\.json$/.exec(f.name);
      if (m) {
        const czas = Number((f.appProperties || {}).zmieniono) || 0;
        if (!zdalne.has(m[1]) || zdalne.get(m[1]).czas < czas) zdalne.set(m[1], { id: f.id, czas });
      } else if (f.mimeType !== FOLDER) zdjecia.set(f.name, f.id);
    }

    function wyslij(nazwa, dane, typ, id, meta) {
      const opis = { name: nazwa, ...meta };
      if (!id) opis.parents = [folder];
      const granica = 'przepisy' + Math.random().toString(36).slice(2);
      const cialo = new Blob([`--${granica}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(opis)}\r\n--${granica}\r\nContent-Type: ${typ}\r\n\r\n`, dane, `\r\n--${granica}--`]);
      return api(UPLOAD + (id ? '/' + id : '') + '?uploadType=multipart&fields=id', {
        method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + granica }, body: cialo
      }).then(r => r.json());
    }

    const wynik = { pobrane: 0, wyslane: 0 };
    const lokalny = id => o.przepisy().find(p => p.id === id);

    for (const [id, z] of zdalne) {
      const mam = lokalny(id);
      if (mam && mam.zmieniono >= z.czas) continue;
      const p = await (await api(API + '/' + z.id + '?alt=media')).json();
      if (!p.trwale) {
        let komplet = true;
        for (const n of p.pliki || []) {
          if (await o.maPlik(n)) continue;
          if (!zdjecia.has(n)) { komplet = false; continue; }
          await o.zapiszPlik(n, await (await api(API + '/' + zdjecia.get(n) + '?alt=media')).blob());
        }
        if (!komplet) continue; // zdjęcia jeszcze nie dotarły, spróbujemy następnym razem
      }
      // w trakcie pobierania mogła powstać nowsza zmiana na tym telefonie
      const teraz = lokalny(id);
      if (!teraz || teraz.zmieniono < z.czas) { o.zastosuj(p); wynik.pobrane++; }
    }

    for (const p of o.przepisy().map(p => ({ ...p }))) {
      const z = zdalne.get(p.id);
      if (z && z.czas >= p.zmieniono) continue;
      for (const n of p.pliki) {
        if (p.trwale) {
          if (zdjecia.has(n)) { await api(API + '/' + zdjecia.get(n), { method: 'DELETE' }); zdjecia.delete(n); }
        } else if (!zdjecia.has(n) && await o.maPlik(n)) {
          zdjecia.set(n, (await wyslij(n, await o.czytajPlik(n), 'image/jpeg')).id);
        }
      }
      await wyslij('przepis-' + p.id + '.json', JSON.stringify(p), 'application/json', z && z.id, { appProperties: { zmieniono: String(p.zmieniono) } });
      wynik.wyslane++;
    }
    return wynik;
  }

  /** OCR Google: obraz wgrany jako Dokument, pobrany jako tekst i od razu skasowany. */
  async function ocr(o, obraz) {
    async function api(url, opcje = {}) {
      const r = await o.fetch(url, { ...opcje, headers: { ...opcje.headers, Authorization: 'Bearer ' + o.token } });
      if (!r.ok) throw new Error('Dysk Google odpowiedział błędem ' + r.status);
      return r;
    }
    const granica = 'przepisy' + Math.random().toString(36).slice(2);
    const opis = { name: 'ocr-tymczasowy', mimeType: 'application/vnd.google-apps.document' };
    const cialo = new Blob([`--${granica}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(opis)}\r\n--${granica}\r\nContent-Type: image/jpeg\r\n\r\n`, obraz, `\r\n--${granica}--`]);
    const { id } = await (await api(UPLOAD + '?uploadType=multipart&ocrLanguage=pl&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + granica }, body: cialo
    })).json();
    try {
      const tekst = await (await api(API + '/' + id + '/export?mimeType=text/plain')).text();
      // eksport dodaje znacznik BOM i linię z podkreśleń w miejscu obrazka
      return tekst.replace(/^\uFEFF/, '').replace(/\r/g, '').replace(/^_{5,}$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    } finally {
      await api(API + '/' + id, { method: 'DELETE' }).catch(() => {});
    }
  }

  const Sync = { synchronizuj, ocr };
  if (typeof module !== 'undefined') module.exports = Sync; else cel.Sync = Sync;
})(this);
