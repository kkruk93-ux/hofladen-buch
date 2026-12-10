/* Hofladen-Buch (Demo) – reine Logik + UI. Daten nur in localStorage. */
(function (global) {
  'use strict';
  const KEY = 'hofladen-buch-v1';

  // ---------- Reine Logik ----------
  function parseNum(s) {
    if (typeof s === 'number') return isFinite(s) ? s : 0;
    if (s == null) return 0;
    s = String(s).trim().replace(/\s|€/g, '');
    if (!s) return 0;
    if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '');
    s = s.replace(',', '.');
    const n = parseFloat(s);
    return isFinite(n) ? n : NaN;
  }
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  function splitVat(brutto, satz) {
    brutto = brutto || 0;
    const netto = satz > 0 ? brutto / (1 + satz / 100) : brutto;
    return { netto: r2(netto), ust: r2(brutto - netto) };
  }
  function einCalc(e) {
    const a = splitVat(e.b7, 7), b = splitVat(e.b19, 19);
    const brutto = r2((e.b7 || 0) + (e.b19 || 0));
    return { brutto, netto: r2(a.netto + b.netto), ust7: a.ust, ust19: b.ust, ust: r2(a.ust + b.ust),
      zahlung: r2((e.bar || 0) + (e.karte || 0)) };
  }
  function ausCalc(a) { return splitVat(a.brutto, a.satz); }
  const inMonth = (d, m) => typeof d === 'string' && d.slice(0, 7) === m;

  function monthSummary(data, m) {
    const ein = data.einnahmen.filter(e => inMonth(e.datum, m));
    const aus = data.ausgaben.filter(a => inMonth(a.datum, m));
    const s = { einBrutto: 0, einNetto: 0, ust7: 0, ust19: 0, ust: 0, ausBrutto: 0, ausNetto: 0, vorsteuer: 0,
      tage: ein.length, belege: aus.length, beispiel: false };
    ein.forEach(e => { const c = einCalc(e); s.einBrutto += c.brutto; s.einNetto += c.netto; s.ust7 += c.ust7; s.ust19 += c.ust19; s.ust += c.ust; if (e.beispiel) s.beispiel = true; });
    aus.forEach(a => { const c = ausCalc(a); s.ausBrutto += a.brutto || 0; s.ausNetto += c.netto; s.vorsteuer += c.ust; if (a.beispiel) s.beispiel = true; });
    ['einBrutto', 'einNetto', 'ust7', 'ust19', 'ust', 'ausBrutto', 'ausNetto', 'vorsteuer'].forEach(k => s[k] = r2(s[k]));
    s.ergebnisBrutto = r2(s.einBrutto - s.ausBrutto);
    s.ergebnisNetto = r2(s.einNetto - s.ausNetto);
    s.zahllast = r2(s.ust - s.vorsteuer);
    return s;
  }

  const csvNum = n => (r2(n || 0)).toFixed(2).replace('.', ',');
  const csvTxt = t => { t = String(t == null ? '' : t); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const deDate = d => d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '';

  function toCSV(data, m) {
    const head = ['Datum', 'Art', 'Beschreibung', 'Kategorie', 'Bar', 'Karte', 'Brutto 7%', 'USt 7%', 'Brutto 19%', 'USt 19%',
      'Brutto 0%', 'Netto gesamt', 'USt/Vorsteuer gesamt', 'Hinweis'];
    const rows = [head];
    const items = [];
    data.einnahmen.filter(e => inMonth(e.datum, m)).forEach(e => items.push({ t: 'E', d: e.datum, x: e }));
    data.ausgaben.filter(a => inMonth(a.datum, m)).forEach(a => items.push({ t: 'A', d: a.datum, x: a }));
    items.sort((p, q) => p.d < q.d ? -1 : p.d > q.d ? 1 : (p.t === q.t ? 0 : p.t === 'E' ? -1 : 1));
    items.forEach(it => {
      if (it.t === 'E') {
        const e = it.x, c = einCalc(e);
        const hinweis = [e.beispiel ? 'BEISPIEL' : '', Math.abs(c.zahlung - c.brutto) >= 0.01 ? 'Bar+Karte weicht vom Brutto-Umsatz ab' : ''].filter(Boolean).join('; ');
        const n7 = splitVat(e.b7, 7).netto, n19 = splitVat(e.b19, 19).netto;
        rows.push([deDate(e.datum), 'Einnahme', 'Tageseinnahmen Z-Bon', '', csvNum(e.bar), csvNum(e.karte),
          csvNum(e.b7), csvNum(c.ust7), csvNum(e.b19), csvNum(c.ust19), '', csvNum(n7 + n19), csvNum(c.ust), hinweis]);
      } else {
        const a = it.x, c = ausCalc(a);
        rows.push([deDate(a.datum), 'Ausgabe', a.lieferant || '', a.kategorie || '', '', '',
          a.satz === 7 ? csvNum(a.brutto) : '', a.satz === 7 ? csvNum(c.ust) : '',
          a.satz === 19 ? csvNum(a.brutto) : '', a.satz === 19 ? csvNum(c.ust) : '',
          a.satz === 0 ? csvNum(a.brutto) : '', csvNum(c.netto), csvNum(c.ust), a.beispiel ? 'BEISPIEL' : '']);
      }
    });
    const s = monthSummary(data, m);
    rows.push([]);
    rows.push(['', 'Summe', 'Einnahmen brutto', csvNum(s.einBrutto), '', '', '', '', '', '', '', '', '', s.beispiel ? 'enthält BEISPIELDATEN' : '']);
    rows.push(['', 'Summe', 'Ausgaben brutto', csvNum(s.ausBrutto)]);
    rows.push(['', 'Summe', 'Umsatzsteuer', csvNum(s.ust)]);
    rows.push(['', 'Summe', 'Vorsteuer', csvNum(s.vorsteuer)]);
    rows.push(['', 'Summe', 'Zahllast (Umsatzsteuer - Vorsteuer)', csvNum(s.zahllast)]);
    return '\uFEFF' + rows.map(r => r.map(csvTxt).join(';')).join('\r\n') + '\r\n';
  }

  function validData(o) {
    return o && typeof o === 'object' && Array.isArray(o.einnahmen) && Array.isArray(o.ausgaben);
  }

  function beispielDaten(m) {
    const d = n => m + '-' + String(n).padStart(2, '0');
    return {
      version: 1,
      einnahmen: [
        { id: 'b1', datum: d(1), bar: 310.5, karte: 120, b7: 400.5, b19: 30, beispiel: true },
        { id: 'b2', datum: d(2), bar: 280, karte: 95.4, b7: 350.4, b19: 25, beispiel: true },
        { id: 'b3', datum: d(3), bar: 420.2, karte: 160, b7: 540.2, b19: 40, beispiel: true }
      ],
      ausgaben: [
        { id: 'a1', datum: d(1), lieferant: 'Beispiel-Großhandel', kategorie: 'Ware', brutto: 214, satz: 7, beispiel: true },
        { id: 'a2', datum: d(2), lieferant: 'Beispiel-Verpackungen', kategorie: 'Verpackung', brutto: 35.7, satz: 19, beispiel: true },
        { id: 'a3', datum: d(3), lieferant: 'Beispiel-Tankstelle', kategorie: 'Kraftstoff', brutto: 60, satz: 19, beispiel: true }
      ]
    };
  }


  // ---------- Abschluss / Dokumente (Logik) ----------
  const KATS = ['Ware', 'Verpackung', 'Miete', 'Kraftstoff', 'Sonstiges'];
  // Zeitraum: art 'monat' (wert 1-12) | 'quartal' (wert 1-4) | 'jahr'
  function periodInfo(jahr, art, wert) {
    jahr = String(jahr);
    let von, bis, label;
    if (art === 'quartal') {
      const q = +wert || 1; von = (q - 1) * 3 + 1; bis = von + 2;
      label = q + '. Quartal ' + jahr;
    } else if (art === 'jahr') {
      von = 1; bis = 12; label = 'Jahr ' + jahr;
    } else {
      von = bis = +wert || 1;
      label = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'][von - 1] + ' ' + jahr;
    }
    const inP = d => typeof d === 'string' && d.slice(0, 4) === jahr && +d.slice(5, 7) >= von && +d.slice(5, 7) <= bis;
    return { jahr, von, bis, label, inP };
  }
  const exactNet = (brutto, satz) => satz > 0 ? (brutto || 0) / (1 + satz / 100) : (brutto || 0);
  // Bemessungsgrundlage in vollen Euro (Cent weglassen); negative Beträge Richtung null
  const volleEuro = n => Math.trunc((n || 0) + (n >= 0 ? 1e-9 : -1e-9));

  function summen(data, inP) {
    const s = { b7: 0, b19: 0, n7: 0, n19: 0, einBrutto: 0, ausBrutto: 0, vorsteuer: 0, kat: {}, beispiel: false };
    data.einnahmen.filter(e => inP(e.datum)).forEach(e => {
      s.b7 += e.b7 || 0; s.b19 += e.b19 || 0;
      s.n7 += exactNet(e.b7, 7); s.n19 += exactNet(e.b19, 19);
      if (e.beispiel) s.beispiel = true;
    });
    s.einBrutto = s.b7 + s.b19;
    data.ausgaben.filter(a => inP(a.datum)).forEach(a => {
      const b = a.brutto || 0, satz = +a.satz || 0;
      const netto = exactNet(b, satz);
      s.ausBrutto += b; s.vorsteuer += b - netto;
      const k = KATS.includes(a.kategorie) ? a.kategorie : 'Sonstiges';
      if (!s.kat[k]) s.kat[k] = { brutto: 0, netto: 0 };
      s.kat[k].brutto += b; s.kat[k].netto += netto;
      if (a.beispiel) s.beispiel = true;
    });
    s.ust7 = s.b7 - s.n7; s.ust19 = s.b19 - s.n19;
    return s;
  }

  function ustva(data, jahr, art, wert, klein) {
    const p = periodInfo(jahr, art, wert);
    const s = summen(data, p.inP);
    const g81 = volleEuro(s.n19), g86 = volleEuro(s.n7);
    const st81 = r2(g81 * 0.19), st86 = r2(g86 * 0.07);
    const kz66 = r2(s.vorsteuer);
    const kz83 = r2(st81 + st86 - kz66);
    return { zeitraum: p.label, klein: !!klein, beispiel: s.beispiel,
      kz81: g81, st81, kz86: g86, st86,
      ustSumme: r2(st81 + st86), kz66, kz83,
      netto19genau: r2(s.n19), netto7genau: r2(s.n7) };
  }

  function euer(data, jahr, gezUst, klein) {
    const p = periodInfo(jahr, 'jahr');
    const s = summen(data, p.inP);
    klein = !!klein;
    const r = { jahr: String(jahr), klein, beispiel: s.beispiel, kat: [] };
    if (klein) {
      r.einnahmen = [{ t: 'Betriebseinnahmen (brutto, Kleinunternehmer)', v: r2(s.einBrutto) }];
      KATS.forEach(k => { if (s.kat[k]) r.kat.push({ t: k, v: r2(s.kat[k].brutto) }); });
      r.summeEinnahmen = r2(s.einBrutto);
      r.summeAusgaben = r2(s.ausBrutto);
    } else {
      const n7 = r2(s.n7), n19 = r2(s.n19), ust = r2(s.ust7 + s.ust19), vst = r2(s.vorsteuer);
      r.einnahmen = [
        { t: 'Umsatzerlöse mit 7 % USt (netto)', v: n7 },
        { t: 'Umsatzerlöse mit 19 % USt (netto)', v: n19 },
        { t: 'Vereinnahmte Umsatzsteuer', v: ust }
      ];
      KATS.forEach(k => { if (s.kat[k]) r.kat.push({ t: k, v: r2(s.kat[k].netto) }); });
      const gez = (gezUst == null || gezUst === '' || isNaN(gezUst)) ? 0 : r2(gezUst);
      r.vorsteuer = vst; r.gezUst = gez;
      r.summeEinnahmen = r2(n7 + n19 + ust);
      r.summeAusgaben = r2(r.kat.reduce((a, k) => a + k.v, 0) + vst + gez);
    }
    r.gewinn = r2(r.summeEinnahmen - r.summeAusgaben);
    return r;
  }

  const DOK_FUSS = 'Erstellt mit Hofladen-Buch – Hilfswerkzeug, keine Steuerberatung. Angaben vor Abgabe prüfen.';
  function kopfRows(titel, zeitraum, kopf, erstellt) {
    return [[titel], ['Zeitraum', zeitraum], ['Name / Firma', (kopf && kopf.firma) || ''], ['Steuernummer', (kopf && kopf.stnr) || ''],
      ['Erstellt am', erstellt || ''], []];
  }
  function ustvaCSV(u, kopf, erstellt) {
    const rows = kopfRows('Umsatzsteuer-Voranmeldung – Werte für ELSTER (Übersicht)', u.zeitraum, kopf, erstellt);
    rows.push(['Kennzahl', 'Bezeichnung', 'Bemessungsgrundlage (volle Euro)', 'Steuer (EUR)']);
    rows.push(['81', 'Steuerpflichtige Umsätze zum Steuersatz von 19 %', String(u.kz81), csvNum(u.st81)]);
    rows.push(['86', 'Steuerpflichtige Umsätze zum Steuersatz von 7 %', String(u.kz86), csvNum(u.st86)]);
    rows.push(['', 'Umsatzsteuer gesamt', '', csvNum(u.ustSumme)]);
    rows.push(['66', 'Vorsteuerbeträge aus Rechnungen von anderen Unternehmern', '', csvNum(u.kz66)]);
    rows.push(['83', u.kz83 >= 0 ? 'Verbleibende Umsatzsteuer-Vorauszahlung' : 'Verbleibender Überschuss (Erstattung)', '', csvNum(u.kz83)]);
    if (u.beispiel) rows.push([], ['HINWEIS', 'Enthält Beispieldaten']);
    rows.push([], [DOK_FUSS]);
    return '\uFEFF' + rows.map(r => r.map(csvTxt).join(';')).join('\r\n') + '\r\n';
  }
  function euerCSV(e, kopf, erstellt) {
    const rows = kopfRows('Einnahmenüberschussrechnung ' + e.jahr + ' (Übersicht, angelehnt an Anlage EÜR)', 'Jahr ' + e.jahr, kopf, erstellt);
    rows.push(['Position', 'Betrag (EUR)']);
    rows.push(['Betriebseinnahmen']);
    e.einnahmen.forEach(x => rows.push([x.t, csvNum(x.v)]));
    rows.push(['Summe Betriebseinnahmen', csvNum(e.summeEinnahmen)]);
    rows.push([]);
    rows.push([e.klein ? 'Betriebsausgaben (brutto)' : 'Betriebsausgaben (netto)']);
    e.kat.forEach(x => rows.push([x.t, csvNum(x.v)]));
    if (!e.klein) {
      rows.push(['Gezahlte Vorsteuerbeträge', csvNum(e.vorsteuer)]);
      rows.push(['An das Finanzamt gezahlte Umsatzsteuer (manuell)', csvNum(e.gezUst)]);
    }
    rows.push(['Summe Betriebsausgaben', csvNum(e.summeAusgaben)]);
    rows.push([]);
    rows.push([e.gewinn >= 0 ? 'Gewinn' : 'Verlust', csvNum(e.gewinn)]);
    if (e.beispiel) rows.push([], ['HINWEIS', 'Enthält Beispieldaten']);
    rows.push([], [DOK_FUSS]);
    return '\uFEFF' + rows.map(r => r.map(csvTxt).join(';')).join('\r\n') + '\r\n';
  }

  const Logic = { parseNum, splitVat, einCalc, ausCalc, monthSummary, toCSV, validData, beispielDaten, r2,
    periodInfo, ustva, euer, ustvaCSV, euerCSV, volleEuro, DOK_FUSS };
  if (typeof module !== 'undefined' && module.exports) module.exports = Logic;
  if (typeof document === 'undefined') return;

  // ---------- UI ----------
  const $ = id => document.getElementById(id);
  const eur = n => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n || 0);
  const today = () => { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  let data = load();
  function load() {
    try { const o = JSON.parse(localStorage.getItem(KEY)); if (validData(o)) { if (!o.settings) o.settings = {}; return o; } } catch (e) {}
    return { version: 1, einnahmen: [], ausgaben: [], settings: {} };
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { alert('Speichern nicht möglich: ' + e.message); } }

  // Tabs
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.panel').forEach(p => p.hidden = p.id !== 'tab-' + b.dataset.tab);
    if (b.dataset.tab === 'monat') renderMonat();
  }));

  // ----- Tageseinnahmen -----
  $('ein-datum').value = today();
  function readEin() {
    return { datum: $('ein-datum').value, bar: parseNum($('ein-bar').value), karte: parseNum($('ein-karte').value),
      b7: parseNum($('ein-b7').value), b19: parseNum($('ein-b19').value) };
  }
  function previewEin() {
    const e = readEin(), c = einCalc(e);
    $('ein-calc').innerHTML = 'Brutto gesamt: <b>' + eur(c.brutto) + '</b> · Netto: <b>' + eur(c.netto) + '</b> · USt 7 %: <b>' + eur(c.ust7) +
      '</b> · USt 19 %: <b>' + eur(c.ust19) + '</b> · USt gesamt: <b>' + eur(c.ust) + '</b> · Bar + Karte: <b>' + eur(c.zahlung) + '</b>';
    const w = $('ein-warn');
    if ([e.bar, e.karte, e.b7, e.b19].some(isNaN)) { w.hidden = false; w.textContent = 'Bitte nur Zahlen eingeben (z. B. 123,45).'; }
    else if (c.brutto > 0 && Math.abs(c.zahlung - c.brutto) >= 0.01) { w.hidden = false; w.textContent = 'Hinweis: Bar + Karte (' + eur(c.zahlung) + ') stimmt nicht mit dem Brutto-Umsatz (' + eur(c.brutto) + ') überein. Bitte prüfen.'; }
    else w.hidden = true;
  }
  ['ein-bar', 'ein-karte', 'ein-b7', 'ein-b19'].forEach(id => $(id).addEventListener('input', previewEin));

  function resetEin() {
    $('ein-id').value = ''; ['ein-bar', 'ein-karte', 'ein-b7', 'ein-b19'].forEach(id => $(id).value = '');
    $('ein-datum').value = today(); $('ein-save').textContent = 'Tag speichern'; $('ein-cancel').hidden = true; previewEin();
  }
  $('form-ein').addEventListener('submit', ev => {
    ev.preventDefault();
    const e = readEin();
    if (!e.datum) return alert('Bitte ein Datum wählen.');
    if ([e.bar, e.karte, e.b7, e.b19].some(isNaN)) return alert('Bitte nur Zahlen eingeben (z. B. 123,45).');
    const id = $('ein-id').value;
    const dup = data.einnahmen.find(x => x.datum === e.datum && x.id !== id);
    if (dup && !confirm('Für dieses Datum gibt es schon einen Eintrag. Trotzdem speichern?')) return;
    if (id) { const x = data.einnahmen.find(x => x.id === id); Object.assign(x, e); delete x.beispiel; }
    else data.einnahmen.push(Object.assign({ id: uid() }, e));
    save(); resetEin(); renderAll();
  });
  $('ein-cancel').addEventListener('click', resetEin);

  function renderEin() {
    const tb = $('tbl-ein').querySelector('tbody'); tb.innerHTML = '';
    const list = data.einnahmen.slice().sort((a, b) => b.datum.localeCompare(a.datum));
    if (!list.length) { tb.innerHTML = '<tr><td colspan="8" class="txt">Noch keine Tageseinnahmen erfasst.</td></tr>'; return; }
    list.forEach(e => {
      const c = einCalc(e);
      const tr = document.createElement('tr');
      tr.innerHTML = '<td>' + deDate(e.datum) + (e.beispiel ? '<span class="bsp">Beispiel</span>' : '') + '</td><td>' + eur(e.bar) + '</td><td>' + eur(e.karte) +
        '</td><td>' + eur(e.b7) + '</td><td>' + eur(e.b19) + '</td><td>' + eur(c.netto) + '</td><td>' + eur(c.ust) + '</td>' +
        '<td class="act"><button type="button" data-edit="' + e.id + '">Bearbeiten</button><button type="button" data-del="' + e.id + '">Löschen</button></td>';
      tb.appendChild(tr);
    });
    tb.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const e = data.einnahmen.find(x => x.id === b.dataset.edit); if (!e) return;
      $('ein-id').value = e.id; $('ein-datum').value = e.datum;
      const f = n => n ? String(n).replace('.', ',') : '';
      $('ein-bar').value = f(e.bar); $('ein-karte').value = f(e.karte); $('ein-b7').value = f(e.b7); $('ein-b19').value = f(e.b19);
      $('ein-save').textContent = 'Änderungen speichern'; $('ein-cancel').hidden = false; previewEin();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('Diesen Tag wirklich löschen?')) return;
      data.einnahmen = data.einnahmen.filter(x => x.id !== b.dataset.del); save(); renderAll();
    }));
  }

  // ----- Ausgaben -----
  $('aus-datum').value = today();
  function readAus() {
    return { datum: $('aus-datum').value, lieferant: $('aus-lief').value.trim(), kategorie: $('aus-kat').value,
      brutto: parseNum($('aus-brutto').value), satz: parseInt($('aus-satz').value, 10) };
  }
  function previewAus() {
    const a = readAus(), c = ausCalc(a);
    $('aus-calc').innerHTML = isNaN(a.brutto) ? 'Bitte nur Zahlen eingeben (z. B. 12,34).' :
      'Netto: <b>' + eur(c.netto) + '</b> · Vorsteuer: <b>' + eur(c.ust) + '</b>';
  }
  ['aus-brutto'].forEach(id => $(id).addEventListener('input', previewAus));
  $('aus-satz').addEventListener('change', previewAus);
  function resetAus() {
    $('aus-id').value = ''; $('aus-lief').value = ''; $('aus-brutto').value = ''; $('aus-datum').value = today();
    $('aus-save').textContent = 'Ausgabe speichern'; $('aus-cancel').hidden = true; previewAus();
  }
  $('form-aus').addEventListener('submit', ev => {
    ev.preventDefault();
    const a = readAus();
    if (!a.datum) return alert('Bitte ein Datum wählen.');
    if (isNaN(a.brutto) || a.brutto <= 0) return alert('Bitte einen Betrag größer als 0 eingeben.');
    const id = $('aus-id').value;
    if (id) { const x = data.ausgaben.find(x => x.id === id); Object.assign(x, a); delete x.beispiel; }
    else data.ausgaben.push(Object.assign({ id: uid() }, a));
    save(); resetAus(); renderAll();
  });
  $('aus-cancel').addEventListener('click', resetAus);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  function renderAus() {
    const tb = $('tbl-aus').querySelector('tbody'); tb.innerHTML = '';
    const list = data.ausgaben.slice().sort((a, b) => b.datum.localeCompare(a.datum));
    if (!list.length) { tb.innerHTML = '<tr><td colspan="8" class="txt">Noch keine Ausgaben erfasst.</td></tr>'; return; }
    list.forEach(a => {
      const c = ausCalc(a);
      const tr = document.createElement('tr');
      tr.innerHTML = '<td>' + deDate(a.datum) + (a.beispiel ? '<span class="bsp">Beispiel</span>' : '') + '</td><td class="txt">' + esc(a.lieferant) +
        '</td><td class="txt">' + esc(a.kategorie) + '</td><td>' + eur(a.brutto) + '</td><td>' + a.satz + ' %</td><td>' + eur(c.netto) + '</td><td>' + eur(c.ust) + '</td>' +
        '<td class="act"><button type="button" data-edit="' + a.id + '">Bearbeiten</button><button type="button" data-del="' + a.id + '">Löschen</button></td>';
      tb.appendChild(tr);
    });
    tb.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const a = data.ausgaben.find(x => x.id === b.dataset.edit); if (!a) return;
      $('aus-id').value = a.id; $('aus-datum').value = a.datum; $('aus-lief').value = a.lieferant || ''; $('aus-kat').value = a.kategorie || 'Sonstiges';
      $('aus-brutto').value = String(a.brutto).replace('.', ','); $('aus-satz').value = String(a.satz);
      $('aus-save').textContent = 'Änderungen speichern'; $('aus-cancel').hidden = false; previewAus();
      document.querySelector('.tab[data-tab="ausgaben"]').click();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('Diese Ausgabe wirklich löschen?')) return;
      data.ausgaben = data.ausgaben.filter(x => x.id !== b.dataset.del); save(); renderAll();
    }));
  }

  // ----- Monatsübersicht -----
  $('monat').value = today().slice(0, 7);
  $('csv-monat').value = today().slice(0, 7);
  $('monat').addEventListener('change', renderMonat);

  function renderMonat() {
    const m = $('monat').value || today().slice(0, 7);
    const s = monthSummary(data, m);
    const card = (t, v, big) => '<div class="card' + (big ? ' big' : '') + '"><div class="t">' + t + '</div><div class="v">' + v + '</div></div>';
    $('mon-cards').innerHTML =
      (s.beispiel ? '<div class="card"><span class="bsp">Enthält Beispieldaten</span></div>' : '') +
      card('Einnahmen brutto (' + s.tage + ' Tage)', eur(s.einBrutto)) +
      card('Einnahmen netto', eur(s.einNetto)) +
      card('Ausgaben brutto (' + s.belege + ' Belege)', eur(s.ausBrutto)) +
      card('Ausgaben netto', eur(s.ausNetto)) +
      card('Ergebnis netto (Einnahmen − Ausgaben)', eur(s.ergebnisNetto), true) +
      card('Umsatzsteuer 7 %', eur(s.ust7)) +
      card('Umsatzsteuer 19 %', eur(s.ust19)) +
      card('Umsatzsteuer gesamt', eur(s.ust)) +
      card('Vorsteuer', eur(s.vorsteuer)) +
      card(s.zahllast >= 0 ? 'Zahllast (USt − Vorsteuer)' : 'Erstattung (Vorsteuer − USt)', eur(Math.abs(s.zahllast)), true);
    drawChart(m);
  }

  function drawChart(m) {
    const svg = $('chart');
    const [y, mo] = m.split('-').map(Number);
    const days = new Date(y, mo, 0).getDate();
    const ein = Array(days + 1).fill(0), aus = Array(days + 1).fill(0);
    data.einnahmen.filter(e => inMonth(e.datum, m)).forEach(e => { ein[+e.datum.slice(8, 10)] += einCalc(e).brutto; });
    data.ausgaben.filter(a => inMonth(a.datum, m)).forEach(a => { aus[+a.datum.slice(8, 10)] += a.brutto || 0; });
    const max = Math.max(1, ...ein, ...aus);
    const W = 800, H = 300, L = 70, R = 10, T = 14, B = 34;
    const pw = W - L - R, ph = H - T - B, step = pw / days;
    let out = '';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const v = max * i / ticks, yy = T + ph - ph * i / ticks;
      out += '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" stroke="#e3dfd4"/>';
      out += '<text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end" font-size="12" fill="#555">' + Math.round(v).toLocaleString('de-DE') + ' €</text>';
    }
    for (let d = 1; d <= days; d++) {
      const x0 = L + (d - 1) * step, bw = step * 0.38;
      const he = ph * ein[d] / max, ha = ph * aus[d] / max;
      if (ein[d]) out += '<rect x="' + (x0 + step * 0.1) + '" y="' + (T + ph - he) + '" width="' + bw + '" height="' + he + '" fill="#2f6b3a"><title>' + d + '. Einnahmen ' + eur(ein[d]) + '</title></rect>';
      if (aus[d]) out += '<rect x="' + (x0 + step * 0.52) + '" y="' + (T + ph - ha) + '" width="' + bw + '" height="' + ha + '" fill="#c98a2b"><title>' + d + '. Ausgaben ' + eur(aus[d]) + '</title></rect>';
      if (d === 1 || d % 2 === 1) out += '<text x="' + (x0 + step / 2) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="11" fill="#555">' + d + '</text>';
    }
    svg.innerHTML = out;
  }

  // ----- Export / Backup -----
  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const msg = t => { $('export-msg').textContent = t; };
  $('btn-csv').addEventListener('click', () => {
    const m = $('csv-monat').value || today().slice(0, 7);
    download('hofladen-buch_' + m + '.csv', toCSV(data, m), 'text/csv;charset=utf-8');
    msg('CSV für ' + m + ' erstellt.');
  });
  $('btn-backup').addEventListener('click', () => {
    download('hofladen-buch_backup_' + today() + '.json', JSON.stringify(Object.assign({ app: 'hofladen-buch' }, data), null, 2), 'application/json');
    msg('Backup gespeichert.');
  });
  $('file-import').addEventListener('change', ev => {
    const f = ev.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const o = JSON.parse(rd.result);
        if (!validData(o)) throw new Error('Format');
        if (!confirm('Aktuelle Daten auf diesem Gerät durch das Backup ersetzen?')) return;
        data = { version: 1, einnahmen: o.einnahmen, ausgaben: o.ausgaben, settings: (o.settings && typeof o.settings === 'object') ? o.settings : {} };
        fillSettings();
        save(); renderAll(); msg('Backup geladen.');
      } catch (e) { alert('Diese Datei ist kein gültiges Backup.'); }
      ev.target.value = '';
    };
    rd.readAsText(f);
  });
  $('btn-beispiel').addEventListener('click', () => {
    const m = $('csv-monat').value || today().slice(0, 7);
    if ((data.einnahmen.length || data.ausgaben.length) && !confirm('Beispieldaten zu den vorhandenen Daten hinzufügen?')) return;
    const b = beispielDaten(m);
    data.einnahmen = data.einnahmen.concat(b.einnahmen.map(x => Object.assign({}, x, { id: uid() })));
    data.ausgaben = data.ausgaben.concat(b.ausgaben.map(x => Object.assign({}, x, { id: uid() })));
    $('monat').value = m;
    save(); renderAll(); msg('Beispieldaten für ' + m + ' geladen (frei erfunden).');
  });
  $('btn-clear').addEventListener('click', () => {
    if (!confirm('Wirklich ALLE Daten auf diesem Gerät löschen? Vorher ggf. ein Backup speichern.')) return;
    data = { version: 1, einnahmen: [], ausgaben: [], settings: data.settings || {} }; save(); renderAll(); msg('Alle Daten gelöscht.');
  });


  // ----- Abschluss / Dokumente -----
  const heuteDe = () => deDate(today());
  function settings() { if (!data.settings) data.settings = {}; return data.settings; }
  function jahreListe() {
    const ys = new Set([String(new Date().getFullYear())]);
    data.einnahmen.concat(data.ausgaben).forEach(x => { if (x.datum) ys.add(x.datum.slice(0, 4)); });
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
  function fillSettings() {
    const st = settings();
    $('set-firma').value = st.firma || '';
    $('set-stnr').value = st.stnr || '';
    $('set-klein').checked = !!st.klein;
  }
  function dokAuswahl() {
    const z = $('dok-zeitraum').value || 'm1';
    return { dok: $('dok-art').value, jahr: $('dok-jahr').value, art: z[0] === 'q' ? 'quartal' : 'monat', wert: +z.slice(1) };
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
  const dokFussHtml = () => '<div class="dok-fuss">' + esc(Logic.DOK_FUSS) + '</div>';
  const bspHtml = b => b ? '<div class="bsp-banner">Enthält Beispieldaten (frei erfunden)</div>' : '';

  function renderAbschluss() {
    fillJahre();
    const st = settings(), a = dokAuswahl(), klein = !!st.klein;
    const euerModus = a.dok === 'euer';
    $('dok-zeitraum-wrap').hidden = euerModus;
    $('dok-gez-wrap').hidden = !euerModus || klein;
    const box = $('dokument');
    let html = '';
    if (!euerModus) {
      if (klein) {
        html = dokKopfHtml('Umsatzsteuer-Voranmeldung', periodInfo(a.jahr, a.art, a.wert).label) +
          '<p>Kleinunternehmer nach § 19 UStG ist eingestellt: Es wird keine Umsatzsteuer-Voranmeldung erstellt. (Ausnahmen, z. B. bei innergemeinschaftlichem Erwerb, bitte gesondert prüfen.)</p>' + dokFussHtml();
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
          '<p class="dok-hinweis">Bemessungsgrundlagen sind wie in der Voranmeldung auf volle Euro abgerundet (netto genau: 19 % ' + eurK(u.netto19genau) + ', 7 % ' + eurK(u.netto7genau) + '); die Steuer wird daraus mit Cent berechnet. ' +
          'Die Kennzahlen (Kz) können sich je Jahr ändern – bitte mit dem aktuellen Formular in ELSTER vergleichen. Nur Umsätze und Vorsteuer aus den hier erfassten Einträgen.</p>' + dokFussHtml();
        dokCSV = ustvaCSV(u, st, heuteDe()); $('btn-dok-csv').disabled = false;
        dokName = 'ust-voranmeldung_' + a.jahr + '_' + a.art + a.wert + '.csv';
      }
    } else {
      let gez = st.gezUst && st.gezUst[a.jahr];
      gez = (gez == null || gez === '') ? null : +gez;
      const e = euer(data, a.jahr, gez, klein);
      const row = (t, v, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td class="l">' + esc(t) + '</td><td>' + eurK(v) + '</td></tr>';
      html = dokKopfHtml('Einnahmenüberschussrechnung ' + a.jahr, 'Jahr ' + a.jahr) + bspHtml(e.beispiel) +
        '<p class="dok-hinweis">Übersicht, angelehnt an die Anlage EÜR – kein amtliches Formular.</p>' +
        '<div class="tablewrap"><table class="dok-tbl"><thead><tr><th class="l">Position</th><th>Betrag</th></tr></thead><tbody>' +
        '<tr class="grp"><td class="l">Betriebseinnahmen</td><td></td></tr>' +
        e.einnahmen.map(x => row(x.t, x.v)).join('') +
        row('Summe Betriebseinnahmen', e.summeEinnahmen, 'sum') +
        '<tr class="grp"><td class="l">' + (klein ? 'Betriebsausgaben (brutto)' : 'Betriebsausgaben (netto)') + '</td><td></td></tr>' +
        (e.kat.length ? e.kat.map(x => row(x.t, x.v)).join('') : row('– keine Ausgaben erfasst –', 0)) +
        (klein ? '' : row('Gezahlte Vorsteuerbeträge', e.vorsteuer) + row('An das Finanzamt gezahlte Umsatzsteuer (manuell eingetragen)', e.gezUst)) +
        row('Summe Betriebsausgaben', e.summeAusgaben, 'sum') +
        row(e.gewinn >= 0 ? 'Gewinn' : 'Verlust', e.gewinn, 'sum') +
        '</tbody></table></div>' +
        '<p class="dok-hinweis">' + (klein ? 'Kleinunternehmer (§ 19 UStG): alle Beträge brutto, keine Umsatzsteuer.' :
          'Berechnung nach vereinnahmten/verausgabten Beträgen (Zufluss-Abfluss). Nicht enthalten: Abschreibungen (AfA), Privatentnahmen und alles, was hier nicht erfasst wurde.') + '</p>' + dokFussHtml();
      dokCSV = euerCSV(e, st, heuteDe()); $('btn-dok-csv').disabled = false;
      dokName = 'euer_' + a.jahr + '.csv';
    }
    box.innerHTML = html;
  }

  ['dok-art', 'dok-jahr', 'dok-zeitraum'].forEach(id => $(id).addEventListener('change', renderAbschluss));
  $('set-firma').addEventListener('input', () => { settings().firma = $('set-firma').value.trim(); save(); renderAbschluss(); });
  $('set-stnr').addEventListener('input', () => { settings().stnr = $('set-stnr').value.trim(); save(); renderAbschluss(); });
  $('set-klein').addEventListener('change', () => { settings().klein = $('set-klein').checked; save(); renderAbschluss(); });
  $('dok-gez').addEventListener('input', () => {
    const st = settings(); if (!st.gezUst) st.gezUst = {};
    const v = parseNum($('dok-gez').value);
    st.gezUst[$('dok-jahr').value] = $('dok-gez').value.trim() === '' || isNaN(v) ? '' : v;
    save(); renderAbschluss();
  });
  $('dok-jahr').addEventListener('change', () => {
    const st = settings(), g = st.gezUst && st.gezUst[$('dok-jahr').value];
    $('dok-gez').value = (g == null || g === '') ? '' : String(g).replace('.', ',');
  });
  $('btn-print').addEventListener('click', () => window.print());
  $('btn-dok-csv').addEventListener('click', () => { if (dokCSV) download(dokName, dokCSV, 'text/csv;charset=utf-8'); });

  function renderAll() { renderEin(); renderAus(); renderMonat(); renderAbschluss(); }
  fillSettings();
  $('dok-zeitraum').value = 'm' + (new Date().getMonth() + 1);
  (function () { const g = settings().gezUst && settings().gezUst[$('dok-jahr').value || String(new Date().getFullYear())]; if (g) $('dok-gez').value = String(g).replace('.', ','); })();
  previewEin(); previewAus(); renderAll();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})(typeof window !== 'undefined' ? window : globalThis);
