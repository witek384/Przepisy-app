'use strict';
const App = (() => {
  const $ = s => document.querySelector(s);
  const ekran = $('#ekran');
  const DNI_W_KOSZU = 30;
  let przepisy = [], widok = { typ: 'lista' }, fraza = '', filtr = null, nowaWersja = '', gotowanie = '', ocrDla = '';
  let ustawienia = false;
  // błąd synchronizacji widać także przy zwiniętych ustawieniach
  const ostrzezenie = t => /nieudana|zalogować|błąd/i.test(t) ? '⚠️' : '';

  const h = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PLIK = /^[A-Za-z0-9_-]+\.[a-z0-9]{1,5}$/;

  function popraw(p) {   // dane z kopii mogą być niepełne
    return {
      id: String(p.id), nazwa: String(p.nazwa || 'Przepis'), kategoria: String(p.kategoria || ''),
      tekst: String(p.tekst || ''), opis: String(p.opis || ''), hasla: String(p.hasla || ''),
      pliki: (p.pliki || []).filter(n => PLIK.test(n)), dodano: Number(p.dodano) || Date.now(), usunieto: Number(p.usunieto) || 0,
      zmieniono: Number(p.zmieniono) || Number(p.dodano) || Date.now(), trwale: !!p.trwale, odradzany: !!p.odradzany
    };
  }

  function utrwal() {
    if (!Android.zapisz(JSON.stringify({ wersja: 1, przepisy }))) alert('Nie udało się zapisać. Sprawdź wolne miejsce w telefonie.');
  }

  let zaplanowana = 0, trwa = false, ponownie = false, czekaNaToken = false, stan = '';

  function zapisz(p) {
    if (p) p.zmieniono = Date.now();
    utrwal();
    if (p) zaplanujSync();
  }

  function zaplanujSync() {
    clearTimeout(zaplanowana);
    zaplanowana = setTimeout(() => synchronizuj(false), 2000);
  }

  // mówi części natywnej, czy można teraz po cichu zainstalować aktualizację
  function stanWolne() {
    const wpisane = ['#link', '#wklej'].some(s => $(s) && $(s).value);
    Android.wolne(widok.typ !== 'edycja' && !gotowanie && !wpisane && !trwa && !czekaNaToken && $('#czekaj').hidden);
  }

  function baner() {
    if ($('#akt')) $('#akt').innerHTML = nowaWersja ? `<div class="karta"><b>Dostępna aktualizacja ${h(nowaWersja)}</b>
      <p class="maly">Na nowszych telefonach zainstaluje się sama po schowaniu aplikacji.</p>
      <div class="rzad"><button class="g" data-a="aktualizuj">Zainstaluj teraz</button></div>
      <p class="maly">Nie działa? <a href="https://github.com/witek384/Przepisy-app/releases/latest">Pobierz przez przeglądarkę</a></p></div>` : '';
  }

  function status(t) {
    stan = t;
    if ($('#ostrz')) $('#ostrz').textContent = ostrzezenie(t);
    if ($('#stan')) $('#stan').textContent = t;
  }

  function synchronizuj(recznie) {
    if (!Android.konto()) return;
    if (trwa || czekaNaToken) { ponownie = true; return; }
    czekaNaToken = true;
    status('Synchronizuję…');
    stanWolne();
    Android.token(recznie);
  }

  // Google przyjmuje do OCR obrazy do ok. 2 MB
  async function dlaOcr(blob) {
    const b = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    for (let skala = Math.min(1, 2000 / b.width); ; skala *= 0.8) {
      c.width = Math.round(b.width * skala);
      c.height = Math.round(b.height * skala);
      c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
      const wynik = await new Promise(tak => c.toBlob(tak, 'image/jpeg', 0.85));
      if (wynik.size < 2e6) return wynik;
    }
  }

  async function dokladnyOdczyt(token, id) {
    const p = znajdz(id);
    try {
      const strony = [];
      for (const [i, n] of p.pliki.entries()) {
        czekaj(`Google odczytuje stronę ${i + 1} z ${p.pliki.length}…`);
        const obraz = await dlaOcr(await (await fetch('pliki/' + n)).blob());
        strony.push(await Sync.ocr({ fetch: (u, o) => fetch(u, o), token }, obraz));
      }
      const tekst = strony.filter(Boolean).join('\n\n');
      czekaj('');
      if (!tekst) alert('Google nie znalazł tekstu na zdjęciu.');
      else if (confirm('Zastąpić odczytany tekst tym?\n\n' + tekst.slice(0, 600) + (tekst.length > 600 ? '…' : ''))) {
        const teraz = znajdz(id);
        teraz.tekst = tekst;
        if (!teraz.kategoria) teraz.kategoria = Logika.kategoria(teraz.nazwa, tekst);
        zapisz(teraz);
        if (widok.typ === 'pokaz') rysuj();
      }
    } catch (e) {
      czekaj('');
      alert('Nie udało się odczytać: ' + e.message);
    }
  }

  async function zTokenem(token) {
    czekaNaToken = false;
    trwa = true;
    if (ocrDla) {
      const id = ocrDla;
      ocrDla = '';
      await dokladnyOdczyt(token, id);
      trwa = false;
      stanWolne();
      if (ponownie) { ponownie = false; zaplanujSync(); }
      return;
    }
    try {
      const w = await Sync.synchronizuj({
        fetch: (u, o) => fetch(u, o), token, przepisy: () => przepisy,
        maPlik: async n => PLIK.test(n) && (await fetch('pliki/' + n)).ok,
        czytajPlik: async n => (await fetch('pliki/' + n)).blob(),
        zapiszPlik: async (n, b) => {
          const url = await new Promise((tak, nie) => { const f = new FileReader(); f.onload = () => tak(f.result); f.onerror = nie; f.readAsDataURL(b); });
          if (!PLIK.test(n) || !Android.zapiszPlik(n, url.slice(url.indexOf(',') + 1))) throw new Error('Nie udało się zapisać zdjęcia');
        },
        zastosuj: dane => {
          const p = popraw(dane);
          const i = przepisy.findIndex(x => x.id === p.id);
          if (p.trwale) Android.usunPliki(JSON.stringify(p.pliki));
          if (i < 0) przepisy.push(p); else przepisy[i] = p;
          utrwal();
        }
      });
      status('Zsynchronizowano ' + new Date().toLocaleTimeString('pl').slice(0, 5));
      // formularza edycji nie przerysowujemy, żeby nie skasować wpisywanego tekstu
      if (w.pobrane) { if (widok.typ === 'lista') wyniki(); else if (widok.typ !== 'edycja') rysuj(); }
    } catch (e) {
      status('Synchronizacja nieudana: ' + e.message);
    }
    trwa = false;
    stanWolne();
    if (ponownie) { ponownie = false; zaplanujSync(); }
  }

  function start() {
    const json = Android.wczytaj();
    // uszkodzonej bazy nie nadpisujemy pustą
    if (json) przepisy = JSON.parse(json).przepisy.map(popraw);
    const granica = Date.now() - DNI_W_KOSZU * 864e5;
    const stare = przepisy.filter(p => p.usunieto && !p.trwale && p.usunieto < granica);
    if (stare.length) {
      stare.forEach(p => Object.assign(p, { trwale: true, tekst: '', opis: '', hasla: '', zmieniono: Date.now() }));
      utrwal();
      Android.usunPliki(JSON.stringify(stare.flatMap(p => p.pliki)));
    }
    rysuj();
    Android.gotowe();
    synchronizuj(false);
  }

  const aktywne = () => przepisy.filter(p => !p.usunieto && !p.trwale);
  const znajdz = id => przepisy.find(p => p.id === id);
  const ikona = k => (Logika.KATEGORIE[k] || ['📄'])[0];
  const czekaj = t => { $('#czekaj b').textContent = t || ''; $('#czekaj').hidden = !t; stanWolne(); };

  function idz(typ, id) { widok = { typ, id }; rysuj(); window.scrollTo(0, 0); }

  function nowy(dane) {
    const nazwa = (dane.nazwa || (dane.tekst || '').split('\n').find(l => l.trim()) || 'Nowy przepis').trim().slice(0, 80);
    const p = popraw({ ...dane, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), nazwa, dodano: Date.now() });
    const jest = Logika.duplikat(aktywne(), p);
    if (jest && !confirm('Ten przepis chyba już masz: „' + jest.nazwa + '”' + (jest.odradzany ? ' (oznaczony „Nie polecam”)' : '') + '.\n\nOK – dodaj drugi raz\nAnuluj – pokaż ten, który masz')) {
      if (p.pliki.length) Android.usunPliki(JSON.stringify(p.pliki));
      return idz('pokaz', jest.id);
    }
    p.kategoria = Logika.kategoria(p.nazwa, p.tekst);
    przepisy.push(p);
    zapisz(p);
    idz('edycja', p.id);
  }

  // ---- ekrany ----
  function wyniki() {
    let lista = Logika.szukaj(aktywne(), fraza);
    if (filtr === '!') lista = lista.filter(p => p.odradzany);
    else if (filtr !== null) lista = lista.filter(p => p.kategoria === filtr && !p.odradzany);
    else if (!fraza.trim()) lista = lista.filter(p => !p.odradzany);
    const ile = `Wszystkich przepisów: <b>${aktywne().length}</b>` + (fraza || filtr !== null ? ` · pokazanych: <b>${lista.length}</b>` : '');
    $('#wyniki').innerHTML = `<p class="maly">${ile}</p>` + (lista.map(p => `
      <div class="karta" data-a="pokaz" data-id="${h(p.id)}">
        <h2>${h(p.nazwa)}</h2><span class="p">${ikona(p.kategoria)} ${h(p.kategoria || 'Bez kategorii')}</span>${p.odradzany ? ' <span class="p">👎 Nie polecam</span>' : ''}
        <p class="skrot">${h((p.opis || p.tekst).slice(0, 200))}</p>
      </div>`).join('') || '<div class="karta">Nic tu jeszcze nie ma.</div>');
  }

  function chipy() {
    const c = (nazwa, wartosc) => `<button data-a="filtr" data-v="${h(JSON.stringify(wartosc))}" class="${filtr === wartosc ? 'w' : ''}">${nazwa}</button>`;
    $('.k').innerHTML = c('Wszystkie', null) + Object.entries(Logika.KATEGORIE).map(([k, v]) => c(v[0] + ' ' + h(k), k)).join('') + c('Bez kategorii', '') + c('👎 Niepolecane', '!');
  }

  const EKRANY = {
    lista() {
      ekran.innerHTML = `<h1>Moje przepisy</h1>
        <div id="akt"></div>
        <input type="search" id="q" placeholder="Szukaj, np. sernik rodzynki" value="${h(fraza)}">
        <details><summary>➕ Dodaj nowy przepis</summary>
          <div class="rzad"><button class="g" data-a="aparat">📷 Aparat</button><button class="g" data-a="pliki">🖼️ Zdjęcia / PDF</button></div>
          <p class="maly">Kilka stron jednego przepisu wybierz naraz w „Zdjęcia / PDF”.</p>
          <input id="link" type="url" placeholder="Link do przepisu"><button data-a="link">🔗 Pobierz ze strony</button>
          <textarea id="wklej" rows="4" placeholder="Albo wklej tekst przepisu"></textarea><button data-a="wklej">📝 Zapisz tekst</button>
        </details>
        <div class="k"></div><div id="wyniki"></div>
        <details id="ust"${ustawienia ? ' open' : ''}><summary>⚙️ Ustawienia <span id="ostrz">${ostrzezenie(stan)}</span></summary>
          ${Android.konto() ? `<p class="maly">Wspólne przepisy: ${h(Android.konto())}<br><span id="stan">${h(stan)}</span></p>
            <div class="rzad"><button class="g" data-a="synchronizuj">Synchronizuj</button><button data-a="odlacz">Odłącz konto</button></div>`
    : `<p class="maly">Wybierz to samo konto Google na obu telefonach, a przepisy będą wspólne.</p><button class="g" data-a="polacz">Połącz konto Google</button>`}
          <div class="rzad"><button data-a="kosz">🗑️ Kosz</button><button data-a="zglos">✉️ Zgłoś błąd</button></div>
          <p class="maly">${Android.konto() ? 'Synchronizacja to nie kopia: błędna zmiana trafia na oba telefony. Warto czasem zapisać kopię.'
    : 'Przepisy są tylko w tym telefonie. Rób kopię i trzymaj ją w innym miejscu.'}</p>
          <div class="k"><button data-a="eksport">Zapisz kopię</button><button data-a="import">Wczytaj kopię</button></div>
          <p class="maly">Wersja ${h(Android.wersja())}</p>
        </details>`;
      $('#ust').ontoggle = e => { ustawienia = e.target.open; };
      baner();
      chipy();
      wyniki();
      $('#q').oninput = e => { fraza = e.target.value; wyniki(); };
    },
    pokaz(p) {
      const tresc = p.tekst ? (p.pliki.length ? `<details${gotowanie ? ' open' : ''}><summary>Odczytany tekst (może mieć błędy)</summary><div class="tresc">${h(p.tekst)}</div></details>` : `<div class="karta tresc">${h(p.tekst)}</div>`) : '';
      ekran.innerHTML = `<button data-a="lista">‹ Lista</button><h1>${h(p.nazwa)}</h1><span class="p">${ikona(p.kategoria)} ${h(p.kategoria || 'Bez kategorii')}</span>
        <div class="rzad"><button class="g" data-a="wyslij">Wyślij</button><button data-a="edycja">Edytuj</button><button class="u" data-a="usun">Usuń</button></div>
        <div class="rzad"><button class="${gotowanie ? 'g' : ''}" data-a="gotowanie">👨‍🍳 ${gotowanie ? 'Zakończ gotowanie' : 'Tryb gotowania'}</button></div>
        <div class="rzad"><button class="${p.odradzany ? 'u' : ''}" data-a="odradz">${p.odradzany ? '👎 Niepolecany – cofnij' : '👎 Nie polecam'}</button></div>
        ${gotowanie ? '<p class="maly">Ekran nie będzie gasł, a tekst jest większy.</p>' : ''}
        ${p.pliki.map(n => `<img src="pliki/${h(n)}" alt="Oryginał">`).join('')}
        ${p.pliki.length && Android.konto() ? '<div class="rzad"><button data-a="ocr">🔍 Odczytaj dokładniej (Google)</button></div>' : ''}
        ${p.pliki.length ? '' : tresc}
        ${p.opis ? `<h2>Opis wykonania</h2><div class="karta tresc">${h(p.opis)}</div>` : ''}
        ${p.pliki.length ? tresc : ''}`;
    },
    edycja(p) {
      const opcje = [''].concat(Object.keys(Logika.KATEGORIE)).map(k => `<option value="${h(k)}"${k === p.kategoria ? ' selected' : ''}>${h(k || 'Bez kategorii')}</option>`).join('');
      const strony = p.pliki.map((n, i) => i + 1).join(' ');
      ekran.innerHTML = `<button data-a="pokaz">‹ Wróć bez zapisu</button><h1>Edytuj przepis</h1>
        <label>Nazwa<input id="e-nazwa" value="${h(p.nazwa)}"></label>
        <label>Kategoria<select id="e-kategoria">${opcje}</select></label>
        ${p.pliki.length > 1 ? `<label>Kolejność stron<input id="e-strony" value="${strony}"></label>` : ''}
        ${p.pliki.length ? `<label>Opis wykonania<textarea id="e-opis" rows="8">\n${h(p.opis)}</textarea></label>` : ''}
        <label>Treść przepisu${p.pliki.length ? ' (odczyt ze zdjęcia)' : ''}<textarea id="e-tekst" rows="14">\n${h(p.tekst)}</textarea></label>
        ${p.pliki.length ? '' : `<label>Opis wykonania<textarea id="e-opis" rows="8">\n${h(p.opis)}</textarea></label>`}
        <label>Hasła do wyszukiwania<input id="e-hasla" value="${h(p.hasla)}"></label>
        <div class="rzad"><button class="g" data-a="zapisz">Zapisz</button></div>`;
    },
    kosz() {
      const lista = przepisy.filter(p => p.usunieto && !p.trwale);
      ekran.innerHTML = `<button data-a="lista">‹ Lista</button><h1>Kosz</h1><p class="maly">Usuwane na stałe po ${DNI_W_KOSZU} dniach.</p>` +
        (lista.map(p => `<div class="karta"><h2>${h(p.nazwa)}</h2><button data-a="przywroc" data-id="${h(p.id)}">Przywróć</button></div>`).join('') || '<p>Kosz jest pusty.</p>');
    }
  };

  function rysuj() {
    const p = widok.id && znajdz(widok.id);
    if ((widok.typ === 'pokaz' || widok.typ === 'edycja') && !p) widok = { typ: 'lista' };
    if (widok.typ !== 'pokaz' || widok.id !== gotowanie) gotowanie = '';
    ekran.classList.toggle('gotuj', !!gotowanie);
    Android.niegas(!!gotowanie);
    EKRANY[widok.typ](p);
    stanWolne();
  }

  const AKCJE = {
    lista: () => idz('lista'), kosz: () => idz('kosz'),
    pokaz: el => idz('pokaz', el.dataset.id || widok.id),
    edycja: () => idz('edycja', widok.id),
    filtr: el => { filtr = JSON.parse(el.dataset.v); chipy(); wyniki(); },
    aparat: () => Android.aparat(), pliki: () => Android.wybierzPliki(),
    eksport: () => { zapisz(); Android.eksport(); }, import: () => Android.importKopii(),
    odradz() {
      const p = znajdz(widok.id);
      p.odradzany = !p.odradzany;
      zapisz(p);
      rysuj();
    },
    gotowanie() { gotowanie = gotowanie ? '' : widok.id; rysuj(); },
    ocr() {
      if (trwa || czekaNaToken) return alert('Trwa synchronizacja. Spróbuj za chwilę.');
      ocrDla = widok.id;
      czekaNaToken = true;
      czekaj('Łączę z Google…');
      Android.token(true);
    },
    zglos: () => Android.zglosBlad(), aktualizuj: () => Android.aktualizuj(),
    link() { pobierz($('#link').value); },
    wklej() { const t = $('#wklej').value.trim(); if (t) nowy({ tekst: t }); },
    zapisz() {
      const p = znajdz(widok.id);
      const s = $('#e-strony');
      if (s) {
        const n = (s.value.match(/\d+/g) || []).map(Number);
        if (n.length !== p.pliki.length || new Set(n).size !== n.length || n.some(x => x < 1 || x > n.length)) {
          return alert('Podaj każdy numer strony dokładnie raz.');
        }
        p.pliki = n.map(x => p.pliki[x - 1]);
      }
      p.nazwa = $('#e-nazwa').value.trim() || p.nazwa;
      p.kategoria = $('#e-kategoria').value;
      p.opis = $('#e-opis').value.trim();
      p.tekst = $('#e-tekst').value.trim();
      p.hasla = $('#e-hasla').value.trim();
      zapisz(p);
      idz('pokaz', p.id);
    },
    usun() {
      if (!confirm('Przenieść przepis do kosza?')) return;
      const p = znajdz(widok.id);
      p.usunieto = Date.now();
      zapisz(p);
      idz('lista');
    },
    przywroc(el) { const p = znajdz(el.dataset.id); p.usunieto = 0; zapisz(p); rysuj(); },
    polacz: () => Android.polaczKonto(),
    synchronizuj: () => synchronizuj(true),
    odlacz() { Android.odlaczKonto(); status(''); rysuj(); },
    wyslij() {
      const p = znajdz(widok.id);
      const tresc = p.pliki.length ? '' : p.tekst;
      const tekst = [tresc.startsWith(p.nazwa) ? '' : p.nazwa, tresc, p.opis].filter(Boolean).join('\n\n');
      Android.udostepnij(p.nazwa, tekst, JSON.stringify(p.pliki));
    }
  };

  function pobierz(adres) {
    const a = (String(adres).match(/https?:\/\/\S+/) || [])[0];
    if (!a) return alert('Wklej adres strony zaczynający się od https://');
    czekaj('Pobieram przepis…');
    const film = Logika.youtube(a);
    Android.pobierz(film ? 'https://www.youtube.com/watch?v=' + film : a);
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a]');
    if (el) AKCJE[el.dataset.a](el);
  });

  document.addEventListener('input', stanWolne);

  function zdarzenie(z) {
    if (z.typ === 'aktualizacja') { nowaWersja = z.wersja; return baner(); }
    // zdarzenia synchronizacji nie zamykają ekranu oczekiwania innych zadań
    if (z.typ === 'token') return zTokenem(z.token);
    if (z.typ === 'bezTokenu') {
      czekaNaToken = false;
      if (ocrDla) { ocrDla = ''; czekaj(''); alert(z.tekst); }
      stanWolne();
      return status(z.tekst);
    }
    if (z.typ === 'polaczono') { if (widok.typ === 'lista') rysuj(); return synchronizuj(true); }
    if (z.typ === 'wznowiono') return synchronizuj(false);
    if (z.typ === 'czekaj') return czekaj(z.tekst);
    czekaj('');
    if (z.typ === 'blad' || z.typ === 'info') alert(z.tekst);
    else if (z.typ === 'dodano') nowy({ pliki: z.pliki, tekst: z.tekst });
    else if (z.typ === 'udostepnionyTekst') {
      if (/https?:\/\/\S+/.test(z.tekst) && z.tekst.length < 600) pobierz(z.tekst); else nowy({ tekst: z.tekst });
    } else if (z.typ === 'strona') {
      try {
        nowy(Logika.zeStrony(new DOMParser().parseFromString(z.html, 'text/html'), z.adres));
      } catch (err) { alert(err.message); }
    } else if (z.typ === 'kopia') {
      try {
        const mam = new Set(przepisy.filter(p => !p.trwale).map(p => p.id));
        const nowe = JSON.parse(z.tekst).przepisy.map(popraw).filter(p => !p.trwale && !mam.has(p.id));
        przepisy = przepisy.filter(p => !nowe.some(n => n.id === p.id));
        nowe.forEach(p => { p.zmieniono = Date.now(); });
        przepisy.push(...nowe);
        utrwal();
        zaplanujSync();
        idz('lista');
        alert('Wczytano przepisów: ' + nowe.length);
      } catch (err) { alert('Ta kopia jest uszkodzona.'); }
    }
  }

  // przy każdej zmianie widocznej dla użytkownika: zwiększ NOWOSCI i wpisz, co doszło
  const NOWOSCI = 1;
  const CO_NOWEGO = [
    '👎 „Nie polecam” przy przepisie. Takie przepisy trafiają do zakładki „Niepolecane”.',
    '⚙️ Konto Google, kosz i kopia są teraz w „Ustawieniach” na dole.',
    '💬 To okienko: po aktualizacji pokaże, co się zmieniło.'
  ];

  function coNowego() {
    try {
      if (Number(localStorage.getItem('nowosci')) >= NOWOSCI) return;
      // przy pierwszej instalacji (pusta baza) nie ma czego ogłaszać
      if (!przepisy.length) return localStorage.setItem('nowosci', NOWOSCI);
    } catch (e) { return; }
    $('#nowosci ul').innerHTML = CO_NOWEGO.map(t => `<li>${h(t)}</li>`).join('');
    $('#nowosci').hidden = false;
    $('#nowosci button').onclick = zamknijNowosci;
  }

  function zamknijNowosci() {
    localStorage.setItem('nowosci', NOWOSCI);
    $('#nowosci').hidden = true;
  }

  function wstecz() {
    if (!$('#nowosci').hidden) { zamknijNowosci(); return true; }
    if (widok.typ === 'lista') return false;
    idz(widok.typ === 'edycja' ? 'pokaz' : 'lista', widok.id);
    return true;
  }

  try { start(); coNowego(); } catch (e) { ekran.textContent = 'Nie udało się wczytać bazy przepisów: ' + e.message; }
  return { zdarzenie, wstecz };
})();
