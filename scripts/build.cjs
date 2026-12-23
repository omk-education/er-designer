'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { version } = require('../package.json');
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const output = path.join(root, 'dist', 'ER-Designer-v' + version + '.html');

// Each local CommonJS module gets its own scope. No eval or external script
// requests in the file opened by the student.
function build() {
  const files = fs.readdirSync(src).filter(f => f.endsWith('.cjs')).sort();
  const factories = files.map(file => {
    const source = fs.readFileSync(path.join(src, file), 'utf8');
    if (/<\/script/i.test(source)) throw Error('Unsafe inline script in ' + file);
    return JSON.stringify('./' + file) + ': function(module, require) {\n' + source + '\n}';
  });
  const js = `const app = (() => {
    'use strict';
    const modules = {
${factories.join(',\n')}
    };
    const cache = new Map();
    function require(id) {
      if (!Object.hasOwn(modules, id)) throw Error('Unknown module ' + id);
      if (!cache.has(id)) {
        const module = { exports: {} };
        cache.set(id, module);
        modules[id](module, require);
      }
      return cache.get(id).exports;
    }
    return require('./editor.cjs').createEditor();
  })();
  document.addEventListener('DOMContentLoaded', () => app.init());`;
  new vm.Script(js);
  const css = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
  if (/<\/style/i.test(css)) throw Error('Unexpected closing style tag');
  let html = fs.readFileSync(path.join(src, 'index.html'), 'utf8');
  for (const [marker, content] of [['/* INLINE_CSS */', css], ['/* INLINE_JS */', js]]) {
    if (html.split(marker).length !== 2) throw Error('Expected one ' + marker);
    html = html.replace(marker, () => content);
  }
  return html.replaceAll('{{VERSION}}', version);
}

if (require.main === module) {
  const html = build();
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, html);
  console.log(path.relative(root, output));
}
module.exports = { build, output };
