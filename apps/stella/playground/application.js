'use strict';

const $ = id => document.getElementById(id);
const curriculum = JSON.parse($('curriculum').textContent);
const workerSource = JSON.parse($('worker-source').textContent);
const maximumBytes = 32 * 1024;
const encoder = new TextEncoder();
const code = $('code');
const drafts = new Map();
const solved = new Set();
const previous = new Map();
const storageKey = 'stella-practice-1';
let current = 0;
let sequence = 0;
let worker;
let active;
let timer;

const exercise = () => curriculum[current];

function storable(text) {
  return typeof text === 'string' && text.length <= maximumBytes && encoder.encode(text).length <= maximumBytes;
}

try {
  const packed = localStorage.getItem(storageKey);
  if (packed && packed.length <= 6 * maximumBytes * curriculum.length + 4096) {
    const saved = JSON.parse(packed);
    for (const [index, task] of curriculum.entries()) {
      if (storable(saved.drafts?.[task.id])) drafts.set(task.id, saved.drafts[task.id]);
      if (Array.isArray(saved.solved) && saved.solved.includes(task.id)) solved.add(task.id);
      if (task.id === saved.current) current = index;
    }
  }
} catch {
  // The downloaded HTML remains usable when file-origin storage is unavailable.
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      drafts: Object.fromEntries(drafts), solved: [...solved], current: exercise().id,
    }));
  } catch {
    // The active draft is still available for download.
  }
}

function button(label, action, className) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.className = className;
  node.addEventListener('click', action);
  return node;
}

function status(message, passed = false) {
  $('status').textContent = message;
  $('status').classList.toggle('success', passed);
}

function markCatalog() {
  const list = $('exercises');
  for (const [index, item] of curriculum.entries()) {
    let entry = list.children[index];
    if (!entry) {
      entry = button('', () => open(index), 'exercise');
      const badge = document.createElement('span');
      badge.className = 'exercise-index';
      badge.setAttribute('aria-hidden', 'true');
      const copy = document.createElement('span');
      const title = document.createElement('span');
      title.className = 'exercise-title';
      title.textContent = item.title;
      const topic = document.createElement('span');
      topic.className = 'exercise-topic';
      topic.textContent = item.topic;
      copy.append(title, topic);
      entry.append(badge, copy);
      list.append(entry);
    }
    const done = solved.has(item.id);
    entry.firstElementChild.textContent = done ? '✓' : String(index + 1);
    entry.classList.toggle('solved', done);
    entry.setAttribute('aria-label', item.title + (done ? ', проверено' : ''));
    entry.setAttribute('aria-current', index === current ? 'true' : 'false');
  }
  $('progress').textContent = solved.size + ' из ' + curriculum.length;
  $('progress-bar').max = curriculum.length;
  $('progress-bar').value = solved.size;
}

function regenerateLines() {
  const count = code.value.slice(0, maximumBytes).split('\n').length;
  $('gutter').textContent = Array.from({length: count}, (_, index) => String(index + 1)).join('\n');
  $('gutter').scrollTop = code.scrollTop;
}

function clearResults() {
  $('cases').replaceChildren();
  $('diagnostics').replaceChildren();
  $('next').hidden = true;
}

function stopWorker() {
  if (active) clearTimeout(active.deadline);
  active = undefined;
  worker?.terminate();
  worker = undefined;
}

function startWorker() {
  const url = URL.createObjectURL(new Blob([workerSource], {type:'text/javascript'}));
  try {
    const instance = new Worker(url);
    instance.addEventListener('message', event => show(event.data, instance));
    instance.addEventListener('error', () => {
      if (worker === instance) {
        stopWorker();
        status('Проверку не удалось запустить. Попробуй снова или открой файл в другом современном браузере.');
      }
    });
    return instance;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function submit(run) {
  clearTimeout(timer);
  if (!storable(code.value)) {
    stopWorker();
    clearResults();
    status('Вставь код короче 32 КиБ.');
    return;
  }
  if (active) stopWorker();
  const id = ++sequence;
  try {
    worker ??= startWorker();
    active = {id, run, task:exercise().id, deadline:setTimeout(() => {
      if (active?.id !== id) return;
      stopWorker();
      status('Проверка заняла слишком много времени. Упрости выражение и попробуй снова.');
    }, 5000)};
    status(run ? 'Проверяю примеры…' : 'Проверяю типы…');
    worker.postMessage({id, task:exercise().id, text:code.value, run});
  } catch {
    stopWorker();
    status('Фоновая проверка недоступна в этом браузере.');
  }
}

function edited() {
  clearTimeout(timer);
  if (active) stopWorker();
  const text = code.value;
  if (storable(text)) drafts.set(exercise().id, text);
  clearResults();
  status('Код изменился.');
  regenerateLines();
  save();
  timer = setTimeout(() => submit(false), 350);
}

function open(index) {
  if (!curriculum[index]) return;
  current = index;
  const task = exercise();
  $('task-title').textContent = task.title;
  $('task-topic').textContent = task.topic;
  $('task-body').textContent = task.task;
  $('filename').textContent = task.id + '.stella';
  $('hint-text').textContent = task.hint;
  $('solution-code').textContent = task.solution;
  $('hint').open = false;
  $('solution').open = false;
  $('undo').hidden = !previous.has(task.id);
  code.value = drafts.get(task.id) ?? task.starter;
  markCatalog();
  edited();
}

function replace(text) {
  previous.set(exercise().id, code.value);
  $('undo').hidden = false;
  code.value = text;
  code.focus();
  edited();
}

function jump(line, character) {
  const lines = code.value.split('\n');
  if (!Number.isInteger(line) || line < 0 || line >= lines.length) return;
  const start = lines.slice(0, line).reduce((sum, item) => sum + item.length + 1, 0);
  const position = start + Math.max(0, Math.min(Number(character) || 0, lines[line].length));
  code.focus();
  code.setSelectionRange(position, Math.min(position + 1, start + lines[line].length));
  const lineHeight = parseFloat(getComputedStyle(code).lineHeight);
  code.scrollTop = Math.max(0, line * lineHeight - code.clientHeight / 3);
  $('gutter').scrollTop = code.scrollTop;
}

function diagnostic(item) {
  const entry = document.createElement('li');
  entry.className = 'diagnostic';
  const label = item.severity === 'warning' ? 'Предупреждение' : 'Ошибка';
  entry.append(button(label + ' · строка ' + (item.line + 1), () => jump(item.line, item.character), 'at'));
  if (item.explanation) {
    const summary = document.createElement('p');
    summary.textContent = item.explanation;
    entry.append(summary);
  }
  const detail = document.createElement('p');
  detail.textContent = item.message;
  entry.append(detail);
  return entry;
}

function outcome(item) {
  const entry = document.createElement('li');
  entry.className = 'case ' + (item.passed ? 'ok' : 'bad');
  const label = document.createElement('span');
  label.className = 'case-value';
  const input = Array.isArray(item.input) ? item.input.join(', ') : item.input;
  label.textContent = (item.passed ? '✓ ' : '× ') + 'main(' + input + ') → ' + item.expected;
  entry.append(label);
  if (!item.passed) {
    const message = document.createElement('p');
    message.textContent = item.error ?? 'Получено ' + item.actual + '.';
    entry.append(message);
  }
  return entry;
}

function show(message, sender) {
  if (sender !== worker || !active || message?.id !== active.id || active.task !== exercise().id) return;
  const {run} = active;
  clearTimeout(active.deadline);
  active = undefined;
  clearResults();
  if (message.error) {
    status(message.error);
    return;
  }
  $('diagnostics').append(...message.diagnostics.map(diagnostic));
  if (message.hasErrors) {
    status('Исправь ошибки в коде.' + (message.hiddenDiagnostics ? ' Скрыто сообщений: ' + message.hiddenDiagnostics + '.' : ''));
    return;
  }
  if (!run) {
    status('Ошибок типов не найдено. Проверь примеры.');
    return;
  }
  const passed = message.results.filter(item => item.passed).length;
  const complete = passed === exercise().cases.length;
  $('cases').append(...message.results.map(outcome));
  status('Пройдено ' + passed + ' из ' + exercise().cases.length + '.', complete);
  if (complete) {
    solved.add(exercise().id);
    $('next').hidden = current === curriculum.length - 1;
    markCatalog();
    save();
  }
}

code.addEventListener('input', edited);
code.addEventListener('scroll', () => { $('gutter').scrollTop = code.scrollTop; });
code.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    submit(true);
  }
});
$('run').addEventListener('click', () => submit(true));
$('reset').addEventListener('click', () => replace(exercise().starter));
$('apply-solution').addEventListener('click', () => replace(exercise().solution));
$('undo').addEventListener('click', () => {
  const task = exercise();
  if (!previous.has(task.id)) return;
  code.value = previous.get(task.id);
  previous.delete(task.id);
  $('undo').hidden = true;
  code.focus();
  edited();
});
$('next').addEventListener('click', () => { open(current + 1); code.focus(); });
$('download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([code.value], {type:'text/plain;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = exercise().id + '.stella';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
window.addEventListener('pageshow', event => { if (event.persisted) edited(); });
window.addEventListener('pagehide', () => { clearTimeout(timer); stopWorker(); save(); });
open(current);
