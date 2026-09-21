import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');

assert.match(html, /event-detail-modal-card/);
assert.match(html, /event-detail-content/);
assert.match(css, /\.event-detail-modal-card\s*\{[^}]*width:\s*min\(94vw,\s*1440px\)/s);
assert.match(css, /\.event-detail-modal-card\s*\{[^}]*height:\s*94vh/s);
assert.match(css, /\.event-detail-content\s*\{[^}]*overflow-y:\s*auto/s);
assert.match(css, /\.event-detail-table-wrap\s*\{[^}]*max-height:\s*min\(52vh,\s*620px\)/s);
assert.match(css, /#event-detail-table thead th\s*\{[^}]*position:\s*sticky/s);
assert.match(css, /@media \(max-width:\s*900px\)[\s\S]*\.event-detail-table-wrap\s*\{[^}]*overflow-x:\s*auto/s);
assert.match(css, /@media \(max-width:\s*600px\)[\s\S]*height:\s*calc\(100dvh - 20px\)/s);

console.log('event-modal-layout tests passed');
