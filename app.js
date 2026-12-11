'use strict';
const get = id => document.getElementById(id);
const drop = get('drop'), fileInput = get('files'), encoding = get('encoding');
const recheck = get('recheck'), sample = get('sample'), status = get('status'), results = get('results');
let files = [], skipped = 0, excluded = 0, revision = 0;

function render(name, report) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = name + ' · ' + report.encoding + ' · ' + report.cues + ' 条 · ' +
    (report.errors || report.warnings ? report.errors + ' 错误 / ' + report.warnings + ' 提醒' : '未发现问题');
  details.append(summary);
  if (report.issues.length) {
    const list = document.createElement('ul');
    for (const issue of report.issues) {
      const row = document.createElement('li');
      row.className = 'issue-' + issue.severity;
      row.textContent = (issue.severity === 'error' ? '错误' : '提醒') + ' · ' +
        (issue.line ? '第 ' + issue.line + ' 行：' : '') + issue.message;
      list.append(row);
    }
    details.append(list);
    details.open = results.childElementCount < 3;
  }
  if (report.suppressed) {
    const note = document.createElement('p');
    note.textContent = '为保持页面流畅，另有 ' + report.suppressed + ' 个问题未展开。';
    details.append(note);
  }
  results.append(details);
}

async function run() {
  const id = ++revision;
  const selection = files;
  const choice = encoding.value;
  const omitted = (skipped ? ' 已跳过 ' + skipped + ' 个非 SRT 文件。' : '') +
    (excluded ? ' 另有 ' + excluded + ' 个 SRT 超出本批上限，未检查。' : '');
  results.replaceChildren();
  recheck.disabled = !selection.length;
  if (!selection.length) { status.textContent = '未选择 SRT 文件。' + omitted; return; }
  status.textContent = '正在本地检查 ' + selection.length + ' 个文件…';
  let totalErrors = 0, totalWarnings = 0, passed = 0;
  for (const file of selection) {
    let report;
    try {
      if (file.size > SrtCheck.maxBytes) throw new Error('too-large');
      report = SrtCheck.inspectBytes(new Uint8Array(await file.arrayBuffer()), choice);
    } catch (error) {
      report = { encoding: '未读取', cues: 0, errors: 1, warnings: 0, suppressed: 0, issues: [{
        severity: 'error', line: 0, message: error.message === 'too-large' ? '文件超过 20 MiB；请拆分后重试。' : '无法读取文件；请重新选择。'
      }] };
    }
    if (id !== revision) return;
    render(file.name, report);
    totalErrors += report.errors;
    totalWarnings += report.warnings;
    passed += Number(!report.errors && !report.warnings);
  }
  status.textContent = '已检查 ' + selection.length + ' 个文件；' + passed + ' 个未发现问题，' +
    totalErrors + ' 个错误，' + totalWarnings + ' 条提醒。' + omitted;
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
    new File(['1\n00:00:00,000 --> 00:00:01,000\nおはようございます。\n\n2\n00:00:01,000 --> 00:00:02,000\nGood morning.\n'], '通过样例.srt'),
    new File(['1\n00:00:00,000 --> 00:00:03,000\n这是非露骨示例。\n\n2\n00:00:02,000 --> 00:00:04,000\n<i> </i>\n\n3\n00:00:08,000 --> 00:00:07,000\n这里结束早于开始。\n'], '时间码问题样例.srt'),
    new File([Uint8Array.of(0x81, 0xff, 0x81)], '编码问题样例.srt')
  ]);
});
