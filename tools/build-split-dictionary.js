'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync, gzipSync } = require('node:zlib');
const { CORE_WITH_EXPANSION, EXPANSION } = require('../src/dictionary/runtime');

const CORE_BUDGET = 3_000_000;
const HEADER_SIZE = 20;

function encodeDictionary(header, grammar, groups, kind) {
  const index = Buffer.alloc(groups.length * 4);
  let offset = 0;
  for (let i = 0; i < groups.length; i += 1) {
    index.writeUInt32LE(offset, i * 4);
    offset += groups[i].bytes.length;
  }
  const outputHeader = Buffer.from(header);
  outputHeader.writeUInt32LE(groups.length, 12);
  outputHeader.writeUInt16LE(kind, 18);
  if (kind === EXPANSION) outputHeader.fill(0, 8, 12);
  return gzipSync(Buffer.concat([outputHeader, grammar, index, ...groups.map(group => group.bytes)]), { level: 9 });
}

function buildSplitDictionary(input, outputDir) {
  const bytes = gunzipSync(fs.readFileSync(input));
  if (bytes.toString('ascii', 0, 8) !== 'NYIME005' || bytes.readUInt16LE(18) !== 0) {
    throw new Error('Expected a complete NYIME005 dictionary');
  }
  const left = bytes.readUInt16LE(8);
  const right = bytes.readUInt16LE(10);
  const count = bytes.readUInt32LE(12);
  const offsetsStart = HEADER_SIZE + 2 * (left + right + left * right);
  const lexiconStart = offsetsStart + count * 4;
  const groups = [];
  for (let i = 0; i < count; i += 1) {
    const start = lexiconStart + bytes.readUInt32LE(offsetsStart + i * 4);
    const end = i + 1 === count ? bytes.length : lexiconStart + bytes.readUInt32LE(offsetsStart + (i + 1) * 4);
    const group = bytes.subarray(start, end);
    const readingLength = group.readUInt16LE(0);
    let cost = Infinity;
    for (let pos = 4 + readingLength; pos < group.length; pos += 8 + group.readUInt16LE(pos)) {
      cost = Math.min(cost, group.readInt16LE(pos + 6));
    }
    groups.push({ bytes: group, cost });
  }

  const header = bytes.subarray(0, HEADER_SIZE);
  const grammar = bytes.subarray(HEADER_SIZE, offsetsStart);
  const ranked = groups.slice().sort((a, b) => a.cost - b.cost);
  let low = 0;
  let high = ranked.length;
  let selected;
  let core;
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const included = new Set(ranked.slice(0, count));
    const candidate = encodeDictionary(header, grammar, groups.filter(group => included.has(group)), CORE_WITH_EXPANSION);
    if (candidate.length <= CORE_BUDGET) {
      low = count + 1;
      selected = included;
      core = candidate;
    } else {
      high = count - 1;
    }
  }
  if (!core || selected.size === 0) throw new Error('Core dictionary exceeds the transfer budget');
  const extension = encodeDictionary(header, Buffer.alloc(0), groups.filter(group => !selected.has(group)), EXPANSION);

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'nyaitter-ime-core.bin.gz'), core);
  fs.writeFileSync(path.join(outputDir, 'nyaitter-ime-extension.bin.gz'), extension);
  console.log(JSON.stringify({ coreGroups: selected.size, coreBytes: core.length,
    extensionGroups: groups.length - selected.size, extensionBytes: extension.length }));
}

if (require.main === module) {
  const [input, outputDir = path.join(__dirname, '..', 'data')] = process.argv.slice(2);
  if (!input) {
    console.error('Usage: node tools/build-split-dictionary.js <complete-dictionary.gz> [output-directory]');
    process.exitCode = 1;
  } else {
    buildSplitDictionary(input, outputDir);
  }
}

module.exports = { buildSplitDictionary };
