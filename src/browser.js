'use strict';

const core = require('./core');
const { CORE_WITH_EXPANSION } = require('./dictionary/runtime');

const scriptUrl = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
const defaultDictionaryUrl = scriptUrl
  ? new URL('../data/nyaitter-ime-core.bin.gz', scriptUrl).href
  : '../data/nyaitter-ime-core.bin.gz';

let defaultJapanizer = null;

async function gunzipResponse(response) {
  if (!response.ok) throw new Error(`Dictionary download failed: ${response.status} ${response.statusText}`);
  if (typeof DecompressionStream !== 'function') {
    throw new Error('This browser does not support DecompressionStream');
  }
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function loadCoreDictionary(url, expansionUrl) {
  const bytes = await gunzipResponse(await fetch(url));
  const dictionary = new core.RuntimeDictionary(bytes);
  if (dictionary.kind === CORE_WITH_EXPANSION) {
    const corePath = String(url).split(/[?#]/, 1)[0];
    const sibling = corePath.slice(0, corePath.lastIndexOf('/') + 1) + 'nyaitter-ime-extension.bin.gz';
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
  await dictionary.loadExpansion?.();
  return dictionary;
}

async function create(options = {}) {
  if (options.dictionary != null) return new core.Japanizer(options);
  const dictionary = await loadCoreDictionary(options.dictionaryUrl ?? defaultDictionaryUrl, options.expansionUrl);
  const ime = new core.Japanizer({ ...options, dictionary });
  if (dictionary.loadExpansion) {
    setTimeout(() => {
      dictionary.loadExpansion().catch(error => console.warn(error));
    }, 0);
  }
  return ime;
}

async function init(options = {}) {
  defaultJapanizer = await create(options);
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
  if (defaultJapanizer) return defaultJapanizer.toHiragana(text, options);
  return core.normalizeInputSymbols(core.defaultRomanizer.convert(text, options));
}

const ready = typeof fetch === 'function' ? init() : Promise.resolve(null);

module.exports = {
  ...core,
  create,
  init,
  loadDictionary,
  convert,
  createSession,
  toHiragana,
  ready,
  defaultDictionaryUrl
};
