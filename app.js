'use strict';

/* ==========================================================================
   1. Central Application State
   ========================================================================== */
const state = {
  // Inputs
  rawText: '',
  regexSource: '',
  flags: {
    i: false,
    m: false,
    s: false
  },
  filters: {
    lineView: 'all', // 'all' | 'matched' | 'unmatched'
    searchQuery: ''
  },
  sort: {
    column: 'lineNumber',
    direction: 'asc',
    type: 'auto'
  },
  columnSummary: {
    selectedKey: null
  },
  presets: {
    selectedId: null
  },
  theme: 'dark', // 'dark' | 'light'

  // Derived values
  regexError: null,
  groups: [],
  lines: [],
  counts: {
    total: 0,
    matched: 0,
    unmatched: 0,
    matchRate: 0
  },
  tableView: []
};

/* ==========================================================================
   2. DOM References & Constants
   ========================================================================== */
const ALLOWED_EXTENSIONS = new Set(['.log', '.txt', '.csv']);
const THEME_STORAGE_KEY = 'log-extractor-theme';
const INPUT_DEBOUNCE_MS = 150;
const MAX_PREVIEW_LINES = 2000;
const MAX_TABLE_ROWS = 500;

const PRESETS = [
  {
    id: 'nginx',
    name: 'Nginx / Apache Access Logs',
    regex: '^(?<ip>\\S+)\\s+\\S+\\s+\\S+\\s+\\[(?<timestamp>[^\\]]+)\\]\\s+"(?<method>GET|POST|PUT|DELETE|PATCH|HEAD)\\s+(?<endpoint>\\S+)\\s+HTTP/[\\d.]+"\\s+(?<status>\\d{3})\\s+(?<bytes>\\d+|-)',
    flags: { i: false, m: false, s: false },
    text: [
      '192.168.1.10 - - [11/Dec/2026:10:01:12 +0000] "GET /api/v1/users HTTP/1.1" 200 1420',
      '10.0.0.42 - frank [11/Dec/2026:10:01:14 +0000] "POST /api/v1/login HTTP/1.1" 401 312',
      '172.16.4.8 - - [11/Dec/2026:10:01:18 +0000] "GET /assets/app.css HTTP/2.0" 304 0',
      '192.168.1.55 - - [11/Dec/2026:10:01:21 +0000] "DELETE /api/v1/sessions/98 HTTP/1.1" 204 0',
      '# Healthcheck probe skipped by upstream balancer',
      '203.0.113.7 - - [11/Dec/2026:10:01:25 +0000] "PUT /api/v1/profile HTTP/1.1" 200 845',
      '198.51.100.23 - - [11/Dec/2026:10:01:29 +0000] "GET /api/v1/orders?page=2 HTTP/1.1" 500 519',
      '10.0.0.19 - - [11/Dec/2026:10:01:33 +0000] "PATCH /api/v1/settings HTTP/1.1" 200 612',
      'MALFORMED LINE: upstream timed out while reading response header',
      '192.168.1.10 - - [11/Dec/2026:10:01:40 +0000] "GET /favicon.ico HTTP/1.1" 404 198',
      '172.16.4.12 - - [11/Dec/2026:10:01:44 +0000] "POST /api/v1/checkout HTTP/1.1" 201 1024',
      '10.0.0.88 - - [11/Dec/2026:10:01:49 +0000] "GET /api/v1/metrics HTTP/1.1" 200 4096'
    ].join('\n')
  },
  {
    id: 'app-errors',
    name: 'Application Error & Stack Logs',
    regex: '^(?<date>\\d{4}-\\d{2}-\\d{2})\\s+(?<time>\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?)\\s+(?<level>INFO|WARN|ERROR|FATAL)\\s+\\[(?<service>[^\\]]+)\\]\\s+(?<message>.+)$',
    flags: { i: false, m: false, s: false },
    text: [
      '2026-12-11 10:12:01.104 INFO  [auth-service] User session initialized for uid=4821',
      '2026-12-11 10:12:02.410 WARN  [rate-limiter] Approaching threshold for key=ip:10.0.0.42',
      '2026-12-11 10:12:03.009 ERROR [db-pool] Connection timeout after 5000ms on primary-ro',
      '    at Pool.acquire (node_modules/pg-pool/index.js:214:11)',
      '    at async OrderRepo.findById (src/repos/order.js:48:18)',
      '2026-12-11 10:12:04.220 INFO  [billing-worker] Processed invoice inv_90312 in 42ms',
      '2026-12-11 10:12:05.781 ERROR [payment-gateway] Upstream 502 Bad Gateway from stripe-proxy',
      '2026-12-11 10:12:06.115 WARN  [cache-layer] Redis key eviction spike detected (1240 keys/s)',
      '2026-12-11 10:12:07.902 FATAL [queue-consumer] Unhandled rejection; draining worker',
      '--- worker restart triggered by supervisor ---',
      '2026-12-11 10:12:09.044 INFO  [queue-consumer] Worker online and subscribed to jobs.default',
      '2026-12-11 10:12:10.331 ERROR [search-indexer] Document bulk index failed: mapping conflict'
    ].join('\n')
  },
  {
    id: 'contacts',
    name: 'Unstructured Contact & URL Scraper',
    regex: '(?<name>[A-Z][a-z]+\\s+[A-Z][a-z]+)\\s*[—-]\\s*(?<email>[\\w.+-]+@[\\w.-]+\\.[a-zA-Z]{2,})\\s*\\|\\s*(?<phone>\\+?\\d[\\d\\s().-]{7,}\\d)\\s*\\|\\s*(?<url>https?://\\S+)',
    flags: { i: false, m: false, s: false },
    text: [
      'Alice Mercer - alice.mercer@example.com | +1 (415) 555-0142 | https://alicemercer.dev',
      'Bob Tanaka — bob.tanaka@acme.io | +1-212-555-0198 | https://acme.io/team/bob',
      'Note: verify marketing opt-in before exporting CRM list',
      'Clara Novak - clara@novakstudio.co | (312) 555-0174 | http://novakstudio.co/portfolio',
      'David Okafor - d.okafor@fintech.org | +44 20 7946 0921 | https://fintech.org/people/okafor',
      'Incomplete entry: Elena Rostova (missing phone and website)',
      'Farah Haddad — farah.h@cloudops.net | +1 650 555 0119 | https://cloudops.net',
      'Gavin Brooks - gavin@brooks.design | (206) 555-0163 | https://brooks.design/work',
      'Hannah Kim - hannah.kim@datahub.ai | +1 (408) 555-0185 | https://datahub.ai/blog',
      'Internal extension only: x4412 (Facilities Desk)',
      'Ivan Petrov — ivan.petrov@secmail.org | +49 30 901820 | https://secmail.org/ivan',
      'Julia Santos - julia@santoslabs.com | (512) 555-0137 | https://santoslabs.com'
    ].join('\n')
  },
  {
    id: 'telemetry',
    name: 'Key-Value Telemetry / Sensor Output',
    regex: 'device_id=(?<device_id>[A-Za-z0-9_-]+)\\s+temp=(?<temp>-?\\d+(?:\\.\\d+)?)C\\s+humidity=(?<humidity>\\d+(?:\\.\\d+)?)%\\s+battery=(?<battery>\\d+)%',
    flags: { i: false, m: false, s: false },
    text: [
      '2026-12-11T10:00:00Z device_id=sens-north-01 temp=22.4C humidity=45.2% battery=94%',
      '2026-12-11T10:00:05Z device_id=sens-north-02 temp=21.9C humidity=47.0% battery=88%',
      '2026-12-11T10:00:10Z device_id=sens-roof-01 temp=-3.5C humidity=72.1% battery=61%',
      'HEARTBEAT gateway-west-01 uptime=99412s',
      '2026-12-11T10:00:15Z device_id=sens-vault-03 temp=18.0C humidity=38.5% battery=99%',
      '2026-12-11T10:00:20Z device_id=sens-boiler-01 temp=64.8C humidity=19.4% battery=42%',
      'WARN sens-boiler-02 calibration overdue',
      '2026-12-11T10:00:25Z device_id=sens-south-04 temp=24.1C humidity=51.8% battery=77%',
      '2026-12-11T10:00:30Z device_id=sens-south-05 temp=23.7C humidity=52.0% battery=15%',
      '2026-12-11T10:00:35Z device_id=sens-dock-01 temp=12.3C humidity=68.9% battery=83%',
      'ERR packet CRC mismatch on channel 4',
      '2026-12-11T10:00:40Z device_id=sens-lab-02 temp=20.5C humidity=41.0% battery=91%'
    ].join('\n')
  }
];

const dom = {
  themeToggle: document.getElementById('theme-toggle'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),

  inputPanel: document.getElementById('input-panel'),
  presetSelect: document.getElementById('preset-select'),
  rawInput: document.getElementById('raw-input'),
  inputGutter: document.getElementById('input-gutter'),
  inputCounter: document.getElementById('input-counter'),
  fileInput: document.getElementById('file-input'),
  uploadFileBtn: document.getElementById('upload-file-btn'),
  clearInputBtn: document.getElementById('clear-input-btn'),

  regexInput: document.getElementById('regex-input'),
  flagI: document.getElementById('flag-i'),
  flagM: document.getElementById('flag-m'),
  flagS: document.getElementById('flag-s'),
  activeFlagsDisplay: document.getElementById('active-flags-display'),
  regexError: document.getElementById('regex-error'),

  patternBreakdown: document.getElementById('pattern-breakdown'),
  breakdownList: document.getElementById('breakdownList'),
  metricTotal: document.getElementById('metric-total'),
  metricMatched: document.getElementById('metric-matched'),
  metricUnmatched: document.getElementById('metric-unmatched'),
  metricRate: document.getElementById('metric-rate'),

  livePreview: document.getElementById('live-preview'),
  previewLegend: document.getElementById('preview-legend'),
  tabAll: document.getElementById('tab-all'),
  tabMatched: document.getElementById('tab-matched'),
  tabUnmatched: document.getElementById('tab-unmatched'),
  resultsThead: document.getElementById('results-thead'),
  resultsTbody: document.getElementById('results-tbody'),
  rowCountLabel: document.getElementById('rowCountLabel'),
  tableSearch: document.getElementById('table-search'),
  columnSummarySelect: document.getElementById('columnSummarySelect'),
  columnSummaryResult: document.getElementById('columnSummaryResult'),
  exportCsvBtn: document.getElementById('export-csv'),
  exportJsonBtn: document.getElementById('export-json'),
  copyJsonBtn: document.getElementById('copyJsonBtn'),
  exportNote: document.getElementById('exportNote'),

  toastContainer: document.getElementById('toast-container')
};

/* ==========================================================================
   3. Utilities
   ========================================================================== */

/**
 * Escapes HTML special characters before inserting any user text into the DOM.
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Delays invoking fn until waitMs have elapsed since the last call.
 * @param {Function} fn
 * @param {number} waitMs
 * @returns {Function}
 */
function debounce(fn, waitMs) {
  let timerId = null;
  return function debounced(...args) {
    clearTimeout(timerId);
    timerId = setTimeout(() => {
      fn.apply(this, args);
    }, waitMs);
  };
}

/**
 * Displays a temporary toast notification with auto-dismiss.
 * @param {string} message
 * @param {'info' | 'success' | 'error'} [type='info']
 * @param {number} [durationMs=3200]
 */
function showToast(message, type = 'info', durationMs = 3200) {
  if (!dom.toastContainer) return;

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.innerHTML = escapeHtml(message);

  dom.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, durationMs);
}

/* ==========================================================================
   4. Theme Management
   ========================================================================== */

/**
 * Applies the given theme to <html> and updates the toggle button label.
 * @param {'dark' | 'light'} theme
 */
function applyTheme(theme) {
  const normalized = theme === 'light' ? 'light' : 'dark';
  state.theme = normalized;

  if (normalized === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
    if (dom.themeToggleLabel) {
      dom.themeToggleLabel.textContent = 'Dark Mode';
    }
  } else {
    document.documentElement.removeAttribute('data-theme');
    if (dom.themeToggleLabel) {
      dom.themeToggleLabel.textContent = 'Light Mode';
    }
  }

  try {
    localStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors (e.g., private browsing or restricted storage).
  }
}

/**
 * Loads persisted theme preference from localStorage (defaults to dark).
 */
function initTheme() {
  let savedTheme = 'dark';
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      savedTheme = stored;
    }
  } catch {
    savedTheme = 'dark';
  }
  applyTheme(savedTheme);
}

/**
 * Toggles between dark and light themes.
 */
function toggleTheme() {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
}

/* ==========================================================================
   5. Input Panel: Gutter, Counter, Clear, File Upload & Drag-and-Drop
   ========================================================================== */

let lastRenderedLineCount = 0;

/**
 * Splits text into lines using LF/CRLF normalization.
 * @param {string} text
 * @returns {string[]}
 */
function splitLines(text) {
  if (!text) return [];
  return text.split(/\r\n|\r|\n/);
}

/**
 * Updates the line-number gutter efficiently for large inputs.
 * Only rebuilds the text string when the total line count changes.
 * @param {string} text
 */
function updateLineGutter(text) {
  if (!dom.inputGutter) return;

  const lineCount = text === '' ? 1 : splitLines(text).length;
  if (lineCount === lastRenderedLineCount) return;

  const numbers = new Array(lineCount);
  for (let i = 0; i < lineCount; i += 1) {
    numbers[i] = i + 1;
  }
  dom.inputGutter.textContent = numbers.join('\n');
  lastRenderedLineCount = lineCount;
}

/**
 * Keeps the gutter vertical scroll aligned with the textarea.
 */
function syncGutterScroll() {
  if (!dom.inputGutter || !dom.rawInput) return;
  dom.inputGutter.scrollTop = dom.rawInput.scrollTop;
}

/**
 * Updates the live line and character counter below the textarea.
 * @param {string} text
 */
function updateInputCounter(text) {
  if (!dom.inputCounter) return;

  const lineCount = text === '' ? 0 : splitLines(text).length;
  const charCount = text.length;
  const lineLabel = lineCount === 1 ? 'line' : 'lines';
  const charLabel = charCount === 1 ? 'char' : 'chars';

  dom.inputCounter.textContent = `${lineCount.toLocaleString()} ${lineLabel} · ${charCount.toLocaleString()} ${charLabel}`;
}

/**
 * Syncs rawText into central state after debounce and runs extraction.
 */
function handleDebouncedInput() {
  state.rawText = dom.rawInput ? dom.rawInput.value : '';
  runExtraction();
}

const debouncedProcessInput = debounce(handleDebouncedInput, INPUT_DEBOUNCE_MS);

/**
 * Applies new text to the input textarea, updates UI immediately, and schedules processing.
 * @param {string} nextText
 */
function setInputText(nextText) {
  if (dom.rawInput) {
    dom.rawInput.value = nextText;
  }
  updateLineGutter(nextText);
  updateInputCounter(nextText);
  syncGutterScroll();
  debouncedProcessInput();
}

/**
 * Checks whether a file has an allowed extension (.log, .txt, .csv).
 * @param {File} file
 * @returns {boolean}
 */
function isAllowedFile(file) {
  if (!file || !file.name) return false;
  const dotIndex = file.name.lastIndexOf('.');
  if (dotIndex === -1) return false;
  const ext = file.name.slice(dotIndex).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext);
}

/**
 * Reads an uploaded or dropped file and loads its contents into the input panel.
 * @param {File} file
 */
async function loadInputFile(file) {
  if (!file) return;

  if (!isAllowedFile(file)) {
    showToast('Unsupported file type. Please use .log, .txt, or .csv.', 'error');
    return;
  }

  try {
    const content = await file.text();
    setInputText(content);
    showToast(`Loaded "${file.name}"`, 'success');
  } catch {
    showToast(`Failed to read "${file.name}".`, 'error');
  }
}

/**
 * Binds input panel events: typing, scroll sync, clear, file picker, and drag-and-drop.
 */
function bindInputEvents() {
  if (dom.rawInput) {
    dom.rawInput.addEventListener('input', () => {
      const value = dom.rawInput.value;
      updateLineGutter(value);
      updateInputCounter(value);
      debouncedProcessInput();
    });

    dom.rawInput.addEventListener('scroll', syncGutterScroll);
  }

  if (dom.clearInputBtn) {
    dom.clearInputBtn.addEventListener('click', () => {
      setInputText('');
      state.rawText = '';
      state.presets.selectedId = null;
      if (dom.presetSelect) dom.presetSelect.value = '';
      runExtraction();
      if (dom.rawInput) dom.rawInput.focus();
      showToast('Input cleared.', 'info');
    });
  }

  if (dom.uploadFileBtn && dom.fileInput) {
    dom.uploadFileBtn.addEventListener('click', () => {
      dom.fileInput.value = '';
      dom.fileInput.click();
    });

    dom.fileInput.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) loadInputFile(file);
    });
  }

  if (dom.inputPanel) {
    let dragDepth = 0;

    dom.inputPanel.addEventListener('dragenter', (event) => {
      event.preventDefault();
      dragDepth += 1;
      dom.inputPanel.classList.add('is-drag-over');
    });

    dom.inputPanel.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
    });

    dom.inputPanel.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        dom.inputPanel.classList.remove('is-drag-over');
      }
    });

    dom.inputPanel.addEventListener('drop', (event) => {
      event.preventDefault();
      dragDepth = 0;
      dom.inputPanel.classList.remove('is-drag-over');

      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) loadInputFile(file);
    });
  }
}

/* ==========================================================================
   6. Regex Engine, Presets & Minimal Rendering
   ========================================================================== */

/**
 * Builds the RegExp flags string from user toggles, always including 'd' for indices.
 * @param {{ i: boolean, m: boolean, s: boolean }} flags
 * @returns {string}
 */
function buildFlagsString(flags) {
  let str = '';
  if (flags.i) str += 'i';
  if (flags.m) str += 'm';
  if (flags.s) str += 's';
  str += 'd';
  return str;
}

/**
 * Updates the flag toggle buttons and active flags display in the UI.
 */
function syncFlagButtonsUI() {
  if (dom.flagI) dom.flagI.setAttribute('aria-pressed', String(state.flags.i));
  if (dom.flagM) dom.flagM.setAttribute('aria-pressed', String(state.flags.m));
  if (dom.flagS) dom.flagS.setAttribute('aria-pressed', String(state.flags.s));
  if (dom.activeFlagsDisplay) {
    dom.activeFlagsDisplay.textContent = buildFlagsString(state.flags);
  }
}

/**
 * Extracts capturing group metadata (named and unnamed) in order from a regex pattern.
 * Respects escaped characters and character classes [...].
 * @param {string} pattern
 * @returns {Array<{ key: string, label: string, colorIndex: number, groupIndex: number }>}
 */
function extractGroupDefinitions(pattern) {
  const defs = [];
  let inCharClass = false;
  let captureIndex = 0;

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];

    if (ch === '\\') {
      i += 1;
      continue;
    }

    if (ch === '[' && !inCharClass) {
      inCharClass = true;
      continue;
    }

    if (ch === ']' && inCharClass) {
      inCharClass = false;
      continue;
    }

    if (inCharClass || ch !== '(') continue;

    // Ignore non-capturing, lookahead, and lookbehind groups
    if (pattern[i + 1] === '?') {
      if (pattern[i + 2] === '<' && pattern[i + 3] !== '=' && pattern[i + 3] !== '!') {
        const closeIdx = pattern.indexOf('>', i + 3);
        if (closeIdx !== -1) {
          const name = pattern.slice(i + 3, closeIdx);
          captureIndex += 1;
          defs.push({
            key: name,
            label: name,
            colorIndex: ((captureIndex - 1) % 8) + 1,
            groupIndex: captureIndex
          });
          i = closeIdx;
        }
      }
      continue;
    }

    captureIndex += 1;
    defs.push({
      key: `group${captureIndex}`,
      label: `Group ${captureIndex}`,
      colorIndex: ((captureIndex - 1) % 8) + 1,
      groupIndex: captureIndex
    });
  }

  return defs;
}

/**
 * Runs line-by-line regex extraction against state.rawText and updates derived state.
 */
function runExtraction() {
  const rawLines = state.rawText === '' ? [] : splitLines(state.rawText);
  const pattern = state.regexSource;

  state.regexError = null;

  if (!pattern) {
    state.groups = [];
    state.lines = rawLines.map((text, idx) => ({
      lineNumber: idx + 1,
      text,
      matched: false,
      groups: {},
      indices: {},
      matchRange: null
    }));
    state.counts = {
      total: rawLines.length,
      matched: 0,
      unmatched: rawLines.length,
      matchRate: 0
    };
    state.tableView = [];
    renderExtractionResults();
    return;
  }

  let compiled = null;
  try {
    compiled = new RegExp(pattern, buildFlagsString(state.flags));
  } catch (err) {
    state.regexError = err && err.message ? err.message : 'Invalid regular expression';
    state.groups = [];
    state.lines = rawLines.map((text, idx) => ({
      lineNumber: idx + 1,
      text,
      matched: false,
      groups: {},
      indices: {},
      matchRange: null
    }));
    state.counts = {
      total: rawLines.length,
      matched: 0,
      unmatched: rawLines.length,
      matchRate: 0
    };
    state.tableView = [];
    renderExtractionResults();
    return;
  }

  const groupDefs = extractGroupDefinitions(pattern);
  const useSyntheticMatch = groupDefs.length === 0;

  state.groups = useSyntheticMatch
    ? [{ key: 'match', label: 'Match', colorIndex: 1 }]
    : groupDefs.map(({ key, label, colorIndex }) => ({ key, label, colorIndex }));

  let matchedCount = 0;
  const parsedLines = new Array(rawLines.length);

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineText = rawLines[i];
    compiled.lastIndex = 0;
    const match = compiled.exec(lineText);

    // Treat zero-length matches as unmatched (e.g., "a*" must yield 0 matched)
    if (match && match[0].length > 0) {
      matchedCount += 1;
      const groupsObj = {};
      const indicesObj = {};

      const matchRange = (match.indices && match.indices[0])
        ? match.indices[0]
        : [match.index, match.index + match[0].length];

      if (useSyntheticMatch) {
        groupsObj.match = match[0];
        indicesObj.match = matchRange;
      } else {
        for (let g = 0; g < groupDefs.length; g += 1) {
          const def = groupDefs[g];
          const value = match[def.groupIndex] !== undefined ? match[def.groupIndex] : '';
          groupsObj[def.key] = value;

          if (match.indices && match.indices[def.groupIndex]) {
            indicesObj[def.key] = match.indices[def.groupIndex];
          } else {
            indicesObj[def.key] = null;
          }
        }
      }

      parsedLines[i] = {
        lineNumber: i + 1,
        text: lineText,
        matched: true,
        groups: groupsObj,
        indices: indicesObj,
        matchRange
      };
    } else {
      parsedLines[i] = {
        lineNumber: i + 1,
        text: lineText,
        matched: false,
        groups: {},
        indices: {},
        matchRange: null
      };
    }
  }

  const total = rawLines.length;
  const unmatched = total - matchedCount;
  const matchRate = total > 0 ? (matchedCount / total) * 100 : 0;

  state.lines = parsedLines;
  state.counts = {
    total,
    matched: matchedCount,
    unmatched,
    matchRate
  };

  renderExtractionResults();
}

/**
 * Highlights a single line by character position so nested/overlapping groups
 * paint cleanly with the innermost group winning. Every segment is HTML-escaped.
 * @param {{ text: string, matched: boolean, indices: Object, matchRange: number[] | null }} line
 * @returns {string}
 */
function renderHighlightedLine(line) {
  const text = line.text;
  if (!text) return '';
  if (!line.matched) return escapeHtml(text);

  const len = text.length;
  // 0 = plain, -1 = full match subtle highlight, 1..8 = group colorIndex
  const paint = new Int8Array(len);

  if (line.matchRange && line.matchRange.length === 2) {
    const start = Math.max(0, line.matchRange[0]);
    const end = Math.min(len, line.matchRange[1]);
    for (let i = start; i < end; i += 1) {
      paint[i] = -1;
    }
  }

  // Sort groups by span length descending so outermost paints first and innermost wins
  const spans = [];
  for (let g = 0; g < state.groups.length; g += 1) {
    const group = state.groups[g];
    const range = line.indices[group.key];
    if (range && range.length === 2 && range[1] > range[0]) {
      spans.push({
        start: Math.max(0, range[0]),
        end: Math.min(len, range[1]),
        colorIndex: group.colorIndex
      });
    }
  }

  spans.sort((a, b) => (b.end - b.start) - (a.end - a.start));

  for (let s = 0; s < spans.length; s += 1) {
    const span = spans[s];
    for (let i = span.start; i < span.end; i += 1) {
      paint[i] = span.colorIndex;
    }
  }

  let html = '';
  let runStart = 0;
  let currentVal = paint[0];

  for (let i = 1; i <= len; i += 1) {
    if (i === len || paint[i] !== currentVal) {
      const segment = escapeHtml(text.slice(runStart, i));
      if (currentVal === 0) {
        html += segment;
      } else if (currentVal === -1) {
        html += `<mark class="hl-match">${segment}</mark>`;
      } else {
        html += `<mark class="hl-group-${currentVal}">${segment}</mark>`;
      }
      if (i < len) {
        runStart = i;
        currentVal = paint[i];
      }
    }
  }

  return html;
}

/**
 * Updates the Live Preview filter tab labels, active state, and aria-selected.
 */
function syncPreviewTabsUI() {
  const tabs = [
    { el: dom.tabAll, view: 'all', label: `All (${state.counts.total.toLocaleString()})` },
    { el: dom.tabMatched, view: 'matched', label: `Matched (${state.counts.matched.toLocaleString()})` },
    { el: dom.tabUnmatched, view: 'unmatched', label: `Unmatched (${state.counts.unmatched.toLocaleString()})` }
  ];

  tabs.forEach(({ el, view, label }) => {
    if (!el) return;
    const isActive = state.filters.lineView === view;
    el.textContent = label;
    el.classList.toggle('is-active', isActive);
    el.setAttribute('aria-selected', String(isActive));
  });
}

/**
 * Renders the group color legend above the Live Preview.
 */
function renderPreviewLegend() {
  if (!dom.previewLegend) return;

  if (state.groups.length === 0) {
    dom.previewLegend.innerHTML = '<span class="panel-hint">No capture groups to highlight</span>';
    return;
  }

  dom.previewLegend.innerHTML = state.groups
    .map((g) => `<span class="group-chip" data-group-color="${g.colorIndex}">${escapeHtml(g.label)}</span>`)
    .join('');
}

const MAX_BREAKDOWN_CHARS = 2000;

/**
 * Reads a quantifier starting at index i in pattern, returning { raw, text, nextIndex } or null.
 * @param {string} pattern
 * @param {number} i
 */
function readQuantifier(pattern, i) {
  if (i >= pattern.length) return null;
  const ch = pattern[i];
  let baseRaw = '';
  let baseDesc = '';
  let end = i;

  if (ch === '*') {
    baseRaw = '*';
    baseDesc = 'zero or more';
    end = i + 1;
  } else if (ch === '+') {
    baseRaw = '+';
    baseDesc = 'one or more';
    end = i + 1;
  } else if (ch === '?') {
    baseRaw = '?';
    baseDesc = 'zero or one (optional)';
    end = i + 1;
  } else if (ch === '{') {
    const closeIdx = pattern.indexOf('}', i + 1);
    if (closeIdx !== -1) {
      const inner = pattern.slice(i + 1, closeIdx);
      const match = /^(\d+)(?:,(\d*))?$/.exec(inner);
      if (match) {
        baseRaw = pattern.slice(i, closeIdx + 1);
        end = closeIdx + 1;
        if (match[2] === undefined) {
          baseDesc = `exactly ${match[1]}`;
        } else if (match[2] === '') {
          baseDesc = `${match[1]} or more`;
        } else {
          baseDesc = `between ${match[1]} and ${match[2]}`;
        }
      }
    }
  }

  if (!baseRaw) return null;

  let lazy = false;
  if (pattern[end] === '?') {
    lazy = true;
    baseRaw += '?';
    end += 1;
  }

  return {
    raw: baseRaw,
    desc: lazy ? `${baseDesc} (lazy)` : baseDesc,
    nextIndex: end
  };
}

function formatQuantifiedDesc(quant, atom) {
  const lazySuffix = quant.lazy ? ' (lazy)' : '';
  if (atom.isGroupClose) {
    if (quant.raw === '?' || quant.raw === '??') {
      return `optional (zero or one) of the group above${lazySuffix}`;
    }
    return `${quant.desc} of the group above${lazySuffix}`;
  }
  if (atom.plural) {
    const noun = quant.isSingular ? atom.singular : atom.plural;
    return `${quant.desc} ${noun}${lazySuffix}`;
  }
  if (atom.literalChar !== undefined) {
    return `${quant.desc} "${atom.literalChar}"${lazySuffix}`;
  }
  return `${quant.desc} ${atom.desc}${lazySuffix}`;
}

/**
 * Tokenizes a regex source string into plain-English explanation rows.
 * @param {string} source
 * @returns {Array<{ token: string, desc: string, depth: number, colorIndex: number | null }>}
 */
function tokenizeRegex(source) {
  const pattern = source.length > MAX_BREAKDOWN_CHARS
    ? source.slice(0, MAX_BREAKDOWN_CHARS)
    : source;

  const rows = [];
  let depth = 0;
  let captureIndex = 0;
  const groupStack = [];

  const pushAtom = (token, desc, extra = {}) => {
    rows.push({
      token,
      desc,
      depth,
      colorIndex: null,
      isAtom: true,
      ...extra
    });
  };

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];

    // Escaped sequences
    if (ch === '\\' && i + 1 < pattern.length) {
      const next = pattern[i + 1];

      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(pattern.slice(i + 2, i + 6))) {
        const hex = pattern.slice(i + 2, i + 6);
        pushAtom(`\\u${hex}`, `Unicode character U+${hex.toUpperCase()}`);
        i += 5;
        continue;
      }

      if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(pattern.slice(i + 2, i + 4))) {
        const hex = pattern.slice(i + 2, i + 4);
        pushAtom(`\\x${hex}`, `hex character 0x${hex.toUpperCase()}`);
        i += 3;
        continue;
      }

      if (next === 'c' && i + 2 < pattern.length && /[A-Za-z]/.test(pattern[i + 2])) {
        const ctrl = pattern[i + 2].toUpperCase();
        pushAtom(`\\c${pattern[i + 2]}`, `control character Ctrl+${ctrl}`);
        i += 2;
        continue;
      }

      if (next === 'k' && pattern[i + 2] === '<') {
        const closeIdx = pattern.indexOf('>', i + 3);
        if (closeIdx !== -1) {
          const name = pattern.slice(i + 3, closeIdx);
          pushAtom(`\\k<${name}>`, `backreference to group "${name}"`);
          i = closeIdx;
          continue;
        }
      }

      const classEscapeMap = {
        d: { desc: 'digit (0-9)', singular: 'digit', plural: 'digits' },
        D: { desc: 'non-digit', singular: 'non-digit', plural: 'non-digits' },
        w: { desc: 'word character (a-z, A-Z, 0-9, _)', singular: 'word character', plural: 'word characters' },
        W: { desc: 'non-word character', singular: 'non-word character', plural: 'non-word characters' },
        s: { desc: 'whitespace character', singular: 'whitespace character', plural: 'whitespace characters' },
        S: { desc: 'non-whitespace character', singular: 'non-whitespace character', plural: 'non-whitespace characters' }
      };

      const simpleEscapeMap = {
        b: 'word boundary',
        B: 'non-word boundary',
        '0': 'null character',
        f: 'form feed',
        v: 'vertical tab',
        t: 'tab character',
        n: 'newline character',
        r: 'carriage return'
      };

      if (classEscapeMap[next]) {
        const info = classEscapeMap[next];
        pushAtom(`\\${next}`, info.desc, { singular: info.singular, plural: info.plural });
      } else if (simpleEscapeMap[next]) {
        pushAtom(`\\${next}`, simpleEscapeMap[next]);
      } else if (next >= '1' && next <= '9') {
        pushAtom(`\\${next}`, `backreference to group ${next}`);
      } else {
        pushAtom(`\\${next}`, `escaped literal "${next}"`, { literalChar: next });
      }
      i += 1;
      continue;
    }

    // Character class [...] / [^...]
    if (ch === '[') {
      let j = i + 1;
      if (pattern[j] === '^') j += 1;
      if (pattern[j] === ']') j += 1;
      while (j < pattern.length) {
        if (pattern[j] === '\\') {
          j += 2;
          continue;
        }
        if (pattern[j] === ']') break;
        j += 1;
      }
      const rawClass = pattern.slice(i, Math.min(j + 1, pattern.length));
      const negated = rawClass.startsWith('[^');
      const body = rawClass.slice(negated ? 2 : 1, -1);
      const hasRange = /[^\\]-./.test(body.slice(0, -1)) && body.length >= 3 && body.slice(1, -1).includes('-');

      let setSuffix;
      if (negated && /^\\.$/.test(body)) {
        setSuffix = `except ${body[1]}`;
      } else if (body.length <= 16) {
        if (negated) {
          setSuffix = `not in ${body}`;
        } else if (/\\[dwsDWS]/.test(body)) {
          const spaced = body.replace(/(\\[dwsDWS]|.)/g, '$1 ').trim();
          setSuffix = `from ${spaced}`;
        } else {
          setSuffix = `in ${body}`;
        }
      } else {
        setSuffix = negated
          ? (hasRange ? 'not in set/range' : 'not in set')
          : (hasRange ? 'in set/range' : 'in set');
      }

      pushAtom(rawClass, `any character ${setSuffix}`, {
        singular: `character ${setSuffix}`,
        plural: `characters ${setSuffix}`
      });
      i = j;
      continue;
    }

    // Groups
    if (ch === '(') {
      if (pattern[i + 1] === '?') {
        if (pattern[i + 2] === ':') {
          rows.push({ token: '(?:', desc: 'non-capturing group', depth, colorIndex: null });
          groupStack.push(null);
          depth += 1;
          i += 2;
          continue;
        }
        if (pattern[i + 2] === '=') {
          rows.push({ token: '(?=', desc: 'positive lookahead', depth, colorIndex: null });
          groupStack.push(null);
          depth += 1;
          i += 2;
          continue;
        }
        if (pattern[i + 2] === '!') {
          rows.push({ token: '(?!', desc: 'negative lookahead', depth, colorIndex: null });
          groupStack.push(null);
          depth += 1;
          i += 2;
          continue;
        }
        if (pattern[i + 2] === '<' && pattern[i + 3] === '=') {
          rows.push({ token: '(?<=', desc: 'positive lookbehind', depth, colorIndex: null });
          groupStack.push(null);
          depth += 1;
          i += 3;
          continue;
        }
        if (pattern[i + 2] === '<' && pattern[i + 3] === '!') {
          rows.push({ token: '(?<!', desc: 'negative lookbehind', depth, colorIndex: null });
          groupStack.push(null);
          depth += 1;
          i += 3;
          continue;
        }
        if (pattern[i + 2] === '<') {
          const closeIdx = pattern.indexOf('>', i + 3);
          if (closeIdx !== -1) {
            const name = pattern.slice(i + 3, closeIdx);
            captureIndex += 1;
            const colorIndex = ((captureIndex - 1) % 8) + 1;
            rows.push({
              token: `(?<${name}>`,
              desc: `named capturing group "${name}"`,
              depth,
              colorIndex
            });
            groupStack.push(colorIndex);
            depth += 1;
            i = closeIdx;
            continue;
          }
        }
      }

      captureIndex += 1;
      const colorIndex = ((captureIndex - 1) % 8) + 1;
      rows.push({
        token: '(',
        desc: `capturing group ${captureIndex}`,
        depth,
        colorIndex
      });
      groupStack.push(colorIndex);
      depth += 1;
      continue;
    }

    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      const colorIndex = groupStack.length > 0 ? groupStack.pop() : null;
      rows.push({
        token: ')',
        desc: 'end of group',
        depth,
        colorIndex,
        isAtom: true,
        isGroupClose: true
      });
      continue;
    }

    // Anchors, dot, alternation
    if (ch === '^') {
      pushAtom('^', 'start of line/string');
      continue;
    }
    if (ch === '$') {
      pushAtom('$', 'end of line/string');
      continue;
    }
    if (ch === '.') {
      pushAtom('.', 'any character', { singular: 'character', plural: 'characters' });
      continue;
    }
    if (ch === '|') {
      rows.push({ token: '|', desc: 'OR (alternation)', depth, colorIndex: null });
      continue;
    }

    // Quantifiers attached to the previous atom
    const quant = readQuantifier(pattern, i);
    if (quant && rows.length > 0 && rows[rows.length - 1].isAtom) {
      const prev = rows[rows.length - 1];
      const qInfo = {
        raw: quant.raw,
        desc: quant.desc.replace(' (lazy)', ''),
        lazy: quant.desc.endsWith(' (lazy)'),
        isSingular: quant.raw === '{1}' || quant.raw === '{1}?'
      };

      if (prev.isLiteralRun && prev.token.length > 1) {
        const prefix = prev.token.slice(0, -1);
        const lastChar = prev.token.slice(-1);
        prev.token = prefix;
        prev.desc = `literal "${prefix}"`;
        prev.isLiteralRun = false;
        rows.push({
          token: `${lastChar}${quant.raw}`,
          desc: formatQuantifiedDesc(qInfo, { literalChar: lastChar }),
          depth: prev.depth,
          colorIndex: null
        });
      } else {
        prev.token = `${prev.token}${quant.raw}`;
        prev.desc = formatQuantifiedDesc(qInfo, prev);
        prev.isAtom = false;
        prev.isLiteralRun = false;
      }
      i = quant.nextIndex - 1;
      continue;
    }

    // Plain literal characters grouped into runs
    const prev = rows[rows.length - 1];
    if (prev && prev.isLiteralRun && prev.depth === depth) {
      prev.token += ch;
      prev.desc = `literal "${prev.token}"`;
    } else {
      rows.push({
        token: ch,
        desc: `literal "${ch}"`,
        literalChar: ch,
        depth,
        colorIndex: null,
        isAtom: true,
        isLiteralRun: true
      });
    }
  }

  if (source.length > MAX_BREAKDOWN_CHARS) {
    rows.push({
      token: '…',
      desc: `truncated at ${MAX_BREAKDOWN_CHARS.toLocaleString()} characters`,
      depth: 0,
      colorIndex: null
    });
  }

  return rows;
}

/**
 * Renders the Pattern Breakdown explanation rows into #breakdownList.
 */
function renderPatternBreakdown() {
  if (!dom.breakdownList) return;

  if (!state.regexSource) {
    dom.breakdownList.innerHTML = '<span class="panel-hint">Enter a regular expression to see its token breakdown.</span>';
    return;
  }

  if (state.regexError) {
    dom.breakdownList.innerHTML = '<span class="panel-hint">Fix the regex syntax error above to see the breakdown.</span>';
    return;
  }

  const tokens = tokenizeRegex(state.regexSource);
  dom.breakdownList.innerHTML = tokens
    .map((row) => {
      const indentPx = row.depth * 14;
      const colorAttr = row.colorIndex ? ` data-group-color="${row.colorIndex}"` : '';
      return `<div class="breakdown-row"${colorAttr} style="margin-left:${indentPx}px"><code class="breakdown-token">${escapeHtml(row.token)}</code><span class="breakdown-desc">${escapeHtml(row.desc)}</span></div>`;
    })
    .join('');
}

const NUMERIC_VALUE_RE = /^-?[\d,]+(?:\.\d+)?$/;

/**
 * Returns the raw cell value for a row and column key.
 * @param {Object} row
 * @param {string} key
 * @returns {string}
 */
function getRowCellValue(row, key) {
  if (key === 'lineNumber') return String(row.lineNumber);
  const val = row.groups[key];
  return val === undefined || val === null ? '' : String(val);
}

/**
 * Derives state.tableView from matched lines, applying search and sort.
 */
function updateTableView() {
  const matchedLines = state.lines.filter((line) => line.matched);
  const query = state.filters.searchQuery.trim().toLowerCase();

  let filtered = matchedLines;
  if (query) {
    filtered = matchedLines.filter((row) => {
      if (String(row.lineNumber).toLowerCase().includes(query)) return true;
      for (let g = 0; g < state.groups.length; g += 1) {
        const key = state.groups[g].key;
        if (getRowCellValue(row, key).toLowerCase().includes(query)) {
          return true;
        }
      }
      return false;
    });
  }

  const sortCol = state.sort.column;
  const isValidCol = sortCol === 'lineNumber' || state.groups.some((g) => g.key === sortCol);
  const activeCol = isValidCol ? sortCol : 'lineNumber';
  if (!isValidCol) {
    state.sort.column = 'lineNumber';
    state.sort.direction = 'asc';
  }

  const dir = state.sort.direction === 'desc' ? -1 : 1;

  // Determine numeric vs text for sort.type === 'auto'
  let isNumeric = activeCol === 'lineNumber';
  if (!isNumeric && filtered.length > 0) {
    let hasNonEmpty = false;
    isNumeric = true;
    for (let i = 0; i < filtered.length; i += 1) {
      const raw = getRowCellValue(filtered[i], activeCol).trim();
      if (raw === '') continue;
      hasNonEmpty = true;
      if (!NUMERIC_VALUE_RE.test(raw)) {
        isNumeric = false;
        break;
      }
    }
    if (!hasNonEmpty) isNumeric = false;
  }

  state.tableView = filtered.slice().sort((a, b) => {
    const rawA = getRowCellValue(a, activeCol).trim();
    const rawB = getRowCellValue(b, activeCol).trim();

    // Empty values always sort last
    if (rawA === '' && rawB === '') return 0;
    if (rawA === '') return 1;
    if (rawB === '') return -1;

    if (isNumeric) {
      const numA = Number(rawA.replace(/,/g, ''));
      const numB = Number(rawB.replace(/,/g, ''));
      return (numA - numB) * dir;
    }

    return rawA.toLowerCase().localeCompare(rawB.toLowerCase()) * dir;
  });
}

/**
 * Renders the Column Summary result for the selected column over state.tableView.
 */
function renderColumnSummaryResult() {
  if (!dom.columnSummaryResult) return;

  const selectedKey = state.columnSummary.selectedKey;
  if (!selectedKey || state.groups.length === 0 || state.tableView.length === 0) {
    dom.columnSummaryResult.innerHTML = '';
    return;
  }

  const counts = new Map();
  for (let i = 0; i < state.tableView.length; i += 1) {
    const val = getRowCellValue(state.tableView[i], selectedKey);
    counts.set(val, (counts.get(val) || 0) + 1);
  }

  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const top3 = sorted.slice(0, 3)
    .map(([val, count]) => `${escapeHtml(val === '' ? '(empty)' : val)} (${count.toLocaleString()})`)
    .join(', ');

  dom.columnSummaryResult.innerHTML = `${counts.size.toLocaleString()} unique · Top: ${top3}`;
}

/**
 * Renders the Extracted Table (headers with sort indicators, capped rows, row count, column summary).
 */
function renderTableSection() {
  updateTableView();

  if (dom.resultsThead && dom.resultsTbody) {
    const makeHeader = (key, label) => {
      const isActive = state.sort.column === key;
      const arrow = isActive ? (state.sort.direction === 'asc' ? ' ▲' : ' ▼') : '';
      const ariaSort = isActive
        ? ` aria-sort="${state.sort.direction === 'asc' ? 'ascending' : 'descending'}"`
        : '';
      return `<th data-sort-key="${escapeHtml(key)}"${ariaSort}>${escapeHtml(label)}${arrow}</th>`;
    };

    const headerCells = [makeHeader('lineNumber', '#')]
      .concat(state.groups.map((g) => makeHeader(g.key, g.label)))
      .join('');
    dom.resultsThead.innerHTML = `<tr>${headerCells}</tr>`;

    const totalFiltered = state.tableView.length;
    const rowsToRender = state.tableView.slice(0, MAX_TABLE_ROWS);
    const colSpan = state.groups.length + 1;

    if (rowsToRender.length === 0) {
      const emptyMsg = state.counts.matched === 0 ? 'No matched rows' : 'No rows match';
      dom.resultsTbody.innerHTML = `<tr><td colspan="${colSpan}">${emptyMsg}</td></tr>`;
    } else {
      let bodyHtml = rowsToRender
        .map((row) => {
          const cells = [`<td>${row.lineNumber}</td>`]
            .concat(state.groups.map((g) => `<td>${escapeHtml(row.groups[g.key] ?? '')}</td>`))
            .join('');
          return `<tr>${cells}</tr>`;
        })
        .join('');

      if (totalFiltered > MAX_TABLE_ROWS) {
        bodyHtml += `<tr><td colspan="${colSpan}">Showing first ${MAX_TABLE_ROWS.toLocaleString()} of ${totalFiltered.toLocaleString()} rows; refine the search to see more.</td></tr>`;
      }
      dom.resultsTbody.innerHTML = bodyHtml;
    }
  }

  if (dom.rowCountLabel) {
    const totalMatched = state.counts.matched;
    const totalFiltered = state.tableView.length;
    if (totalMatched === 0) {
      dom.rowCountLabel.textContent = 'No matched rows';
    } else if (totalFiltered === 0) {
      dom.rowCountLabel.textContent = 'No rows match';
    } else {
      dom.rowCountLabel.textContent = `Showing ${totalFiltered.toLocaleString()} of ${totalMatched.toLocaleString()} rows`;
    }
  }

  // Column Summary dropdown
  if (dom.columnSummarySelect) {
    if (state.groups.length === 0) {
      state.columnSummary.selectedKey = null;
      dom.columnSummarySelect.innerHTML = '<option value="" disabled selected>No columns available</option>';
    } else {
      const stillExists = state.groups.some((g) => g.key === state.columnSummary.selectedKey);
      if (!stillExists) {
        state.columnSummary.selectedKey = null;
      }

      dom.columnSummarySelect.innerHTML = '<option value="">Column summary...</option>' +
        state.groups
          .map((g) => `<option value="${escapeHtml(g.key)}">${escapeHtml(g.label)}</option>`)
          .join('');

      dom.columnSummarySelect.value = state.columnSummary.selectedKey || '';
    }
  }

  renderColumnSummaryResult();
  syncExportControls();
}

/**
 * Renders regex error, metrics, breakdown chips, highlighted preview, and extracted table from state.
 */
function renderExtractionResults() {
  // Inline regex error
  if (dom.regexError) {
    if (state.regexError) {
      dom.regexError.textContent = state.regexError;
      dom.regexError.hidden = false;
    } else {
      dom.regexError.textContent = '';
      dom.regexError.hidden = true;
    }
  }

  // Metrics bar
  if (dom.metricTotal) dom.metricTotal.textContent = state.counts.total.toLocaleString();
  if (dom.metricMatched) dom.metricMatched.textContent = state.counts.matched.toLocaleString();
  if (dom.metricUnmatched) dom.metricUnmatched.textContent = state.counts.unmatched.toLocaleString();
  if (dom.metricRate) dom.metricRate.textContent = `${state.counts.matchRate.toFixed(1)}%`;

  // Pattern breakdown chips
  if (dom.patternBreakdown) {
    if (state.groups.length === 0) {
      dom.patternBreakdown.innerHTML = '<span class="panel-hint">No capture groups detected</span>';
    } else {
      dom.patternBreakdown.innerHTML = state.groups
        .map((g) => `<span class="group-chip" data-group-color="${g.colorIndex}">${escapeHtml(g.label)}</span>`)
        .join('');
    }
  }

  // Highlighted Live Preview with tab filter + 2000-line cap
  syncPreviewTabsUI();
  renderPreviewLegend();
  renderPatternBreakdown();

  if (dom.livePreview) {
    if (state.rawText === '') {
      dom.livePreview.innerHTML = '<div class="preview-line is-unmatched"><span class="line-num">-</span><code class="line-text">No input text. Paste logs or load a preset.</code></div>';
    } else if (!state.regexSource) {
      dom.livePreview.innerHTML = '<div class="preview-line is-unmatched"><span class="line-num">-</span><code class="line-text">Enter a regular expression to highlight matches.</code></div>';
    } else {
      const filteredLines = state.lines.filter((line) => {
        if (state.filters.lineView === 'matched') return line.matched;
        if (state.filters.lineView === 'unmatched') return !line.matched;
        return true;
      });

      if (filteredLines.length === 0) {
        const emptyMsg = state.filters.lineView === 'matched'
          ? 'No matched lines.'
          : 'No unmatched lines.';
        dom.livePreview.innerHTML = `<div class="preview-line is-unmatched"><span class="line-num">-</span><code class="line-text">${emptyMsg}</code></div>`;
      } else {
        const slice = filteredLines.slice(0, MAX_PREVIEW_LINES);
        const html = slice
          .map((line) => {
            const cls = line.matched ? 'is-matched' : 'is-unmatched';
            return `<div class="preview-line ${cls}"><span class="line-num">${line.lineNumber}</span><code class="line-text">${renderHighlightedLine(line)}</code></div>`;
          })
          .join('');
        const capNote = filteredLines.length > MAX_PREVIEW_LINES
          ? `<div class="preview-line is-unmatched"><span class="line-num">…</span><code class="line-text">Showing first ${MAX_PREVIEW_LINES.toLocaleString()} of ${filteredLines.length.toLocaleString()} lines</code></div>`
          : '';
        dom.livePreview.innerHTML = html + capNote;
      }
    }
  }

  renderTableSection();
}

const debouncedRunExtraction = debounce(runExtraction, INPUT_DEBOUNCE_MS);

/**
 * Populates the presets dropdown and binds preset, regex, and flag events.
 */
function bindRegexAndPresetEvents() {
  if (dom.presetSelect) {
    dom.presetSelect.innerHTML = '<option value="">Presets...</option>' +
      PRESETS.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');

    dom.presetSelect.addEventListener('change', (event) => {
      const presetId = event.target.value;
      if (!presetId) return;

      const preset = PRESETS.find((p) => p.id === presetId);
      if (!preset) return;

      state.presets.selectedId = preset.id;
      state.regexSource = preset.regex;
      state.flags = { ...preset.flags };

      if (dom.regexInput) dom.regexInput.value = preset.regex;
      syncFlagButtonsUI();
      setInputText(preset.text);
      state.rawText = preset.text;
      runExtraction();
      showToast(`Loaded preset: ${preset.name}`, 'info');
    });
  }

  if (dom.regexInput) {
    dom.regexInput.addEventListener('input', () => {
      state.regexSource = dom.regexInput.value;
      debouncedRunExtraction();
    });
  }

  const flagEntries = [
    ['i', dom.flagI],
    ['m', dom.flagM],
    ['s', dom.flagS]
  ];

  flagEntries.forEach(([flagKey, btn]) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      state.flags[flagKey] = !state.flags[flagKey];
      syncFlagButtonsUI();
      debouncedRunExtraction();
    });
  });

  if (dom.columnSummarySelect) {
    dom.columnSummarySelect.addEventListener('change', (event) => {
      state.columnSummary.selectedKey = event.target.value || null;
      renderColumnSummaryResult();
    });
  }

  if (dom.tableSearch) {
    const debouncedTableSearch = debounce(() => {
      state.filters.searchQuery = dom.tableSearch.value;
      renderTableSection();
    }, INPUT_DEBOUNCE_MS);

    dom.tableSearch.addEventListener('input', debouncedTableSearch);
  }

  if (dom.resultsThead) {
    dom.resultsThead.addEventListener('click', (event) => {
      const th = event.target.closest('th[data-sort-key]');
      if (!th) return;
      const key = th.getAttribute('data-sort-key');
      if (!key) return;

      if (state.sort.column === key) {
        state.sort.direction = state.sort.direction === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort.column = key;
        state.sort.direction = 'asc';
      }
      renderTableSection();
    });
  }

  const previewTabs = [
    [dom.tabAll, 'all'],
    [dom.tabMatched, 'matched'],
    [dom.tabUnmatched, 'unmatched']
  ];

  previewTabs.forEach(([tabEl, view]) => {
    if (!tabEl) return;
    tabEl.addEventListener('click', () => {
      if (state.filters.lineView === view) return;
      state.filters.lineView = view;
      renderExtractionResults();
    });
  });
}

/* ==========================================================================
   8. Export Features (CSV, JSON, Copy JSON)
   ========================================================================== */

/**
 * Enables or disables export buttons and updates #exportNote based on state.tableView.
 */
function syncExportControls() {
  const count = state.tableView.length;
  const hasRows = count > 0;

  if (dom.exportCsvBtn) dom.exportCsvBtn.disabled = !hasRows;
  if (dom.exportJsonBtn) dom.exportJsonBtn.disabled = !hasRows;
  if (dom.copyJsonBtn) dom.copyJsonBtn.disabled = !hasRows;

  if (dom.exportNote) {
    dom.exportNote.textContent = hasRows
      ? `Exports ${count.toLocaleString()} ${count === 1 ? 'row' : 'rows'} (current search and sort)`
      : 'No rows to export';
  }
}

/**
 * Formats a local-time export filename: extraction-YYYY-MM-DD-HHmm.<ext>
 * @param {'csv' | 'json'} ext
 * @returns {string}
 */
function buildExportFilename(ext) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = now.getFullYear();
  const mm = pad(now.getMonth() + 1);
  const dd = pad(now.getDate());
  const hh = pad(now.getHours());
  const min = pad(now.getMinutes());
  return `extraction-${yyyy}-${mm}-${dd}-${hh}${min}.${ext}`;
}

/**
 * Escapes a single CSV field according to RFC 4180.
 * @param {string | number} value
 * @returns {string}
 */
function escapeCsvField(value) {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Triggers a browser file download from a Blob and revokes the object URL afterwards.
 * @param {Blob} blob
 * @param {string} filename
 */
function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Builds the pretty-printed JSON string for state.tableView.
 * @returns {string}
 */
function buildExportJsonString() {
  const records = state.tableView.map((row) => {
    const obj = { lineNumber: Number(row.lineNumber) };
    for (let g = 0; g < state.groups.length; g += 1) {
      const key = state.groups[g].key;
      obj[key] = getRowCellValue(row, key);
    }
    return obj;
  });
  return JSON.stringify(records, null, 2);
}

/**
 * Exports state.tableView as a UTF-8 BOM CSV file.
 */
function exportCsv() {
  const count = state.tableView.length;
  if (count === 0) {
    showToast('Nothing to export. Adjust the regex or search.', 'error');
    return;
  }

  const headers = ['lineNumber'].concat(state.groups.map((g) => g.key));
  const lines = [headers.map(escapeCsvField).join(',')];

  for (let i = 0; i < count; i += 1) {
    const row = state.tableView[i];
    const fields = [escapeCsvField(row.lineNumber)];
    for (let g = 0; g < state.groups.length; g += 1) {
      fields.push(escapeCsvField(getRowCellValue(row, state.groups[g].key)));
    }
    lines.push(fields.join(','));
  }

  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  triggerBlobDownload(blob, buildExportFilename('csv'));
  showToast(`Exported ${count.toLocaleString()} rows to CSV`, 'success');
}

/**
 * Exports state.tableView as a pretty-printed JSON file.
 */
function exportJson() {
  const count = state.tableView.length;
  if (count === 0) {
    showToast('Nothing to export. Adjust the regex or search.', 'error');
    return;
  }

  const jsonContent = buildExportJsonString();
  const blob = new Blob([jsonContent], { type: 'application/json' });
  triggerBlobDownload(blob, buildExportFilename('json'));
  showToast(`Exported ${count.toLocaleString()} rows to JSON`, 'success');
}

/**
 * Copies state.tableView as pretty-printed JSON to the clipboard.
 */
async function copyJsonToClipboard() {
  const count = state.tableView.length;
  if (count === 0) {
    showToast('Nothing to export. Adjust the regex or search.', 'error');
    return;
  }

  const jsonContent = buildExportJsonString();

  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(jsonContent);
      showToast(`Copied ${count.toLocaleString()} rows as JSON`, 'success');
      return;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = jsonContent;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    textarea.remove();
  }

  if (copied) {
    showToast(`Copied ${count.toLocaleString()} rows as JSON`, 'success');
  } else {
    showToast('Copy failed. Use Export JSON instead.', 'error');
  }
}

/**
 * Binds export button click handlers.
 */
function bindExportEvents() {
  if (dom.exportCsvBtn) {
    dom.exportCsvBtn.addEventListener('click', exportCsv);
  }
  if (dom.exportJsonBtn) {
    dom.exportJsonBtn.addEventListener('click', exportJson);
  }
  if (dom.copyJsonBtn) {
    dom.copyJsonBtn.addEventListener('click', copyJsonToClipboard);
  }
}

/* ==========================================================================
   7. Initialization
   ========================================================================== */
function init() {
  initTheme();

  if (dom.themeToggle) {
    dom.themeToggle.addEventListener('click', toggleTheme);
  }

  bindInputEvents();
  bindRegexAndPresetEvents();
  bindExportEvents();

  // Initialize state from initial DOM values and run first extraction
  const initialText = dom.rawInput ? dom.rawInput.value : '';
  const initialRegex = dom.regexInput ? dom.regexInput.value : '';

  state.rawText = initialText;
  state.regexSource = initialRegex;

  updateLineGutter(initialText);
  updateInputCounter(initialText);
  syncFlagButtonsUI();
  runExtraction();
}

init();
