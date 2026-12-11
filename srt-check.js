(function (root) {
  'use strict';
  const maxBytes = 20 * 1024 * 1024;
  const legacy = { gb18030: 'GB18030', big5: 'Big5', shift_jis: 'Shift_JIS', 'windows-1252': 'Windows-1252' };
  const stamp = /^(\d{2,}):(\d{2}):(\d{2})([,.])(\d{3})$/;

  function decode(bytes, encoding = 'auto') {
    let label = 'utf-8', display = 'UTF-8', offset = 0, encodingQualifier;
    const has = (...prefix) => prefix.every((value, i) => bytes[i] === value);
    if (has(0, 0, 254, 255) || has(255, 254, 0, 0)) return { error: '检测到 UTF-32；请先转换为 UTF-8。', messageKey: 'utf32' };
    if (has(239, 187, 191)) { display = 'UTF-8 BOM'; offset = 3; }
    else if (has(255, 254)) { label = 'utf-16le'; display = 'UTF-16 LE BOM'; offset = 2; }
    else if (has(254, 255)) { label = 'utf-16be'; display = 'UTF-16 BE BOM'; offset = 2; }
    else if (Object.hasOwn(legacy, encoding)) {
      label = encoding;
      encodingQualifier = { key: 'manualEncoding', name: legacy[encoding] };
      display = legacy[encoding] + '（手动指定）';
    }
    else {
      // The header contains ASCII digits and punctuation even in multilingual files.
      let even = 0, odd = 0;
      for (let i = 0; i + 1 < Math.min(256, bytes.length); i += 2) {
        even += Number(bytes[i] === 0 && bytes[i + 1] >= 32 && bytes[i + 1] <= 126);
        odd += Number(bytes[i + 1] === 0 && bytes[i] >= 32 && bytes[i] <= 126);
      }
      if (Math.max(even, odd) >= 8 && Math.max(even, odd) > 4 * Math.min(even, odd)) {
        label = odd > even ? 'utf-16le' : 'utf-16be';
        encodingQualifier = { key: 'guessedEncoding', name: odd > even ? 'UTF-16 LE' : 'UTF-16 BE' };
        display = encodingQualifier.name + '（无 BOM，推测）';
      }
    }
    try {
      const text = new TextDecoder(label, { fatal: true, ignoreBOM: true }).decode(bytes.subarray(offset));
      if (text.includes('\0')) return { error: '解码后含 NUL 字符；可能是编码不匹配或文件损坏。', messageKey: 'nul' };
      return { text, encoding: display, ...(encodingQualifier && { encodingQualifier }) };
    } catch {
      if (label === 'utf-8' && !offset) return {
        error: '不是有效的 UTF-8，无法可靠识别原编码。请指定原编码重试，或转为 UTF-8。', messageKey: 'invalidUtf8'
      };
      return {
        error: '无法按 ' + display + ' 解码；请核对原始编码。', messageKey: 'decodeFailure',
        values: { encoding: encodingQualifier?.name ?? display }
      };
    }
  }

  function time(raw) {
    const m = stamp.exec(raw);
    if (!m || +m[2] > 59 || +m[3] > 59) return null;
    const ms = (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000 + +m[5];
    return Number.isSafeInteger(ms) ? { ms, dot: m[4] === '.' } : null;
  }

  const index = line => /^\d+$/.test(line.trim());
  const blank = line => line.trim() === '';
  const timingLike = line => /^\s*\d{2,}:\S*\s*-->/.test(line ?? '');

  function inspect(text) {
    const issues = [], intervals = [];
    const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    let cues = 0, errors = 0, warnings = 0, suppressed = 0, previousStart = -1;
    const add = (severity, code, line, message, messageKey = code, values) => {
      if (severity === 'error') errors++; else warnings++;
      if (issues.length < 150) issues.push({ severity, code, line, message, messageKey, ...(values && { values }) }); else suppressed++;
    };
    if (text.includes('\uFFFD')) add('warning', 'replacement-character', 0, '含替代字符 �；可能在早期处理过程中已有字符丢失。');
    let i = 0;
    while (i < lines.length) {
      if (blank(lines[i])) { i++; continue; }
      const first = i, hasIndex = index(lines[i]), row = i + Number(hasIndex);
      if (!lines[row]?.includes('-->')) {
        add('error', 'missing-timing', row < lines.length && !blank(lines[row]) ? row + 1 : first + 1,
          '未找到形如 00:00:00,000 --> 00:00:01,000 的时间码行。');
        i = first + 1;
        while (i < lines.length && !blank(lines[i]) && !timingLike(lines[i]) && !(index(lines[i]) && timingLike(lines[i + 1]))) i++;
        continue;
      }
      cues++;
      if (!hasIndex) add('warning', 'missing-index', first + 1, '没有数字序号，部分播放器可能不兼容。');
      const parts = /^(\S+)\s*-->\s*(\S+)(.*)$/.exec(lines[row].trim());
      const start = parts && time(parts[1]), end = parts && time(parts[2]);
      if (!start || !end) {
        add('error', 'bad-timing', row + 1, '时间码无效：分钟和秒应在 00–59，毫秒应为三位。');
      } else {
        if (start.dot || end.dot) add('warning', 'decimal-point', row + 1, '毫秒用了小数点；标准 SRT 使用逗号。');
        if (parts[3].trim() && !/^(?:\s+(?:X1|X2|Y1|Y2):\d+)+\s*$/.test(parts[3]))
          add('warning', 'timing-suffix', row + 1, '时间码后有非标准附加内容。');
        if (end.ms <= start.ms) {
          const zero = end.ms === start.ms;
          add('error', 'nonpositive-duration', row + 1, zero ? '字幕持续时间为零。' : '结束时间早于开始时间。',
            zero ? 'zeroDuration' : 'reversedDuration');
        } else {
          if (start.ms < previousStart) add('warning', 'out-of-order', row + 1, '开始时间早于上一条有效字幕。');
          previousStart = start.ms;
          intervals.push({ start: start.ms, end: end.ms, line: row + 1 });
        }
      }
      i = row + 1;
      let hasText = false;
      while (i < lines.length && !blank(lines[i])) {
        if (index(lines[i]) && timingLike(lines[i + 1])) {
          add('warning', 'missing-separator', i + 1, '与上一条字幕之间缺少空行。');
          break;
        }
        if (lines[i].replace(/<\/?(?:i|b|u|s|font)(?:\s[^<>]*)?>|<br\s*\/?>|&nbsp;|&#(?:160|x[aA]0);|[\u200B-\u200D\u2060\uFEFF]/gi, '').trim()) hasText = true;
        i++;
      }
      if (!hasText) add('error', 'empty-caption', row + 1, '没有可见的字幕正文。');
    }
    if (!cues && !errors) add('error', 'empty-file', 0, '文件中没有字幕条目。');
    intervals.sort((a, b) => a.start - b.start || a.line - b.line);
    let furthest;
    for (const current of intervals) {
      if (furthest && current.start < furthest.end) {
        const ms = Math.min(current.end, furthest.end) - current.start;
        add('warning', 'overlap', current.line, '与第 ' + furthest.line + ' 行的字幕重叠 ' + ms + ' ms；请核对是否有意叠放。',
          'overlap', { otherLine: furthest.line, ms });
      }
      if (!furthest || current.end > furthest.end) furthest = current;
    }
    issues.sort((a, b) => a.line - b.line);
    return { cues, errors, warnings, issues, suppressed };
  }

  function inspectBytes(bytes, encoding = 'auto') {
    const decoded = bytes.length > maxBytes
      ? { error: '文件超过 20 MiB；请拆分后重试。', messageKey: 'tooLarge' }
      : decode(bytes, encoding);
    if (decoded.error) return {
      encoding: '无法确认', encodingQualifier: { key: 'unknownEncoding' }, cues: 0, errors: 1, warnings: 0, suppressed: 0,
      issues: [{ severity: 'error', code: 'encoding', line: 0, message: decoded.error,
        messageKey: decoded.messageKey, ...(decoded.values && { values: decoded.values }) }]
    };
    return { encoding: decoded.encoding, ...(decoded.encodingQualifier && { encodingQualifier: decoded.encodingQualifier }),
      ...inspect(decoded.text) };
  }
  const api = { decode, inspect, inspectBytes, maxBytes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SrtCheck = api;
})(globalThis);
