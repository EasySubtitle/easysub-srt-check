'use strict';
const get = id => document.getElementById(id);
const drop = get('drop'), fileInput = get('files'), encoding = get('encoding');
const recheck = get('recheck'), sample = get('sample'), status = get('status'), results = get('results');
const languageSelect = get('language');
const translatedNodes = document.querySelectorAll('[data-i18n]');
const url = new URL(location.href);
let language = url.searchParams.get('lang');
if (!Object.hasOwn(SrtLocale, language)) language = 'en';
const text = (key, values) => srtText(language, key, values);

let files = [], skipped = 0, excluded = 0, revision = 0;
let reports = [], statusKey = 'waiting', statusValues = {};

function showStatus() {
  const omitted = statusKey === 'noFiles' || statusKey === 'complete'
    ? (skipped ? text('skipped', { count: skipped }) : '') +
      (excluded ? text('excluded', { count: excluded }) : '')
    : '';
  status.textContent = text(statusKey, statusValues) + omitted;
}

function setStatus(key, values = {}) {
  statusKey = key;
  statusValues = values;
  showStatus();
}

function render(name, report, open = results.childElementCount < 3) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const label = report.encodingQualifier
    ? text(report.encodingQualifier.key, report.encodingQualifier)
    : report.encoding;
  summary.textContent = [
    name, label, text('cues', { count: report.cues }),
    report.errors || report.warnings ? text('issueTotals', report) : text('clean')
  ].join(' · ');
  details.append(summary);
  if (report.issues.length) {
    const list = document.createElement('ul');
    for (const issue of report.issues) {
      const row = document.createElement('li');
      row.className = 'issue-' + issue.severity;
      row.textContent = text(issue.severity) + ' · ' +
        (issue.line ? text('line', issue) : '') + text(issue.messageKey, issue.values);
      list.append(row);
    }
    details.append(list);
    details.open = open;
  }
  if (report.suppressed) {
    const note = document.createElement('p');
    note.textContent = text('suppressed', { count: report.suppressed });
    details.append(note);
  }
  results.append(details);
}

function renderLanguage() {
  document.documentElement.lang = language;
  document.title = text('title');
  languageSelect.value = language;
  for (const node of translatedNodes) node.textContent = text(node.dataset.i18n);
  const open = Array.from(results.children, details => details.open);
  results.replaceChildren();
  reports.forEach(({ name, report }, index) => render(name, report, open[index]));
  showStatus();
}

languageSelect.addEventListener('change', () => {
  language = languageSelect.value;
  if (url.protocol === 'https:' || url.protocol === 'http:') {
    if (language === 'en') url.searchParams.delete('lang');
    else url.searchParams.set('lang', language);
    history.replaceState(null, '', url);
  }
  renderLanguage();
});
renderLanguage();

async function run() {
  const id = ++revision;
  const selection = files;
  const choice = encoding.value;
  reports = [];
  results.replaceChildren();
  recheck.disabled = !selection.length;
  if (!selection.length) { setStatus('noFiles'); return; }
  setStatus('scanning', { count: selection.length });
  let totalErrors = 0, totalWarnings = 0, passed = 0;
  for (const file of selection) {
    let report;
    try {
      report = file.size > SrtCheck.maxBytes
        ? unreadReport('tooLarge')
        : SrtCheck.inspectBytes(new Uint8Array(await file.arrayBuffer()), choice);
    } catch {
      report = unreadReport('readFailure');
    }
    if (id !== revision) return;
    reports.push({ name: file.name, report });
    render(file.name, report);
    totalErrors += report.errors;
    totalWarnings += report.warnings;
    passed += Number(!report.errors && !report.warnings);
  }
  setStatus('complete', { count: selection.length, passed, errors: totalErrors, warnings: totalWarnings });
}

function unreadReport(messageKey) {
  return {
    encodingQualifier: { key: 'notRead' }, cues: 0, errors: 1, warnings: 0, suppressed: 0,
    issues: [{ severity: 'error', line: 0, messageKey }]
  };
}

function useFiles(list) {
  const all = Array.from(list), srt = all.filter(file => /\.srt$/i.test(file.name));
  files = srt.slice(0, 100);
  skipped = all.length - srt.length;
  excluded = srt.length - files.length;
  void run();
}
fileInput.addEventListener('change', () => {
  useFiles(fileInput.files);
  fileInput.value = '';
});
drop.addEventListener('dragover', event => { event.preventDefault(); drop.classList.add('active'); });
drop.addEventListener('dragleave', () => drop.classList.remove('active'));
drop.addEventListener('drop', event => {
  event.preventDefault();
  drop.classList.remove('active');
  useFiles(event.dataTransfer.files);
});
recheck.addEventListener('click', () => void run());
sample.addEventListener('click', () => {
  encoding.value = 'auto';
  useFiles([
    new File(['1\n00:00:00,000 --> 00:00:01,000\nおはようございます。\n\n2\n00:00:01,000 --> 00:00:02,000\nGood morning.\n'], 'valid-sample.srt'),
    new File(['1\n00:00:00,000 --> 00:00:03,000\nOverlap example.\n\n2\n00:00:02,000 --> 00:00:04,000\n<i> </i>\n\n3\n00:00:08,000 --> 00:00:07,000\nThe end time is earlier than the start.\n'], 'timing-sample.srt'),
    new File([Uint8Array.of(0x81, 0xff, 0x81)], 'encoding-sample.srt')
  ]);
});
