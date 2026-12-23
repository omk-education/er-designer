'use strict';

const ST_HEAD = [
  ['Название столбца', '(column)'],
  ['Тип данных', '(datatype)'],
  ['Максимальное значение'],
  ['Обязательное', '(not null)'],
  ['Комментарий']
];
const ST_COLS = [2318, 2092, 2464, 1944, 1944]; // ширины столбцов, как в образце (twips)

// --- минимальный .docx: WordprocessingML + ZIP без сжатия ---
const xmlEsc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
function structureDocxXml(tables, start, author) {
  const rPr = (b, extra) => `<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${b ? '<w:b/><w:bCs/>' : ''}${extra || ''}<w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>`;
  const run = (text, b, extra) => `<w:r>${rPr(b, extra)}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');
  const tc = (w, paras) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${paras}</w:tc>`;
  let body = '';
  tables.forEach((t, i) => {
    const n = start + i;
    const instr = ' SEQ Таблица \\* ARABIC ' + (i === 0 && start !== 1 ? '\\r ' + start + ' ' : '');
    body += `<w:p><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="200" w:line="240" w:lineRule="auto"/><w:jc w:val="right"/></w:pPr>`
      + run('Таблица ') + `<w:fldSimple w:instr="${xmlEsc(instr)}">${run(String(n))}</w:fldSimple>`
      + run(' – Структура таблицы ') + run(t.name, true) + '</w:p>';
    body += `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/>`
      + `<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar>`
      + `<w:tblLook w:val="0420" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>`
      + '<w:tblGrid>' + ST_COLS.map(w => `<w:gridCol w:w="${w}"/>`).join('') + '</w:tblGrid>';
    body += '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="283"/><w:tblHeader/></w:trPr>'
      + ST_HEAD.map((h, c) => tc(ST_COLS[c], h.map((line, li) =>
        `<w:p><w:pPr><w:keepNext/><w:spacing w:before="${li === 0 ? 60 : 0}" w:after="${li === h.length - 1 ? 60 : 0}" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>${run(line, true)}</w:p>`).join(''))).join('')
      + '</w:tr>';
    t.rows.forEach(r => {
      body += '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="397"/></w:trPr>'
        + [r.name, r.type, r.max, r.notNull, r.comment].map((v, c) => tc(ST_COLS[c],
          `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>${v ? run(v, false, c === 0 ? '<w:noProof/>' : '') : ''}</w:p>`)).join('')
        + '</w:tr>';
    });
    body += '</w:tbl>';
  });
  const au = author;
  body += au
    ? `<w:p><w:pPr><w:spacing w:before="200" w:after="0"/><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:color w:val="555555"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${xmlEsc(au)}</w:t></w:r></w:p>`
    : '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="567" w:right="567" w:bottom="567" w:left="567" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>'
    + '</w:body></w:document>';
}

let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
/** ZIP-архив без сжатия (метод «store») — достаточно для .docx */
function zipStore(files, mime) {
  const enc = new TextEncoder();
  const d = new Date();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const parts = [], central = [];
  let offset = 0;
  files.forEach(f => {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true); cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  });
  const cenSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: mime });
}
function buildStructureDocx(tables, start, author = '') {
  return zipStore([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: structureDocxXml(tables, start, author) }
  ], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}

module.exports = { ST_HEAD, ST_COLS, buildStructureDocx };
