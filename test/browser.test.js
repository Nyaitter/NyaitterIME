'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { defaultRomanizer } = require('../src');

test('browser bundle exposes NyaitterIME global', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'nyaitter-ime.js'), 'utf8');
  const context = { globalThis: {} };
  vm.createContext(context);
  vm.runInContext(code, context);
  assert.equal(typeof context.globalThis.NyaitterIME.Japanizer, 'function');
  assert.equal(context.globalThis.NyaitterIME.toHiragana('neko,inu'), 'ねこ、いぬ');
  assert.equal(typeof context.globalThis.NyaitterIME.convert, 'function');
  assert.equal(typeof context.globalThis.NyaitterIME.ready?.then, 'function');
});

test('bundled English words preserve the same romaji boundaries as Node', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'nyaitter-ime.min.js'), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(code, context);
  const inputs = ['Aardvarkhamiru', 'Pushsita', 'Counterrevolutionarywomiru', 'Zymurgyhamuzukasii'];
  for (const input of inputs) {
    assert.equal(context.NyaitterIME.defaultRomanizer.convert(input), defaultRomanizer.convert(input));
  }
});

const dataDir = path.join(__dirname, '..', 'data');
const coreFile = 'nyaitter-ime-core.bin.gz';
const extensionFile = 'nyaitter-ime-extension.bin.gz';

test('compressed core dictionary fits the 3 MB transfer budget', () => {
  assert.ok(fs.statSync(path.join(dataDir, coreFile)).size <= 3_000_000);
});

test('browser converts with the core while the extension loads in the background', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'nyaitter-ime.min.js'), 'utf8');
  const requests = [];
  const scheduled = [];
  const origin = 'https://example.test';
  const coreUrl = origin + '/data/' + coreFile;
  const extensionUrl = origin + '/data/' + extensionFile;
  let releaseExtension;
  const extensionResponse = new Promise(resolve => { releaseExtension = resolve; });
  const dictionaryResponse = file => new Response(fs.readFileSync(path.join(dataDir, file)));
  const context = vm.createContext({
    document: { currentScript: { src: origin + '/dist/nyaitter-ime.min.js' } },
    URL, Response, DecompressionStream, TextEncoder, TextDecoder,
    setTimeout: callback => scheduled.push(callback),
    fetch: async url => {
      requests.push(url);
      if (url === coreUrl) return dictionaryResponse(coreFile);
      assert.equal(url, extensionUrl);
      return extensionResponse;
    },
  });
  vm.runInContext(code, context);

  const api = context.NyaitterIME;
  const ime = await api.ready;
  const session = api.createSession();
  assert.deepEqual(requests, [coreUrl]);
  assert.equal(api.convert('kyouhaiitenkidesune'), '今日はいい天気ですね');
  assert.equal(session.convert('ashita10jiniikimasu'), '明日10時に行きます');
  assert.equal(api.convert('わたしはにほんごをべんきょうしています'), '私は日本語を勉強しています');
  const technicalReading = 'りゅうたいりきがく';
  assert.equal(ime.dictionary.lookup(technicalReading).length, 0);
  assert.equal(scheduled.length, 1);

  scheduled[0]();
  const expansion = ime.dictionary.loadExpansion();
  assert.equal(ime.dictionary.loadExpansion(), expansion);
  assert.deepEqual(requests, [coreUrl, extensionUrl]);
  assert.equal(api.convert('neko'), '猫');

  releaseExtension(dictionaryResponse(extensionFile));
  await expansion;
  assert.equal(session.convert(technicalReading), '流体力学');
  assert.equal(api.convert('こうおんちょうでんどう'), '高温超伝導');
  assert.equal(api.convert('kyouhaiitenkidesune'), '今日はいい天気ですね');
});
