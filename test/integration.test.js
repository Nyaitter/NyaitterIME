'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Converter, Dictionary, Japanizer, convert, createSession, normalizeInputSymbols, toHiragana } = require('../src');

test('default conversion returns the top Japanese candidate', () => {
  const ime = new Japanizer();
  assert.equal(ime.convert('kyouhaiitenkidesune'), '今日はいい天気ですね');
  assert.equal(ime.convert('ashita10jiniikimasu'), '明日10時に行きます');
  assert.equal(ime.convert('saikinnnekowonadetayo'), '最近猫を撫でたよ');
  assert.equal(ime.convert('atarasiisumahowokatta'), '新しいスマホを買った');
  assert.equal(convert('neko'), '猫');
});

test('debug exposes kana and selected viterbi path', () => {
  const result = new Japanizer().debug('kyou');
  assert.equal(result.kana, 'きょう');
  assert.equal(result.output, '今日');
  assert.ok(Array.isArray(result.path));
});

test('preserves English spans while converting surrounding Japanese', () => {
  assert.equal(
    convert('saikinOpenAIhaDotswokoukaisita'),
    '最近OpenAIはDotsを公開した'
  );
});

test('toHiragana converts without loading or using the dictionary', () => {
  assert.equal(toHiragana('saikinOpenAIhaDotswokoukaisita.'), 'さいきんOpenAIはDotsをこうかいした。');
  assert.equal(new Japanizer().toHiragana('neko,inu'), 'ねこ、いぬ');
});

test('honours unparseable English words in the middle of a romaji run', () => {
  // github/push cannot be parsed as romaji (their consonant clusters leave
  // ASCII residue), so they pass through as Latin anywhere in the run, not
  // only at the edges.
  assert.equal(convert('kyouhagithubnipushsita'), '今日はgithubにpushした');
  assert.equal(convert('watashihapythonwotsukau'), '私はpythonを使う');
  assert.equal(convert('githubwomiru'), 'githubを見る');
  // A substring that parses cleanly as romaji stays Japanese (boo in kiiboodo).
  assert.equal(convert('kiiboodo'), 'キーボード');
});

test('keeps grammatical context across Latin spans', () => {
  // A sentence-final した after a Latin word is the past-tense verb, not 下.
  assert.equal(convert('kyouhaGithubdePushsita'), '今日はGithubでPushした');
  assert.equal(convert('check sita'), 'check した');
  // Contexts where 下 is the correct noun stay untouched.
  assert.equal(convert('sitanioku'), '下に置く');
  assert.equal(convert('sitanimita'), '下に見た');
  assert.equal(convert('uekara shitamade'), '上から 下まで');
});

test('gives digit spans numeral connections', () => {
  assert.equal(convert('100en'), '100円');
  assert.equal(convert('5ji'), '5時');
  assert.equal(convert('3hon'), '3本');
});

test('keeps the identity edge class for suffixes of a mixed ASCII run', () => {
  const dictionary = new Dictionary([['ABC ', '漢', -1000], ['語12', '語十二', -1000]]);
  const converter = new Converter();
  const result = converter.debug('ABC 12,3語12.4', dictionary);
  assert.equal(result.output, '漢12,3語十二.4');
  assert.equal(result.cost, -1760);
  assert.deepEqual(result.path.filter(edge => edge.kind === 'identity').map(edge => [edge.reading, edge.rightId]), [
    ['12,3', 2044],
    ['.4', 5968],
  ]);
  assert.equal(converter.debug('ABCD 12,3語12.4', dictionary).path[0].rightId, 1841);
});

test('normalizes punctuation using the immediately adjacent characters', () => {
  for (const [input, expected] of [
    ['ねこ,ABC ねこ ,ABC', 'ねこ、ABC ねこ ,ABC'],
    ['ねこ\n,ABC ねこ\u00a0,ABC', 'ねこ\n,ABC ねこ\u00a0,ABC'],
    ['🙂,A\r\n.A', '🙂、A\r\n.A'],
    ['(A)[ね]{1}ね)🐱!', '(A)［ね］{1}ね）🐱！'],
    ['a-b a-ね ね-b 1.23', 'a-b aーね ねーb 1.23'],
  ]) assert.equal(normalizeInputSymbols(input), expected);
});

test('incremental input matches converting the whole text', () => {
  const session = createSession();
  let buffer = '';
  for (const char of 'kyouhaiitenkidesune') {
    buffer += char;
    assert.equal(session.convert(buffer), convert(buffer));
  }
});
