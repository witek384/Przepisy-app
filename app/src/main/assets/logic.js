// Czysta logika (bez ekranu i telefonu): wyszukiwanie, kategorie, przepisy ze stron.
(function (cel) {
  'use strict';
  const PL = { 'ą': 'a', 'ć': 'c', 'ę': 'e', 'ł': 'l', 'ń': 'n', 'ó': 'o', 'ś': 's', 'ź': 'z', 'ż': 'z' };
  const uprosc = t => String(t || '').toLowerCase().replace(/[ąćęłńóśźż]/g, c => PL[c]);
  const slowa = t => uprosc(t).split(/[^a-z0-9]+/).filter(Boolean);

  const KATEGORIE = {
    'Ciasta i desery': ['🍰', 'ciast sernik szarlotk piernik makowiec babka babeczk muffin tort biszkopt brownie paczki deser kruszonk pavlova tiramisu', 'lukier polewa wanili budyn drozdz'],
    'Zupy': ['🍲', 'zupa zupy rosol barszcz zurek krupnik kapusniak ogorkow grochow krem_z', 'bulion wywar'],
    'Sałatki': ['🥗', 'salatk salata surowk coleslaw', 'winegret rukol'],
    'Mięsa': ['🍖', 'schab karkowk kotlet gulasz pieczen mielone zeberk rolad golonk bitki klops', 'mieso miesa wieprz wolow kurczak indyk boczek udka filet'],
    'Ryby': ['🐟', 'ryba ryby rybn losos dorsz sledz sledzi pstrag karp', 'tunczyk krewet'],
    'Dania mączne': ['🥟', 'pierogi pierogow nalesnik kopytk kluski klusek placki racuch lazani pizza risotto', 'farsz makaron'],
    'Pieczywo': ['🍞', 'chleb bulki bulek bagiet focacci', 'zakwas'],
    'Przetwory i napoje': ['🫙', 'dzem konfitur powidl przetwory kiszon marynowan nalewk kompot koktajl lemoniad', 'sloik pasteryz']
  };

  // nazwa potrawy waży więcej niż składnik; nazwa i pierwsza linia więcej niż reszta tekstu
  function kategoria(nazwa, tekst) {
    const n = ' ' + slowa(nazwa).join(' ');
    const t = ' ' + slowa(String(tekst || '').split('\n').find(l => l.trim()) || '').join(' ');
    const c = ' ' + slowa(tekst).join(' ');
    const punkty = Object.entries(KATEGORIE).map(([k, v]) => {
      let suma = 0;
      [[v[1], 3], [v[2], 1]].forEach(([lista, waga]) => lista.split(' ').forEach(klucz => {
        const s = ' ' + klucz.replace('_', ' ');
        suma += waga * (10 * n.includes(s) + 4 * t.includes(s) + c.includes(s));
      }));
      return [k, suma];
    }).sort((a, b) => b[1] - a[1]);
    return punkty[0][1] >= 3 && punkty[0][1] > punkty[1][1] ? punkty[0][0] : '';
  }

  const KONCOWKI = ['a', 'i', 'y', 'e', 'o', 'u', 'ie', 'ia', 'ii', 'em', 'iem', 'om', 'iom', 'ow', 'ami', 'ach', 'iach'];
  function formy(s) {
    const k = ['ami', 'ach', 'om', 'ow', 'em', 'a', 'i', 'y', 'e', 'o', 'u']
      .find(k => s.endsWith(k) && s.length - k.length >= 3);
    if (!k) return [];
    const temat = s.slice(0, -k.length);
    const wynik = KONCOWKI.map(x => temat + x);
    if (temat.endsWith('k')) {
      wynik.push(temat.slice(0, -1) + 'ce');
      if (!'aeiouy'.includes(temat[temat.length - 2])) wynik.push(temat.slice(0, -1) + 'ek');
    }
    return wynik;
  }

  function pasuje(szukane, wyrazy) {
    const rdzen = szukane.length >= 6 ? szukane.slice(0, -2) : szukane.length === 5 ? szukane.slice(0, -1) : szukane;
    const odmiany = formy(szukane);
    const tylkoFormy = szukane.length === 4 && odmiany.length;
    return wyrazy.some(w => odmiany.includes(w) || (tylkoFormy ? w === szukane : w.startsWith(rdzen)));
  }

  /** Wszystkie słowa muszą pasować; trafienia w nazwie i hasłach idą na górę. */
  function szukaj(przepisy, zapytanie) {
    const q = slowa(zapytanie);
    if (!q.length) return przepisy.slice().sort((a, b) => b.dodano - a.dodano);
    return przepisy.map(p => {
      const tytul = slowa([p.nazwa, p.hasla, p.kategoria].join(' '));
      const reszta = tytul.concat(slowa(p.tekst + ' ' + p.opis));
      if (!q.every(s => pasuje(s, reszta))) return null;
      return [p, q.filter(s => pasuje(s, tytul)).length];
    }).filter(Boolean).sort((a, b) => b[1] - a[1] || b[0].dodano - a[0].dodano).map(x => x[0]);
  }

  const czysto = t => String(t == null ? '' : t).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  function znajdzPrzepis(d) {
    if (!d || typeof d !== 'object') return null;
    if (!Array.isArray(d) && [].concat(d['@type']).includes('Recipe')) return d;
    for (const x of Object.values(d)) { const w = znajdzPrzepis(x); if (w) return w; }
    return null;
  }

  function kroki(d) {
    if (typeof d === 'string') return d.split(/<br\s*\/?>|<\/p>|<\/li>|\n/i).map(czysto).filter(Boolean);
    if (Array.isArray(d)) return d.flatMap(kroki);
    if (d && d.itemListElement) return (d.name ? [czysto(d.name) + ':'] : []).concat(kroki(d.itemListElement));
    return d ? kroki(d.text || d.name || '') : [];
  }

  const KONIEC = /^(może ci (także |również )?się (też )?spodobać.*|podobne (przepisy|wpisy).*|\d+ komentarz(e|y)?|komentarze ?(\(\d+\))?|dodaj komentarz|zostaw komentarz|napisz komentarz|leave a (reply|comment))$/i;
  const SMIECI = /^(comments?|comments-area|comment-list|comment-respond|respond|disqus_thread|sidebar|widget-area|related([-_].*)?|.*-related-posts|yarpp.*|sharedaddy|share-buttons|menu|nav|navbar|cookie.*|breadcrumbs?)$/i;

  /** doc to wynik DOMParser: skrypty strony nie są uruchamiane. Zwraca {nazwa, tekst}. */
  function zeStrony(doc, adres) {
    if (youtube(adres)) return zYoutube(doc, adres);
    let dane = null;
    doc.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
      try { dane = dane || znajdzPrzepis(JSON.parse(s.textContent)); } catch (e) { /* uszkodzony blok */ }
    });
    const h1 = Array.from(doc.querySelectorAll('h1'), h => czysto(h.textContent)).filter(Boolean);
    const karta = czysto(doc.title);
    const tytul = h1.filter(h => karta.toLowerCase().includes(h.toLowerCase())).sort((a, b) => b.length - a.length)[0];
    const nazwa = (dane && czysto(dane.name)) || tytul || karta || 'Przepis ze strony';
    const linie = ['Źródło: ' + adres, ''];
    const skladniki = dane ? [].concat(dane.recipeIngredient || []) : [];
    const wykonanie = dane ? kroki(dane.recipeInstructions) : [];
    if (skladniki.length || wykonanie.length) {
      if (skladniki.length) linie.push('Składniki:', ...skladniki.map(s => '- ' + czysto(s)), '');
      if (wykonanie.length) linie.push('Wykonanie:', ...wykonanie);
    } else {
      doc.querySelectorAll('script,style,nav,header,footer,aside,form,noscript,svg,button').forEach(e => e.remove());
      doc.body.querySelectorAll('[class],[id]').forEach(e => {
        if (!/^(main|article)$/i.test(e.tagName) && (e.getAttribute('class') || '').split(/\s+/).concat(e.id).some(n => SMIECI.test(n))) e.remove();
      });
      doc.body.querySelectorAll('p,div,li,br,h1,h2,h3,h4,tr,section').forEach(e => { e.before('\n'); e.after('\n'); });
      let tekst = doc.body.textContent.split('\n').map(czysto).filter(Boolean);
      if (tytul && tekst.includes(tytul)) tekst = tekst.slice(tekst.indexOf(tytul) + 1);
      let dlugosc = 0;
      const koniec = tekst.findIndex(l => { const k = dlugosc > 200 && KONIEC.test(l); dlugosc += l.length; return k; });
      if (koniec >= 0) tekst = tekst.slice(0, koniec);
      if (tekst.join(' ').length < 100) throw new Error('Nie znalazłem przepisu na tej stronie.');
      linie.push(...tekst);
    }
    return { nazwa: nazwa.slice(0, 100), tekst: linie.join('\n').slice(0, 100000) };
  }

  /** Identyfikator filmu z dowolnej postaci linku YouTube albo ''. */
  function youtube(adres) {
    const m = /^https?:\/\/(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(String(adres));
    return m ? m[1] : '';
  }

  // z opisu filmu wyrzucamy reklamy innych filmów i profili, spis czasów i hashtagi
  function bezSmieci(opis) {
    const linie = opis.replace(/\r/g, '').split('\n').map(l => {
      if (/^\s*\(?\d{1,2}:\d{2}(:\d{2})?\b/.test(l) || /^\s*na skróty\s*:?\s*$/i.test(l) || /^\s*(#[^\s#]+\s*)+$/.test(l)) return null;
      if (!/https?:\/\/|www\./i.test(l)) return l;
      // link przy składniku („500 g maku https://…”) usuwamy, składnik zostaje
      return /^\s*[-•*]?\s*\d/.test(l) ? l.replace(/\(?(https?:\/\/|www\.)\S+/gi, '').trimEnd() : null;
    });
    const zaproszenie = /zobacz|zapraszam|sprawdź|obserwuj|subskry|instagram|facebook|tiktok|film/i;
    return linie.filter((l, i) => {
      if (l === null) return false;
      // nagłówek nad usuniętymi linkami („Zobaczcie też inne filmy:”)
      return !(/:\s*$/.test(l) && zaproszenie.test(l) && linie[i + 1] === null);
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // opis filmu siedzi w danych strony jako "shortDescription":"..."
  function zYoutube(doc, adres) {
    let opis = null;
    doc.querySelectorAll('script').forEach(s => {
      const m = opis === null && /"shortDescription":"([^"\\]*(?:\\.[^"\\]*)*)"/.exec(s.textContent);
      if (m) opis = JSON.parse('"' + m[1] + '"');
    });
    if (opis === null) throw new Error('Nie udało się odczytać opisu filmu. Skopiuj opis w YouTube i wklej go ręcznie.');
    const meta = doc.querySelector('meta[property="og:title"]');
    const nazwa = czysto((meta && meta.getAttribute('content')) || String(doc.title || '').replace(/ - YouTube$/, '')) || 'Przepis z YouTube';
    const tekst = ['Źródło: ' + adres, '', bezSmieci(opis) || '(Film nie ma opisu. Możesz wkleić tu transkrypcję.)'].join('\n');
    return { nazwa: nazwa.slice(0, 100), tekst: tekst.slice(0, 100000) };
  }

  // adres strony bez różnic, które nie zmieniają przepisu (http/https, www, śledzące dopiski)
  function zrodlo(tekst) {
    const m = /^Źródło: (https?:\/\/\S+)/m.exec(String(tekst || ''));
    if (!m) return '';
    const yt = youtube(m[1]);
    if (yt) return 'youtube/' + yt;
    return m[1].replace(/^https?:\/\/(www\.|m\.)?/i, '').split('#')[0]
      .replace(/([?&])(utm_[^=&]*|fbclid|gclid)=[^&]*/gi, '$1').replace(/\?&+/, '?').replace(/&{2,}/g, '&').replace(/[?&]+$/, '').replace(/\/+(?=\?|$)/, '').toLowerCase();
  }

  /** Ten sam adres źródłowy albo (dla zdjęć i wklejonych tekstów) identyczna treść. */
  function duplikat(lista, nowy) {
    const adres = zrodlo(nowy.tekst);
    const tresc = slowa(nowy.tekst).join(' ');
    return lista.find(p => adres ? zrodlo(p.tekst) === adres : tresc.length >= 40 && slowa(p.tekst).join(' ') === tresc);
  }

  const Logika = { uprosc, KATEGORIE, kategoria, szukaj, zeStrony, duplikat, youtube };
  if (typeof module !== 'undefined') module.exports = Logika; else cel.Logika = Logika;
})(this);
