'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const { Script } = require('node:vm');

const root = path.resolve(__dirname, '..');
const entry = path.join(root, 'src', 'browser.js');
const modules = new Map();

function normalize(file) {
  return path.relative(root, file).replace(/\\/g, '/');
}

function resolveModule(from, request) {
  let candidate = path.resolve(path.dirname(from), request);
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  if (fs.existsSync(candidate + '.js')) return candidate + '.js';
  if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
    candidate = path.join(candidate, 'index.js');
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Cannot resolve ${request} from ${from}`);
}

function packEnglishWords(words) {
  let previous = '';
  let packed = '';
  for (const word of words) {
    if (!/^[a-z]+$/.test(word)) return null;
    let prefix = 0;
    while (prefix < word.length && word[prefix] === previous[prefix]) prefix += 1;
    if (prefix >= 36) return null;
    packed += prefix.toString(36).toUpperCase() + word.slice(prefix);
    previous = word;
  }
  return `
const packed = ${JSON.stringify(packed)};
const words = new Set();
let previous = '';
let start = 0;
// Digits and uppercase letters mark the prefix length of each word.
for (let end = 1; end <= packed.length; end += 1) {
  if (packed.charCodeAt(end) >= 97) continue;
  const code = packed.charCodeAt(start);
  const prefix = code >= 65 ? code - 55 : code - 48;
  previous = previous.slice(0, prefix) + packed.slice(start + 1, end);
  words.add(previous);
  start = end;
}
module.exports = words;`;
}

function visit(file) {
  const id = normalize(file);
  if (modules.has(id)) return id;
  let source = fs.readFileSync(file, 'utf8');
  if (id === 'src/romanizer/english-words.js') source = packEnglishWords(require(file)) ?? source;
  modules.set(id, '');
  source = source.replace(/require\((['"])(\.\.?\/[^'"]+)\1\)/g, (_match, _quote, request) => {
    const dep = resolveModule(file, request);
    const depId = visit(dep);
    return `__require(${JSON.stringify(depId)})`;
  });
  modules.set(id, source);
  return id;
}

const entryId = visit(entry);
const moduleTable = [...modules.entries()].map(([id, source]) => `${JSON.stringify(id)}:function(module,exports,__require){\n${source}\n}`).join(',\n');
const banner = `/* NyaitterIME v${require('../package.json').version} | MIT */`;
const bundle = `${banner}\n(function(root,factory){if(typeof module==='object'&&module.exports){module.exports=factory();}else{root.NyaitterIME=factory();}})(typeof globalThis!=='undefined'?globalThis:this,function(){var modules={${moduleTable}};var cache={};function __require(id){if(cache[id])return cache[id].exports;if(!modules[id])throw new Error('Module not found: '+id);var module={exports:{}};cache[id]=module;modules[id](module,module.exports,__require);return module.exports;}return __require(${JSON.stringify(entryId)});});\n`;

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'nyaitter-ime.js'), bundle);

const min = transformSync(bundle, { minify: true, target: 'es2020', legalComments: 'none' }).code;
new Script(bundle);
new Script(min);
fs.writeFileSync(path.join(root, 'dist', 'nyaitter-ime.min.js'), `${banner}${min}`);
console.log(`Built ${modules.size} modules`);
