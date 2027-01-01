'use strict';

const fs = require('node:fs');
const zlib = require('node:zlib');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { RuntimeDictionary, CORE_WITH_EXPANSION } = require('../src/dictionary/runtime');

const TYPES = new Map([
  ['&n;', 1], ['&n-adv;', 1], ['&n-t;', 1], ['&vs;', 2],
  ['&adv;', 4], ['&adv-to;', 4], ['&adj-na;', 8], ['&int;', 16]
]);
const CASUAL = new Set(['&on-mim;', '&col;', '&sl;', '&net-sl;', '&chn;', '&fam;']);
const DATED = new Set(['&arch;', '&obs;', '&obsc;', '&rare;', '&dated;', '&hist;']);
const WRITTEN_EXCLUSIONS = new Set(['&sK;', '&oK;', '&ik;']);
const READING_EXCLUSIONS = new Set(['&sk;', '&ok;', '&ik;']);

// Read JMdict's declared named tags as-is; never expand external XML entities.
function values(xml, tag) {
  return [...xml.matchAll(new RegExp('<' + tag + '(?: [^>]*)?>([^<]+)</' + tag + '>', 'g'))].map(x => x[1]);
}
function elements(xml, tag) {
  return [...xml.matchAll(new RegExp('<' + tag + '(?: [^>]*)?>[\\s\\S]*?</' + tag + '>', 'g'))].map(x => x[0]);
}
function hasAny(values, set) {
  return values.some(value => set.has(value));
}

function extractOrthography(xml, dictionary) {
  let sourceEntries = 0;
  const selected = new Map();

  for (const entry of elements(xml, 'entry')) {
    sourceEntries += 1;
    const written = elements(entry, 'k_ele');
    const usableWritten = written.filter(form => !hasAny(values(form, 'ke_inf'), WRITTEN_EXCLUSIONS));
    const readings = elements(entry, 'r_ele');
    let sensePos = [];

    for (const sense of elements(entry, 'sense')) {
      const tags = values(sense, 'misc');
      const pos = values(sense, 'pos');
      if (pos.length) sensePos = pos; // JMdict inherits POS from the previous sense.
      if (hasAny(tags, DATED)) continue;
      const mask = sensePos.reduce((bits, type) => bits | (TYPES.get(type) || 0), 0);
      if (!mask) continue;

      const senseReadings = values(sense, 'stagr');
      const senseWritten = values(sense, 'stagk');
      for (const form of readings) {
        const reading = values(form, 'reb')[0];
        if (!/^[ぁ-ゖ]{3,8}$/.test(reading || '') ||
            hasAny(values(form, 're_inf'), READING_EXCLUSIONS) ||
            (senseReadings.length && !senseReadings.includes(reading))) continue;

        const readingWritten = values(form, 're_restr');
        if (readingWritten.length && senseWritten.length &&
            !readingWritten.some(kanji => senseWritten.includes(kanji))) continue;
        const noKanji = !written.length || /<re_nokanji\s*\/>/.test(form);
        const kana = noKanji || tags.includes('&uk;');
        if (!kana && !hasAny(tags, CASUAL)) continue;

        const surface = kana ? reading : usableWritten
          .map(kanji => values(kanji, 'keb')[0])
          .find(kanji => kanji &&
            (!readingWritten.length || readingWritten.includes(kanji)) &&
            (!senseWritten.length || senseWritten.includes(kanji)));
        if (!surface || !/^[ぁ-ゖァ-ヶー一-龯々]{3,12}$/.test(surface)) continue;

        // The full Mozc dictionary, not just the small startup core, decides
        // whether a new spelling is needed. Common exact homophones stay intact.
        if (dictionary.lookup(reading).some(candidate => candidate.surface === surface || candidate.cost < 6500)) continue;

        const key = reading + '\t' + surface;
        selected.set(key, [reading, surface, (selected.get(key)?.[2] || 0) | mask]);
      }
    }
  }
  const entries = [...selected.values()].sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  return { sourceEntries, entries };
}

function buildOrthography(input, sourceDate, output) {
  if (!input || !/^\d{4}-\d{2}-\d{2}$/.test(sourceDate || '')) {
    throw new Error('Usage: node tools/build-orthography.js <JMdict_e.gz> <YYYY-MM-DD> [output.gz]');
  }
  const dataDir = path.resolve(__dirname, '../data');
  const read = file => zlib.gunzipSync(fs.readFileSync(path.join(dataDir, file)));
  const dictionary = new RuntimeDictionary(read('nyaitter-ime-core.bin.gz'));
  if (dictionary.kind === CORE_WITH_EXPANSION) dictionary.addExpansion(read('nyaitter-ime-extension.bin.gz'));
  const raw = fs.readFileSync(input);
  const { sourceEntries, entries } = extractOrthography(zlib.gunzipSync(raw).toString('utf8'), dictionary);
  const sourceHash = createHash('sha256').update(raw).digest('hex');
  const data = {
    format: 1,
    source: `JMdict_e (EDRDG) ${sourceDate}; http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz`,
    license: 'CC BY-SA 4.0; https://www.edrdg.org/edrdg/licence.html',
    source_sha256: sourceHash,
    entries
  };
  const decoded = Buffer.from(JSON.stringify(data) + '\n');
  const compressed = zlib.gzipSync(decoded, { level: 9 });
  fs.writeFileSync(output ?? path.join(dataDir, 'nyaitter-ime-orthography.json.gz'), compressed);
  return { sourceEntries, priors: entries.length, bytes: decoded.length, compressedBytes: compressed.length, sourceHash };
}

if (require.main === module) console.log(JSON.stringify(buildOrthography(...process.argv.slice(2)), null, 2));
module.exports = { extractOrthography, buildOrthography };
