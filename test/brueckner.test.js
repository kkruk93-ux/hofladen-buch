'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

function splitSemi(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ';') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function dataRows(text) {
  return text.split(/\r\n/).filter(Boolean).slice(2).map(splitSemi);
}

test('Musterrechnung: Beträge, Nummer, Kunde, Datum', () => {
  const inv = L.parseInvoiceText(L.SAMPLE_INVOICE_TEXT);
  assert.equal(inv.nummer, '10001');
  assert.equal(inv.kundeNr, '10001');
  assert.equal(inv.datum, '2026-12-07');
  assert.equal(inv.kundeName, 'Muster Großhandel GmbH');
  assert.equal(inv.kundeStrasse, 'Musterweg 12');
  assert.equal(inv.kundePlz, '12345');
  assert.equal(inv.kundeOrt, 'Musterstadt');
  assert.equal(inv.netto7, 1474.4);
  assert.equal(inv.ust7, 103.21);
  assert.equal(inv.brutto7, 1577.61);
  assert.equal(inv.netto19, 1806.48);
  assert.equal(inv.ust19, 343.23);
  assert.equal(inv.brutto19, 2149.71);
  assert.equal(inv.summe, 3727.32);
  assert.equal(inv.pruefung.ok, true, inv.pruefung.hinweise.join('; '));

  const kopf = inv.positionen.find(p => p.menge === 144 && p.verp === 'K246');
  assert.ok(kopf, 'Kopfsalat-Zeile fehlt: ' + JSON.stringify(inv.positionen));
  assert.equal(kopf.bezeichnung, 'Kopfsalat TH');
  assert.equal(kopf.betrag, 1209.6);
  const pf = inv.positionen.find(p => /Pfandgeld/.test(p.bezeichnung));
  assert.ok(pf);
  assert.equal(pf.menge, 468);
  assert.equal(pf.betrag, 1806.48);
  assert.equal(pf.art, 'pfand');
  const summen = L.invoiceTotals(inv.positionen);
  assert.equal(summen.netto7, 1474.4);
  assert.equal(summen.netto19, 1806.48);
});

test('kompakter Rechnungstext ohne Zeilenumbrüche', () => {
  const flat = L.SAMPLE_INVOICE_TEXT.replace(/\n/g, ' ');
  const inv = L.parseInvoiceText(flat);
  assert.equal(inv.nummer, '10001');
  assert.equal(inv.kundeNr, '10001');
  assert.equal(inv.datum, '2026-12-07');
  assert.equal(inv.summe, 3727.32);
  assert.equal(inv.brutto7, 1577.61);
  assert.equal(inv.brutto19, 2149.71);
  assert.equal(inv.pruefung.ok, true, inv.pruefung.hinweise.join('; '));
});

test('Zeilenrechnung Menge × Einheit/kg × Preis', () => {
  assert.equal(L.lineAmount(144, 12, 0.7), 1209.6);
  assert.equal(L.lineAmount(48, 5, 0.87), 208.8);
  assert.equal(L.lineAmount(16, 5, 0.7), 56);
  assert.equal(L.lineAmount(468, 1, 3.86), 1806.48);
  assert.equal(L.lineAmount(468, '', 3.86), 1806.48);
  assert.equal(L.lineAmount(0, 5, 2), 0);
  const t = L.invoiceTotals([
    { menge: 144, einheit: 12, preis: 0.7, art: 'ware' },
    { menge: 48, einheit: 5, preis: 0.87, art: 'ware' },
    { menge: 16, einheit: 5, preis: 0.7, art: 'ware' },
    { menge: 468, einheit: 1, preis: 3.86, art: 'pfand' }
  ]);
  assert.equal(t.netto7, 1474.4);
  assert.equal(t.ust7, 103.21);
  assert.equal(t.brutto7, 1577.61);
  assert.equal(t.netto19, 1806.48);
  assert.equal(t.ust19, 343.23);
  assert.equal(t.brutto19, 2149.71);
  assert.equal(t.summe, 3727.32);
});

test('DATEV EXTF: Kopf, Split 7 % / 19 %, SKR03 und SKR04', () => {
  const inv = Object.assign({ status: 'offen' }, L.parseInvoiceText(L.SAMPLE_INVOICE_TEXT));
  const fix = new Date('2026-12-18T09:30:00');
  const a = L.datevFromRechnungen([inv], { skr: '03', debitorModus: 'kunde' }, fix);
  assert.match(a.text, /^"EXTF";700;21;"Buchungsstapel";13;/);
  assert.equal(a.text.includes('\r\n'), true);
  assert.equal(a.anzahl, 2);
  assert.equal(a.skr, '03');
  const rows = dataRows(a.text);
  assert.equal(rows.length, 2);
  const r7 = rows[0], r19 = rows[1];
  assert.equal(r7[0], '1577,61');
  assert.equal(r7[1], 'S');
  assert.equal(r7[6], '10001');
  assert.equal(r7[7], '8300');
  assert.equal(r7[9], '0712');
  assert.equal(r7[10], '10001');
  assert.match(r7[13], /Muster Großhandel GmbH/);
  assert.match(r7[13], /10001/);
  assert.equal(r19[0], '2149,71');
  assert.equal(r19[1], 'S');
  assert.equal(r19[6], '10001');
  assert.equal(r19[7], '8400');
  assert.equal(r19[9], '0712');
  assert.equal(r19[10], '10001');
  assert.match(r19[13], /Pfand/);
  assert.equal(r7[0].includes('.'), false);

  const b = L.datevFromRechnungen([inv], { skr: '04', debitorModus: 'kunde' }, fix);
  const rows4 = dataRows(b.text);
  assert.equal(rows4[0][7], '4300');
  assert.equal(rows4[1][7], '4400');
  assert.match(b.text, /"04"/);

  const bytes = L.toCp1252(a.text);
  assert.equal(bytes[0], 0x22);
  assert.ok([...bytes].includes(0xFC), 'ü als CP1252');
  assert.ok([...bytes].includes(0xDF), 'ß als CP1252');
  assert.equal(L.toCp1252('ü')[0], 0xFC);
  assert.equal(L.toCp1252('ß')[0], 0xDF);
});

test('DATEV: nur vorhandene Steuersätze, Debitor 10000+, Storno zählt nicht', () => {
  const nur7 = {
    nummer: '43000', datum: '2026-12-01', kundeNr: '12', kundeName: 'Hof',
    status: 'offen', netto7: 10, ust7: 0.7, brutto7: 10.7, netto19: 0, ust19: 0, brutto19: 0, summe: 10.7
  };
  const x = L.datevFromRechnungen([nur7], { skr: '03', debitorModus: 'basis', debitorBasis: '10000' });
  assert.equal(x.anzahl, 1);
  assert.equal(dataRows(x.text)[0][6], '10012');
  assert.equal(L.debitorKonto('10001', { debitorModus: 'basis', debitorBasis: '10000' }), '10001');
  assert.equal(L.debitorKonto('10001', { debitorModus: 'kunde' }), '10001');
  const storno = Object.assign({}, nur7, { status: 'storniert', nummer: '43001' });
  assert.equal(L.datevFromRechnungen([storno], { skr: '03' }).anzahl, 0);
});

test('Rechnungen fließen in Monat, ELSTER-Summen und Perioden-DATEV', () => {
  const inv = Object.assign({ status: 'offen', id: 'r1' }, L.parseInvoiceText(L.SAMPLE_INVOICE_TEXT));
  const data = {
    einnahmen: [],
    ausgaben: [{ id: 'a', datum: '2026-12-08', lieferant: 'Tankstelle', kategorie: 'Kraftstoff', brutto: 59.5, satz: 19 }],
    rechnungen: [inv]
  };
  const s = L.monthSummary(data, '2026-12');
  assert.equal(s.einBrutto, 3727.32);
  assert.equal(s.rgBrutto, 3727.32);
  assert.equal(s.ust7, 103.21);
  assert.equal(s.ust19, 343.23);
  assert.equal(s.rgAnzahl, 1);
  const u = L.ustva(data, 2026, 'monat', 12, false);
  assert.ok(u.kz86 > 0);
  assert.ok(u.kz81 > 0);
  const x = L.datevEXTF(data, 2026, 'monat', 12, { skr: '03', debitorModus: 'kunde' }, new Date('2026-12-18T10:00:00'));
  assert.match(x.text, /^"EXTF";700;21;"Buchungsstapel";13;/);
  assert.equal(x.anzahl, 3);
  const rows = dataRows(x.text);
  assert.ok(rows.some(r => r[0] === '1577,61' && r[7] === '8300' && r[10] === '10001'));
  assert.ok(rows.some(r => r[0] === '2149,71' && r[7] === '8400'));
  const storniert = Object.assign({}, inv, { status: 'storniert' });
  assert.equal(L.monthSummary({ einnahmen: [], ausgaben: [], rechnungen: [storniert] }, '2026-12').einBrutto, 0);
});

test('alter Z-Bon-Export bleibt gültiges EXTF', () => {
  const data = L.beispielDaten('2026-12');
  const x = L.datevEXTF(data, 2026, 'monat', 12, { skr: '03' }, new Date('2026-12-18T08:00:00'));
  assert.match(x.text, /^"EXTF";700;21;"Buchungsstapel";13;/);
  assert.ok(x.anzahl > 0);
  assert.match(x.text, /;1000;/);
  assert.match(x.text, /;8300;/);
  assert.equal(L.naechsteNummer({ settings: { nextNr: 1 }, rechnungen: [] }), '1');
  assert.equal(L.naechsteNummer({ settings: { nextNr: 1 }, rechnungen: [{ nummer: '5' }] }), '6');
  assert.equal(L.istDoppelteNummer([{ id: 'a', nummer: '10001' }], '10001', 'b'), true);
  assert.equal(L.istDoppelteNummer([{ id: 'a', nummer: '10001' }], '10001', 'a'), false);
});

test('alte Sicherung ohne Rechnungen bleibt gültig und wird ergänzt', () => {
  const alt = { einnahmen: [{ id: 'e', datum: '2026-01-02', bar: 10, karte: 0, b7: 10, b19: 0 }], ausgaben: [] };
  assert.equal(L.validData(alt), true);
  const n = L.normalizeData(alt);
  assert.equal(n.einnahmen.length, 1);
  assert.equal(n.rechnungen.length, 0);
  assert.equal(n.kunden.length, 0);
  assert.equal(n.artikel.some(a => a.name === 'Pfandgeld Pool' && a.preis === 3.86), true);
  assert.equal(n.settings.betrieb.name, 'Brückner GdbR');
  assert.equal(n.settings.betrieb.iban, 'DE84 7606 9669 0005 7220 20');
  assert.equal(n.settings.nextNr, 1);
  const eigen = L.normalizeData({ einnahmen: [], ausgaben: [], settings: { firma: 'Anderer Hof', stnr: '1/2/3' }, kunden: [], artikel: [] });
  assert.equal(eigen.settings.betrieb.name, 'Anderer Hof');
  assert.equal(eigen.settings.betrieb.strasse, '');
  assert.equal(eigen.kunden.length, 0);
});

test('Kunden- und Artikelkatalog bleibt in der Sicherung erhalten', () => {
  const o = {
    einnahmen: [],
    ausgaben: [],
    kunden: [{ id: 'k', nr: '9', name: 'Hof Müller', strasse: 'A 1', plz: '12345', ort: 'Dorf', zahlungsziel: '14 Tage', notiz: 'bar' }],
    artikel: [{ id: 'a', code: 'K1', name: 'Möhren', einheit: 10, preis: 1.2, art: 'ware', satz: 7, kategorie: 'Ware' }],
    settings: { firma: 'Brückner GdbR' }
  };
  const n = L.normalizeData(JSON.parse(JSON.stringify(o)));
  assert.equal(n.kunden[0].name, 'Hof Müller');
  assert.equal(n.kunden[0].zahlungsziel, '14 Tage');
  assert.equal(n.artikel[0].code, 'K1');
  assert.equal(n.artikel[0].preis, 1.2);
  assert.equal(n.artikel[0].kategorie, 'Ware');
  assert.deepEqual(L.defaultKunden(), []);
  const ohneSeed = L.normalizeData({ einnahmen: [], ausgaben: [], kunden: [{ id: 'kunde-will', nr: '1', name: 'Alt' }, { id: 'k2', nr: '2', name: 'Bleibt' }] });
  assert.deepEqual(ohneSeed.kunden.map(k => k.name), ['Bleibt']);
  assert.equal(L.defaultArtikel().some(a => a.kategorie === 'Leergut' && a.name === 'Pfandgeld Pool'), true);
});
