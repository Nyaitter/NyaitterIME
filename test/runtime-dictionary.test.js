'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RuntimeDictionary } = require('../src');

function version5Dictionary() {
  const reading = Buffer.from('ねこ');
  const surface = Buffer.from('猫');
  const bytes = Buffer.alloc(36 + reading.length + surface.length);
  bytes.write('NYIME005');
  bytes.writeUInt32LE(1, 12);
  bytes.writeUInt16LE(2, 16);
  bytes.writeUInt16LE(reading.length, 24);
  bytes.writeUInt16LE(1, 26);
  reading.copy(bytes, 28);
  bytes.writeUInt16LE(surface.length, 28 + reading.length);
  surface.copy(bytes, 36 + reading.length);
  return bytes;
}

test('reads version 5 dictionaries from a view with an unaligned byte offset', () => {
  const bytes = version5Dictionary();
  const padded = new Uint8Array(bytes.length + 2);
  padded.set(bytes, 1);
  const dictionary = new RuntimeDictionary(new DataView(padded.buffer, 1, bytes.length));
  assert.equal(dictionary.lookup('ねこ')[0].surface, '猫');
  assert.deepEqual(dictionary.lookup('いぬ'), []);
});

test('finds candidates with a TextEncoder that only implements encode', () => {
  const Encoder = TextEncoder;
  globalThis.TextEncoder = class {
    encode(text) { return new Encoder().encode(text); }
  };
  try {
    const dictionary = new RuntimeDictionary(version5Dictionary());
    assert.equal(dictionary.lookup('ねこ')[0].surface, '猫');
    assert.deepEqual(dictionary.lookup('いぬ'), []);
  } finally {
    globalThis.TextEncoder = Encoder;
  }
});

test('rejects out-of-bounds lexicon tables and readings', () => {
  const bytes = version5Dictionary();
  bytes.writeUInt32LE(0x80000000, 12);
  assert.throws(() => new RuntimeDictionary(bytes), /Corrupt NyaitterIME dictionary/);
  bytes.writeUInt32LE(1, 12);
  bytes.writeUInt32LE(bytes.length, 20);
  assert.throws(() => new RuntimeDictionary(bytes), /Corrupt NyaitterIME lexicon/);
  bytes.writeUInt32LE(0, 20);
  bytes.writeUInt16LE(bytes.length, 24);
  assert.throws(() => new RuntimeDictionary(bytes), /Corrupt NyaitterIME lexicon/);
});

test('rejects a truncated candidate instead of caching a partial surface', () => {
  const bytes = version5Dictionary();
  const dictionary = new RuntimeDictionary(bytes.subarray(0, -1));
  for (let i = 0; i < 2; i += 1) {
    assert.throws(() => dictionary.lookup('ねこ'), /Corrupt NyaitterIME lexicon/);
  }
});

test('uses the right dimension for rectangular version 2 and 3 matrices', () => {
  for (const [version, matrixOffset] of [[2, 26], [3, 12]]) {
    const bytes = Buffer.alloc(matrixOffset + 12);
    bytes.write(`NYIME00${version}`);
    if (version === 2) bytes.writeUInt32LE(8, 8);
    bytes.writeUInt16LE(2, version === 2 ? 12 : 8);
    bytes.writeUInt16LE(3, version === 2 ? 14 : 10);
    for (let i = 0; i < 6; i += 1) bytes.writeInt16LE(i + 1, matrixOffset + 2 * i);
    const dictionary = new RuntimeDictionary(bytes);
    assert.equal(dictionary.connectionCost(2, 0), 3);
    assert.equal(dictionary.connectionCost(0, 1), 4);
    assert.equal(dictionary.connectionCost(2, 1), 6);
    assert.equal(dictionary.connectionCost(3, 0), 0);
  }
});
