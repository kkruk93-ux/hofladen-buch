'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const L = require('../logic.js');

const oracle = s => createHash('sha256').update(s).digest('hex');
const ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

test('SHA-256: Prüfvektoren, subtle und reines JS', async () => {
  assert.equal(L.sha256HexSync('abc'), ABC);
  assert.equal(L.sha256HexSync('abc'), oracle('abc'));
  assert.equal(L.sha256HexSync(''), oracle(''));
  assert.equal(L.sha256HexSync('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), oracle('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'));
  assert.equal(L.sha256HexSync('ä'), oracle('ä'));
  assert.equal(await L.sha256Hex('abc'), ABC);
  assert.equal(await L.sha256Hex(''), L.sha256HexSync(''));
  assert.equal(await L.sha256Hex('ä'), L.sha256HexSync('ä'));

  const subtle = globalThis.crypto.subtle;
  const orig = subtle.digest;
  let called = false;
  Object.defineProperty(subtle, 'digest', {
    configurable: true,
    writable: true,
    value: function () {
      called = true;
      return Promise.reject(new Error('insecure'));
    }
  });
  try {
    assert.equal(await L.sha256Hex('abc'), ABC);
    assert.equal(called, true);
  } finally {
    Object.defineProperty(subtle, 'digest', { configurable: true, writable: true, value: orig });
  }
});

test('Passwortprüfung: getrimmt, Großschreibung zählt', async () => {
  const richtig = 'nos';
  assert.equal(L.SPERR_HASH, oracle(richtig));
  assert.equal(L.SPERR_HASH, L.sha256HexSync(richtig));
  assert.equal(L.SPERR_HASH, await L.sha256Hex(richtig));
  assert.equal(await L.passwortPasst(richtig), true);
  assert.equal(await L.passwortPasst('  ' + richtig + '  '), true);
  assert.equal(await L.passwortPasst(richtig.toUpperCase()), false);
  assert.equal(await L.passwortPasst('Nos'), false);
  assert.equal(await L.passwortPasst('no'), false);
  assert.equal(await L.passwortPasst(''), false);
  assert.equal(await L.passwortPasst(null), false);
  assert.equal(await L.passwortPasst(undefined), false);
  assert.equal(L.SPERR_KEY, 'hofladen-buch-offen');
});

test('Klartext steht nicht in der App, Suchmaschinen bleiben draußen', () => {
  const root = path.join(__dirname, '..');
  ['index.html', 'app.js', 'logic.js', 'style.css', 'sw.js'].forEach(f => {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.equal(src.includes('nos'), false, f + ' enthält das Passwort im Klartext');
  });
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /Bitte Passwort eingeben/);
  assert.match(html, /Angemeldet bleiben/);
  assert.match(html, />Öffnen</);
  assert.match(html, />Sperren</);
  assert.match(html, /id="sperre-bleib" checked/);
  const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
  assert.match(robots, /^User-agent: \*\r?\nDisallow: \/\r?\n?$/);
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /hofladen-buch-v6/);
  assert.doesNotMatch(sw, /hofladen-buch-v5/);
});
