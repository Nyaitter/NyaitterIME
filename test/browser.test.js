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
const orthographyFile = 'nyaitter-ime-orthography.json.gz';
const extensionFile = 'nyaitter-ime-extension.bin.gz';

test('compressed core dictionary fits the 3 MB transfer budget', () => {
  assert.ok(fs.statSync(path.join(dataDir, coreFile)).size <= 3_000_000);
});

test('browser exposes a provisional reading but waits for the complete lexicon before conversion', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'nyaitter-ime.min.js'), 'utf8');
  const requests = [];
  const origin = 'https://example.test';
  const coreUrl = origin + '/data/' + coreFile;
  const orthographyUrl = origin + '/data/' + orthographyFile;
  const extensionUrl = origin + '/data/' + extensionFile;
  let releaseExtension;
  const extensionResponse = new Promise(resolve => { releaseExtension = resolve; });
  const dictionaryResponse = file => new Response(fs.readFileSync(path.join(dataDir, file)));
  const context = vm.createContext({
    document: { currentScript: { src: origin + '/dist/nyaitter-ime.min.js' } },
    URL, Response, DecompressionStream, TextEncoder, TextDecoder,
    fetch: async url => {
      requests.push(url);
      if (url === coreUrl) return dictionaryResponse(coreFile);
      if (url === orthographyUrl) return dictionaryResponse(orthographyFile);
      assert.equal(url, extensionUrl);
      return extensionResponse;
    },
  });
  vm.runInContext(code, context);

  const api = context.NyaitterIME;
  const provisional = await api.coreReady;
  let ready = false;
  api.ready.then(() => { ready = true; });
  assert.deepEqual(requests, [coreUrl, orthographyUrl, extensionUrl]);
  assert.equal(api.toHiragana('unnti'), 'うんち');
  assert.equal(api.toHiragana('りゅうたいりきがく'), 'りゅうたいりきがく');
  assert.equal(provisional.dictionary.lookup('りゅうたいりきがく').length, 0);
  assert.equal(ready, false);
  assert.throws(() => api.convert('neko'), /ready/);
  assert.throws(() => api.createSession(), /ready/);
  assert.strictEqual(api.ensureReady(), api.ready);

  releaseExtension(dictionaryResponse(extensionFile));
  const ime = await api.ready;
  const session = api.createSession();
  assert.strictEqual(ime, provisional);
  assert.deepEqual(requests, [coreUrl, orthographyUrl, extensionUrl]);
  assert.equal(api.convert('unnti'), 'うんち');
  assert.equal(session.convert('unchiwosita'), 'うんちをした');
  assert.equal(api.convert('mofumofu'), 'もふもふ');
  assert.equal(api.convert('nadenade'), 'なでなで');
  assert.equal(api.convert('sukipi'), '好きぴ');
  assert.equal(api.convert('kyouhaiitenkidesune'), '今日はいい天気ですね');
  assert.equal(session.convert('ashita10jiniikimasu'), '明日10時に行きます');
  assert.equal(api.convert('わたしはにほんごをべんきょうしています'), '私は日本語を勉強しています');
  assert.equal(session.convert('りゅうたいりきがく'), '流体力学');
  assert.equal(api.convert('こうおんちょうでんどう'), '高温超伝導');
});

test('a failed expansion can be retried on the same core without duplicate fetches', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'nyaitter-ime.min.js'), 'utf8');
  let coreRequests = 0, priorRequests = 0, expansionRequests = 0;
  const context = vm.createContext({
    document: { currentScript: { src: 'https://example.test/dist/nyaitter-ime.min.js' } },
    URL, Response, DecompressionStream, TextEncoder, TextDecoder,
    fetch: async url => {
      if (url.endsWith(coreFile)) { coreRequests++; return new Response(fs.readFileSync(path.join(dataDir, coreFile))); }
      if (url.endsWith(orthographyFile)) { priorRequests++; return new Response(fs.readFileSync(path.join(dataDir, orthographyFile))); }
      expansionRequests++;
      return expansionRequests === 1 ? new Response('', { status: 503 })
        : new Response(fs.readFileSync(path.join(dataDir, extensionFile)));
    }
  });
  vm.runInContext(code, context);
  const api = context.NyaitterIME;
  // Attach handlers immediately, just as an application awaits readiness.
  const failed = assert.rejects(api.ready, /503/);
  await api.coreReady;
  await failed;
  assert.equal(api.toHiragana('unnti'), 'うんち');
  const retry = api.ensureReady();
  assert.strictEqual(api.ensureReady(), retry);
  await retry;
  assert.equal(api.convert('unnti'), 'うんち');
  assert.deepEqual([coreRequests, priorRequests, expansionRequests], [1,1,2]);
});

test('orthography failure keeps provisional kana and retries without refetching the other dictionaries', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'nyaitter-ime.min.js'), 'utf8');
  let coreRequests=0, spellingRequests=0, expansionRequests=0;
  const context = vm.createContext({
    document: { currentScript: { src: 'https://example.test/dist/nyaitter-ime.min.js' } },
    URL, Response, DecompressionStream, TextEncoder, TextDecoder,
    fetch: async url => {
      if (url.endsWith(coreFile)) { coreRequests++; return new Response(fs.readFileSync(path.join(dataDir, coreFile))); }
      if (url.endsWith(extensionFile)) { expansionRequests++; return new Response(fs.readFileSync(path.join(dataDir, extensionFile))); }
      spellingRequests++;
      return spellingRequests === 1 ? new Response('', {status:404})
        : new Response(fs.readFileSync(path.join(dataDir, orthographyFile)));
    }
  });
  vm.runInContext(code, context);
  const api=context.NyaitterIME, failed=assert.rejects(api.ready,/404/);
  await api.coreReady;
  await failed;
  assert.equal(api.toHiragana('unnti'),'うんち');
  assert.throws(()=>api.convert('unnti'),/ready/);
  await api.ensureReady();
  assert.equal(api.convert('unnti'),'うんち');
  assert.deepEqual([coreRequests,spellingRequests,expansionRequests],[1,2,1]);
});
