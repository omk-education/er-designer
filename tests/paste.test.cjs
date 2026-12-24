'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAttrPaste } = require('../src/attributes.cjs').createAttributes({});
const rows = text => parseAttrPaste(text).items.map(x => [x.name, x.comment]);

test('Строки словаря из Word, включая переносы и повтор поля', () => {
  assert.deepEqual(rows('ФИО — full_name, телефон — phone'), [['full_name','ФИО'],['phone','телефон']]);
  assert.deepEqual(rows('Название — band_name, город – city, идентификатор\nруководителя — director_id'), [['band_name','Название'],['city','город'],['director_id','идентификатор руководителя']]);
  assert.deepEqual(rows('Название — venue_name, адрес — address, вместимость —\ncapacity'), [['venue_name','Название'],['address','адрес'],['capacity','вместимость']]);
  assert.deepEqual(rows('Телефон - phone; Телефон — PHONE'), [['phone','Телефон']]);
  assert.deepEqual(rows('ФИО — full_name VARCHAR(100)\nДата — event_date DATE'), [['full_name','ФИО'],['event_date','Дата']]);
});
test('Старые форматы вставки', () => {
  assert.deepEqual(rows('город (city), адрес (address)'), [['city','город'],['address','адрес']]);
  assert.deepEqual(rows('city\tГород\nphone\tТелефон'), [['city','Город'],['phone','Телефон']]);
  assert.deepEqual(rows('city, phone'), [['city',''],['phone','']]);
});
