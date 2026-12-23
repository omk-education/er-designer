'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { build } = require('../scripts/build.cjs');
const { version } = require('../package.json');
const { buildStructureDocx } = require('../src/docx.cjs');

test('Сборка воспроизводима и не требует внешних ресурсов', () => {
  const html = build();
  assert.equal(html, build());
  assert.ok(html.includes('ER-Designer v' + version));
  assert.doesNotMatch(html, /INLINE_JS|INLINE_CSS|{{VERSION}}|<script[^>]+src=|<link[^>]+stylesheet|@import\s/i);
  assert.match(html, /<\/html>\s*$/);
});

test('Собранный HTML регистрирует запуск и все обработчики интерфейса', () => {
  const html = build();
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1);
  const events = {};
  const app = vm.runInNewContext(scripts[0][1] + '\napp;', {
    document: { addEventListener(event, callback) { events[event] = callback; } }
  });
  assert.equal(typeof events.DOMContentLoaded,'function');
  assert.equal(typeof app.init,'function');
  for (const [,method] of html.split('<script>')[0].matchAll(/app\.(\w+)\(/g)) {
    assert.equal(typeof app[method], 'function', method);
  }
});

test('Экспорт DOCX формирует контейнер Word с данными и автором', async () => {
  const blob = buildStructureDocx([{name:'А & Б',rows:[
    {name:'Поле',type:'VARCHAR',max:'20',notNull:'да',comment:'<пример>'}
  ]}], 3, 'Иванов');
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0),0x04034b50);
  assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  for (const text of ['word/document.xml','[Content_Types].xml','А &amp; Б','&lt;пример&gt;','Иванов'])
    assert.ok(bytes.includes(text),text);
});
