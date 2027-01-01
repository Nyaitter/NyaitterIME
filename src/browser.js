'use strict';

const core = require('./core');
const { CORE_WITH_EXPANSION } = require('./dictionary/runtime');

const scriptUrl = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
const defaultDictionaryUrl = scriptUrl
  ? new URL('../data/nyaitter-ime-core.bin.gz', scriptUrl).href
  : '../data/nyaitter-ime-core.bin.gz';

let defaultJapanizer = null;
let provisionalJapanizer = null;
let fullReadyPromise = null;

async function gunzipResponse(response) {
  if (!response.ok) throw new Error(`Dictionary download failed: ${response.status} ${response.statusText}`);
  if (typeof DecompressionStream !== 'function') {
    throw new Error('This browser does not support DecompressionStream');
  }
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function loadCoreDictionary(url, expansionUrl, orthographyUrl) {
  const corePath = String(url).split(/[?#]/, 1)[0];
  const directory = corePath.slice(0, corePath.lastIndexOf('/') + 1);
  const coreResponse = fetch(url);
  const readOrthography = async () => {
    const response = await fetch(orthographyUrl ?? directory + 'nyaitter-ime-orthography.json.gz');
    return JSON.parse(new TextDecoder().decode(await gunzipResponse(response)));
  };
  const safeRead = () => readOrthography().then(data => ({ data }), error => ({ error }));
  let initial = safeRead();
  const bytes = await gunzipResponse(await coreResponse);
  const dictionary = new core.RuntimeDictionary(bytes);
  let orthographyPending;
  dictionary.loadOrthography = () => {
    if (!orthographyPending) {
      const request = initial ?? safeRead();
      initial = null;
      orthographyPending = request.then(({ data, error }) => {
        if (error) throw error;
        dictionary.setOrthography(data);
      }).catch(error => {
        orthographyPending = undefined;
        throw error;
      });
    }
    return orthographyPending;
  };
  if (dictionary.kind === CORE_WITH_EXPANSION) {
    const sibling = directory + 'nyaitter-ime-extension.bin.gz';
    let pending;
    dictionary.loadExpansion = () => {
      if (!pending) {
        pending = (async () => {
          const data = await gunzipResponse(await fetch(expansionUrl ?? sibling));
          dictionary.addExpansion(data);
        })().catch(error => {
          pending = undefined;
          throw error;
        });
      }
      return pending;
    };
  }
  return dictionary;
}

async function loadDictionary(url = defaultDictionaryUrl) {
  const dictionary = await loadCoreDictionary(url);
  await Promise.all([dictionary.loadOrthography?.(), dictionary.loadExpansion?.()]);
  return dictionary;
}

async function createCore(options = {}) {
  if (options.dictionary != null) return new core.Japanizer(options);
  const dictionary = await loadCoreDictionary(options.dictionaryUrl ?? defaultDictionaryUrl, options.expansionUrl, options.orthographyUrl);
  return new core.Japanizer({ ...options, dictionary });
}

async function withFullDictionary(ime) {
  if (ime) await Promise.all([ime.dictionary.loadOrthography?.(), ime.dictionary.loadExpansion?.()]);
  return ime;
}

async function create(options = {}) {
  return withFullDictionary(await createCore(options));
}

async function init(options = {}) {
  provisionalJapanizer = await createCore(options);
  defaultJapanizer = await withFullDictionary(provisionalJapanizer);
  return defaultJapanizer;
}

function convert(text, options) {
  if (!defaultJapanizer) throw new Error('NyaitterIME is not initialized yet. Await NyaitterIME.ready first.');
  return defaultJapanizer.convert(text, options);
}

function createSession(options) {
  if (!defaultJapanizer) throw new Error('Await NyaitterIME.ready first.');
  return defaultJapanizer.createSession(options);
}

function toHiragana(text, options) {
  if (defaultJapanizer || provisionalJapanizer) return (defaultJapanizer || provisionalJapanizer).toHiragana(text, options);
  return core.normalizeInputSymbols(core.defaultRomanizer.convert(text, options));
}

// The core can provide a reading immediately; kanji conversion is ready only
// when all dictionary entries are available. Reuse the same expansion request.
const coreReady = typeof fetch === 'function' ? createCore().then(ime => {
  provisionalJapanizer = ime;
  return ime;
}) : Promise.resolve(null);

function ensureReady() {
  if (defaultJapanizer) return Promise.resolve(defaultJapanizer);
  if (!fullReadyPromise) {
    fullReadyPromise = coreReady.then(withFullDictionary).then(ime => {
      defaultJapanizer = ime;
      return ime;
    }).catch(error => {
      fullReadyPromise = null;
      throw error;
    });
  }
  return fullReadyPromise;
}
const ready = ensureReady();

module.exports = {
  ...core,
  create,
  init,
  loadDictionary,
  convert,
  createSession,
  toHiragana,
  ready,
  coreReady,
  ensureReady,
  defaultDictionaryUrl
};
