# EasySub SRT Checker

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

Check multiple SRT subtitle files before delivery. The checker runs entirely in your browser, with no sign-in, uploads, or changes to the original files.

## Quick start

1. Open the [online checker](https://easysubtitle.github.io/easysub-srt-check/).
2. Select or drag in up to 100 `.srt` files, up to 20 MiB each.
3. Review each file's encoding, cue count, and issues with line numbers.

The interface defaults to English. Use **Language** to switch to Simplified Chinese, Japanese, or Korean. Click **Try sample files** to try the demo. To work offline, download this repository and open `index.html` in your browser. No installation is required.

## What it checks

- Malformed timecodes, invalid minute or second values, and cues that end at or before their start time.
- Overlapping cues. A cue that starts exactly when the previous one ends does not count as an overlap.
- Empty subtitle text, cue order, and common formatting issues.
- UTF-8 and UTF-16 encoding. The checker detects UTF-16 with a byte order mark (BOM) and attempts to recognize it without one. If you know the file's legacy encoding, select GB18030, Big5, Shift_JIS, or Windows-1252 and recheck it. For mixed encodings, check one group at a time.

The checker reports structural problems. It does not edit subtitles, assess translations, or check synchronization against the audio or video. Each file shows up to 150 issue details, while the totals include every issue found.

## Tests

Run `node --test srt-check.test.cjs` in the repository with Node.js 22 or newer. The browser demo should report three files, one file with no issues, three errors, and one warning.

This repository contains the standalone checker. For manual subtitle editing, see the [EasySub Subtitle Editor](https://easyssub.com/tools/subtitle-editor/).

## License

This repository has no open-source license.
