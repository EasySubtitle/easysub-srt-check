'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inspect, inspectBytes, decode, maxBytes } = require('./srt-check');
const { SrtLocale, srtText } = require('./i18n');
const cue = (n, a, b, text = 'Hello') => n + '\n' + a + ' --> ' + b + '\n' + text + '\n';
const one = cue(1, '00:00:00,000', '00:00:02,000', '日本語 · 简体中文');
const codes = report => report.issues.map(x => x.code);
test('standard UTF-8 and CRLF bilingual input', () => {
  const data = inspectBytes(Buffer.from(one.replaceAll('\n', '\r\n')));
  assert.equal(data.encoding, 'UTF-8');
  assert.equal(data.cues, 1);
  assert.deepEqual(data.issues, []);
});
test('UTF-8 BOM is recognized even when legacy input was selected', () => {
  const data = inspectBytes(Buffer.concat([Buffer.from([239,187,191]), Buffer.from(one)]), 'big5');
  assert.equal(data.encoding, 'UTF-8 BOM');
  assert.equal(data.errors, 0);
});
test('UTF-16 LE/BE with BOM and BOM-less LE', () => {
  const le = Buffer.from(one, 'utf16le');
  const be = Buffer.from(le).swap16();
  for (const [txt, want] of [
    [Buffer.concat([Buffer.from([255,254]),le]), 'UTF-16 LE BOM'],
    [Buffer.concat([Buffer.from([254,255]),be]), 'UTF-16 BE BOM'],
    [le, 'UTF-16 LE（无 BOM，推测）']
  ]) {
    const data = inspectBytes(txt);
    assert.equal(data.encoding, want);
    assert.equal(data.errors, 0);
  }
});
test('invalid UTF-8, UTF-32 BOM and embedded NUL are flagged', () => {
  for (const bytes of [[0xff, 0x81], [0,0,254,255], [65,0,66]]) {
    assert.deepEqual(codes(inspectBytes(Uint8Array.from(bytes))), ['encoding']);
  }
});
test('opt-in fallback decodes known legacy bytes', () => {
  for (const [encoding, bytes, expected] of [
    ['gb18030', [0xd6,0xd0,0xce,0xc4], '中文'],
    ['big5', [0xa4,0xa4,0xa4,0xe5], '中文'],
    ['shift_jis', [0x93,0xfa], '日'],
    ['windows-1252', [0xe9], 'é']
  ]) assert.equal(decode(Uint8Array.from(bytes), encoding).text, expected);
});
test('rejects bad fields and end before or equal to start', () => {
  const data = inspect([
    cue(1,'00:60:00,000','00:00:02,000'),
    cue(2,'00:00:06,000','00:00:02,000'),
    cue(3,'00:00:02,000','00:00:02,000')
  ].join('\n'));
  assert.deepEqual(codes(data), ['bad-timing','nonpositive-duration','nonpositive-duration']);
});
test('detects nested overlaps in out-of-order cues, but not touching edges', () => {
  const data = inspect([
    cue(1,'00:00:02,000','00:00:03,000'),
    cue(2,'00:00:00,000','00:00:09,000'),
    cue(3,'00:00:04,000','00:00:05,000'),
    cue(4,'00:00:09,000','00:00:10,000')
  ].join('\n'));
  assert.equal(codes(data).filter(x => x === 'overlap').length, 2);
  assert.ok(codes(data).includes('out-of-order'));
  assert.ok(data.issues.some(x=>x.code==='overlap' && x.line===2));
});
test('empty markup is flagged, while an intentional numeric caption is valid', () => {
  const data = inspect(cue(1,'00:00:00,000','00:00:02,000','<i>&nbsp;</i>') + '\n' +
    cue(2,'00:00:02,000','00:00:03,000','2026'));
  assert.deepEqual(codes(data), ['empty-caption']);
  assert.deepEqual(codes(inspect(' \r\n ')), ['empty-file']);
});
test('recovers after a malformed block and after a missing blank line', () => {
  const data = inspect('Bad line\n\n' + one + cue(2,'00:00:03,000','00:00:04,000'));
  assert.equal(data.cues, 2);
  assert.deepEqual(codes(data), ['missing-timing','missing-separator']);
});
test('dot milliseconds are a warning, supported coordinate suffix is permitted', () => {
  const data = inspect(cue(1,'00:00:00.000','00:00:02,000 X1:10 X2:20 Y1:30 Y2:40'));
  assert.deepEqual(codes(data), ['decimal-point']);
});
test('preserves both total issue count and detail cap', () => {
  const data = inspect(Array.from({length:200}, (_,i)=>cue(i+1,'00:00:00,000','00:00:00,000')).join('\n'));
  assert.equal(data.errors, 200);
  assert.equal(data.issues.length, 150);
  assert.equal(data.suppressed, 50);
});
test('per-file size limit applies before decode', () => {
  assert.deepEqual(codes(inspectBytes(new Uint8Array(maxBytes + 1))), ['encoding']);
});

test('all four languages cover the same UI and diagnostic templates', () => {
  assert.deepEqual(Object.keys(SrtLocale), ['en', 'zh-CN', 'ja', 'ko']);
  const placeholders = template => (template.match(/\{\w+\}/g) ?? []).sort();
  for (const messages of Object.values(SrtLocale)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(SrtLocale.en).sort());
    for (const [key, reference] of Object.entries(SrtLocale.en)) {
      assert.deepEqual(placeholders(messages[key]), placeholders(reference), key);
    }
  }
  assert.equal(srtText('unsupported', 'heading'), 'SRT Checker');
});

test('translates retained issue data without changing issue codes or counts', () => {
  const report = inspect(cue(1, '00:00:00,000', '00:00:04,000') + '\n' +
    cue(2, '00:00:01,000', '00:00:02,000') + '\n' +
    cue(3, '00:00:08,000', '00:00:07,000'));
  const overlap = report.issues.find(issue => issue.code === 'overlap');
  assert.deepEqual(overlap.values, { otherLine: 2, ms: 1000 });
  const reversed = report.issues.find(issue => issue.code === 'nonpositive-duration');
  assert.equal(reversed.messageKey, 'reversedDuration');
  const invalidEncoding = inspectBytes(Uint8Array.of(0xff, 0x81));
  assert.equal(invalidEncoding.issues[0].messageKey, 'invalidUtf8');
  assert.equal(invalidEncoding.encodingQualifier.key, 'unknownEncoding');
  for (const language of Object.keys(SrtLocale)) {
    assert.match(srtText(language, overlap.messageKey, overlap.values), /1000 ms/);
    assert.notEqual(srtText(language, invalidEncoding.issues[0].messageKey), 'invalidUtf8');
  }
});
