import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { handleComments } from '../worker/comments.ts';

const code = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const url = 'https://script.google.com/macros/s/test-deployment/exec';
const token = 'local-fixture-' + 'A'.repeat(36);

function fakeSheet() {
  let now = Date.parse('2026-12-21T09:00:00Z');
  const rows = [];
  const props = new Map([['GAS_SHARED_TOKEN', token]]);
  const sheet = {
    getLastRow: () => rows.length, getMaxRows: () => 1000, setFrozenRows() {}, setColumnWidth() {},
    getRange(row, col, height = 1, width = 1) {
      const range = {
        setValues(values) {
          values.forEach((cells, i) => cells.forEach((value, j) => {
            rows[row + i - 1] ??= [];
            rows[row + i - 1][col + j - 1] = value;
          }));
          return range;
        },
        setRichTextValues(values) { return range.setValues(values.map(cells => cells.map(value => value.plainText))); },
        setFontWeight() {},
        getDisplayValues() { return Array.from({ length: height }, (_, i) => Array.from({ length: width }, (_, j) => String(rows[row + i - 1]?.[col + j - 1] ?? ''))); },
        getDisplayValue() { return range.getDisplayValues()[0][0]; },
        createTextFinder(text) {
          return { matchEntireCell() { return this; }, findNext() {
            const i = range.getDisplayValues().findIndex(cells => cells[0] === text);
            return i === -1 ? null : { getRow: () => row + i };
          } };
        },
      };
      return range;
    },
  };
  const book = { getId: () => 'fixture-only', getSheetByName: () => rows.length ? sheet : null, insertSheet: () => sheet };
  const space = vm.createContext({
    Date: class extends Date { static now() { return now; } },
    SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: () => book, flush() {}, newRichTextValue: () => ({ setText(plainText) { return { build: () => ({ plainText }) }; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => props.get(key), setProperty: (key, value) => props.set(key, value) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: body => ({ setMimeType: () => body }) },
  });
  vm.runInContext(code, space);
  space.setupComments();
  return { rows, advance: milliseconds => { now += milliseconds; }, post: payload => space.doPost({ postData: { contents: JSON.stringify(payload) } }) };
}

function get() { return new Request('https://my-healing-life.baze.cloud/api/comments'); }
function create(text, requestId = crypto.randomUUID(), contentType = 'application/json') {
  return new Request(get().url, { method: 'POST', headers: { 'Content-Type': contentType }, body: JSON.stringify({ text, requestId }) });
}

test('gateway and Apps Script save once, read public comments, and keep literal cell text', async () => {
  const fake = fakeSheet();
  const env = { GAS_WEB_APP_URL: url, GAS_SHARED_TOKEN: token };
  const forward = async (destination, options) => {
    if (String(destination) === url) {
      assert.equal(options.method, 'POST');
      const result = fake.post(JSON.parse(options.body));
      return new Response(null, { status: 302, headers: { Location: `https://script.googleusercontent.com/macros/echo?fixture=${encodeURIComponent(result)}` } });
    }
    assert.equal(options.method, 'GET');
    assert.equal(options.body, undefined);
    return new Response(destination.searchParams.get('fixture'));
  };

  assert.deepEqual(await (await handleComments(get(), {}, forward)).json(), { available: false, comments: [] });
  assert.equal((await handleComments(create(' '), env, forward)).status, 400);
  assert.equal((await handleComments(create('잘못된 방식', undefined, 'text/plain'), env, forward)).status, 415);
  assert.equal(JSON.parse(fake.post({ action: 'list', token: 'wrong' })).error, 'unauthorized');
  const text = '=문자열 그대로';
  const id = crypto.randomUUID();
  const first = await handleComments(create(text, id), env, forward);
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), { available: true, comments: [{ text }], savedId: id });
  assert.equal((await handleComments(create(text, id), env, forward)).status, 201);
  assert.equal((await handleComments(create('다른 내용', id), env, forward)).status, 400);
  assert.equal(fake.rows.length, 2);
  assert.equal(fake.rows[1][2], text);
  assert.deepEqual(await (await handleComments(get(), env, forward)).json(), { available: true, comments: [{ text }] });
  for (let i = 0; i < 11; i++) assert.equal((await handleComments(create(`확인 ${i}`), env, forward)).status, 201);
  assert.equal((await handleComments(create('너무 빠름'), env, forward)).status, 429);
  for (let i = 0; i < 30; i++) {
    fake.advance(61000);
    assert.equal((await handleComments(create(`최근 ${i}`), env, forward)).status, 201);
  }
  const recent = (await (await handleComments(get(), env, forward)).json()).comments;
  assert.equal(recent.length, 30);
  assert.equal(recent[0].text, '최근 0');
  assert.equal(recent.at(-1).text, '최근 29');
});

test('gateway rejects invalid redirect targets and oversized client bodies', async () => {
  const env = { GAS_WEB_APP_URL: url, GAS_SHARED_TOKEN: token };
  let calls = 0;
  const send = async () => {
    calls += 1;
    return new Response(null, { status: 302, headers: { Location: 'https://example.com/' } });
  };
  assert.equal((await handleComments(create('가'.repeat(2049)), env, send)).status, 400);
  assert.equal(calls, 0);
  assert.equal((await handleComments(get(), env, send)).status, 502);
  assert.equal(calls, 1);
});
