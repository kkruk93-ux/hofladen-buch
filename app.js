/* Hofladen-Buch – Oberfläche. Daten nur in localStorage. */
(function () {
  'use strict';
  const L = window.HofladenLogic;
  const {
    parseNum, einCalc, ausCalc, monthSummary, toCSV, beispielDaten, validData,
    periodInfo, ustva, euer, ustvaCSV, euerCSV, datevKonten, datevEXTF, datevFromRechnungen,
    toCp1252, deDate, inMonth, pad2, DATEV_KONTEN_LABELS, DOK_FUSS,
    parseInvoiceText, lineAmount, invoiceTotals, pruefeRechnung,
    normalizeData, naechsteNummer, istDoppelteNummer, itemsToLines, leereRechnung,
    rechnungWerte, defaultBetrieb, defaultArtikel
  } = L;

  const KEY = 'hofladen-buch-v1';
  const $ = id => document.getElementById(id);
  const eur = n => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n || 0);
  const today = () => { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fmtDe = n => { const x = typeof n === 'number' ? n : parseNum(n); return isFinite(x) ? x.toFixed(2).replace('.', ',') : ''; };
  const fmtQty = n => {
    const x = Number(n);
    if (!isFinite(x)) return '';
    if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x));
    return String(Math.round(x * 1000) / 1000).replace('.', ',');
  };

  const sperreOverlay = $('sperre');
  const sperreForm = $('sperre-form');
  const sperrePass = $('sperre-pass');
  const sperreFehler = $('sperre-fehler');
  const sperreBleib = $('sperre-bleib');

  function sperreMerken(bleiben) {
    try { localStorage.removeItem(L.SPERR_KEY); } catch (e) { /* Speicher nicht da */ }
    try { sessionStorage.removeItem(L.SPERR_KEY); } catch (e) { /* Speicher nicht da */ }
    try {
      (bleiben ? localStorage : sessionStorage).setItem(L.SPERR_KEY, L.SPERR_HASH);
    } catch (e) { /* nur bis zum Schließen offen */ }
  }
  function sperreVergessen() {
    try { localStorage.removeItem(L.SPERR_KEY); } catch (e) { /* Speicher nicht da */ }
    try { sessionStorage.removeItem(L.SPERR_KEY); } catch (e) { /* Speicher nicht da */ }
  }
  function sperreAuf() {
    if (sperreOverlay) sperreOverlay.style.transition = '';
    document.documentElement.classList.add('offen');
    if (sperreOverlay) {
      sperreOverlay.inert = true;
      sperreOverlay.setAttribute('aria-hidden', 'true');
    }
    if (sperreFehler) sperreFehler.hidden = true;
    if (sperrePass) {
      sperrePass.value = '';
      sperrePass.removeAttribute('aria-invalid');
    }
  }
  function sperreZu() {
    if (sperreOverlay) sperreOverlay.style.transition = 'none';
    document.documentElement.classList.remove('offen');
    if (sperreOverlay) {
      sperreOverlay.inert = false;
      sperreOverlay.removeAttribute('aria-hidden');
    }
    if (sperreFehler) sperreFehler.hidden = true;
    if (sperreBleib) sperreBleib.checked = true;
    if (sperrePass) {
      sperrePass.value = '';
      sperrePass.removeAttribute('aria-invalid');
      sperrePass.focus();
      sperrePass.select();
    }
  }
  if (document.documentElement.classList.contains('offen')) sperreAuf();
  else if (sperrePass) sperrePass.focus();
  if (sperreForm) sperreForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!sperrePass || sperreForm.dataset.busy === '1') return;
    sperreForm.dataset.busy = '1';
    let ok = false;
    try { ok = await L.passwortPasst(sperrePass.value); } catch (e) { ok = false; }
    sperreForm.dataset.busy = '';
    if (!ok) {
      if (sperreFehler) sperreFehler.hidden = false;
      sperrePass.setAttribute('aria-invalid', 'true');
      sperrePass.value = '';
      sperrePass.focus();
      sperrePass.select();
      return;
    }
    sperreMerken(!!(sperreBleib && sperreBleib.checked));
    sperreAuf();
  });
  const btnSperren = $('btn-sperren');
  if (btnSperren) btnSperren.addEventListener('click', () => {
    sperreVergessen();
    sperreZu();
  });

  let data = load();
  let editor = null;
  let blattRec = null;
  let pdfBatch = [];
  let pdfjsPromise = null;

  function load() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY));
      if (validData(o)) return normalizeData(o);
    } catch (e) { /* leere Anlage */ }
    return normalizeData({ version: 2, einnahmen: [], ausgaben: [], settings: {} });
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { alert('Speichern nicht möglich: ' + e.message); }
  }
  function settings() { if (!data.settings) data.settings = {}; return data.settings; }
  function betrieb() { const st = settings(); if (!st.betrieb) st.betrieb = defaultBetrieb(); return st.betrieb; }
  function datevSettings() {
    const st = settings();
    if (!st.datev) st.datev = {};
    const dv = st.datev;
    if (!dv.skr) dv.skr = '03';
    if (!dv.konten) dv.konten = {};
    if (!dv.debitorModus) dv.debitorModus = 'kunde';
    if (!dv.debitorBasis) dv.debitorBasis = '10000';
    if (!dv.encoding) dv.encoding = 'cp1252';
    if (!dv.ausgabenGegen) dv.ausgabenGegen = 'kasse';
    return dv;
  }
  function kategorieVon(a) {
    if (!a) return 'Ware';
    if (a.kategorie) return a.kategorie;
    return a.art === 'pfand' ? 'Leergut' : 'Ware';
  }

  function zeige(tab) {
    const b = document.querySelector('.tab[data-tab="' + tab + '"]');
    if (b) b.click();
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.panel').forEach(p => { p.hidden = p.id !== 'tab-' + b.dataset.tab; });
    if (b.dataset.tab === 'uebersicht') renderUebersicht();
    if (b.dataset.tab === 'rechnungen') renderRechnungsliste();
    if (b.dataset.tab === 'stammdaten') { renderKunden(); renderArtikel(); }
    if (b.dataset.tab === 'abschluss') { fillDatev(); renderAbschluss(); }
    if (b.dataset.tab === 'pdf') { fillDatev(); pdfSchritt(); }
  }));
  document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => zeige(b.dataset.goto)));
  document.querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-sub]').forEach(x => x.classList.toggle('active', x === b));
    $('kasse-ein').hidden = b.dataset.sub !== 'ein';
    $('kasse-aus').hidden = b.dataset.sub !== 'aus';
  }));

  function download(name, payload, type) {
    const blob = new Blob([payload], { type: type || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }
  function downloadDatev(name, text) {
    if (datevSettings().encoding === 'utf8') download(name, '\uFEFF' + text, 'text/csv;charset=utf-8');
    else download(name, toCp1252(text), 'text/csv');
  }

  // ---------- Kasse ----------
  $('ein-datum').value = today();
  $('aus-datum').value = today();
  function readEin() {
    return {
      datum: $('ein-datum').value, bar: parseNum($('ein-bar').value), karte: parseNum($('ein-karte').value),
      b7: parseNum($('ein-b7').value), b19: parseNum($('ein-b19').value)
    };
  }
  function previewEin() {
    const e = readEin(), c = einCalc(e);
    $('ein-calc').innerHTML = 'Brutto gesamt: <b>' + eur(c.brutto) + '</b> · Netto: <b>' + eur(c.netto) + '</b> · USt 7 %: <b>' + eur(c.ust7) +
      '</b> · USt 19 %: <b>' + eur(c.ust19) + '</b> · Bar + Karte: <b>' + eur(c.zahlung) + '</b>';
    const w = $('ein-warn');
    if ([e.bar, e.karte, e.b7, e.b19].some(Number.isNaN)) { w.hidden = false; w.textContent = 'Bitte nur Zahlen eingeben (z. B. 123,45).'; }
    else if (c.brutto > 0 && Math.abs(c.zahlung - c.brutto) >= 0.01) { w.hidden = false; w.textContent = 'Hinweis: Bar + Karte (' + eur(c.zahlung) + ') stimmt nicht mit dem Brutto-Umsatz (' + eur(c.brutto) + ') überein.'; }
    else w.hidden = true;
  }
  ['ein-bar', 'ein-karte', 'ein-b7', 'ein-b19'].forEach(id => $(id).addEventListener('input', previewEin));
  function resetEin() {
    $('ein-id').value = '';
    ['ein-bar', 'ein-karte', 'ein-b7', 'ein-b19'].forEach(id => { $(id).value = ''; });
    $('ein-datum').value = today();
    $('ein-save').textContent = 'Tag speichern';
    $('ein-cancel').hidden = true;
    previewEin();
  }
  $('form-ein').addEventListener('submit', ev => {
    ev.preventDefault();
    const e = readEin();
    if (!e.datum) return alert('Bitte ein Datum wählen.');
    if ([e.bar, e.karte, e.b7, e.b19].some(Number.isNaN)) return alert('Bitte nur Zahlen eingeben (z. B. 123,45).');
    const id = $('ein-id').value;
    const dup = data.einnahmen.find(x => x.datum === e.datum && x.id !== id);
    if (dup && !confirm('Für dieses Datum gibt es schon einen Eintrag. Trotzdem speichern?')) return;
    if (id) { const x = data.einnahmen.find(x => x.id === id); Object.assign(x, e); delete x.beispiel; }
    else data.einnahmen.push(Object.assign({ id: uid() }, e));
    save(); resetEin(); renderAll();
  });
  $('ein-cancel').addEventListener('click', resetEin);
  function renderEin() {
    const tb = $('tbl-ein').querySelector('tbody');
    const list = data.einnahmen.slice().sort((a, b) => b.datum.localeCompare(a.datum));
    if (!list.length) { tb.innerHTML = '<tr><td colspan="8" class="txt">Noch keine Tageseinnahmen.</td></tr>'; return; }
    tb.innerHTML = list.map(e => {
      const c = einCalc(e);
      return '<tr><td>' + deDate(e.datum) + (e.beispiel ? '<span class="bsp">Beispiel</span>' : '') + '</td><td>' + eur(e.bar) + '</td><td>' + eur(e.karte) +
        '</td><td>' + eur(e.b7) + '</td><td>' + eur(e.b19) + '</td><td>' + eur(c.netto) + '</td><td>' + eur(c.ust) + '</td>' +
        '<td class="act"><button type="button" data-edit="' + e.id + '">Bearbeiten</button><button type="button" data-del="' + e.id + '">Löschen</button></td></tr>';
    }).join('');
    tb.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const e = data.einnahmen.find(x => x.id === b.dataset.edit); if (!e) return;
      $('ein-id').value = e.id; $('ein-datum').value = e.datum;
      const f = n => n ? String(n).replace('.', ',') : '';
      $('ein-bar').value = f(e.bar); $('ein-karte').value = f(e.karte); $('ein-b7').value = f(e.b7); $('ein-b19').value = f(e.b19);
      $('ein-save').textContent = 'Änderungen speichern'; $('ein-cancel').hidden = false; previewEin();
      zeige('kasse'); window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('Diesen Tag wirklich löschen?')) return;
      data.einnahmen = data.einnahmen.filter(x => x.id !== b.dataset.del); save(); renderAll();
    }));
  }

  function readAus() {
    return {
      datum: $('aus-datum').value, lieferant: $('aus-lief').value.trim(), kategorie: $('aus-kat').value,
      brutto: parseNum($('aus-brutto').value), satz: parseInt($('aus-satz').value, 10)
    };
  }
  function previewAus() {
    const a = readAus(), c = ausCalc(a);
    $('aus-calc').innerHTML = Number.isNaN(a.brutto) ? 'Bitte nur Zahlen eingeben (z. B. 12,34).' :
      'Netto: <b>' + eur(c.netto) + '</b> · Vorsteuer: <b>' + eur(c.ust) + '</b>';
  }
  $('aus-brutto').addEventListener('input', previewAus);
  $('aus-satz').addEventListener('change', previewAus);
  function resetAus() {
    $('aus-id').value = ''; $('aus-lief').value = ''; $('aus-brutto').value = ''; $('aus-datum').value = today();
    $('aus-save').textContent = 'Ausgabe speichern'; $('aus-cancel').hidden = true; previewAus();
  }
  $('form-aus').addEventListener('submit', ev => {
    ev.preventDefault();
    const a = readAus();
    if (!a.datum) return alert('Bitte ein Datum wählen.');
    if (Number.isNaN(a.brutto) || a.brutto <= 0) return alert('Bitte einen Betrag größer als 0 eingeben.');
    const id = $('aus-id').value;
    if (id) { const x = data.ausgaben.find(x => x.id === id); Object.assign(x, a); delete x.beispiel; }
    else data.ausgaben.push(Object.assign({ id: uid() }, a));
    save(); resetAus(); renderAll();
  });
  $('aus-cancel').addEventListener('click', resetAus);
  function renderAus() {
    const tb = $('tbl-aus').querySelector('tbody');
    const list = data.ausgaben.slice().sort((a, b) => b.datum.localeCompare(a.datum));
    if (!list.length) { tb.innerHTML = '<tr><td colspan="8" class="txt">Noch keine Ausgaben.</td></tr>'; return; }
    tb.innerHTML = list.map(a => {
      const c = ausCalc(a);
      return '<tr><td>' + deDate(a.datum) + (a.beispiel ? '<span class="bsp">Beispiel</span>' : '') + '</td><td class="txt">' + esc(a.lieferant) +
        '</td><td class="txt">' + esc(a.kategorie) + '</td><td>' + eur(a.brutto) + '</td><td>' + a.satz + ' %</td><td>' + eur(c.netto) + '</td><td>' + eur(c.ust) + '</td>' +
        '<td class="act"><button type="button" data-edit="' + a.id + '">Bearbeiten</button><button type="button" data-del="' + a.id + '">Löschen</button></td></tr>';
    }).join('');
    tb.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const a = data.ausgaben.find(x => x.id === b.dataset.edit); if (!a) return;
      $('aus-id').value = a.id; $('aus-datum').value = a.datum; $('aus-lief').value = a.lieferant || '';
      $('aus-kat').value = a.kategorie || 'Sonstiges';
      $('aus-brutto').value = String(a.brutto).replace('.', ','); $('aus-satz').value = String(a.satz);
      $('aus-save').textContent = 'Änderungen speichern'; $('aus-cancel').hidden = false; previewAus();
      zeige('kasse');
      document.querySelector('[data-sub="aus"]').click();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('Diese Ausgabe wirklich löschen?')) return;
      data.ausgaben = data.ausgaben.filter(x => x.id !== b.dataset.del); save(); renderAll();
    }));
  }

  // ---------- Übersicht ----------
  $('monat').value = today().slice(0, 7);
  $('csv-monat').value = today().slice(0, 7);
  $('monat').addEventListener('change', renderUebersicht);
  function renderUebersicht() {
    const m = $('monat').value || today().slice(0, 7);
    const s = monthSummary(data, m);
    const card = (t, v, big) => '<div class="card' + (big ? ' big' : '') + '"><div class="t">' + t + '</div><div class="v">' + v + '</div></div>';
    $('mon-cards').innerHTML =
      (s.beispiel ? '<div class="card"><span class="bsp">Enthält Beispieldaten</span></div>' : '') +
      card('Einnahmen brutto', eur(s.einBrutto), true) +
      card('davon Rechnungen (' + s.rgAnzahl + ')', eur(s.rgBrutto)) +
      card('Einnahmen netto', eur(s.einNetto)) +
      card('Ausgaben brutto (' + s.belege + ')', eur(s.ausBrutto)) +
      card('Ergebnis netto', eur(s.ergebnisNetto), true) +
      card('Umsatzsteuer 7 %', eur(s.ust7)) +
      card('Umsatzsteuer 19 %', eur(s.ust19)) +
      card('Vorsteuer', eur(s.vorsteuer)) +
      card(s.zahllast >= 0 ? 'Zahllast' : 'Erstattung', eur(Math.abs(s.zahllast)), true);
    const offen = (data.rechnungen || []).filter(r => r.status === 'offen')
      .slice().sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
    if (!offen.length) $('offen-liste').innerHTML = '<p class="leer">Keine offenen Rechnungen.</p>';
    else {
      const summe = offen.reduce((a, r) => a + (rechnungWerte(r).brutto || 0), 0);
      $('offen-liste').innerHTML = '<p><b>' + offen.length + '</b> offen · <b>' + eur(summe) + '</b></p>' +
        offen.slice(0, 8).map(r => '<div class="offen-karte"><div><b>' + esc(r.nummer) + '</b> · ' + esc(r.kundeName || '') +
          '<br><span class="hint">' + deDate(r.datum) + '</span></div><div><b>' + eur(rechnungWerte(r).brutto) +
          '</b> <button type="button" data-offen="' + esc(r.id) + '">Öffnen</button></div></div>').join('') +
        (offen.length > 8 ? '<p class="hint">Weitere stehen unter Rechnungen, Filter „Offen“.</p>' : '');
      $('offen-liste').querySelectorAll('[data-offen]').forEach(b => b.addEventListener('click', () => oeffneRechnung(b.dataset.offen)));
    }
    drawChart(m);
    const b = betrieb();
    $('brand-sub').textContent = (b.name || 'Hofladen') + ' · alles bleibt auf diesem Gerät';
  }
  function drawChart(m) {
    const svg = $('chart');
    const [y, mo] = m.split('-').map(Number);
    const days = new Date(y, mo, 0).getDate();
    const ein = Array(days + 1).fill(0), aus = Array(days + 1).fill(0);
    data.einnahmen.filter(e => inMonth(e.datum, m)).forEach(e => { ein[+e.datum.slice(8, 10)] += einCalc(e).brutto; });
    (data.rechnungen || []).filter(r => r.status !== 'storniert' && inMonth(r.datum, m)).forEach(r => {
      ein[+String(r.datum).slice(8, 10)] += rechnungWerte(r).brutto;
    });
    data.ausgaben.filter(a => inMonth(a.datum, m)).forEach(a => { aus[+a.datum.slice(8, 10)] += a.brutto || 0; });
    const max = Math.max(1, ...ein, ...aus);
    const W = 800, H = 300, L = 78, R = 10, T = 14, B = 34;
    const pw = W - L - R, ph = H - T - B, step = pw / days;
    let out = '';
    for (let i = 0; i <= 4; i++) {
      const v = max * i / 4, yy = T + ph - ph * i / 4;
      out += '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" stroke="#e3dfd4"/>';
      out += '<text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end" font-size="12" fill="#555">' + Math.round(v).toLocaleString('de-DE') + ' €</text>';
    }
    for (let d = 1; d <= days; d++) {
      const x0 = L + (d - 1) * step, bw = step * 0.38;
      const he = ph * ein[d] / max, ha = ph * aus[d] / max;
      if (ein[d]) out += '<rect x="' + (x0 + step * 0.1) + '" y="' + (T + ph - he) + '" width="' + bw + '" height="' + he + '" fill="#1f6b3a"><title>' + d + '. Einnahmen ' + eur(ein[d]) + '</title></rect>';
      if (aus[d]) out += '<rect x="' + (x0 + step * 0.52) + '" y="' + (T + ph - ha) + '" width="' + bw + '" height="' + ha + '" fill="#c98a2b"><title>' + d + '. Ausgaben ' + eur(aus[d]) + '</title></rect>';
      if (d === 1 || d % 2 === 1) out += '<text x="' + (x0 + step / 2) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="11" fill="#555">' + d + '</text>';
    }
    svg.innerHTML = out;
  }

  // ---------- Abschluss / DATEV ----------
  const heuteDe = () => deDate(today());
  function jahreListe() {
    const ys = new Set([String(new Date().getFullYear())]);
    data.einnahmen.concat(data.ausgaben, data.rechnungen || []).forEach(x => { if (x && x.datum) ys.add(String(x.datum).slice(0, 4)); });
    return Array.from(ys).sort();
  }
  function fillJahre() {
    const sel = $('dok-jahr'), cur = sel.value;
    const ys = jahreListe();
    if (sel.options.length === ys.length && ys.every((y, i) => sel.options[i].value === y)) return;
    sel.innerHTML = ys.map(y => '<option value="' + y + '">' + y + '</option>').join('');
    sel.value = ys.includes(cur) ? cur : String(new Date().getFullYear());
    if (!sel.value) sel.value = ys[ys.length - 1];
  }
  function dokAuswahl() {
    const z = $('dok-zeitraum').value || 'm1';
    return { dok: $('dok-art').value, jahr: $('dok-jahr').value, art: z[0] === 'q' ? 'quartal' : z[0] === 'y' ? 'jahr' : 'monat', wert: +z.slice(1) || 1 };
  }
  let dokCSV = '', dokName = '';
  const eurK = n => new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0) + ' €';
  const vollK = n => new Intl.NumberFormat('de-DE').format(n || 0) + ' €';
  function dokKopfHtml(titel, zeitraum) {
    const st = settings();
    return '<h2>' + esc(titel) + '</h2><div class="dok-kopf">' +
      '<div><span>Zeitraum:</span> <b>' + esc(zeitraum) + '</b></div>' +
      '<div><span>Erstellt am:</span> <b>' + heuteDe() + '</b></div>' +
      '<div><span>Name / Firma:</span> <b>' + (st.firma ? esc(st.firma) : '______________________') + '</b></div>' +
      '<div><span>Steuernummer:</span> <b>' + (st.stnr ? esc(st.stnr) : '______________________') + '</b></div></div>';
  }
  const dokFussHtml = () => '<div class="dok-fuss">' + esc(DOK_FUSS) + ' Enthalten sind Tageseinnahmen, Ausgaben und Rechnungen ohne Storno.</div>';
  const bspHtml = b => b ? '<div class="bsp-banner">Enthält Beispieldaten</div>' : '';
  function renderAbschluss() {
    fillJahre();
    const st = settings(), a = dokAuswahl(), klein = !!st.klein;
    const euerModus = a.dok === 'euer';
    $('dok-zeitraum-wrap').hidden = euerModus;
    $('dok-gez-wrap').hidden = !euerModus || klein;
    let html = '';
    if (!euerModus) {
      if (klein) {
        html = dokKopfHtml('Umsatzsteuer-Voranmeldung', periodInfo(a.jahr, a.art, a.wert).label) +
          '<p>Kleinunternehmer nach § 19 UStG ist eingestellt: Es wird keine Umsatzsteuer-Voranmeldung erstellt.</p>' + dokFussHtml();
        dokCSV = ''; $('btn-dok-csv').disabled = true;
      } else {
        const u = ustva(data, a.jahr, a.art, a.wert, false);
        html = dokKopfHtml('Umsatzsteuer-Voranmeldung – Werte für ELSTER', u.zeitraum) + bspHtml(u.beispiel) +
          '<div class="tablewrap"><table class="dok-tbl"><thead><tr><th>Kz</th><th class="l">Bezeichnung</th><th>Bemessungsgrundlage<br>(volle Euro)</th><th>Steuer</th></tr></thead><tbody>' +
          '<tr><td><b>81</b></td><td class="l">Steuerpflichtige Umsätze zum Steuersatz von 19 %</td><td>' + vollK(u.kz81) + '</td><td>' + eurK(u.st81) + '</td></tr>' +
          '<tr><td><b>86</b></td><td class="l">Steuerpflichtige Umsätze zum Steuersatz von 7 %</td><td>' + vollK(u.kz86) + '</td><td>' + eurK(u.st86) + '</td></tr>' +
          '<tr class="sum"><td></td><td class="l">Umsatzsteuer gesamt</td><td></td><td>' + eurK(u.ustSumme) + '</td></tr>' +
          '<tr><td><b>66</b></td><td class="l">Vorsteuerbeträge aus Rechnungen von anderen Unternehmern</td><td></td><td>' + eurK(u.kz66) + '</td></tr>' +
          '<tr class="sum"><td><b>83</b></td><td class="l">' + (u.kz83 >= 0 ? 'Verbleibende Umsatzsteuer-Vorauszahlung' : 'Verbleibender Überschuss (Erstattung)') + '</td><td></td><td>' + eurK(Math.abs(u.kz83)) + (u.kz83 < 0 ? ' (Erstattung)' : '') + '</td></tr>' +
          '</tbody></table></div>' +
          '<p class="dok-hinweis">Bemessungsgrundlagen sind auf volle Euro abgerundet (netto genau: 19 % ' + eurK(u.netto19genau) + ', 7 % ' + eurK(u.netto7genau) + '). Kennzahlen mit dem aktuellen ELSTER-Formular vergleichen.</p>' + dokFussHtml();
        dokCSV = ustvaCSV(u, st, heuteDe()); $('btn-dok-csv').disabled = false;
        dokName = 'ust-voranmeldung_' + a.jahr + '_' + a.art + a.wert + '.csv';
      }
    } else {
      let gez = st.gezUst && st.gezUst[a.jahr];
      gez = (gez == null || gez === '') ? null : +gez;
      const e = euer(data, a.jahr, gez, klein);
      const row = (t, v, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td class="l">' + esc(t) + '</td><td>' + eurK(v) + '</td></tr>';
      html = dokKopfHtml('Einnahmenüberschussrechnung ' + a.jahr, 'Jahr ' + a.jahr) + bspHtml(e.beispiel) +
        '<p class="dok-hinweis">Übersicht, angelehnt an die Anlage EÜR – kein amtliches Formular. Rechnungen zählen am Rechnungsdatum.</p>' +
        '<div class="tablewrap"><table class="dok-tbl"><thead><tr><th class="l">Position</th><th>Betrag</th></tr></thead><tbody>' +
        '<tr class="grp"><td class="l">Betriebseinnahmen</td><td></td></tr>' +
        e.einnahmen.map(x => row(x.t, x.v)).join('') +
        row('Summe Betriebseinnahmen', e.summeEinnahmen, 'sum') +
        '<tr class="grp"><td class="l">' + (klein ? 'Betriebsausgaben (brutto)' : 'Betriebsausgaben (netto)') + '</td><td></td></tr>' +
        (e.kat.length ? e.kat.map(x => row(x.t, x.v)).join('') : row('– keine Ausgaben erfasst –', 0)) +
        (klein ? '' : row('Gezahlte Vorsteuerbeträge', e.vorsteuer) + row('An das Finanzamt gezahlte Umsatzsteuer', e.gezUst)) +
        row('Summe Betriebsausgaben', e.summeAusgaben, 'sum') +
        row(e.gewinn >= 0 ? 'Gewinn' : 'Verlust', e.gewinn, 'sum') +
        '</tbody></table></div>' + dokFussHtml();
      dokCSV = euerCSV(e, st, heuteDe()); $('btn-dok-csv').disabled = false;
      dokName = 'euer_' + a.jahr + '.csv';
    }
    $('dokument').innerHTML = html;
  }
  ['dok-art', 'dok-jahr', 'dok-zeitraum'].forEach(id => $(id).addEventListener('change', renderAbschluss));
  $('set-klein').addEventListener('change', () => { settings().klein = $('set-klein').checked; save(); renderAbschluss(); });
  $('dok-gez').addEventListener('input', () => {
    const st = settings(); if (!st.gezUst) st.gezUst = {};
    const v = parseNum($('dok-gez').value);
    st.gezUst[$('dok-jahr').value] = $('dok-gez').value.trim() === '' || Number.isNaN(v) ? '' : v;
    save(); renderAbschluss();
  });
  $('dok-jahr').addEventListener('change', () => {
    const g = settings().gezUst && settings().gezUst[$('dok-jahr').value];
    $('dok-gez').value = (g == null || g === '') ? '' : String(g).replace('.', ',');
  });
  $('btn-print').addEventListener('click', () => { document.body.classList.remove('druck-rechnung'); window.print(); });
  $('btn-dok-csv').addEventListener('click', () => { if (dokCSV) download(dokName, dokCSV, 'text/csv;charset=utf-8'); });
  $('btn-csv').addEventListener('click', () => {
    const m = $('csv-monat').value || today().slice(0, 7);
    download('hofladen-buch_' + m + '.csv', toCSV(data, m), 'text/csv;charset=utf-8');
    $('dv-msg').textContent = 'CSV für ' + m + ' erstellt.';
  });

  function renderDatevKonten() {
    const dv = datevSettings(), skr = dv.skr === '04' ? '04' : '03';
    const K = datevKonten(skr, dv.konten[skr]);
    $('dv-konten').innerHTML = DATEV_KONTEN_LABELS.map(([k, l]) =>
      '<label>' + esc(l) + '<input type="text" inputmode="numeric" data-konto="' + k + '" value="' + esc(K[k]) + '"></label>').join('');
    $('dv-konten').querySelectorAll('[data-konto]').forEach(inp => inp.addEventListener('change', () => {
      const v = inp.value.trim();
      if (!/^\d{4,8}$/.test(v)) { alert('Bitte eine Kontonummer mit 4 bis 8 Ziffern eingeben.'); inp.value = datevKonten(skr, dv.konten[skr])[inp.dataset.konto]; return; }
      if (!dv.konten[skr]) dv.konten[skr] = {};
      dv.konten[skr][inp.dataset.konto] = v; save(); kontenHinweis();
    }));
  }
  function kontenHinweis() {
    const dv = datevSettings(), skr = dv.skr === '04' ? '04' : '03';
    const K = datevKonten(skr, dv.konten[skr]);
    const txt = 'SKR' + skr + ': Waren ' + K.erloese7 + ', Pfand ' + (K.pfand19 || K.erloese19) +
      '. Debitor: ' + (dv.debitorModus === 'basis' ? 'ab ' + (dv.debitorBasis || '10000') : 'Kundennummer') + '.';
    if ($('pdf-konten-hinweis')) $('pdf-konten-hinweis').textContent = txt + ' Gebucht wird der Bruttobetrag, DATEV rechnet die Steuer auf den Automatikkonten.';
  }
  function syncDebitorFelder() {
    const dv = datevSettings();
    ['dv-debitor', 'pdf-debitor'].forEach(id => { if ($(id)) $(id).value = dv.debitorModus === 'basis' ? 'basis' : 'kunde'; });
    ['dv-basis', 'pdf-basis'].forEach(id => { if ($(id)) $(id).value = dv.debitorBasis || '10000'; });
    $('dv-basis-wrap').hidden = dv.debitorModus !== 'basis';
    $('pdf-basis-wrap').hidden = dv.debitorModus !== 'basis';
    ['dv-encoding', 'pdf-encoding'].forEach(id => { if ($(id)) $(id).value = dv.encoding === 'utf8' ? 'utf8' : 'cp1252'; });
    ['dv-skr', 'pdf-skr'].forEach(id => { if ($(id)) $(id).value = dv.skr === '04' ? '04' : '03'; });
    kontenHinweis();
  }
  function fillDatev() {
    const dv = datevSettings();
    $('dv-berater').value = dv.berater || '';
    $('dv-mandant').value = dv.mandant || '';
    $('dv-ausgegen').value = dv.ausgabenGegen === 'bank' ? 'bank' : 'kasse';
    syncDebitorFelder();
    renderDatevKonten();
  }
  function setSkr(v) { datevSettings().skr = v === '04' ? '04' : '03'; save(); fillDatev(); }
  function setDebitor(v) { datevSettings().debitorModus = v === 'basis' ? 'basis' : 'kunde'; save(); syncDebitorFelder(); }
  function setBasis(v) { datevSettings().debitorBasis = String(v || '10000').replace(/\D/g, '') || '10000'; save(); syncDebitorFelder(); }
  function setEncoding(v) { datevSettings().encoding = v === 'utf8' ? 'utf8' : 'cp1252'; save(); syncDebitorFelder(); }
  $('dv-skr').addEventListener('change', () => setSkr($('dv-skr').value));
  $('pdf-skr').addEventListener('change', () => setSkr($('pdf-skr').value));
  $('dv-debitor').addEventListener('change', () => setDebitor($('dv-debitor').value));
  $('pdf-debitor').addEventListener('change', () => setDebitor($('pdf-debitor').value));
  $('dv-basis').addEventListener('change', () => setBasis($('dv-basis').value));
  $('pdf-basis').addEventListener('change', () => setBasis($('pdf-basis').value));
  $('dv-encoding').addEventListener('change', () => setEncoding($('dv-encoding').value));
  $('pdf-encoding').addEventListener('change', () => setEncoding($('pdf-encoding').value));
  $('dv-berater').addEventListener('input', () => { datevSettings().berater = $('dv-berater').value.trim(); save(); });
  $('dv-mandant').addEventListener('input', () => { datevSettings().mandant = $('dv-mandant').value.trim(); save(); });
  $('dv-ausgegen').addEventListener('change', () => { datevSettings().ausgabenGegen = $('dv-ausgegen').value; save(); });
  $('dv-reset').addEventListener('click', () => {
    const dv = datevSettings(); dv.konten[dv.skr === '04' ? '04' : '03'] = {}; save(); renderDatevKonten(); kontenHinweis();
  });
  function datevOpt() {
    const dv = datevSettings(), skr = dv.skr === '04' ? '04' : '03';
    return {
      skr, konten: dv.konten[skr], klein: !!settings().klein,
      berater: dv.berater, mandant: dv.mandant, ausgabenGegen: dv.ausgabenGegen,
      debitorModus: dv.debitorModus, debitorBasis: dv.debitorBasis
    };
  }
  $('btn-datev').addEventListener('click', () => {
    const a = dokAuswahl();
    const jahr = a.jahr || String(new Date().getFullYear());
    const x = datevEXTF(data, jahr, a.art, a.wert, datevOpt());
    if (!x.anzahl) { $('dv-msg').textContent = 'Keine Buchungen im Zeitraum ' + x.zeitraum + '.'; return; }
    const zr = a.art === 'jahr' ? jahr : jahr + '-' + (a.art === 'quartal' ? 'Q' + a.wert : pad2(a.wert));
    downloadDatev('EXTF_Buchungsstapel_' + zr + '.csv', x.text);
    const dv = datevSettings();
    $('dv-msg').textContent = x.anzahl + ' Buchungen für ' + x.zeitraum + ' (SKR' + x.skr + ').' +
      ((!dv.berater || !dv.mandant) ? ' Berater- oder Mandantennummer fehlt – DATEV fragt sie beim Import oft nach.' : '');
  });

  // ---------- Betrieb, Kunden, Artikel ----------
  const BET_FELDER = ['name', 'strasse', 'plz', 'ort', 'tel', 'fax', 'zusatz', 'stnr', 'qsid', 'bank', 'iban', 'bic', 'fuss'];
  function fillBetrieb() {
    const b = betrieb();
    BET_FELDER.forEach(k => { const el = $('bet-' + k); if (el) el.value = b[k] || ''; });
    $('set-klein').checked = !!settings().klein;
    $('set-nextnr').value = settings().nextNr || 1;
    $('set-liste').checked = settings().listeAutomatisch !== false;
    nextHinweis();
    $('brand-sub').textContent = (b.name || 'Hofladen') + ' · alles bleibt auf diesem Gerät';
  }
  function nextHinweis() {
    $('nextnr-hint').textContent = 'Die nächste neue Rechnung bekommt mindestens diese Nummer. Schon vergebene Nummern werden übersprungen. Als Nächstes wäre das Nr. ' + naechsteNummer(data) + '.';
  }
  BET_FELDER.forEach(k => {
    const el = $('bet-' + k);
    el.addEventListener('input', () => {
      betrieb()[k] = el.value.trim();
      if (k === 'name') settings().firma = el.value.trim();
      if (k === 'stnr') settings().stnr = el.value.trim();
      save();
      if (k === 'name') $('brand-sub').textContent = (el.value.trim() || 'Hofladen') + ' · alles bleibt auf diesem Gerät';
      stammMsg('Gespeichert.');
    });
  });
  $('set-nextnr').addEventListener('change', () => {
    const n = parseInt($('set-nextnr').value, 10);
    if (!n || n < 1) { alert('Bitte eine Zahl größer als 0.'); $('set-nextnr').value = settings().nextNr || 1; return; }
    settings().nextNr = n; save(); nextHinweis(); stammMsg('Nächste Nummer: ' + naechsteNummer(data) + '.');
  });
  $('set-liste').addEventListener('change', () => { settings().listeAutomatisch = $('set-liste').checked; save(); });
  $('btn-betrieb-standard').addEventListener('click', () => {
    if (!confirm('Die Betriebsangaben durch die Brückner-GdbR-Vorlage ersetzen?')) return;
    const base = defaultBetrieb();
    settings().betrieb = base;
    settings().firma = base.name;
    settings().stnr = base.stnr;
    save(); fillBetrieb(); stammMsg('Brückner-Angaben eingesetzt.');
  });
  function stammMsg(t) { $('stamm-msg').textContent = t; }

  function kundeTreffer(k, q) {
    if (!q) return true;
    const hay = [k.nr, k.name, k.strasse, k.plz, k.ort, k.zahlungsziel, k.notiz].join(' ').toLowerCase();
    return hay.includes(q);
  }
  function renderKunden() {
    const q = ($('ku-suche').value || '').trim().toLowerCase();
    const list = data.kunden.filter(k => kundeTreffer(k, q));
    const tb = $('tbl-kunden').querySelector('tbody');
    if (!data.kunden.length) { tb.innerHTML = '<tr><td colspan="5" class="txt">Noch keine Kunden.</td></tr>'; return; }
    if (!list.length) { tb.innerHTML = '<tr><td colspan="5" class="txt">Nichts gefunden.</td></tr>'; return; }
    tb.innerHTML = list.map(k => '<tr><td>' + esc(k.nr || '–') + '</td><td class="txt">' + esc(k.name) +
      (k.notiz ? '<br><span class="hint">' + esc(k.notiz) + '</span>' : '') + '</td><td class="txt">' + esc([k.plz, k.ort].filter(Boolean).join(' ')) +
      '</td><td class="txt">' + esc(k.zahlungsziel || '–') + '</td><td class="act"><button type="button" data-edit="' + esc(k.id) +
      '">Bearbeiten</button><button type="button" data-del="' + esc(k.id) + '">Löschen</button></td></tr>').join('');
    tb.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const k = data.kunden.find(x => x.id === b.dataset.edit); if (!k) return;
      $('ku-id').value = k.id; $('ku-nr').value = k.nr || ''; $('ku-name').value = k.name || '';
      $('ku-strasse').value = k.strasse || ''; $('ku-plz').value = k.plz || ''; $('ku-ort').value = k.ort || '';
      $('ku-ziel').value = k.zahlungsziel || ''; $('ku-notiz').value = k.notiz || '';
      $('ku-save').textContent = 'Änderungen speichern';
      $('ku-name').focus();
    }));
    tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const k = data.kunden.find(x => x.id === b.dataset.del);
      if (!k || !confirm('Kunde „' + k.name + '“ löschen? Bestehende Rechnungen behalten den gedruckten Namen.')) return;
      data.kunden = data.kunden.filter(x => x.id !== k.id);
      if ($('ku-id').value === k.id) kundeFormLeer();
      save(); renderKunden(); if (editor) fillKundenSelect();
      stammMsg('Kunde gelöscht.');
    }));
  }
  function kundeFormLeer() {
    ['ku-id', 'ku-nr', 'ku-name', 'ku-strasse', 'ku-plz', 'ku-ort', 'ku-ziel', 'ku-notiz'].forEach(id => { $(id).value = ''; });
    $('ku-save').textContent = 'Kunde speichern';
  }
  $('ku-neu').addEventListener('click', kundeFormLeer);
  $('ku-suche').addEventListener('input', renderKunden);
  $('form-kunde').addEventListener('submit', ev => {
    ev.preventDefault();
    const name = $('ku-name').value.trim();
    if (!name) return alert('Bitte einen Namen eingeben.');
    const nr = $('ku-nr').value.trim();
    const id = $('ku-id').value;
    if (data.kunden.some(k => k.id !== id && nr && String(k.nr) === nr)) return alert('Die Kundennummer ' + nr + ' gibt es schon.');
    const obj = {
      nr, name, strasse: $('ku-strasse').value.trim(), plz: $('ku-plz').value.trim(), ort: $('ku-ort').value.trim(),
      zahlungsziel: $('ku-ziel').value.trim(), notiz: $('ku-notiz').value.trim()
    };
    if (id) { const k = data.kunden.find(x => x.id === id); if (k) Object.assign(k, obj); }
    else data.kunden.push(Object.assign({ id: uid() }, obj));
    save(); kundeFormLeer(); renderKunden(); if (editor) fillKundenSelect();
    stammMsg('Kunde gespeichert.');
  });

  function artikelTreffer(a, q) {
    if (!q) return true;
    return [a.code, a.name, kategorieVon(a), a.satz].join(' ').toLowerCase().includes(q);
  }
  function renderArtikel() {
    const q = ($('ar-suche').value || '').trim().toLowerCase();
    const list = data.artikel.filter(a => artikelTreffer(a, q));
    const tb = $('tbl-artikel').querySelector('tbody');
    if (!data.artikel.length) { tb.innerHTML = '<tr><td colspan="7" class="txt">Noch keine Artikel.</td></tr>'; return; }
    if (!list.length) { tb.innerHTML = '<tr><td colspan="7" class="txt">Nichts gefunden.</td></tr>'; return; }
    tb.innerHTML = list.map(a => '<tr><td>' + esc(a.code || '–') + '</td><td class="txt">' + esc(a.name) + '</td><td>' +
      esc(fmtQty(a.einheit)) + '</td><td>' + eur(a.preis || 0) + '</td><td>' + (a.satz === 19 ? '19' : '7') + ' %</td><td>' +
      esc(kategorieVon(a)) + '</td><td class="act"><button type="button" data-edit="' + esc(a.id) +
      '">Bearbeiten</button><button type="button" data-del="' + esc(a.id) + '">Löschen</button></td></tr>').join('');
    tb.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const a = data.artikel.find(x => x.id === b.dataset.edit); if (!a) return;
      $('ar-id').value = a.id; $('ar-code').value = a.code || ''; $('ar-name').value = a.name || '';
      $('ar-einheit').value = fmtQty(a.einheit); $('ar-preis').value = fmtDe(a.preis || 0);
      $('ar-satz').value = a.satz === 19 ? '19' : '7';
      $('ar-kat').value = ['Ware', 'Leergut', 'Sonstiges'].includes(kategorieVon(a)) ? kategorieVon(a) : 'Sonstiges';
      $('ar-save').textContent = 'Änderungen speichern';
      $('ar-name').focus();
    }));
    tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const a = data.artikel.find(x => x.id === b.dataset.del);
      if (!a || !confirm('Artikel „' + a.name + '“ löschen? Bestehende Rechnungen behalten die Zeile.')) return;
      data.artikel = data.artikel.filter(x => x.id !== a.id);
      if ($('ar-id').value === a.id) artikelFormLeer();
      save(); renderArtikel(); if (editor) fillArtikelSelect();
      stammMsg('Artikel gelöscht.');
    }));
  }
  function artikelFormLeer() {
    ['ar-id', 'ar-code', 'ar-name', 'ar-einheit', 'ar-preis'].forEach(id => { $(id).value = ''; });
    $('ar-satz').value = '7'; $('ar-kat').value = 'Ware';
    $('ar-save').textContent = 'Artikel speichern';
  }
  $('ar-neu').addEventListener('click', artikelFormLeer);
  $('ar-suche').addEventListener('input', renderArtikel);
  $('ar-kat').addEventListener('change', () => {
    if ($('ar-kat').value === 'Leergut' && !$('ar-id').value) {
      $('ar-satz').value = '19';
      if (!$('ar-einheit').value) $('ar-einheit').value = '1';
    }
    if ($('ar-kat').value === 'Ware' && !$('ar-id').value) $('ar-satz').value = '7';
  });
  function liesArtikel(prefix) {
    const name = $(prefix + 'name').value.trim();
    const preis = parseNum($(prefix + 'preis').value);
    let einheit = $(prefix + 'einheit').value.trim() === '' ? 1 : parseNum($(prefix + 'einheit').value);
    const kat = $(prefix + 'kat').value;
    const satz = parseInt($(prefix + 'satz').value, 10) === 19 ? 19 : 7;
    return { name, preis, einheit, kat, satz, code: $(prefix + 'code').value.trim() };
  }
  $('form-artikel').addEventListener('submit', ev => {
    ev.preventDefault();
    const a = liesArtikel('ar-');
    if (!a.name) return alert('Bitte eine Bezeichnung eingeben.');
    if (Number.isNaN(a.preis) || a.preis < 0) return alert('Bitte einen Preis eingeben, zum Beispiel 0,70.');
    if (Number.isNaN(a.einheit) || a.einheit < 0) return alert('Bitte eine Einheit eingeben, zum Beispiel 12 oder 1.');
    const obj = { code: a.code, name: a.name, einheit: a.einheit, preis: a.preis, satz: a.satz, kategorie: a.kat, art: a.kat === 'Leergut' ? 'pfand' : 'ware' };
    const id = $('ar-id').value;
    if (id) { const x = data.artikel.find(y => y.id === id); if (x) Object.assign(x, obj); }
    else data.artikel.push(Object.assign({ id: uid() }, obj));
    save(); artikelFormLeer(); renderArtikel(); if (editor) fillArtikelSelect();
    stammMsg('Artikel gespeichert.');
  });
  $('btn-artikel-standard').addEventListener('click', () => {
    let n = 0;
    defaultArtikel().forEach(a => {
      if (!data.artikel.some(x => x.name === a.name && (x.code || '') === (a.code || ''))) {
        data.artikel.push(Object.assign({}, a, { id: uid() })); n++;
      }
    });
    save(); renderArtikel(); if (editor) fillArtikelSelect();
    stammMsg(n ? n + ' Artikel ergänzt.' : 'Alle Standardartikel sind schon da.');
  });

  // ---------- Rechnungen ----------
  function zeileAusArtikel(a, menge) {
    const satz = a.satz === 19 ? 19 : 7;
    const einheit = (a.einheit === 0 || a.einheit) ? a.einheit : 1;
    return {
      menge: menge || 0, verp: a.code || '', bezeichnung: a.name, einheit,
      preis: Number(a.preis) || 0, satz, art: satz === 19 ? 'pfand' : 'ware', kategorie: kategorieVon(a), betrag: 0
    };
  }
  function rechneZeile(line) {
    const einheit = (line.einheit === null || line.einheit === undefined || line.einheit === '') ? 1 : line.einheit;
    const bet = lineAmount(line.menge, einheit, line.preis);
    line.betrag = isFinite(bet) ? bet : 0;
    line.satz = line.art === 'pfand' ? 19 : 7;
    return line;
  }
  function alleZeilen() { return (editor.ware || []).concat(editor.pfand || []); }
  function fillKundenSelect() {
    const sel = $('rg-kunde');
    const cur = (editor && editor.kundeId) || sel.value;
    sel.innerHTML = '<option value="">Kunde wählen …</option>' + data.kunden.map(k =>
      '<option value="' + esc(k.id) + '">' + esc((k.nr ? k.nr + ' · ' : '') + k.name) + '</option>').join('');
    if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
  }
  function fillArtikelSelect() {
    const sel = $('qa-artikel');
    const cur = sel.value;
    const ware = data.artikel.filter(a => (a.satz === 19 ? 19 : 7) === 7);
    const pfand = data.artikel.filter(a => (a.satz === 19 ? 19 : 7) === 19);
    const opt = a => '<option value="' + esc(a.id) + '">' + esc((a.code ? a.code + ' · ' : '') + a.name + ' · ' + fmtDe(a.preis || 0) + ' €') + '</option>';
    sel.innerHTML = '<option value="">Artikel wählen …</option>' +
      '<optgroup label="Ware, 7 %">' + ware.map(opt).join('') + '</optgroup>' +
      '<optgroup label="Pfand und 19 %">' + pfand.map(opt).join('') + '</optgroup>';
    if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
  }
  function uebernehmeKunde(k) {
    if (!editor || !k) return;
    editor.kundeId = k.id;
    $('rg-kunde').value = k.id;
    $('rg-knr').value = k.nr || '';
    $('rg-name').value = k.name || '';
    $('rg-strasse').value = k.strasse || '';
    $('rg-plz').value = k.plz || '';
    $('rg-ort').value = k.ort || '';
    $('rg-ziel').value = k.zahlungsziel || '';
  }
  $('rg-kunde').addEventListener('change', () => {
    const k = data.kunden.find(x => x.id === $('rg-kunde').value);
    if (k) uebernehmeKunde(k);
    else if (editor) editor.kundeId = '';
  });
  function renderZeilen() {
    const zeichne = (id, lines, art) => {
      const box = $(id);
      if (!lines.length) { box.innerHTML = '<p class="leer">Noch keine Zeile.</p>'; return; }
      box.innerHTML = lines.map((line, i) => {
        const einheit = art === 'pfand'
          ? ''
          : '<label>Einheit/kg<input data-field="einheit" inputmode="decimal" value="' + esc(fmtQty(line.einheit)) + '"></label>';
        return '<div class="zeile" data-i="' + i + '" data-art="' + art + '">' +
          '<label>Menge<input data-field="menge" inputmode="decimal" value="' + esc(fmtQty(line.menge)) + '"></label>' +
          '<label>Verp.<input data-field="verp" value="' + esc(line.verp || '') + '"></label>' +
          '<label class="grow">Bezeichnung<input data-field="name" value="' + esc(line.bezeichnung || '') + '"></label>' +
          einheit +
          '<label>Preis €<input data-field="preis" inputmode="decimal" value="' + esc(fmtDe(line.preis || 0)) + '"></label>' +
          '<div class="betrag"><span>Betrag</span><b data-betrag>' + (line.betrag ? eur(line.betrag) : '–') + '</b></div>' +
          '<button type="button" data-del>Entfernen</button></div>';
      }).join('');
    };
    zeichne('rg-ware', editor.ware, 'ware');
    zeichne('rg-pfand', editor.pfand, 'pfand');
  }
  function onZeileInput(ev) {
    const row = ev.target.closest('.zeile');
    if (!row || !editor) return;
    const list = row.dataset.art === 'pfand' ? editor.pfand : editor.ware;
    const line = list[+row.dataset.i];
    const field = ev.target.dataset.field;
    if (!line || !field) return;
    if (field === 'name') line.bezeichnung = ev.target.value;
    else if (field === 'verp') line.verp = ev.target.value;
    else {
      const leer = ev.target.value.trim() === '';
      const n = parseNum(ev.target.value);
      if (field === 'einheit') line.einheit = leer ? 1 : (Number.isNaN(n) ? 0 : n);
      else line[field] = leer || Number.isNaN(n) ? 0 : n;
    }
    rechneZeile(line);
    const b = row.querySelector('[data-betrag]');
    if (b) b.textContent = line.betrag ? eur(line.betrag) : '–';
    updateSummen();
  }
  function onZeileClick(ev) {
    const btn = ev.target.closest('[data-del]');
    if (!btn || !editor) return;
    const row = btn.closest('.zeile');
    const list = row.dataset.art === 'pfand' ? editor.pfand : editor.ware;
    list.splice(+row.dataset.i, 1);
    renderZeilen(); updateSummen();
  }
  $('rg-ware').addEventListener('input', onZeileInput);
  $('rg-pfand').addEventListener('input', onZeileInput);
  $('rg-ware').addEventListener('click', onZeileClick);
  $('rg-pfand').addEventListener('click', onZeileClick);
  function updateSummen() {
    if (!editor) return;
    editor.ware.forEach(rechneZeile);
    editor.pfand.forEach(rechneZeile);
    const t = invoiceTotals(alleZeilen());
    $('ed-n7').textContent = eur(t.netto7);
    $('ed-u7').textContent = eur(t.ust7);
    $('ed-b7').textContent = eur(t.brutto7);
    $('ed-n19').textContent = eur(t.netto19);
    $('ed-u19').textContent = eur(t.ust19);
    $('ed-b19').textContent = eur(t.brutto19);
    $('ed-sum').textContent = eur(t.summe);
  }
  function setStatus(st) {
    if (!editor) return;
    editor.status = st;
    $('rg-status').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.status === st));
  }
  $('rg-status').addEventListener('click', ev => {
    const b = ev.target.closest('[data-status]');
    if (b) setStatus(b.dataset.status);
  });
  function katalogEinsetzen() {
    if (!editor) return;
    data.artikel.forEach(a => {
      const list = (a.satz === 19 ? editor.pfand : editor.ware);
      if (list.some(l => l.bezeichnung === a.name && (l.verp || '') === (a.code || ''))) return;
      const line = zeileAusArtikel(a, 0);
      rechneZeile(line);
      list.push(line);
    });
    const ord = (list, satz) => {
      const vorlage = data.artikel.filter(a => (a.satz === 19 ? 19 : 7) === satz);
      return list.slice().sort((a, b) => {
        const ia = vorlage.findIndex(x => x.name === a.bezeichnung && (x.code || '') === (a.verp || ''));
        const ib = vorlage.findIndex(x => x.name === b.bezeichnung && (x.code || '') === (b.verp || ''));
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
    };
    editor.ware = ord(editor.ware, 7);
    editor.pfand = ord(editor.pfand, 19);
    renderZeilen(); updateSummen();
  }
  function zeileHinzu(artikelId, menge) {
    const a = data.artikel.find(x => x.id === artikelId);
    if (!a) { alert('Bitte zuerst einen Artikel wählen – oder „Neuer Artikel“.'); return; }
    const line = zeileAusArtikel(a, menge || 0);
    rechneZeile(line);
    const list = line.satz === 19 ? editor.pfand : editor.ware;
    const da = list.find(l => l.bezeichnung === line.bezeichnung && (l.verp || '') === (line.verp || ''));
    if (da && menge) da.menge = (Number(da.menge) || 0) + menge;
    else if (!da) list.push(line);
    else da.menge = menge;
    if (da) rechneZeile(da);
    renderZeilen(); updateSummen();
  }
  $('qa-add').addEventListener('click', () => {
    const menge = $('qa-menge').value.trim() === '' ? 0 : parseNum($('qa-menge').value);
    if (Number.isNaN(menge)) return alert('Bitte eine Menge als Zahl eingeben.');
    zeileHinzu($('qa-artikel').value, menge);
    $('qa-menge').value = '';
  });
  $('qa-menge').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('qa-add').click(); } });
  $('btn-artikelliste').addEventListener('click', katalogEinsetzen);

  function zeigeSchnell(id, an) { $(id).hidden = !an; if (an) { const first = $(id).querySelector('input'); if (first) first.focus(); } }
  $('btn-schnell-kunde').addEventListener('click', () => zeigeSchnell('schnell-kunde', true));
  $('sk-cancel').addEventListener('click', () => zeigeSchnell('schnell-kunde', false));
  $('btn-schnell-artikel').addEventListener('click', () => zeigeSchnell('schnell-artikel', true));
  $('sa-cancel').addEventListener('click', () => zeigeSchnell('schnell-artikel', false));
  $('sa-kat').addEventListener('change', () => {
    if ($('sa-kat').value === 'Leergut') { $('sa-satz').value = '19'; if (!$('sa-einheit').value) $('sa-einheit').value = '1'; }
    if ($('sa-kat').value === 'Ware') $('sa-satz').value = '7';
  });
  $('sk-save').addEventListener('click', () => {
    const name = $('sk-name').value.trim();
    if (!name) return alert('Bitte einen Namen eingeben.');
    const nr = $('sk-nr').value.trim();
    if (data.kunden.some(k => nr && String(k.nr) === nr)) return alert('Die Kundennummer ' + nr + ' gibt es schon.');
    const k = {
      id: uid(), nr, name, strasse: $('sk-strasse').value.trim(), plz: $('sk-plz').value.trim(),
      ort: $('sk-ort').value.trim(), zahlungsziel: $('sk-ziel').value.trim(), notiz: ''
    };
    data.kunden.push(k);
    save(); renderKunden(); fillKundenSelect(); uebernehmeKunde(k);
    ['sk-nr', 'sk-name', 'sk-strasse', 'sk-plz', 'sk-ort', 'sk-ziel'].forEach(id => { $(id).value = ''; });
    zeigeSchnell('schnell-kunde', false);
    $('rg-msg').textContent = 'Kunde „' + name + '“ ist in der Rechnung. Die Positionen sind noch da.';
  });
  $('sa-save').addEventListener('click', () => {
    const a = liesArtikel('sa-');
    if (!a.name) return alert('Bitte eine Bezeichnung eingeben.');
    if (Number.isNaN(a.preis) || a.preis < 0) return alert('Bitte einen Preis eingeben.');
    if (Number.isNaN(a.einheit) || a.einheit < 0) return alert('Bitte eine Einheit eingeben.');
    const menge = $('sa-menge').value.trim() === '' ? 0 : parseNum($('sa-menge').value);
    if (Number.isNaN(menge)) return alert('Bitte eine Menge als Zahl eingeben.');
    const obj = { id: uid(), code: a.code, name: a.name, einheit: a.einheit, preis: a.preis, satz: a.satz, kategorie: a.kat, art: a.kat === 'Leergut' ? 'pfand' : 'ware' };
    data.artikel.push(obj);
    save(); renderArtikel(); fillArtikelSelect();
    $('qa-artikel').value = obj.id;
    zeileHinzu(obj.id, menge);
    ['sa-code', 'sa-name', 'sa-einheit', 'sa-preis', 'sa-menge'].forEach(id => { $(id).value = ''; });
    $('sa-satz').value = '7'; $('sa-kat').value = 'Ware';
    zeigeSchnell('schnell-artikel', false);
    $('rg-msg').textContent = 'Artikel „' + obj.name + '“ ist im Katalog und in der Rechnung.';
  });

  function neueRechnung() {
    const id = null;
    editor = {
      id, nummer: naechsteNummer(data), datum: today(), status: 'offen', kundeId: '',
      ware: [], pfand: []
    };
    $('rg-liste').hidden = true;
    $('blatt-wrap').hidden = true;
    $('rg-editor').hidden = false;
    $('rg-editor-titel').textContent = 'Neue Rechnung';
    $('rg-nummer').value = editor.nummer;
    $('rg-datum').value = editor.datum;
    $('rg-knr').value = ''; $('rg-name').value = ''; $('rg-strasse').value = ''; $('rg-plz').value = ''; $('rg-ort').value = ''; $('rg-ziel').value = '';
    $('rg-msg').textContent = '';
    zeigeSchnell('schnell-kunde', false);
    zeigeSchnell('schnell-artikel', false);
    fillKundenSelect(); fillArtikelSelect();
    setStatus('offen');
    if (settings().listeAutomatisch !== false) katalogEinsetzen();
    else { renderZeilen(); updateSummen(); }
    zeige('rechnungen');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function teilePositionen(pos) {
    const ware = [], pfand = [];
    (pos || []).forEach(p => {
      const satz = (p.satz === 19 || p.art === 'pfand') ? 19 : 7;
      const line = {
        menge: p.menge || 0, verp: p.verp || '', bezeichnung: p.bezeichnung || '',
        einheit: p.einheit == null || p.einheit === '' ? 1 : p.einheit,
        preis: p.preis || 0, satz, art: satz === 19 ? 'pfand' : 'ware', kategorie: p.kategorie || ''
      };
      rechneZeile(line);
      (satz === 19 ? pfand : ware).push(line);
    });
    return { ware, pfand };
  }
  function oeffneRechnung(id) {
    const r = (data.rechnungen || []).find(x => x.id === id);
    if (!r) return;
    const teile = teilePositionen(r.positionen);
    editor = Object.assign({ kundeId: r.kundeId || '', status: r.status || 'offen' }, teile, { id: r.id, nummer: r.nummer, datum: r.datum });
    $('rg-liste').hidden = true;
    $('blatt-wrap').hidden = true;
    $('rg-editor').hidden = false;
    $('rg-editor-titel').textContent = 'Rechnung ' + r.nummer;
    $('rg-nummer').value = r.nummer || '';
    $('rg-datum').value = r.datum || '';
    $('rg-knr').value = r.kundeNr || '';
    $('rg-name').value = r.kundeName || '';
    $('rg-strasse').value = r.kundeStrasse || '';
    $('rg-plz').value = r.kundePlz || '';
    $('rg-ort').value = r.kundeOrt || '';
    $('rg-ziel').value = r.zahlungsziel || '';
    $('rg-msg').textContent = '';
    fillKundenSelect(); fillArtikelSelect();
    if (r.kundeId) $('rg-kunde').value = r.kundeId;
    else {
      const k = data.kunden.find(x => r.kundeNr && String(x.nr) === String(r.kundeNr));
      if (k) { editor.kundeId = k.id; $('rg-kunde').value = k.id; }
    }
    setStatus(editor.status);
    renderZeilen(); updateSummen();
    zeige('rechnungen');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function baueRechnung() {
    if (!editor) return null;
    editor.ware.forEach(rechneZeile);
    editor.pfand.forEach(rechneZeile);
    const positionen = alleZeilen().filter(l => String(l.bezeichnung || '').trim());
    const t = invoiceTotals(positionen);
    const rec = {
      id: editor.id || uid(),
      nummer: $('rg-nummer').value.trim(),
      datum: $('rg-datum').value,
      status: editor.status || 'offen',
      kundeId: $('rg-kunde').value,
      kundeNr: $('rg-knr').value.trim(),
      debitor: $('rg-knr').value.trim(),
      kundeName: $('rg-name').value.trim(),
      kundeStrasse: $('rg-strasse').value.trim(),
      kundePlz: $('rg-plz').value.trim(),
      kundeOrt: $('rg-ort').value.trim(),
      zahlungsziel: $('rg-ziel').value.trim(),
      positionen,
      netto7: t.netto7, ust7: t.ust7, brutto7: t.brutto7,
      netto19: t.netto19, ust19: t.ust19, brutto19: t.brutto19,
      summe: t.summe,
      quelle: 'app'
    };
    if (rec.status === 'bezahlt') rec.bezahltAm = rec.bezahltAm || today();
    if (!rec.nummer) { alert('Bitte eine Rechnungsnummer eingeben.'); return null; }
    if (!rec.datum) { alert('Bitte ein Datum wählen.'); return null; }
    if (!rec.kundeName && !rec.kundeNr) { alert('Bitte einen Kunden wählen oder einen Namen eintragen.'); return null; }
    if (istDoppelteNummer(data.rechnungen, rec.nummer, editor.id)) {
      alert('Die Nummer ' + rec.nummer + ' gibt es schon. Bitte eine andere nehmen.');
      return null;
    }
    if (!(rec.summe > 0) && !confirm('Der Rechnungsbetrag ist 0 €. Trotzdem speichern?')) return null;
    return rec;
  }
  function speichereRechnung(rec) {
    const i = data.rechnungen.findIndex(x => x.id === rec.id);
    if (i >= 0) data.rechnungen[i] = Object.assign({}, data.rechnungen[i], rec);
    else data.rechnungen.push(rec);
    const n = parseInt(rec.nummer, 10);
    if (n && n >= (parseInt(settings().nextNr, 10) || 0)) settings().nextNr = n + 1;
    editor.id = rec.id;
    save();
    nextHinweis();
    renderRechnungsliste();
    renderUebersicht();
  }
  $('rg-save').addEventListener('click', () => {
    const rec = baueRechnung();
    if (!rec) return;
    speichereRechnung(rec);
    $('rg-msg').textContent = 'Rechnung ' + rec.nummer + ' gespeichert.';
    zeigeBlatt(rec, false);
  });
  $('rg-druck-direkt').addEventListener('click', () => {
    const rec = baueRechnung();
    if (!rec) return;
    zeigeBlatt(rec, true);
  });
  $('rg-abbrechen').addEventListener('click', zurListe);
  $('rg-zur-liste').addEventListener('click', zurListe);
  $('rg-neu').addEventListener('click', neueRechnung);
  $('goto-neu').addEventListener('click', neueRechnung);
  function zurListe() {
    editor = null;
    $('rg-editor').hidden = true;
    $('blatt-wrap').hidden = true;
    $('rg-liste').hidden = false;
    renderRechnungsliste();
  }
  function statusPill(st) {
    const s = st || 'offen';
    const label = s === 'bezahlt' ? 'Bezahlt' : s === 'storniert' ? 'Storniert' : 'Offen';
    return '<span class="pill st-' + s + '">' + label + '</span>';
  }
  function renderRechnungsliste() {
    const q = ($('rg-suche').value || '').trim().toLowerCase();
    const f = $('rg-filter').value || 'alle';
    const list = (data.rechnungen || []).filter(r => {
      if (f !== 'alle' && (r.status || 'offen') !== f) return false;
      if (!q) return true;
      return [r.nummer, r.kundeName, r.kundeNr, r.kundeOrt].join(' ').toLowerCase().includes(q);
    }).sort((a, b) => String(b.datum).localeCompare(String(a.datum)) || String(b.nummer).localeCompare(String(a.nummer), 'de', { numeric: true }));
    const tb = $('tbl-rg').querySelector('tbody');
    if (!(data.rechnungen || []).length) { tb.innerHTML = '<tr><td colspan="6" class="txt">Noch keine Rechnung. Mit „Neue Rechnung“ geht es los.</td></tr>'; return; }
    if (!list.length) { tb.innerHTML = '<tr><td colspan="6" class="txt">Nichts gefunden.</td></tr>'; return; }
    tb.innerHTML = list.map(r => '<tr><td>' + esc(r.nummer) + (r.quelle === 'pdf' ? '<span class="bsp">PDF</span>' : '') + '</td><td>' + deDate(r.datum) +
      '</td><td class="txt">' + esc(r.kundeName || '') + '</td><td>' + eur(rechnungWerte(r).brutto) + '</td><td>' + statusPill(r.status) +
      '</td><td class="act"><button type="button" data-open="' + esc(r.id) + '">Öffnen</button><button type="button" data-print="' + esc(r.id) +
      '">Drucken</button><button type="button" data-copy="' + esc(r.id) + '">Kopieren</button><button type="button" data-del="' + esc(r.id) + '">Löschen</button></td></tr>').join('');
    tb.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => oeffneRechnung(b.dataset.open)));
    tb.querySelectorAll('[data-print]').forEach(b => b.addEventListener('click', () => {
      const r = data.rechnungen.find(x => x.id === b.dataset.print); if (r) zeigeBlatt(r, false);
    }));
    tb.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => {
      const r = data.rechnungen.find(x => x.id === b.dataset.copy); if (!r) return;
      const kopie = JSON.parse(JSON.stringify(r));
      kopie.id = uid(); kopie.nummer = naechsteNummer(data); kopie.datum = today(); kopie.status = 'offen'; delete kopie.bezahltAm; kopie.quelle = 'app';
      data.rechnungen.push(kopie);
      const n = parseInt(kopie.nummer, 10);
      if (n) settings().nextNr = n + 1;
      save(); renderRechnungsliste(); renderUebersicht(); oeffneRechnung(kopie.id);
    }));
    tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('Diese Rechnung wirklich löschen?')) return;
      data.rechnungen = data.rechnungen.filter(x => x.id !== b.dataset.del);
      save(); renderRechnungsliste(); renderUebersicht();
    }));
  }
  $('rg-suche').addEventListener('input', renderRechnungsliste);
  $('rg-filter').addEventListener('change', renderRechnungsliste);

  function zeigeBlatt(rec, ungespeichert) {
    blattRec = rec;
    $('blatt').innerHTML = blattHtml(rec);
    $('blatt-hinweis').textContent = ungespeichert ? 'Vorschau. Zum Mitrechnen in Übersicht und DATEV bitte speichern.' : 'So sieht die Rechnung auf Papier aus.';
    $('rg-liste').hidden = true;
    $('rg-editor').hidden = true;
    $('blatt-wrap').hidden = false;
    zeige('rechnungen');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function blattHtml(rec) {
    const b = betrieb();
    const v = rechnungWerte(rec);
    const pos = rec.positionen || [];
    const ware = pos.filter(p => !(p.satz === 19 || p.art === 'pfand'));
    const pfand = pos.filter(p => p.satz === 19 || p.art === 'pfand');
    const geldZ = n => n ? new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' €' : '–';
    const zeilen = lines => lines.map(p => '<tr><td>' + (p.menge ? esc(fmtQty(p.menge)) : (p.menge === 0 ? '0' : '')) + '</td><td>' + esc(p.verp || '') +
      '</td><td>' + esc(p.bezeichnung || '') + '</td><td>' + (p.art === 'pfand' ? '' : esc(fmtQty(p.einheit))) + '</td><td>' +
      (p.preis ? esc(fmtDe(p.preis)) + ' €' : '') + '</td><td>' + (p.betrag ? geldZ(p.betrag) : '–') + '</td></tr>').join('');
    const summe = (label, wert, extra) => '<tr class="sumrow"><td colspan="4"></td><td>' + label + (extra || '') + '</td><td>' + geldZ(wert) + '</td></tr>';
    const kopf = '<header><h1>' + esc(b.name || 'Rechnung') + '</h1>' +
      '<p class="firma-sub">' + esc([b.strasse, (b.plz || '') + ' ' + (b.ort || '')].filter(Boolean).join(' · ')) +
      (b.tel ? ' · Tel. ' + esc(b.tel) : '') + (b.fax ? ' · Fax ' + esc(b.fax) : '') + '</p>' +
      '<p class="firma-qs"><span>' + esc(b.zusatz || '') + '</span><span>Steuer-Nr. ' + esc(b.stnr || '') + '<br>QS-ID: ' + esc(b.qsid || '') + '</span></p></header>';
    const emp = '<div class="empfaenger"><div>' + esc(rec.kundeName || '') + '</div><div>' + esc(rec.kundeStrasse || '') + '</div><div>' +
      esc(((rec.kundePlz || '') + ' ' + (rec.kundeOrt || '')).trim()) + '</div></div>';
    const meta = '<h2 class="titel">Rechnung</h2><table class="meta"><thead><tr><th>Nummer</th><th>Kunde</th><th>Datum</th></tr></thead><tbody><tr><td>' +
      esc(rec.nummer || '') + '</td><td>' + esc(rec.kundeNr || '') + '</td><td>' + esc(deDate(rec.datum)) + '</td></tr></tbody></table>';
    const table = '<table class="pos"><thead><tr><th>Menge</th><th>Verp.</th><th>Bezeichnung</th><th>Einheit/kg</th><th>E-preis</th><th>Betrag</th></tr></thead><tbody>' +
      zeilen(ware) +
      summe('Netto-Warenwert', v.netto7) +
      summe('Umsatzsteuer', v.ust7, ' 7,0 %') +
      '<tr class="sumrow strong"><td colspan="4"></td><td>Bruttowarenwert</td><td>' + geldZ(v.brutto7) + '</td></tr>' +
      zeilen(pfand) +
      summe('Netto-Warenwert', v.netto19) +
      summe('Umsatzsteuer', v.ust19, ' 19,0 %') +
      '<tr class="sumrow strong"><td colspan="4"></td><td>Bruttowarenwert</td><td>' + geldZ(v.brutto19) + '</td></tr>' +
      '</tbody></table>' +
      '<div class="total"><span>Rechnungsbetrag</span><span>' + geldZ(v.brutto) + '</span></div>';
    const bank = '<footer class="bank"><div><b>Bankverbindung:</b><br>' + esc(b.bank || '') + '<br>IBAN: ' + esc(b.iban || '') + '<br>BIC: ' + esc(b.bic || '') + '</div>' +
      (rec.zahlungsziel ? '<div>Zahlungsziel: ' + esc(rec.zahlungsziel) + '</div>' : '') +
      '<div class="fuss">' + esc(b.fuss || '') + '</div><div class="seite">1</div></footer>';
    return kopf + emp + meta + table + bank;
  }
  $('btn-blatt-druck').addEventListener('click', () => {
    document.body.classList.add('druck-rechnung');
    window.print();
  });
  window.addEventListener('afterprint', () => document.body.classList.remove('druck-rechnung'));
  $('btn-blatt-zurueck').addEventListener('click', () => {
    if (blattRec && blattRec.id && data.rechnungen.some(r => r.id === blattRec.id)) oeffneRechnung(blattRec.id);
    else { $('blatt-wrap').hidden = true; $('rg-editor').hidden = false; }
  });
  $('btn-blatt-liste').addEventListener('click', zurListe);

  // ---------- PDF → DATEV ----------
  function loadPdfJs() {
    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.js';
      return Promise.resolve(window.pdfjsLib);
    }
    if (pdfjsPromise) return pdfjsPromise;
    pdfjsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './vendor/pdfjs/pdf.min.js';
      s.onload = () => {
        if (!window.pdfjsLib) { reject(new Error('PDF-Bibliothek fehlt')); return; }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.js';
        resolve(window.pdfjsLib);
      };
      s.onerror = () => reject(new Error('Die PDF-Bibliothek konnte nicht geladen werden.'));
      document.head.appendChild(s);
    });
    return pdfjsPromise;
  }
  async function pdfToText(file) {
    const pdfjs = await loadPdfJs();
    const buf = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    const parts = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      parts.push(itemsToLines(tc.items));
    }
    return parts.join('\n');
  }
  function pdfSchritt() {
    const step = pdfBatch.length ? ($('pdf-export').hidden ? 2 : 3) : 1;
    document.querySelectorAll('#pdf-steps li').forEach(li => li.classList.toggle('now', +li.dataset.step === step));
  }
  function pruefKarte(rec) {
    rec.pruefung = pruefeRechnung(rec);
    rec.summe = rec.summe === '' || rec.summe == null ? rechnungWerte(rec).brutto : Number(rec.summe) || 0;
    return rec.pruefung;
  }
  function renderPdfReview() {
    const box = $('pdf-review');
    if (!pdfBatch.length) { box.innerHTML = ''; $('pdf-export').hidden = true; pdfSchritt(); return; }
    $('pdf-export').hidden = false;
    box.innerHTML = pdfBatch.map((item, i) => {
      const r = item.rechnung;
      const dup = istDoppelteNummer(data.rechnungen, r.nummer);
      const ok = r.pruefung && r.pruefung.ok && !dup;
      const pill = dup ? '<span class="pdf-pill pill pill-dup">Schon vorhanden</span>' : (r.pruefung && r.pruefung.ok ? '<span class="pdf-pill pill pill-ok">Geprüft</span>' : '<span class="pdf-pill pill pill-warn">Bitte prüfen</span>');
      const geld = (feld, label) => '<label>' + label + '<input data-i="' + i + '" data-f="' + feld + '" value="' + esc(fmtDe(r[feld] || 0)) + '" inputmode="decimal"></label>';
      const pos = (r.positionen || []).filter(p => p.betrag > 0).slice(0, 8);
      return '<article class="pdf-card" data-i="' + i + '"><div class="pdf-card head"><div><b>' + esc(item.dateiname || 'Rechnung') + '</b>' +
        (item.beispiel ? ' <span class="bsp">Beispiel</span>' : '') + '<div class="hint pdf-hinweis">' + esc((r.pruefung && r.pruefung.hinweise || []).join(' · ')) + '</div></div>' + pill + '</div>' +
        '<div class="grid">' +
        '<label>Rechnungsnummer<input data-i="' + i + '" data-f="nummer" value="' + esc(r.nummer || '') + '"></label>' +
        '<label>Kundennummer<input data-i="' + i + '" data-f="kundeNr" value="' + esc(r.kundeNr || '') + '"></label>' +
        '<label>Datum<input data-i="' + i + '" data-f="datum" type="date" value="' + esc(r.datum || '') + '"></label>' +
        '<label>Kundenname<input data-i="' + i + '" data-f="kundeName" value="' + esc(r.kundeName || '') + '"></label>' +
        '<label>Straße<input data-i="' + i + '" data-f="kundeStrasse" value="' + esc(r.kundeStrasse || '') + '"></label>' +
        '<label>PLZ<input data-i="' + i + '" data-f="kundePlz" value="' + esc(r.kundePlz || '') + '"></label>' +
        '<label>Ort<input data-i="' + i + '" data-f="kundeOrt" value="' + esc(r.kundeOrt || '') + '"></label>' +
        geld('netto7', 'Waren netto 7 %') + geld('ust7', 'USt 7 %') + geld('brutto7', 'Waren brutto 7 %') +
        geld('netto19', 'Pfand netto 19 %') + geld('ust19', 'USt 19 %') + geld('brutto19', 'Pfand brutto 19 %') +
        geld('summe', 'Rechnungsbetrag') +
        '</div>' +
        (pos.length ? '<ul class="mini-pos">' + pos.map(p => '<li>' + esc(fmtQty(p.menge)) + ' × ' + esc(p.bezeichnung) + ' · ' + eur(p.betrag) + '</li>').join('') + '</ul>' : '') +
        '<div class="actions"><button type="button" data-take="' + i + '"' + (dup ? ' disabled' : '') + '>' + (dup ? 'Schon in der Liste' : (ok ? 'Diese übernehmen' : 'Trotzdem übernehmen')) + '</button></div></article>';
    }).join('');
    const geldFelder = ['netto7', 'ust7', 'brutto7', 'netto19', 'ust19', 'brutto19', 'summe'];
    const ustAus = (netto, prozent) => Math.round(Math.round((Number(netto) || 0) * 100) * prozent / 100) / 100;
    const schreibeKarte = i => {
      const rec = pdfBatch[i].rechnung;
      geldFelder.forEach(k => { if (Number.isNaN(rec[k])) rec[k] = 0; });
      rec.pruefung = pruefeRechnung(rec);
      const card = box.querySelector('article[data-i="' + i + '"]');
      if (!card) return;
      const dup = istDoppelteNummer(data.rechnungen, rec.nummer);
      const pill = card.querySelector('.pdf-pill');
      if (pill) {
        pill.className = 'pdf-pill pill ' + (dup ? 'pill-dup' : rec.pruefung.ok ? 'pill-ok' : 'pill-warn');
        pill.textContent = dup ? 'Schon vorhanden' : rec.pruefung.ok ? 'Geprüft' : 'Bitte prüfen';
      }
      const hint = card.querySelector('.pdf-hinweis');
      if (hint) hint.textContent = (rec.pruefung.hinweise || []).join(' · ');
      const btn = card.querySelector('[data-take]');
      if (btn) {
        btn.disabled = !!dup;
        btn.textContent = dup ? 'Schon in der Liste' : (rec.pruefung.ok ? 'Diese übernehmen' : 'Trotzdem übernehmen');
      }
    };
    box.querySelectorAll('input[data-f]').forEach(inp => inp.addEventListener('input', () => {
      const i = +inp.dataset.i;
      const rec = pdfBatch[i].rechnung;
      const f = inp.dataset.f;
      if (geldFelder.includes(f)) rec[f] = inp.value.trim() === '' ? 0 : parseNum(inp.value);
      else rec[f] = inp.value.trim();
      if (f === 'kundeNr') rec.debitor = rec.kundeNr;
      schreibeKarte(i);
    }));
    box.querySelectorAll('input[data-f]').forEach(inp => inp.addEventListener('change', () => {
      const i = +inp.dataset.i;
      const rec = pdfBatch[i].rechnung;
      const f = inp.dataset.f;
      if (f === 'netto7' || f === 'ust7') {
        rec.ust7 = ustAus(rec.netto7, 7);
        rec.brutto7 = Math.round(((+rec.netto7 || 0) + rec.ust7) * 100) / 100;
      }
      if (f === 'netto19' || f === 'ust19') {
        rec.ust19 = ustAus(rec.netto19, 19);
        rec.brutto19 = Math.round(((+rec.netto19 || 0) + rec.ust19) * 100) / 100;
      }
      if (f !== 'summe' && geldFelder.includes(f)) rec.summe = Math.round(((+rec.brutto7 || 0) + (+rec.brutto19 || 0)) * 100) / 100;
      const card = box.querySelector('article[data-i="' + i + '"]');
      if (card) geldFelder.forEach(feld => {
        if (feld === f) return;
        const el = card.querySelector('input[data-f="' + feld + '"]');
        if (el) el.value = fmtDe(rec[feld] || 0);
      });
      schreibeKarte(i);
    }));
    box.querySelectorAll('[data-take]').forEach(b => b.addEventListener('click', () => uebernehmeKarten([pdfBatch[+b.dataset.take]])));
    pdfSchritt();
    kontenHinweis();
  }
  async function verarbeitePdfs(files) {
    const liste = [...files].filter(f => f && (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)));
    if (!liste.length) { $('pdf-status').textContent = 'Bitte PDF-Dateien wählen.'; return; }
    $('pdf-status').textContent = 'Lese ' + liste.length + (liste.length === 1 ? ' PDF …' : ' PDFs …');
    const neu = [];
    for (let i = 0; i < liste.length; i++) {
      $('pdf-status').textContent = 'Lese ' + (i + 1) + ' von ' + liste.length + ' …';
      try {
        const text = await pdfToText(liste[i]);
        const rec = text && text.trim().length > 20 ? parseInvoiceText(text) : leereRechnung();
        if (!(text && text.trim().length > 20)) rec.pruefung.hinweise.unshift('In der PDF steht kein lesbarer Text. Bitte die Beträge eintragen.');
        neu.push({ id: uid(), dateiname: liste[i].name, rechnung: rec });
      } catch (err) {
        const rec = leereRechnung();
        rec.pruefung.hinweise = ['Diese PDF konnte nicht gelesen werden. Beträge bitte von Hand eintragen.'];
        neu.push({ id: uid(), dateiname: liste[i].name, rechnung: rec });
      }
    }
    pdfBatch = pdfBatch.concat(neu);
    $('pdf-status').textContent = neu.length + (neu.length === 1 ? ' Rechnung gelesen.' : ' Rechnungen gelesen.') + ' Bitte kurz prüfen.';
    renderPdfReview();
  }
  let lastBatch = 0;
  function aufnehmen(list) {
    const now = Date.now();
    if (now - lastBatch < 400) return;
    lastBatch = now;
    verarbeitePdfs(list);
  }
  $('pdf-files').addEventListener('change', () => { aufnehmen($('pdf-files').files); $('pdf-files').value = ''; });
  ['dragenter', 'dragover'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').classList.remove('over'); }));
  $('drop').addEventListener('drop', e => {
    const files = [...(e.dataTransfer && e.dataTransfer.files || [])];
    if (files.length) aufnehmen(files);
  });
  function uebernehmeKarten(karten) {
    let n = 0, uebersprungen = 0, kundenNeu = 0;
    karten.forEach(item => {
      const r = item.rechnung;
      if (!r.nummer) { uebersprungen++; return; }
      if (istDoppelteNummer(data.rechnungen, r.nummer)) { uebersprungen++; return; }
      if (!(data.kunden || []).some(k => (r.kundeNr && String(k.nr) === String(r.kundeNr)) || (!r.kundeNr && k.name === r.kundeName))) {
        if (r.kundeName || r.kundeNr) {
          data.kunden.push({
            id: uid(), nr: r.kundeNr || '', name: r.kundeName || ('Kunde ' + r.kundeNr),
            strasse: r.kundeStrasse || '', plz: r.kundePlz || '', ort: r.kundeOrt || '',
            zahlungsziel: '', notiz: 'aus PDF'
          });
          kundenNeu++;
        }
      }
      const v = rechnungWerte(r);
      data.rechnungen.push({
        id: uid(), nummer: String(r.nummer).trim(), datum: r.datum, status: 'offen',
        kundeNr: r.kundeNr || '', debitor: r.kundeNr || '', kundeName: r.kundeName || '',
        kundeStrasse: r.kundeStrasse || '', kundePlz: r.kundePlz || '', kundeOrt: r.kundeOrt || '',
        zahlungsziel: '', positionen: r.positionen || [],
        netto7: v.netto7, ust7: v.ust7, brutto7: v.brutto7, netto19: v.netto19, ust19: v.ust19, brutto19: v.brutto19,
        summe: r.summe || v.brutto, quelle: item.beispiel ? 'beispiel' : 'pdf', beispiel: !!item.beispiel
      });
      const num = parseInt(r.nummer, 10);
      if (num && num >= (parseInt(settings().nextNr, 10) || 0)) settings().nextNr = num + 1;
      n++;
    });
    save(); renderAll(); renderPdfReview();
    $('pdf-msg').textContent = n + ' übernommen' + (uebersprungen ? ', ' + uebersprungen + ' übersprungen (Nummer fehlt oder ist schon da)' : '') +
      (kundenNeu ? '. ' + kundenNeu + ' neue Kunden im Katalog.' : '.');
  }
  $('btn-pdf-uebernehmen').addEventListener('click', () => {
    if (!pdfBatch.length) return;
    uebernehmeKarten(pdfBatch);
  });
  $('btn-pdf-datev').addEventListener('click', () => {
    const liste = pdfBatch.map(x => x.rechnung).filter(r => r && r.status !== 'storniert');
    const x = datevFromRechnungen(liste, datevOpt());
    if (!x.anzahl) { $('pdf-msg').textContent = 'Keine Buchung – bitte Beträge prüfen.'; return; }
    const dup = liste.filter(r => istDoppelteNummer(data.rechnungen, r.nummer)).map(r => r.nummer);
    downloadDatev('EXTF_Buchungsstapel_' + x.von.slice(0, 7) + '.csv', x.text);
    $('pdf-msg').textContent = x.anzahl + ' Buchungen für ' + x.zeitraum + ' heruntergeladen.' +
      (dup.length ? ' Achtung: Nummer ' + dup.join(', ') + ' ist schon in den Rechnungen. Nicht doppelt in DATEV importieren.' : '');
    pdfSchritt();
  });

  // ---------- Sicherung ----------
  $('btn-backup').addEventListener('click', () => {
    download('hofladen-buch_sicherung_' + today() + '.json', JSON.stringify(Object.assign({ app: 'hofladen-buch' }, data), null, 2), 'application/json');
    $('export-msg').textContent = 'Sicherung gespeichert. Darin sind Kunden (' + data.kunden.length + ') und Artikel (' + data.artikel.length + ').';
  });
  $('file-import').addEventListener('change', ev => {
    const f = ev.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const o = JSON.parse(rd.result);
        if (!validData(o)) throw new Error('Format');
        if (!confirm('Die Sicherung ersetzt Buchungen, Kunden und Artikel auf diesem Gerät. Fortfahren?')) return;
        data = normalizeData({
          einnahmen: o.einnahmen, ausgaben: o.ausgaben, rechnungen: o.rechnungen,
          kunden: o.kunden, artikel: o.artikel, settings: o.settings
        });
        editor = null; pdfBatch = [];
        $('rg-editor').hidden = true; $('blatt-wrap').hidden = true; $('rg-liste').hidden = false;
        fillBetrieb(); fillDatev(); renderAll();
        $('export-msg').textContent = 'Sicherung geladen. Kunden: ' + data.kunden.length + ', Artikel: ' + data.artikel.length + ', Rechnungen: ' + data.rechnungen.length + '.';
      } catch (e) { alert('Diese Datei ist keine Hofladen-Buch-Sicherung.'); }
      ev.target.value = '';
    };
    rd.readAsText(f);
  });
  $('btn-beispiel').addEventListener('click', () => {
    const m = $('monat').value || today().slice(0, 7);
    if ((data.einnahmen.length || data.ausgaben.length) && !confirm('Beispieldaten zu den vorhandenen Buchungen hinzufügen?')) return;
    const b = beispielDaten(m);
    data.einnahmen = data.einnahmen.concat(b.einnahmen.map(x => Object.assign({}, x, { id: uid() })));
    data.ausgaben = data.ausgaben.concat(b.ausgaben.map(x => Object.assign({}, x, { id: uid() })));
    $('monat').value = m;
    save(); renderAll();
    $('export-msg').textContent = 'Beispieldaten für ' + m + ' geladen. Kunden und Artikel bleiben unverändert.';
  });
  $('btn-clear').addEventListener('click', () => {
    if (!confirm('Kasse, Ausgaben und Rechnungen auf diesem Gerät löschen? Kunden, Artikel und Betrieb bleiben erhalten.')) return;
    data.einnahmen = []; data.ausgaben = []; data.rechnungen = [];
    editor = null;
    save(); renderAll(); zurListe();
    $('export-msg').textContent = 'Buchungen gelöscht. Der Katalog ist noch da.';
  });

  function renderAll() {
    renderEin(); renderAus(); renderUebersicht(); renderAbschluss(); renderRechnungsliste(); renderKunden(); renderArtikel();
  }
  fillBetrieb();
  fillDatev();
  $('dok-zeitraum').value = 'm' + (new Date().getMonth() + 1);
  (function () {
    const g = settings().gezUst && settings().gezUst[$('dok-jahr').value || String(new Date().getFullYear())];
    if (g) $('dok-gez').value = String(g).replace('.', ',');
  })();
  previewEin(); previewAus(); renderAll();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
