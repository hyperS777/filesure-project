import { parseFilingsPayload } from './parser.js';
import { analyzeFilings } from './analyzer.js';
import { renderAppContent, renderEmptyOrError, escapeHtml } from './ui.js';
import {
  generateEmptyPreset,
  generateBrokenPreset,
  generateSyntaxErrorPreset,
  generateStress500Preset,
  generateLongTextPreset,
} from './presets.js';

const state = {
  parsed: null,
  analysis: null,
  viewMode: 'as-filed', // Strict audit default per user preference
  displayUnit: 'auto',
  selectedFy: null,
  timelineFilter: 'all',
  ledgerSearch: '',
  ledgerPage: 1,
  ledgerPageSize: 25,
  showAllIssues: false,
  sourceLabel: 'Tarangini Packaging (default)',
};

const appRoot = document.getElementById('appRoot');
const loaderModal = document.getElementById('loaderModal');
const rawJsonInput = document.getElementById('rawJsonInput');
const fileUploadInput = document.getElementById('fileUploadInput');
const inspectorModal = document.getElementById('inspectorModal');
const inspectorBody = document.getElementById('inspectorBody');
const inspectorTitle = document.getElementById('inspectorTitle');
const copyJsonBtn = document.getElementById('copyJsonBtn');
const themeIcon = document.getElementById('themeIcon');
const themeLabel = document.getElementById('themeLabel');
let activeInspectedJson = '';

const SUN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const MOON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

function syncThemeButton() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  if (themeIcon) themeIcon.innerHTML = isDark ? SUN_SVG : MOON_SVG;
  if (themeLabel) themeLabel.textContent = isDark ? 'Light' : 'Dark';
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem('filesure-theme', next);
  } catch {}
  syncThemeButton();
}

function applyInput(jsonTextOrObj, label = 'Custom JSON') {
  state.sourceLabel = label;
  state.parsed = parseFilingsPayload(jsonTextOrObj);
  state.ledgerSearch = '';
  state.ledgerPage = 1;
  state.timelineFilter = 'all';
  state.showAllIssues = false;
  state.viewMode = 'as-filed';

  if (state.parsed.ok && !state.parsed.empty) {
    state.analysis = analyzeFilings(state.parsed);
    const suspect = state.analysis.annualSeries.find((s) => s.suspectUnit);
    state.selectedFy = suspect?.fy || state.analysis.latestAccounts?.fy || null;
  } else {
    state.analysis = null;
    state.selectedFy = null;
  }

  render();
}

function render() {
  const sourceBadge = document.getElementById('sourceLabel');
  if (sourceBadge) sourceBadge.textContent = state.sourceLabel;

  if (!state.parsed || state.parsed.fatalError || state.parsed.empty) {
    appRoot.innerHTML = renderEmptyOrError(state.parsed);
    return;
  }
  appRoot.innerHTML = renderAppContent(state.analysis, state);
}

async function loadDefaultSample() {
  try {
    const resp = await fetch('./filings.json');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    applyInput(text, 'Tarangini Packaging (sample)');
  } catch (err) {
    state.parsed = {
      ok: false,
      empty: false,
      fatalError: `Could not load ./filings.json (${err.message}). If opening directly from disk (file://), start a local server or paste your JSON via "Load / Test JSON".`,
    };
    state.analysis = null;
    render();
  }
}

function openLoader() {
  loaderModal.hidden = false;
  rawJsonInput.focus();
}

function closeLoader() {
  loaderModal.hidden = true;
}

function closeInspector() {
  inspectorModal.hidden = true;
}

function openInspector(rowIndex) {
  const rec = state.analysis?.records.find((r) => r.rowIndex === rowIndex);
  if (!rec) return;
  activeInspectedJson = JSON.stringify(rec.raw, null, 2);
  if (copyJsonBtn) copyJsonBtn.textContent = 'Copy JSON';
  inspectorTitle.textContent = `Raw Filing · ${rec.id} (${rec.form})`;
  inspectorBody.innerHTML = `
    <div class="inspector-meta">
      <span><strong>Status:</strong> ${escapeHtml(rec.status)}</span>
      <span><strong>Normalized date:</strong> ${escapeHtml(rec.filedIso || 'Invalid / Missing')}</span>
      <span><strong>Raw date string:</strong> ${escapeHtml(rec.filedRaw ?? '—')}</span>
      ${rec.flags.length ? `<span><strong>Flags:</strong> ${escapeHtml(rec.flags.join(', '))}</span>` : ''}
    </div>
    <pre class="json-pre">${escapeHtml(activeInspectedJson)}</pre>
  `;
  inspectorModal.hidden = false;
}

// Delegated click handlers
document.addEventListener('click', (e) => {
  const target = e.target.closest('button, [data-fy], .ledger-row');
  if (!target) return;

  if (target.dataset.action === 'toggle-theme') {
    toggleTheme();
    return;
  }
  if (target.dataset.action === 'print-dossier') {
    window.print();
    return;
  }
  if (target.dataset.action === 'copy-json') {
    if (activeInspectedJson && navigator.clipboard) {
      navigator.clipboard.writeText(activeInspectedJson).then(() => {
        if (copyJsonBtn) copyJsonBtn.textContent = 'Copied';
      }).catch(() => {});
    }
    return;
  }
  if (target.dataset.action === 'open-loader') {
    openLoader();
    return;
  }
  if (target.dataset.action === 'close-loader') {
    closeLoader();
    return;
  }
  if (target.dataset.action === 'close-inspector') {
    closeInspector();
    return;
  }
  if (target.dataset.action === 'load-default') {
    closeLoader();
    loadDefaultSample();
    return;
  }
  if (target.dataset.action === 'apply-json') {
    applyInput(rawJsonInput.value, 'Pasted JSON');
    closeLoader();
    return;
  }
  if (target.dataset.action === 'toggle-issues') {
    state.showAllIssues = !state.showAllIssues;
    render();
    return;
  }
  if (target.dataset.preset) {
    const p = target.dataset.preset;
    let payload = '';
    let label = 'Preset';
    if (p === 'empty') {
      payload = generateEmptyPreset();
      label = 'Preset: Empty';
    } else if (p === 'broken') {
      payload = generateBrokenPreset();
      label = 'Preset: Corrupted Rows';
    } else if (p === 'syntax') {
      payload = generateSyntaxErrorPreset();
      label = 'Preset: Broken JSON';
    } else if (p === 'stress') {
      payload = generateStress500Preset();
      label = 'Preset: 500 Filings';
    } else if (p === 'long') {
      payload = generateLongTextPreset();
      label = 'Preset: Long Text';
    }
    rawJsonInput.value = payload;
    applyInput(payload, label);
    closeLoader();
    return;
  }
  if (target.dataset.view) {
    state.viewMode = target.dataset.view;
    render();
    return;
  }
  if (target.dataset.unit) {
    state.displayUnit = target.dataset.unit;
    render();
    return;
  }
  if (target.dataset.filter) {
    state.timelineFilter = target.dataset.filter;
    render();
    return;
  }
  if (target.dataset.page) {
    state.ledgerPage = Number(target.dataset.page);
    render();
    document.getElementById('ledger-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (target.dataset.fy) {
    state.selectedFy = target.dataset.fy;
    render();
    return;
  }
  if (target.classList.contains('ledger-row') && target.dataset.rowIndex !== undefined) {
    openInspector(Number(target.dataset.rowIndex));
  }
});

// Keyboard support for chart slots, arrow navigation across years, table rows, and modals
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeLoader();
    closeInspector();
    return;
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && state.analysis?.timelineYears?.length) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const years = state.analysis.timelineYears;
    const curIdx = years.findIndex((y) => y.fy === state.selectedFy);
    if (curIdx !== -1 && document.activeElement?.dataset?.fy) {
      e.preventDefault();
      const nextIdx = e.key === 'ArrowRight'
        ? Math.min(years.length - 1, curIdx + 1)
        : Math.max(0, curIdx - 1);
      state.selectedFy = years[nextIdx].fy;
      render();
      document.querySelector(`[data-fy="${state.selectedFy}"]`)?.focus();
      return;
    }
  }
  if (e.key === 'Enter' || e.key === ' ') {
    const el = document.activeElement;
    if (el?.dataset?.fy) {
      e.preventDefault();
      state.selectedFy = el.dataset.fy;
      render();
    } else if (el?.classList?.contains('ledger-row') && el.dataset.rowIndex !== undefined) {
      e.preventDefault();
      openInspector(Number(el.dataset.rowIndex));
    }
  }
});

// Search box live update preserving focus & caret
document.addEventListener('input', (e) => {
  if (e.target.id === 'ledgerSearchInput') {
    const pos = e.target.selectionStart;
    state.ledgerSearch = e.target.value;
    state.ledgerPage = 1;
    render();
    const nextInput = document.getElementById('ledgerSearchInput');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  }
});

// File upload
fileUploadInput.addEventListener('change', async () => {
  const file = fileUploadInput.files?.[0];
  if (!file) return;
  const text = await file.text();
  rawJsonInput.value = text;
  applyInput(text, file.name);
  fileUploadInput.value = '';
  closeLoader();
});

// Close modal on backdrop click
loaderModal.addEventListener('click', (e) => {
  if (e.target === loaderModal) closeLoader();
});
inspectorModal.addEventListener('click', (e) => {
  if (e.target === inspectorModal) closeInspector();
});

syncThemeButton();
loadDefaultSample();
