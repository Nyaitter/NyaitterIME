'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {convert,toHiragana,createSession,getDefaultDictionary,RuntimeDictionary,Japanizer}=require('../src');

test('lexical phonetic spelling and productive repetitions preserve common/rare homophones',()=>{
  for(const [input,want] of [
    ['unnti','うんち'], ['unchi','うんち'], ['unntiwosita','うんちをした'], ['うんちがでた','うんちが出た'],
    ['mofumofu','もふもふ'], ['もふもふしてる','もふもふしてる'], ['なでなでして','なでなでして'], ['すきぴ','好きぴ'],
    ['わふわふ','わふわふ'], ['いくいく','行く行く'], ['たべたべ','食べ食べ'], ['ねこ','猫'],
    ['いぬぶえ','犬笛'], ['つうてん','通電'], ['しなぶそく','品不足'], ['おぼろづき','朧月'], ['ひすい','ヒスイ'],
    ['こうこうのせいと','高校の生徒'],['てんふら','天ぷら'],['かんし','監視'],
    ['githubwopushsita','githubをpushした'],['きいぼおど','キーボード']
  ]) assert.equal(convert(input),want,input);
  assert.equal(toHiragana('unnti'),'うんち');
});

test('orthography preserves the session across input, backspace, reset and custom entries',()=>{
  const session=createSession();
  for(const word of ['unnti','unchiwosita','mofumofushiteru','nadenadeshite','githubwopushsita','tenfura']){
    let s='';
    for(const key of word){s+=key;assert.equal(session.convert(s),convert(s),s);}
    for(let i=0;i<3;i++){s=s.slice(0,-1);assert.equal(session.convert(s),convert(s),s);}
    session.reset();assert.equal(session.convert(word),convert(word),word);
  }
  const opt={customDictionary:[['うんち','運痴',-10000],['もふもふ','毛布毛布',-10000]]};
  assert.equal(convert('unnti',opt),'運痴');
  assert.equal(createSession(opt).convert('mofumofu'),'毛布毛布');
  assert.equal(convert('unnti'),'うんち');
});

test('core spelling is available even without expansion and validates data atomically',()=>{
  const root=path.join(__dirname,'../data'),read=n=>zlib.gunzipSync(fs.readFileSync(path.join(root,n)));
  const d=new RuntimeDictionary(read('nyaitter-ime-core.bin.gz'));
  const data=JSON.parse(read('nyaitter-ime-orthography.json.gz'));
  d.setOrthography(data);
  const original=d.orthography;
  assert.throws(()=>d.setOrthography({format:1,entries:[['うんち','うんち',1],['うんち','うんち',1]]}),/Duplicate/);
  assert.throws(()=>d.setOrthography({format:1,entries:[['うんち','<script>',1]]}),/Invalid/);
  assert.strictEqual(d.orthography,original);
  const ime=new Japanizer({dictionary:d});
  assert.equal(ime.convert('unnti'),'うんち');
  assert.equal(ime.convert('unchiwosita'),'うんちをした');
  assert.equal(ime.convert('mofumofu'),'もふもふ');
  d.addExpansion(read('nyaitter-ime-extension.bin.gz'));
  assert.equal(ime.convert('unnti'),'うんち');
  assert.equal(ime.convert('りゅうたいりきがく'),'流体力学');
  assert.ok(getDefaultDictionary().orthography.size > 1000);
});

test('orthography generator uses modern usage tags and respects established Mozc readings',()=>{
  const {extractOrthography}=require('../tools/build-orthography');
  const entry=(reading,kanji,tags,pos='&n;',extra='')=>`<entry>${kanji ? `<k_ele><keb>${kanji}</keb></k_ele>` : ''}
    <r_ele><reb>${reading}</reb>${extra}</r_ele><sense><pos>${pos}</pos>${tags.map(x=>`<misc>${x}</misc>`).join('')}<gloss>ignored</gloss></sense></entry>`;
  const xml='<JMdict>'+[
    entry('ふわもこ',null,['&on-mim;']),
    entry('あれこれ','彼此',['&uk;']),
    entry('あちこち','彼方此方',['&uk;']),
    entry('たけぼうき','竹箒',[]),
    entry('すきぴ','好きぴ',['&sl;']),
    entry('いにしえ',null,['&obs;']),
    entry('かたかな',null,[],'&v1;'),
    entry('せんたく','洗濯',['&uk;'])
  ].join('')+'</JMdict>';
  const d={lookup:r=>r==='あちこち'?[{surface:'あちこち',cost:9999}]:r==='せんたく'?[{surface:'洗濯',cost:2000}]:[]};
  assert.deepEqual(extractOrthography(xml,d).entries,[
    ['あれこれ','あれこれ',1],['すきぴ','好きぴ',1],['ふわもこ','ふわもこ',1]
  ]);
});
