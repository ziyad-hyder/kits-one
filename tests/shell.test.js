const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const shell = [...read('sw.js').match(/APP_SHELL = \[([\s\S]*?)\]/)[1].matchAll(/"\.\/([^"]*)"/g)].map(m => m[1]).filter(Boolean);

// One missing file makes the whole service worker install fail
test('every precached file exists', () => {
    shell.forEach(f => assert.ok(fs.existsSync(path.join(ROOT, f)), f));
});

test('every local file index.html loads is precached for offline use', () => {
    const refs = [...read('index.html').matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(?!https?:)([^"]+)"/g)].map(m => m[1]);
    assert.ok(refs.length > 10);
    refs.forEach(f => assert.ok(shell.includes(f), f));
});

test('the deploy workflow still finds its version placeholder', () => {
    assert.equal(read('sw.js').split('__BUILD_ID__').length, 2);
});

test('visible FAQ and its JSON-LD copy have the same questions', () => {
    const html = read('index.html');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    const faq = blocks.find(b => b['@type'] === 'FAQPage').mainEntity.map(q => q.name);
    const visible = [...html.matchAll(/<summary[\s\S]*?<span>([\s\S]*?)<\/span>/g)].map(m => m[1].trim());
    assert.deepEqual(visible, faq);
});

test('version numbers match', () => {
    const { version } = JSON.parse(read('package.json'));
    assert.ok(read('index.html').includes(`>v${version}<`));
    assert.ok(read('sw.js').includes(`v${version}-__BUILD_ID__`));
});
