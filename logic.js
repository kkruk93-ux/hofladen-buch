/* Hofladen-Buch – reine Buchungslogik (Browser + Node-Tests). */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.HofladenLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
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
    const rg = aktiveRechnungen(data, r => inMonth(r.datum, m));
    const s = { einBrutto: 0, einNetto: 0, ust7: 0, ust19: 0, ust: 0, ausBrutto: 0, ausNetto: 0, vorsteuer: 0,
      tage: ein.length, belege: aus.length, beispiel: false, rgAnzahl: rg.length, rgBrutto: 0 };
    ein.forEach(e => { const c = einCalc(e); s.einBrutto += c.brutto; s.einNetto += c.netto; s.ust7 += c.ust7; s.ust19 += c.ust19; s.ust += c.ust; if (e.beispiel) s.beispiel = true; });
    rg.forEach(r => {
      const v = rechnungWerte(r);
      s.einBrutto += v.brutto; s.einNetto += v.netto; s.ust7 += v.ust7; s.ust19 += v.ust19; s.ust += v.ust;
      s.rgBrutto += v.brutto;
      if (r.beispiel) s.beispiel = true;
    });
    aus.forEach(a => { const c = ausCalc(a); s.ausBrutto += a.brutto || 0; s.ausNetto += c.netto; s.vorsteuer += c.ust; if (a.beispiel) s.beispiel = true; });
    ['einBrutto', 'einNetto', 'ust7', 'ust19', 'ust', 'ausBrutto', 'ausNetto', 'vorsteuer', 'rgBrutto'].forEach(k => s[k] = r2(s[k]));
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
    aktiveRechnungen(data, r => inMonth(r.datum, m)).forEach(r => items.push({ t: 'R', d: r.datum, x: r }));
    data.ausgaben.filter(a => inMonth(a.datum, m)).forEach(a => items.push({ t: 'A', d: a.datum, x: a }));
    const artOrd = t => t === 'E' ? 0 : t === 'R' ? 1 : 2;
    items.sort((p, q) => p.d < q.d ? -1 : p.d > q.d ? 1 : artOrd(p.t) - artOrd(q.t));
    items.forEach(it => {
      if (it.t === 'E') {
        const e = it.x, c = einCalc(e);
        const hinweis = [e.beispiel ? 'BEISPIEL' : '', Math.abs(c.zahlung - c.brutto) >= 0.01 ? 'Bar+Karte weicht vom Brutto-Umsatz ab' : ''].filter(Boolean).join('; ');
        const n7 = splitVat(e.b7, 7).netto, n19 = splitVat(e.b19, 19).netto;
        rows.push([deDate(e.datum), 'Einnahme', 'Tageseinnahmen Z-Bon', '', csvNum(e.bar), csvNum(e.karte),
          csvNum(e.b7), csvNum(c.ust7), csvNum(e.b19), csvNum(c.ust19), '', csvNum(n7 + n19), csvNum(c.ust), hinweis]);
      } else if (it.t === 'R') {
        const r = it.x, v = rechnungWerte(r);
        const hinweis = [r.beispiel ? 'BEISPIEL' : '', r.quelle === 'pdf' ? 'aus PDF' : '', r.status === 'offen' ? 'offen' : (r.status || '')].filter(Boolean).join('; ');
        rows.push([deDate(r.datum), 'Rechnung', ((r.kundeName || '') + ' Nr. ' + (r.nummer || '')).trim(), 'Rechnung', '', '',
          csvNum(v.brutto7), csvNum(v.ust7), csvNum(v.brutto19), csvNum(v.ust19), '', csvNum(v.netto), csvNum(v.ust), hinweis]);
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
    aktiveRechnungen(data, r => inP(r.datum)).forEach(r => {
      const v = rechnungWerte(r);
      s.b7 += v.brutto7; s.b19 += v.brutto19;
      s.n7 += v.netto7; s.n19 += v.netto19;
      if (r.beispiel) s.beispiel = true;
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


  // ---------- DATEV-Export (EXTF Buchungsstapel) ----------
  const DATEV_COLS = 'Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext;Postensperre;Diverse Adressnummer;Geschäftspartnerbank;Sachverhalt;Zinssperre;Beleglink;Beleginfo - Art 1;Beleginfo - Inhalt 1;Beleginfo - Art 2;Beleginfo - Inhalt 2;Beleginfo - Art 3;Beleginfo - Inhalt 3;Beleginfo - Art 4;Beleginfo - Inhalt 4;Beleginfo - Art 5;Beleginfo - Inhalt 5;Beleginfo - Art 6;Beleginfo - Inhalt 6;Beleginfo - Art 7;Beleginfo - Inhalt 7;Beleginfo - Art 8;Beleginfo - Inhalt 8;KOST1 - Kostenstelle;KOST2 - Kostenstelle;Kost-Menge;EU-Land u. UStID (Bestimmung);EU-Steuersatz (Bestimmung);Abw. Versteuerungsart;Sachverhalt L+L;Funktionsergänzung L+L;BU 49 Hauptfunktionstyp;BU 49 Hauptfunktionsnummer;BU 49 Funktionsergänzung;Zusatzinformation - Art 1;Zusatzinformation- Inhalt 1;Zusatzinformation - Art 2;Zusatzinformation- Inhalt 2;Zusatzinformation - Art 3;Zusatzinformation- Inhalt 3;Zusatzinformation - Art 4;Zusatzinformation- Inhalt 4;Zusatzinformation - Art 5;Zusatzinformation- Inhalt 5;Zusatzinformation - Art 6;Zusatzinformation- Inhalt 6;Zusatzinformation - Art 7;Zusatzinformation- Inhalt 7;Zusatzinformation - Art 8;Zusatzinformation- Inhalt 8;Zusatzinformation - Art 9;Zusatzinformation- Inhalt 9;Zusatzinformation - Art 10;Zusatzinformation- Inhalt 10;Zusatzinformation - Art 11;Zusatzinformation- Inhalt 11;Zusatzinformation - Art 12;Zusatzinformation- Inhalt 12;Zusatzinformation - Art 13;Zusatzinformation- Inhalt 13;Zusatzinformation - Art 14;Zusatzinformation- Inhalt 14;Zusatzinformation - Art 15;Zusatzinformation- Inhalt 15;Zusatzinformation - Art 16;Zusatzinformation- Inhalt 16;Zusatzinformation - Art 17;Zusatzinformation- Inhalt 17;Zusatzinformation - Art 18;Zusatzinformation- Inhalt 18;Zusatzinformation - Art 19;Zusatzinformation- Inhalt 19;Zusatzinformation - Art 20;Zusatzinformation- Inhalt 20;Stück;Gewicht;Zahlweise;Forderungsart;Veranlagungsjahr;Zugeordnete Fälligkeit;Skontotyp;Auftragsnummer;Buchungstyp;USt-Schlüssel (Anzahlungen);EU-Land (Anzahlungen);Sachverhalt L+L (Anzahlungen);EU-Steuersatz (Anzahlungen);Erlöskonto (Anzahlungen);Herkunft-Kz;Buchungs GUID;KOST-Datum;SEPA-Mandatsreferenz;Skontosperre;Gesellschaftername;Beteiligtennummer;Identifikationsnummer;Zeichnernummer;Postensperre bis;Bezeichnung SoBil-Sachverhalt;Kennzeichen SoBil-Buchung;Festschreibung;Leistungsdatum;Datum Zuord. Steuerperiode;Fälligkeit;Generalumkehr (GU);Steuersatz;Land;Abrechnungsreferenz;BVV-Position;EU-Land u. UStID (Ursprung);EU-Steuersatz (Ursprung);Abw. Skontokonto'.split(';');
  const DATEV_KONTEN = {
    '03': { kasse: '1000', bank: '1200', erloese7: '8300', erloese19: '8400', pfand19: '8400', erloeseKU: '8195',
      ware7: '3300', ware19: '3400', ware0: '3200', verpackung: '4710', miete: '4210', kraftstoff: '4530', sonstiges: '4900' },
    '04': { kasse: '1600', bank: '1800', erloese7: '4300', erloese19: '4400', pfand19: '4400', erloeseKU: '4185',
      ware7: '5300', ware19: '5400', ware0: '5200', verpackung: '6710', miete: '6310', kraftstoff: '6530', sonstiges: '6300' }
  };
  const DATEV_KONTEN_LABELS = [
    ['kasse', 'Kasse (Bar)'], ['bank', 'Bank (Karte)'], ['erloese7', 'Erlöse 7 % Waren (Automatik)'], ['erloese19', 'Erlöse 19 % (Automatik)'],
    ['pfand19', 'Pfandgeld 19 % (Automatik, Brutto)'],
    ['erloeseKU', 'Erlöse Kleinunternehmer (§ 19 UStG)'], ['ware7', 'Wareneingang 7 % (Automatik)'], ['ware19', 'Wareneingang 19 % (Automatik)'],
    ['ware0', 'Wareneingang ohne Vorsteuer'], ['verpackung', 'Verpackungsmaterial'], ['miete', 'Miete'], ['kraftstoff', 'Kraftstoff'], ['sonstiges', 'Sonstiges']
  ];
  function datevKonten(skr, custom) {
    const base = Object.assign({}, DATEV_KONTEN[skr] || DATEV_KONTEN['03']);
    if (custom) Object.keys(base).forEach(k => { if (custom[k] && /^\d{4,8}$/.test(String(custom[k]).trim())) base[k] = String(custom[k]).trim(); });
    return base;
  }
  const dq = t => '"' + String(t == null ? '' : t).replace(/[\r\n;]+/g, ' ').replace(/"/g, '""') + '"';
  const pad2 = n => String(n).padStart(2, '0');
  function lastDay(y, m) { return new Date(+y, +m, 0).getDate(); }

  // Buchungen: Einnahmen je Tag -> Kasse (Bar) / Bank (Karte) an Erlöskonto je Steuersatz.
  // Bar/Karte werden anteilig auf 7 %/19 % verteilt (Z-Bon trennt Zahlungsart und Steuersatz nicht).
  // Ausgaben -> Aufwandskonto an Kasse (Standard) oder Bank; BU-Schlüssel nur bei Konten ohne Automatik.
  function datevBuchungen(data, jahr, art, wert, opt) {
    opt = opt || {};
    const skr = opt.skr === '04' ? '04' : '03';
    const K = datevKonten(skr, opt.konten);
    const klein = !!opt.klein;
    const ausGegen = opt.ausgabenGegen === 'bank' ? K.bank : K.kasse;
    const p = periodInfo(jahr, art, wert);
    const rows = [];
    const items = [];
    data.einnahmen.filter(e => p.inP(e.datum)).forEach(e => items.push({ t: 'E', d: e.datum, x: e }));
    aktiveRechnungen(data, r => p.inP(r.datum)).forEach(r => items.push({ t: 'R', d: r.datum, x: r }));
    data.ausgaben.filter(a => p.inP(a.datum)).forEach(a => items.push({ t: 'A', d: a.datum, x: a }));
    const artOrd = t => t === 'E' ? 0 : t === 'R' ? 1 : 2;
    items.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : artOrd(a.t) - artOrd(b.t));
    const push = (betrag, sh, konto, gegen, bu, datum, beleg, text) => {
      const row = datevZeile(betrag, sh, konto, gegen, bu, datum, beleg, text);
      if (row) rows.push(row);
    };
    items.forEach(it => {
      const d = it.d, ttmm = d.slice(8, 10) + '.' + d.slice(5, 7) + '.';
      if (it.t === 'E') {
        const e = it.x;
        const b7 = e.b7 || 0, b19 = e.b19 || 0, umsatz = r2(b7 + b19);
        let bar = e.bar || 0, karte = e.karte || 0, zahl = bar + karte;
        if (zahl <= 0) { bar = umsatz; zahl = umsatz; }
        const anteilBar = zahl > 0 ? bar / zahl : 1;
        const teile = klein ? [['', r2(b7 + b19), K.erloeseKU]] : [['7', b7, K.erloese7], ['19', b19, K.erloese19]];
        teile.forEach(([satz, b, erloes]) => {
          if (!(b > 0)) return;
          const teilBar = r2(b * anteilBar), teilKarte = r2(b - teilBar);
          const st = klein ? '' : ' ' + satz + ' %';
          push(teilBar, 'S', K.kasse, erloes, '', d, 'ZB-' + d.replace(/-/g, ''), 'Tageseinnahmen bar' + st + ' ' + ttmm);
          push(teilKarte, 'S', K.bank, erloes, '', d, 'ZB-' + d.replace(/-/g, ''), 'Tageseinnahmen Karte' + st + ' ' + ttmm);
        });
      } else if (it.t === 'R') {
        datevZeilenRechnung(it.x, K, opt).forEach(z => rows.push(z));
      } else {
        const a = it.x, kat = KATS.includes(a.kategorie) ? a.kategorie : 'Sonstiges', satz = +a.satz || 0;
        let konto, bu = '';
        if (kat === 'Ware') konto = klein || satz === 0 ? K.ware0 : (satz === 7 ? K.ware7 : K.ware19);
        else {
          konto = K[{ Verpackung: 'verpackung', Miete: 'miete', Kraftstoff: 'kraftstoff' }[kat] || 'sonstiges'];
          if (!klein) bu = satz === 7 ? '8' : satz === 19 ? '9' : '';
        }
        const lief = (a.lieferant || '').trim();
        push(a.brutto || 0, 'S', konto, ausGegen, bu, d, 'A-' + d.replace(/-/g, ''), lief ? lief + ' - ' + kat : 'Ausgabe ' + kat);
      }
    });
    return { rows, zeitraum: p.label, von: p.jahr + pad2(p.von) + '01', bis: p.jahr + pad2(p.bis) + pad2(lastDay(p.jahr, p.bis)), skr };
  }

  function datevEXTF(data, jahr, art, wert, opt, now) {
    opt = opt || {};
    const b = datevBuchungen(data, jahr, art, wert, opt);
    const text = datevDokument(b.rows, {
      berater: opt.berater, mandant: opt.mandant, skr: b.skr,
      zeitraum: b.zeitraum, von: b.von, bis: b.bis, jahr: String(jahr)
    }, now);
    return { text, anzahl: b.rows.length, zeitraum: b.zeitraum, skr: b.skr };
  }

  // Windows-1252 (ANSI): Latin-1 direkt, Sonderzeichen 0x80-0x9F per Tabelle, Rest '?'
  const CP1252_EXTRA = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
    0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
    0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A,
    0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  function toCp1252(str) {
    const out = [];
    for (const ch of String(str)) {
      const c = ch.codePointAt(0);
      if (c < 0x80 || (c >= 0xA0 && c <= 0xFF)) out.push(c);
      else if (CP1252_EXTRA[c] != null) out.push(CP1252_EXTRA[c]);
      else out.push(0x3F);
    }
    return new Uint8Array(out);
  }


  // ---------- Rechnungen, PDF-Text, DATEV-Zeilen ----------
  function aktiveRechnungen(data, pred) {
    const list = (data && Array.isArray(data.rechnungen)) ? data.rechnungen : [];
    return list.filter(r => r && r.status !== 'storniert' && (typeof pred !== 'function' || pred(r)));
  }

  function centsOf(n) {
    const x = typeof n === 'number' ? n : parseNum(n);
    if (!isFinite(x)) return 0;
    return Math.round(x * 100 + (x >= 0 ? 1e-8 : -1e-8));
  }

  function lineAmount(menge, einheit, preis) {
    const m = typeof menge === 'number' ? menge : parseNum(menge);
    const p = typeof preis === 'number' ? preis : parseNum(preis);
    const u = (einheit === null || einheit === undefined || einheit === '')
      ? 1
      : (typeof einheit === 'number' ? einheit : parseNum(einheit));
    if (![m, u, p].every(n => typeof n === 'number' && isFinite(n))) return NaN;
    const mc = Math.round(m * 1000);
    const uc = Math.round(u * 1000);
    const pc = Math.round(p * 100 + (p >= 0 ? 1e-8 : -1e-8));
    return Math.round(mc * uc * pc / 1e6) / 100;
  }

  function invoiceTotals(lines) {
    let c7 = 0, c19 = 0;
    (lines || []).forEach(l => {
      let cents;
      if (l && l.betrag !== null && l.betrag !== undefined && l.betrag !== '') cents = centsOf(l.betrag);
      else {
        const einheit = !l || l.einheit === null || l.einheit === undefined || l.einheit === '' ? 1 : l.einheit;
        const bet = lineAmount(l ? l.menge : 0, einheit, l ? l.preis : 0);
        cents = isFinite(bet) ? centsOf(bet) : 0;
      }
      const satz = l && (l.art === 'pfand' || +l.satz === 19) ? 19 : 7;
      if (satz === 19) c19 += cents; else c7 += cents;
    });
    const u7 = Math.round(c7 * 7 / 100);
    const u19 = Math.round(c19 * 19 / 100);
    const b7 = c7 + u7, b19 = c19 + u19;
    const euro = c => c / 100;
    return {
      netto7: euro(c7), ust7: euro(u7), brutto7: euro(b7),
      netto19: euro(c19), ust19: euro(u19), brutto19: euro(b19),
      netto: euro(c7 + c19), ust: euro(u7 + u19), brutto: euro(b7 + b19), summe: euro(b7 + b19)
    };
  }

  function rechnungWerte(r) {
    r = r || {};
    const has = v => !(v == null || v === '');
    const netto7 = centsOf(r.netto7) / 100;
    const netto19 = centsOf(r.netto19) / 100;
    const ust7 = has(r.ust7) ? centsOf(r.ust7) / 100 : Math.round(centsOf(netto7) * 7 / 100) / 100;
    const ust19 = has(r.ust19) ? centsOf(r.ust19) / 100 : Math.round(centsOf(netto19) * 19 / 100) / 100;
    const brutto7 = has(r.brutto7) ? centsOf(r.brutto7) / 100 : (centsOf(netto7) + centsOf(ust7)) / 100;
    const brutto19 = has(r.brutto19) ? centsOf(r.brutto19) / 100 : (centsOf(netto19) + centsOf(ust19)) / 100;
    return {
      netto7, netto19, ust7, ust19, brutto7, brutto19,
      netto: (centsOf(netto7) + centsOf(netto19)) / 100,
      ust: (centsOf(ust7) + centsOf(ust19)) / 100,
      brutto: (centsOf(brutto7) + centsOf(brutto19)) / 100
    };
  }

  function pruefeRechnung(r) {
    const h = [];
    r = r || {};
    const v = rechnungWerte(r);
    if (!String(r.nummer || '').trim()) h.push('Rechnungsnummer fehlt');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.datum || ''))) h.push('Datum fehlt');
    if (!String(r.kundeName || '').trim() && !String(r.kundeNr || '').trim()) h.push('Kunde fehlt');
    if (!(v.brutto > 0)) h.push('Rechnungsbetrag fehlt');
    else if (Math.abs(centsOf(v.brutto7 + v.brutto19) - centsOf(r.summe != null && r.summe !== '' ? r.summe : v.brutto)) > 5) {
      h.push('7 % und 19 % ergeben nicht den Rechnungsbetrag');
    }
    if (v.netto7 > 0 && Math.abs(centsOf(r2(v.netto7 * 0.07)) - centsOf(v.ust7)) > 5) h.push('Umsatzsteuer 7 % prüfen');
    if (v.netto19 > 0 && Math.abs(centsOf(r2(v.netto19 * 0.19)) - centsOf(v.ust19)) > 5) h.push('Umsatzsteuer 19 % prüfen');
    if (v.netto7 > 0 && Math.abs(centsOf(v.netto7 + v.ust7) - centsOf(v.brutto7)) > 5) h.push('Brutto 7 % prüfen');
    if (v.netto19 > 0 && Math.abs(centsOf(v.netto19 + v.ust19) - centsOf(v.brutto19)) > 5) h.push('Brutto 19 % prüfen');
    return { ok: h.length === 0, hinweise: h };
  }

  function debitorKonto(kundeNr, opt) {
    opt = opt || {};
    const modus = opt.debitorModus === 'basis' ? 'basis' : 'kunde';
    const digits = String(kundeNr == null ? '' : kundeNr).replace(/\D/g, '');
    const basis = parseInt(opt.debitorBasis, 10) || 10000;
    if (!digits) return String(basis);
    const n = parseInt(digits, 10);
    if (modus === 'kunde') return String(n);
    if (n >= 10000) return String(n);
    return String(basis + n);
  }

  function datevZeile(betrag, sh, konto, gegen, bu, datum, beleg, text) {
    betrag = r2(Math.abs(Number(betrag) || 0));
    if (!(betrag > 0)) return null;
    const r = Array(DATEV_COLS.length).fill('');
    const dat = String(datum || '');
    r[0] = csvNum(betrag);
    r[1] = dq(sh);
    r[6] = String(konto == null ? '' : konto);
    r[7] = String(gegen == null ? '' : gegen);
    r[8] = dq(bu || '');
    r[9] = /^\d{4}-\d{2}-\d{2}/.test(dat) ? dat.slice(8, 10) + dat.slice(5, 7) : '';
    r[10] = dq(String(beleg || '').slice(0, 36));
    r[13] = dq(String(text || '').slice(0, 60));
    return r;
  }

  function buchungstext(name, nr, suffix) {
    const base = ((name ? String(name).trim() + ' ' : '') + 'Rg ' + (nr || '')).replace(/\s+/g, ' ').trim();
    return (suffix ? base + ' ' + suffix : base).trim().slice(0, 60);
  }

  function datevZeilenRechnung(rec, K, opt) {
    const v = rechnungWerte(rec);
    const deb = debitorKonto(rec.debitor || rec.kundeNr, opt);
    const nr = String(rec.nummer || '');
    const out = [];
    const z7 = datevZeile(v.brutto7, 'S', deb, K.erloese7, '', rec.datum, nr, buchungstext(rec.kundeName, nr));
    if (z7) out.push(z7);
    const z19 = datevZeile(v.brutto19, 'S', deb, K.pfand19 || K.erloese19, '', rec.datum, nr, buchungstext(rec.kundeName, nr, 'Pfand'));
    if (z19) out.push(z19);
    return out;
  }

  function datevDokument(rows, meta, now) {
    meta = meta || {};
    now = now || new Date();
    const skr = meta.skr === '04' ? '04' : '03';
    const ts = now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) + pad2(now.getHours()) + pad2(now.getMinutes()) + pad2(now.getSeconds()) + '000';
    const num = v => /^\d+$/.test(String(v || '').trim()) ? String(v).trim() : '';
    const jahr = String(meta.jahr || now.getFullYear());
    const head = ['"EXTF"', '700', '21', '"Buchungsstapel"', '13', ts, '', '"HB"', dq('Hofladen-Buch'), '""',
      num(meta.berater), num(meta.mandant), jahr + '0101', '4', meta.von || '', meta.bis || '', dq(('Buchungsstapel ' + (meta.zeitraum || '')).slice(0, 30)), '""',
      '1', '0', '0', '"EUR"', '""', '""', '', '', dq(skr), '', '', '""', '""'];
    const lines = [head.join(';'), DATEV_COLS.join(';')].concat((rows || []).map(r => r.join(';')));
    return lines.join('\r\n') + '\r\n';
  }

  function datevFromRechnungen(rechnungen, opt, now) {
    opt = opt || {};
    const skr = opt.skr === '04' ? '04' : '03';
    const K = datevKonten(skr, opt.konten);
    const list = (rechnungen || []).filter(r => r && r.status !== 'storniert');
    list.sort((a, b) => String(a.datum || '').localeCompare(String(b.datum || '')) || String(a.nummer || '').localeCompare(String(b.nummer || ''), 'de'));
    const rows = [];
    list.forEach(r => datevZeilenRechnung(r, K, opt).forEach(z => rows.push(z)));
    const dates = list.map(r => r.datum).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))).sort();
    const vonD = dates[0] || '2026-01-01';
    const bisD = dates.length ? dates[dates.length - 1] : vonD;
    let label = 'Rechnungen';
    if (dates.length && vonD.slice(0, 7) === bisD.slice(0, 7)) label = periodInfo(vonD.slice(0, 4), 'monat', +vonD.slice(5, 7)).label;
    else if (dates.length && vonD.slice(0, 4) === bisD.slice(0, 4)) label = 'Jahr ' + vonD.slice(0, 4);
    const text = datevDokument(rows, {
      berater: opt.berater, mandant: opt.mandant, skr,
      zeitraum: label, von: vonD.replace(/-/g, ''), bis: bisD.replace(/-/g, ''), jahr: vonD.slice(0, 4)
    }, now);
    return { text, anzahl: rows.length, skr, zeitraum: label, von: vonD, bis: bisD };
  }

  function itemsToLines(items) {
    const rows = [];
    (items || []).forEach(it => {
      const str = it && it.str != null ? String(it.str) : '';
      if (!str) return;
      const tr = it.transform || [1, 0, 0, 1, 0, 0];
      const x = tr[4] || 0;
      const y = tr[5] || 0;
      const w = typeof it.width === 'number' ? it.width : str.length * 4;
      let row = null;
      for (let i = 0; i < rows.length; i++) {
        if (Math.abs(rows[i].y - y) <= 2.5) { row = rows[i]; break; }
      }
      if (!row) { row = { y, cells: [] }; rows.push(row); }
      row.cells.push({ x, w, str });
    });
    rows.sort((a, b) => b.y - a.y);
    return rows.map(r => {
      r.cells.sort((a, b) => a.x - b.x);
      let line = '';
      let end = -Infinity;
      r.cells.forEach(c => {
        if (line && c.x > end + 1.5) line += ' ';
        line += c.str;
        end = Math.max(end, c.x + (c.w || 0));
      });
      return line.replace(/[ \t]+/g, ' ').trim();
    }).filter(Boolean).join('\n');
  }

  function normLine(l) {
    return String(l || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\bEUR\b/gi, '€')
      .replace(/€/g, ' € ')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  function geld(s) {
    if (typeof s === 'number') return isFinite(s) ? r2(s) : 0;
    if (s == null) return 0;
    const t = String(s).trim();
    if (!t || /^[-–—]$/.test(t)) return 0;
    const n = parseNum(t.replace(/€/g, ''));
    return isFinite(n) ? r2(n) : 0;
  }

  function isoAusDe(s) {
    const m = String(s || '').match(/(\d{2})\.(\d{2})\.(\d{4})/);
    if (!m) return '';
    const dd = +m[1], mm = +m[2];
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
    return m[3] + '-' + m[2] + '-' + m[1];
  }

  function normalizeInvoiceText(text) {
    let t = String(text || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    const nonempty = t.split('\n').map(l => l.trim()).filter(Boolean);
    if (nonempty.length < 6) {
      t = t.replace(/\s+(?=(Nummer\b|Kunde\b|Datum\b|Menge\b|Netto-?\s*Warenwert|Umsatzsteuer|Brutto-?\s*Warenwert|Rechnungsbetrag|Bankverbindung|IBAN\b|BIC\b|Rechnung\b))/gi, '\n');
    }
    return t;
  }

  function itemFrom(menge, verp, name, einheit, preis, betrag, art) {
    const isPfand = art === 'pfand';
    const mengeN = geld(menge);
    const preisN = geld(preis);
    const einheitN = isPfand ? 1 : geld(einheit);
    const betragN = (betrag === null || betrag === undefined || betrag === '') ? 0 : geld(betrag);
    return {
      menge: mengeN,
      verp: String(verp || '').trim(),
      bezeichnung: String(name || '').replace(/\s+/g, ' ').trim(),
      einheit: isPfand ? 1 : einheitN,
      preis: preisN,
      betrag: betragN,
      satz: isPfand ? 19 : 7,
      art: isPfand ? 'pfand' : 'ware'
    };
  }

  function parseItemLine(line, section) {
    line = normLine(line);
    if (!line) return null;
    if (/^(netto|brutto|umsatzsteuer|rechnungsbetrag|menge|verp|bezeichnung|bankverbindung|bank|iban|bic|seite|tel\.|fax|steuer|qs[\s\-]|einheit)/i.test(line)) return null;
    if (/^Rechnung$/i.test(line)) return null;
    const money = '(\\d{1,3}(?:\\.\\d{3})*,\\d{2})';
    const euro = '\\s*€?';
    let m = line.match(new RegExp('^(\\d+)\\s+([Kk]\\d{2,6})\\s+(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s+' + money + euro + '\\s+' + money + euro + '$'));
    if (m) return itemFrom(m[1], m[2], m[3], m[4], m[5], m[6], 'ware');
    m = line.match(new RegExp('^(\\d+)\\s+([Kk]\\d{2,6})\\s+(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s+' + money + euro + '\\s+[-–—]$'));
    if (m) return itemFrom(m[1], m[2], m[3], m[4], m[5], 0, 'ware');
    m = line.match(new RegExp('^([Kk]\\d{2,6})\\s+(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s+' + money + euro + '\\s+([-–—]|' + money + ')' + euro + '$'));
    if (m) {
      const dash = m[5] === '-' || m[5] === '–' || m[5] === '—';
      return itemFrom(0, m[1], m[2], m[3], m[4], dash ? 0 : m[5], 'ware');
    }
    const pfandish = section === 'pfand' || /pfand|ifco|eur\.?\s*pal|palette|kiste|steig/i.test(line);
    if (pfandish) {
      m = line.match(new RegExp('^(\\d+)\\s+(.+?)\\s+' + money + euro + '\\s+' + money + euro + '$'));
      if (m && !/^[Kk]\d/.test(m[2])) return itemFrom(m[1], '', m[2], 1, m[3], m[4], 'pfand');
      m = line.match(new RegExp('^(\\d+)\\s+(.+?)\\s+' + money + euro + '\\s+[-–—]$'));
      if (m && !/^[Kk]\d/.test(m[2])) return itemFrom(m[1], '', m[2], 1, m[3], 0, 'pfand');
      m = line.match(new RegExp('^(.+?)\\s+' + money + euro + '\\s+([-–—]|' + money + ')' + euro + '$'));
      if (m && /pfand|ifco|eur|pal|kiste|steig/i.test(m[1])) {
        const dash = m[3] === '-' || m[3] === '–' || m[3] === '—';
        return itemFrom(0, '', m[1], 1, m[2], dash ? 0 : m[3], 'pfand');
      }
      if (/^(ifco|eur\.?\s*pal.*)$/i.test(line)) return itemFrom(0, '', line, 1, 0, 0, 'pfand');
    }
    return null;
  }

  function parseMeta(text) {
    const lines = String(text || '').split('\n');
    let windowText = text;
    const idx = lines.findIndex(l => /Nummer/i.test(l) && /Kunde/i.test(l) && /Datum/i.test(l));
    if (idx >= 0) windowText = lines.slice(idx, idx + 8).join('\n');
    else {
      const ridx = lines.findIndex(l => /^Rechnung\b/i.test(l.trim()));
      if (ridx >= 0) windowText = lines.slice(ridx, ridx + 10).join('\n');
    }
    const flat = windowText.replace(/[\n\r]+/g, ' ');
    let m = flat.match(/(\d{3,8})\s+(\d{3,8})\s+(\d{2}\.\d{2}\.\d{4})/);
    if (!m) {
      const after = String(text).split(/Rechnung/i).slice(1).join(' ') || text;
      m = after.match(/(\d{3,8})\s+(\d{3,8})\s+(\d{2}\.\d{2}\.\d{4})/);
    }
    let nummer = m ? m[1] : '';
    let kundeNr = m ? m[2] : '';
    let datum = m ? isoAusDe(m[3]) : '';
    if (!nummer) {
      const nr = String(text).match(/Rechnungs(?:nummer|nr\.?|-Nr\.?)\s*[:.]?\s*(\d{3,10})/i);
      if (nr) nummer = nr[1];
    }
    if (!kundeNr) {
      const kd = String(text).match(/Kunden(?:nummer|nr\.?|-Nr\.?)\s*[:.]?\s*(\d{3,10})/i);
      if (kd) kundeNr = kd[1];
    }
    if (!datum) {
      const dt = String(text).match(/(?:Rechnungsdatum|Belegdatum|Datum)\s*[:.]?\s*(\d{2}\.\d{2}\.\d{4})/i);
      if (dt) datum = isoAusDe(dt[1]);
    }
    return { nummer, kundeNr, datum };
  }

  function parseCustomer(text) {
    const lines = String(text || '').split('\n').map(normLine).filter(Boolean);
    const stop = lines.findIndex(l => /^Rechnung\b/i.test(l) || (/^Nummer\b/i.test(l) && /Datum/i.test(l)));
    const head = lines.slice(0, stop >= 0 ? stop : Math.min(lines.length, 30));
    const skip = l => /brückner|muehlweg|mühlweg|steuer-?nr|qs-?id|qs ware|\btel\.?\b|\bfax\b|iban|bic|raiffeisen|nürnberg|nuernberg|90427/i.test(l);
    let last = -1;
    head.forEach((l, i) => { if (skip(l)) last = i; });
    const block = head.slice(last + 1).filter(l => !/^rechnung$/i.test(l));
    let name = block[0] || '';
    const plzLine = block.find(l => /^(\d{5})\s+\S+/.test(l));
    let plz = '', ort = '', strasse = '';
    if (plzLine) {
      const mm = plzLine.match(/^(\d{5})\s+(.+)$/);
      plz = mm[1];
      ort = mm[2];
    }
    strasse = block.find(l => l !== name && l !== plzLine && /\d/.test(l) && !/^\d{5}\b/.test(l)) || '';
    if (!name || /brückner/i.test(name)) {
      const all = [...String(text).matchAll(/([A-ZÄÖÜ][A-Za-zÄÖÜäöüß0-9&.\- ]{2,80}?(?:GmbH|eG|KG|OHG|AG|GbR|e\. ?K\.))/g)];
      const hit = all.map(x => x[1].replace(/\s+/g, ' ').trim()).find(n => !/brückner/i.test(n));
      if (hit) name = hit;
    }
    if (!plz) {
      const all = [...String(text).matchAll(/\b(\d{5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-]+)/g)];
      const hit = all.find(mm => mm[1] !== '90427' && !/nürnberg|nuernberg/i.test(mm[2]));
      if (hit) { plz = hit[1]; ort = hit[2]; }
    }
    if (!strasse) {
      const all = [...String(text).matchAll(/\b([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\-]+(?:\s+[A-Za-zÄÖÜäöüß.\-]+){0,3}\s+\d+\s*[a-zA-Z]?)\b/g)];
      const hit = all.map(x => x[1].trim()).find(s => !/mühlweg|muehlweg/i.test(s));
      if (hit) strasse = hit;
    }
    return {
      kundeName: String(name || '').replace(/\s+/g, ' ').trim(),
      kundeStrasse: String(strasse || '').trim(),
      kundePlz: plz,
      kundeOrt: String(ort || '').trim()
    };
  }

  function parseTax(text) {
    const src = String(text || '');
    const ust = [...src.matchAll(/Umsatzsteuer[^\n%]{0,30}?(\d{1,2})(?:[.,]\d+)?\s*%[^\d\n]{0,20}([\d.]+,\d{2})/gi)];
    const nettos = [...src.matchAll(/Netto-?\s*Warenwert[^\d\n]{0,30}([\d.]+,\d{2})/gi)];
    const bruttos = [...src.matchAll(/Brutto-?\s*Warenwert[^\d\n]{0,30}([\d.]+,\d{2})/gi)];
    const sums = [...src.matchAll(/(?:Rechnungsbetrag|Gesamtbetrag|Endbetrag|Zahlbetrag)\s*[:.]?[^\d\n]{0,25}([\d.]+,\d{2})/gi)];
    const byRate = {};
    ust.forEach((m, i) => {
      const rate = parseInt(m[1], 10);
      if (byRate[rate]) return;
      byRate[rate] = {
        ust: geld(m[2]),
        netto: nettos[i] ? geld(nettos[i][1]) : null,
        brutto: bruttos[i] ? geld(bruttos[i][1]) : null
      };
    });
    function pack(rate) {
      const b = byRate[rate] || { ust: null, netto: null, brutto: null };
      let netto = b.netto, ustv = b.ust, brutto = b.brutto;
      if (netto == null && brutto != null && ustv != null) netto = r2(brutto - ustv);
      if (ustv == null && netto != null) ustv = r2(netto * rate / 100);
      if (brutto == null && netto != null && ustv != null) brutto = r2(netto + ustv);
      if (netto == null && brutto != null && (ustv == null || ustv === 0)) {
        netto = r2(brutto / (1 + rate / 100));
        ustv = r2(brutto - netto);
      }
      return { netto: netto || 0, ust: ustv || 0, brutto: brutto || 0 };
    }
    const a = pack(7), b = pack(19);
    const summe = sums.length ? geld(sums[sums.length - 1][1]) : r2(a.brutto + b.brutto);
    return { netto7: a.netto, ust7: a.ust, brutto7: a.brutto, netto19: b.netto, ust19: b.ust, brutto19: b.brutto, summe: summe || 0 };
  }

  function parsePositionen(text) {
    const lines = String(text || '').split('\n');
    const positionen = [];
    let section = 'ware';
    let seen7 = false;
    lines.forEach(raw => {
      const line = normLine(raw);
      if (!line) return;
      if (/Umsatzsteuer/i.test(line) && /\b7(?:[.,]0)?\s*%/.test(line)) { seen7 = true; return; }
      if (seen7 && /brutto-?\s*warenwert/i.test(line)) { section = 'pfand'; return; }
      if (/^rechnungsbetrag\b/i.test(line) || /^bankverbindung\b/i.test(line)) { section = 'done'; return; }
      if (section === 'done') return;
      if (/^(netto|brutto|umsatzsteuer)\b/i.test(line)) return;
      const item = parseItemLine(line, section);
      if (item) positionen.push(item);
    });
    return positionen;
  }

  const SAMPLE_INVOICE_TEXT = [
    'Brückner GdbR',
    'Mühlweg 89 90427 Nürnberg Tel. 0911/328904 Fax 0911/327560',
    'QS Ware Steuer-Nr. 238/191/03682',
    'QS-ID:4031735319736',
    'Muster Großhandel GmbH',
    'Musterweg 12',
    '12345 Musterstadt',
    'Rechnung',
    'Nummer Kunde Datum',
    '10001 10001 07.12.2026',
    'Menge Verp. Bezeichnung Einheit/kg E-preis Betrag',
    '0 K154 Minigurken 5 2,00 € -',
    '144 K246 Kopfsalat TH 12 0,70 € 1.209,60 €',
    'K156 Kopfsalat TH 6 0,75 € -',
    'k24603 Endivien 6 0,70 € -',
    'K156 Kopfsalat TH poly 6 0,65 € -',
    '48 K154 Rote Beete 1kg 5 0,87 € 208,80 €',
    '16 K154 Rote Beete 5 0,70 € 56,00 €',
    'K216 Grünkohl 650g 4 1,55 € -',
    'K216 Gem.Salat 9 0,70 € -',
    'Netto-Warenwert 1.474,40 €',
    'Umsatzsteuer 7,0 % 103,21 €',
    'Bruttowarenwert 1.577,61 €',
    '468 Pfandgeld Pool 3,86 € 1.806,48 €',
    'Ifco',
    'Eur. Pal 3,00 € -',
    'Netto-Warenwert 1.806,48 €',
    'Umsatzsteuer 19,0 % 343,23 €',
    'Bruttowarenwert 2.149,71 €',
    'Rechnungsbetrag 3.727,32 €',
    'Bankverbindung:',
    'Raiffeisenbank Knoblauchsland-Bibertgrund eG',
    'IBAN: DE84 7606 9669 0005 7220 20',
    'BIC: GENODEFIZIR'
  ].join('\n');

  function parseInvoiceText(text) {
    const src = normalizeInvoiceText(text);
    const meta = parseMeta(src);
    const kunde = parseCustomer(src);
    const tax = parseTax(src);
    const positionen = parsePositionen(src);
    const rec = {
      nummer: meta.nummer,
      kundeNr: meta.kundeNr,
      datum: meta.datum,
      kundeName: kunde.kundeName,
      kundeStrasse: kunde.kundeStrasse,
      kundePlz: kunde.kundePlz,
      kundeOrt: kunde.kundeOrt,
      debitor: meta.kundeNr,
      netto7: tax.netto7,
      ust7: tax.ust7,
      brutto7: tax.brutto7,
      netto19: tax.netto19,
      ust19: tax.ust19,
      brutto19: tax.brutto19,
      summe: tax.summe,
      positionen
    };
    rec.pruefung = pruefeRechnung(rec);
    return rec;
  }

  function leereRechnung() {
    const rec = {
      nummer: '', kundeNr: '', datum: '', kundeName: '', kundeStrasse: '', kundePlz: '', kundeOrt: '', debitor: '',
      netto7: 0, ust7: 0, brutto7: 0, netto19: 0, ust19: 0, brutto19: 0, summe: 0, positionen: []
    };
    rec.pruefung = pruefeRechnung(rec);
    return rec;
  }

  function defaultBetrieb() {
    return {
      name: 'Brückner GdbR',
      strasse: 'Mühlweg 89',
      plz: '90427',
      ort: 'Nürnberg',
      tel: '0911/328904',
      fax: '0911/327560',
      zusatz: 'QS Ware',
      stnr: '238/191/03682',
      qsid: '4031735319736',
      bank: 'Raiffeisenbank Knoblauchsland-Bibertgrund eG',
      iban: 'DE84 7606 9669 0005 7220 20',
      bic: 'GENODEFIZIR',
      fuss: 'Bezüglich der Einzugsermächtigung verweisen wir auf die aktuellen Zahlungs- und Konditionsvereinbarungen.'
    };
  }

  function defaultKunden() {
    return [];
  }

  function defaultArtikel() {
    const w = (id, code, name, einheit, preis) => ({ id, code, name, einheit, preis, art: 'ware', satz: 7, kategorie: 'Ware' });
    const p = (id, name, preis) => ({ id, code: '', name, einheit: 1, preis, art: 'pfand', satz: 19, kategorie: 'Leergut' });
    return [
      w('art-minigurken', 'K154', 'Minigurken', 5, 2),
      w('art-kopf-k156', 'K156', 'Kopfsalat TH', 6, 0.75),
      w('art-kopf-k246', 'K246', 'Kopfsalat TH', 12, 0.7),
      w('art-endivien', 'k24603', 'Endivien', 6, 0.7),
      w('art-kopf-poly', 'K156', 'Kopfsalat TH poly', 6, 0.65),
      w('art-beete-1kg', 'K154', 'Rote Beete 1kg', 5, 0.87),
      w('art-beete', 'K154', 'Rote Beete', 5, 0.7),
      w('art-gruenkohl', 'K216', 'Grünkohl 650g', 4, 1.55),
      w('art-salat', 'K216', 'Gem.Salat', 9, 0.7),
      p('art-pfand-pool', 'Pfandgeld Pool', 3.86),
      p('art-pfand-ifco', 'Ifco', 0),
      p('art-pfand-pal', 'Eur. Pal', 3)
    ];
  }

  function normalizeData(o) {
    o = o || {};
    const d = {
      version: 2,
      einnahmen: Array.isArray(o.einnahmen) ? o.einnahmen : [],
      ausgaben: Array.isArray(o.ausgaben) ? o.ausgaben : [],
      rechnungen: Array.isArray(o.rechnungen) ? o.rechnungen : [],
      kunden: (Array.isArray(o.kunden) ? o.kunden : defaultKunden()).filter(k => !k || k.id !== 'kunde-will'),
      artikel: Array.isArray(o.artikel) ? o.artikel : defaultArtikel(),
      settings: (o.settings && typeof o.settings === 'object') ? o.settings : {}
    };
    const st = d.settings;
    if (!st.datev || typeof st.datev !== 'object') st.datev = {};
    const dv = st.datev;
    if (!dv.skr) dv.skr = '03';
    if (dv.berater == null) dv.berater = '';
    if (dv.mandant == null) dv.mandant = '';
    if (!dv.ausgabenGegen) dv.ausgabenGegen = 'kasse';
    if (!dv.konten || typeof dv.konten !== 'object') dv.konten = {};
    if (!dv.debitorModus) dv.debitorModus = 'kunde';
    if (!dv.debitorBasis) dv.debitorBasis = '10000';
    if (!dv.encoding) dv.encoding = 'cp1252';
    if (!st.betrieb || typeof st.betrieb !== 'object') {
      const base = defaultBetrieb();
      if (st.firma && st.firma !== base.name) {
        base.name = st.firma;
        ['strasse', 'plz', 'ort', 'tel', 'fax', 'zusatz', 'qsid', 'bank', 'iban', 'bic'].forEach(k => { base[k] = ''; });
        if (st.stnr) base.stnr = st.stnr;
      } else if (st.stnr) base.stnr = st.stnr;
      st.betrieb = base;
    }
    if (st.firma == null) st.firma = st.betrieb.name || '';
    if (st.stnr == null) st.stnr = st.betrieb.stnr || '';
    if (st.nextNr == null || st.nextNr === '') st.nextNr = 1;
    if (st.listeAutomatisch == null) st.listeAutomatisch = true;
    return d;
  }

  function naechsteNummer(data) {
    const st = (data && data.settings) || {};
    const configured = parseInt(st.nextNr, 10);
    let max = 0;
    ((data && data.rechnungen) || []).forEach(r => {
      const n = parseInt(String(r && r.nummer || '').replace(/\D/g, ''), 10);
      if (n > max) max = n;
    });
    const base = isFinite(configured) && configured > 0 ? configured : 1;
    return String(Math.max(base, max + 1));
  }

  function istDoppelteNummer(rechnungen, nummer, eigeneId) {
    const n = String(nummer || '').trim();
    if (!n) return false;
    return (rechnungen || []).some(r => r && String(r.nummer).trim() === n && r.id !== eigeneId);
  }

  // Sperre: SHA-256 über crypto.subtle, sonst reine JS-Rechnung (file://, ohne HTTPS).
  const SPERR_KEY = 'hofladen-buch-offen';
  const SPERR_HASH = '2c9e378375ea5c03756100ecfa55f2fb053220c404e0fbcccd009bb8bfdd24d1';
  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

  function sha256HexSync(str) {
    const msg = new TextEncoder().encode(String(str));
    const bits = msg.length * 8;
    let n = msg.length + 1 + 8;
    const rem = n % 64;
    if (rem) n += 64 - rem;
    const data = new Uint8Array(n);
    data.set(msg);
    data[msg.length] = 0x80;
    const view = new DataView(data.buffer);
    view.setUint32(n - 8, Math.floor(bits / 0x100000000), false);
    view.setUint32(n - 4, bits >>> 0, false);
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    for (let i = 0; i < n; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
      for (let t = 16; t < 64; t++) {
        const x = w[t - 15], y = w[t - 2];
        const s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
        const s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) >>> 0;
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        const ch = ((e & f) ^ (~e & g)) >>> 0;
        const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
        const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e;
        e = (d + temp1) >>> 0;
        d = c; c = b; b = a;
        a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    const hex32 = x => (x >>> 0).toString(16).padStart(8, '0');
    return hex32(h0) + hex32(h1) + hex32(h2) + hex32(h3) + hex32(h4) + hex32(h5) + hex32(h6) + hex32(h7);
  }

  async function sha256Hex(str) {
    try {
      const subtle = globalThis.crypto && crypto.subtle;
      if (subtle && typeof subtle.digest === 'function') {
        const buf = await subtle.digest('SHA-256', new TextEncoder().encode(String(str)));
        const bytes = new Uint8Array(buf);
        let hex = '';
        for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
        return hex;
      }
    } catch (e) { /* unsicherer Kontext, z. B. file:// */ }
    return sha256HexSync(str);
  }

  function hexGleich(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  function passwortPasst(eingabe) {
    const text = String(eingabe == null ? '' : eingabe).trim();
    return sha256Hex(text).then(hex => hexGleich(hex, SPERR_HASH));
  }

  return {
    parseNum, splitVat, einCalc, ausCalc, monthSummary, toCSV, validData, beispielDaten, r2,
    periodInfo, ustva, euer, ustvaCSV, euerCSV, volleEuro, DOK_FUSS, inMonth, deDate, pad2,
    DATEV_COLS, DATEV_KONTEN, DATEV_KONTEN_LABELS, datevKonten, datevBuchungen, datevEXTF, toCp1252,
    lineAmount, invoiceTotals, rechnungWerte, pruefeRechnung, parseInvoiceText, SAMPLE_INVOICE_TEXT,
    datevFromRechnungen, datevZeile, debitorKonto, itemsToLines, leereRechnung,
    normalizeData, defaultKunden, defaultArtikel, defaultBetrieb,
    naechsteNummer, istDoppelteNummer, aktiveRechnungen,
    sha256Hex, sha256HexSync, passwortPasst, SPERR_KEY, SPERR_HASH
  };
});
