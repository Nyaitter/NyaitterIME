'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const core = require('./core');

let defaultDictionary = null;
let defaultJapanizer = null;

function getDefaultDictionary() {
  if (!defaultDictionary) {
    const dir = path.resolve(__dirname, '..', 'data');
    const read = file => zlib.gunzipSync(fs.readFileSync(path.join(dir, file)));
    const dictionary = new core.RuntimeDictionary(read('nyaitter-ime-core.bin.gz'));
    dictionary.addExpansion(read('nyaitter-ime-extension.bin.gz'));
    dictionary.setOrthography(JSON.parse(read('nyaitter-ime-orthography.json.gz').toString('utf8')));
    defaultDictionary = dictionary;
  }
  return defaultDictionary;
}

class Japanizer extends core.Japanizer {
  constructor(options = {}) {
    super({ ...options, dictionary: options.dictionary ?? getDefaultDictionary() });
  }
}

function getDefaultJapanizer() {
  if (!defaultJapanizer) defaultJapanizer = new Japanizer();
  return defaultJapanizer;
}

function convert(text, options) {
  return getDefaultJapanizer().convert(text, options);
}

function toHiragana(text, options) {
  return getDefaultJapanizer().toHiragana(text, options);
}

function createSession(options) {
  return getDefaultJapanizer().createSession(options);
}

module.exports = {
  ...core,
  Japanizer,
  convert,
  createSession,
  toHiragana,
  getDefaultDictionary,
  getDefaultJapanizer
};
