/**
 * Pure HTML rendering helpers for FileSure — Company's Story.
 * All dynamic data from uploaded JSON is escaped with escapeHtml() to prevent XSS.
 */

import { renderRevenueProfitChart, renderMarginChart } from './charts.js';
import {
  buildExecutiveStory,
  buildYearHeadline,
  formatMoney,
  formatReadableDate,
  getRevProfit,
} from './narrative.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderEmptyOrError(parsed) {
  const isErr = Boolean(parsed?.fatalError) && !parsed?.empty;
  return `
    <section class="state-card ${isErr ? 'state-error' : ''}">
      <div class="state-icon" aria-hidden="true">${isErr ? '!' : '∅'}</div>
      <h2>${isErr ? 'We could not read that filings file' : `No filings to display${parsed?.company && parsed.company !== 'Unknown Company' ? ` for ${escapeHtml(parsed.company)}` : ''}`}</h2>
      <p>${escapeHtml(parsed?.fatalError || 'The loaded JSON has an empty filings list. Load the sample company or upload another filings JSON file.')}</p>
      <div class="state-actions">
        <button class="btn btn-primary" data-action="load-default">Load Tarangini Packaging (Sample)</button>
        <button class="btn btn-secondary" data-action="open-loader">Open JSON Loader</button>
      </div>
    </section>
  `;
}

function severityLabel(sev) {
  if (sev === 'critical') return 'Critical';
  if (sev === 'warning') return 'Check';
  return 'Note';
}

function renderSelectedYearDetail(analysis, state) {
  const years = analysis.timelineYears || [];
  if (!years.length) return '';
  const idx = Math.max(0, years.findIndex((y) => y.fy === state.selectedFy));
  const entry = years[idx] || years[years.length - 1];
  const prev = idx > 0 ? years[idx - 1] : null;
  const { headline, detail, tone } = buildYearHeadline(entry, prev, state.viewMode, state.displayUnit);

  let rawCompare = '';
  if (!entry.isGap && entry.record) {
    const r = entry.record;
    const rawText = `Filed as ${r.rawRevenue} / ${r.rawProfit} (${r.unitRaw})`;
    rawCompare = `
      <div class="detail-meta">
        <span>ID: <code>${escapeHtml(r.id)}</code></span>
        <span>Filed: ${escapeHtml(formatReadableDate(r.filedIso || r.filedRaw))}</span>
        <span>Raw: ${escapeHtml(rawText)}</span>
        ${entry.suspectUnit ? `<span class="tag tag-warning">If crores: ${escapeHtml(formatMoney(entry.adjustedRevenueInr, state.displayUnit))} rev / ${escapeHtml(formatMoney(entry.adjustedProfitInr, state.displayUnit))} profit</span>` : ''}
      </div>
    `;
  }

  return `
    <div class="year-detail-strip tone-${tone}">
      <div class="year-detail-head">
        <span class="year-pill">FY ${escapeHtml(entry.fy)}</span>
        <strong>${escapeHtml(headline)}</strong>
      </div>
      <p>${escapeHtml(detail)}</p>
      ${rawCompare}
    </div>
  `;
}

export function renderAppContent(analysis, state) {
  const { viewMode, displayUnit, timelineFilter, ledgerSearch, ledgerPage, ledgerPageSize, showAllIssues } = state;
  const latest = analysis.latestAccounts;
  const latestVals = latest ? getRevProfit(latest, viewMode) : { rev: null, prof: null };
  const latestMargin = latestVals.rev > 0 ? (latestVals.prof / latestVals.rev) * 100 : null;
  const hasSuspectUnit = analysis.annualSeries.some((s) => s.suspectUnit);

  const visibleIssues = showAllIssues ? analysis.issues : analysis.issues.slice(0, 5);
  const hiddenIssuesCount = Math.max(0, analysis.issues.length - visibleIssues.length);

  // Story + KPIs
  const storyText = buildExecutiveStory(analysis, viewMode, displayUnit);
  const directorSummary = analysis.currentDirectors.length
    ? analysis.currentDirectors.join(', ')
    : 'Not listed';

  // Timeline rows grouped by year/date (filtered)
  const timelineItems = buildTimelineItems(analysis, viewMode, displayUnit).filter((item) => {
    if (timelineFilter === 'all') return true;
    if (timelineFilter === 'issues') return item.hasIssue;
    return item.group === timelineFilter;
  });

  // Ledger filtering & pagination
  const q = ledgerSearch.trim().toLowerCase();
  const filteredRecords = analysis.records.filter((r) => {
    if (!q) return true;
    return (
      r.id.toLowerCase().includes(q) ||
      r.form.toLowerCase().includes(q) ||
      (r.financialYear || '').toLowerCase().includes(q) ||
      (r.filedIso || r.filedRaw || '').toLowerCase().includes(q) ||
      (r.lender || '').toLowerCase().includes(q) ||
      (r.directorName || '').toLowerCase().includes(q) ||
      r.status.toLowerCase().includes(q) ||
      r.flags.join(' ').toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / ledgerPageSize));
  const safePage = Math.min(Math.max(1, ledgerPage), totalPages);
  const pageStart = (safePage - 1) * ledgerPageSize;
  const pageSlice = filteredRecords.slice(pageStart, pageStart + ledgerPageSize);

  return `
    ${analysis.datasetNote ? `
      <div class="sample-banner" role="note">
        <span>${escapeHtml(analysis.datasetNote)}</span>
        <span class="mode-seal">${viewMode === 'adjusted' ? 'Adjusted Preview' : 'As-Filed Audit'}</span>
      </div>
    ` : ''}

    <section class="company-hero">
      <div class="hero-main">
        <div class="hero-kicker">
          <span>Dossier No. ${escapeHtml(analysis.incorporation?.id || 'FS-01')}</span>
          <span>·</span>
          <span>${analysis.totalRawRows} Raw Filings</span>
          <span>·</span>
          <span>${analysis.activeCount} Active</span>
          ${analysis.duplicatesRemovedCount ? `<span>· ${analysis.duplicatesRemovedCount} Duplicate Removed</span>` : ''}
        </div>
        <h1 class="company-name">${escapeHtml(analysis.company)}</h1>
        <p class="story-lead">${escapeHtml(storyText)}</p>
        <div class="hero-meta">
          ${analysis.incorporation ? `<span>Incorporated <strong>${escapeHtml(formatReadableDate(analysis.incorporation.filedIso || analysis.incorporation.filedRaw))}</strong></span>` : ''}
          <span>Board: <strong>${escapeHtml(directorSummary)}</strong></span>
          ${analysis.latestShareholders !== null ? `<span>Shareholders: <strong>${analysis.latestShareholders}</strong> <small>(FY ${escapeHtml(analysis.latestShareholdersFy)})</small></span>` : ''}
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Revenue ${latest ? `· FY ${escapeHtml(latest.fy)}` : ''}</span>
          <strong class="kpi-value">${escapeHtml(formatMoney(latestVals.rev, displayUnit))}</strong>
          <span class="kpi-sub">${latest?.record?.flags.includes('revised') ? 'Revised filing' : 'Latest Accounts'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Net Profit</span>
          <strong class="kpi-value ${latestVals.prof !== null && latestVals.prof < 0 ? 'text-loss' : 'text-profit'}">${escapeHtml(formatMoney(latestVals.prof, displayUnit))}</strong>
          <span class="kpi-sub">${latestMargin !== null ? `${latestMargin.toFixed(1)}% net margin` : 'Margin unavailable'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Equity Raised</span>
          <strong class="kpi-value">${escapeHtml(formatMoney((analysis.initialCapitalInr || 0) + analysis.totalCapitalRaisedInr, displayUnit))}</strong>
          <span class="kpi-sub">${analysis.initialCapitalInr !== null ? `${escapeHtml(formatMoney(analysis.initialCapitalInr, displayUnit))} init + ${escapeHtml(formatMoney(analysis.totalCapitalRaisedInr, displayUnit))} allotted` : 'From share filings'}</span>
        </div>
        <div class="kpi-card ${analysis.severityCounts.critical > 0 ? 'kpi-alert' : ''}">
          <span class="kpi-label">Audit Flags</span>
          <strong class="kpi-value">${analysis.issues.length}</strong>
          <span class="kpi-sub">${analysis.severityCounts.critical} critical · ${analysis.severityCounts.warning} check · ${analysis.severityCounts.info} note</span>
        </div>
      </div>
    </section>

    <section class="panel" id="financials-section">
      <div class="panel-head">
        <div>
          <div class="section-eyebrow">Section 02</div>
          <h2>Revenue &amp; Profit, Year by Year</h2>
          <p class="panel-sub">Select any year (or press ← / → arrow keys) to inspect exact figures and raw filing metadata.</p>
        </div>
        <div class="controls-bar">
          ${hasSuspectUnit ? `
            <div class="segmented" role="group" aria-label="FY 2023-24 unit interpretation">
              <button class="seg-btn ${viewMode === 'as-filed' ? 'active' : ''}" data-view="as-filed">As-filed</button>
              <button class="seg-btn ${viewMode === 'adjusted' ? 'active' : ''}" data-view="adjusted">If unit = crores</button>
            </div>
          ` : ''}
          <div class="segmented" role="group" aria-label="Display currency unit">
            <button class="seg-btn ${displayUnit === 'auto' ? 'active' : ''}" data-unit="auto">Auto</button>
            <button class="seg-btn ${displayUnit === 'lakhs' ? 'active' : ''}" data-unit="lakhs">₹ Lakhs</button>
            <button class="seg-btn ${displayUnit === 'crores' ? 'active' : ''}" data-unit="crores">₹ Crores</button>
          </div>
        </div>
      </div>

      <div class="sheet">
        ${(() => {
          const suspect = analysis.annualSeries.find((s) => s.suspectUnit);
          if (!suspect) return '';
          const rawStr = `${formatMoney(suspect.asFiledRevenueInr, displayUnit)} rev`;
          const adjStr = `${formatMoney(suspect.adjustedRevenueInr, displayUnit)} rev`;
          if (viewMode === 'as-filed') {
            return `
              <div class="inline-callout callout-amber">
                <div>
                  <strong>Probable unit typo in FY ${escapeHtml(suspect.fy)} (<code>${escapeHtml(suspect.record.id)}</code>):</strong> labeled <em>"${escapeHtml(suspect.record.unitRaw)}"</em> between much larger years. Shown <strong>as-filed</strong> so source data is never altered silently.
                  <button class="link-btn" data-view="adjusted">Preview as crores →</button>
                </div>
                <div class="compare-pills">
                  <span class="compare-chip"><strong>As-filed:</strong> ${escapeHtml(rawStr)}</span>
                  <span>vs</span>
                  <span class="compare-chip"><strong>If crores:</strong> ${escapeHtml(adjStr)}</span>
                </div>
              </div>
            `;
          }
          return `
            <div class="inline-callout callout-blue">
              <div>
                <strong>Adjusted preview active (FY ${escapeHtml(suspect.fy)}):</strong> scaled 100× from <em>"${escapeHtml(suspect.record.unitRaw)}"</em> to <em>crores</em>. Always verify against the signed balance sheet.
                <button class="link-btn" data-view="as-filed">Return to as-filed</button>
              </div>
              <div class="compare-pills">
                <span class="compare-chip"><strong>Showing:</strong> ${escapeHtml(adjStr)}</span>
              </div>
            </div>
          `;
        })()}

        <div class="legend">
          <span><i class="swatch swatch-rev"></i>Revenue</span>
          <span><i class="swatch swatch-prof"></i>Profit</span>
          <span><i class="swatch swatch-loss"></i>Loss</span>
          <span><i class="swatch swatch-gap"></i>Missing year</span>
          <span><i class="swatch swatch-suspect"></i>Suspect unit (?/~)</span>
          <span><i class="swatch swatch-rev-badge"></i>Revised (R)</span>
        </div>

        ${renderRevenueProfitChart(analysis, { viewMode, displayUnit, selectedFy: state.selectedFy })}
        ${renderSelectedYearDetail(analysis, state)}

        <div class="subchart-block">
          <div class="panel-head" style="align-items:center">
            <div>
              <h3>Net Profit Margin % (Raw Ratio Check)</h3>
              <p class="panel-sub">Because profit ÷ revenue cancels any 100× unit error, margin continuity exposes mislabeled units immediately.</p>
            </div>
            <span class="chart-hint">Ratio invariant to unit scale</span>
          </div>
          ${renderMarginChart(analysis, { selectedFy: state.selectedFy })}
        </div>
      </div>
    </section>

    <section class="panel" id="issues-section">
      <div class="panel-head">
        <div>
          <div class="section-eyebrow">Section 03</div>
          <h2>Problems Found &amp; How We Handled Them</h2>
          <p class="panel-sub">Every anomaly detected automatically without hiding or silently editing source records.</p>
        </div>
        <div class="severity-pills">
          <span class="badge badge-critical">${analysis.severityCounts.critical} Critical</span>
          <span class="badge badge-warning">${analysis.severityCounts.warning} Check</span>
          <span class="badge badge-info">${analysis.severityCounts.info} Note</span>
        </div>
      </div>

      ${analysis.issues.length === 0 ? `
        <div class="clean-state">No data quality issues detected in this dataset.</div>
      ` : `
        <div class="issues-grid">
          ${visibleIssues.map((issue) => `
            <article class="issue-card issue-${issue.severity}">
              <div class="issue-top">
                <span class="badge badge-${issue.severity}">${severityLabel(issue.severity)}</span>
                <span class="issue-cat">${escapeHtml(issue.category)}</span>
                ${issue.filingIds?.length ? `<span class="issue-ids">${issue.filingIds.map((id) => `<code>${escapeHtml(id)}</code>`).join(' ')}</span>` : ''}
              </div>
              <h3>${escapeHtml(issue.title)}</h3>
              <p class="issue-summary">${escapeHtml(issue.summary)}</p>
              <div class="issue-handling"><strong>How handled:</strong> ${escapeHtml(issue.handling)}</div>
            </article>
          `).join('')}
        </div>
        ${hiddenIssuesCount > 0 ? `
          <div class="center-row">
            <button class="btn btn-secondary" data-action="toggle-issues">Show all ${analysis.issues.length} findings (+${hiddenIssuesCount} more)</button>
          </div>
        ` : (analysis.issues.length > 5 ? `
          <div class="center-row">
            <button class="btn btn-secondary" data-action="toggle-issues">Show fewer findings</button>
          </div>
        ` : '')}
      `}

      ${analysis.loans.length > 0 ? `
        <div class="loan-strip">
          <h3>Loan &amp; Charge Reconciliation</h3>
          <div class="loan-grid">
            ${analysis.loans.map((loan) => `
              <div class="loan-card ${loan.conflict ? 'loan-conflict' : ''}">
                <div class="loan-head">
                  <strong>${escapeHtml(loan.lender)}</strong>
                  <span class="loan-amt">${escapeHtml(formatMoney(loan.amountInr, displayUnit))}</span>
                </div>
                <span class="badge ${loan.conflict ? 'badge-critical' : 'badge-ok'}">
                  ${loan.status === 'date-conflict' ? 'Conflicting Dates' : loan.status === 'repaid' ? 'Repaid' : loan.status === 'open' ? 'Open Charge' : 'Unmatched Repayment'}
                </span>
                <p>${escapeHtml(loan.explanation)}</p>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </section>

    <section class="panel" id="timeline-section">
      <div class="panel-head">
        <div>
          <div class="section-eyebrow">Section 04</div>
          <h2>Company Story, Year by Year</h2>
          <p class="panel-sub">Financials, capital raises, loans, board changes, and compliance gaps in one view.</p>
        </div>
        <div class="filter-pills" role="group" aria-label="Filter timeline">
          ${[
            ['all', 'All'],
            ['financials', 'Financials'],
            ['capital', 'Capital & Debt'],
            ['governance', 'Board & Returns'],
            ['issues', 'Issues Only'],
          ].map(([key, label]) => `
            <button class="pill-btn ${timelineFilter === key ? 'active' : ''}" data-filter="${key}">${label}</button>
          `).join('')}
        </div>
      </div>

      <ol class="timeline">
        ${timelineItems.length === 0
          ? `<li class="timeline-empty">No events match this filter.</li>`
          : timelineItems.map((item) => `
            <li class="timeline-item tone-${item.tone} ${item.isDimmed ? 'dimmed' : ''}">
              <div class="tl-marker" aria-hidden="true"></div>
              <div class="tl-body">
                <div class="tl-head">
                  <span class="tl-date">${escapeHtml(item.dateLabel)}</span>
                  <span class="tl-badge">${escapeHtml(item.typeLabel)}</span>
                  ${item.ids.map((id) => `<code>${escapeHtml(id)}</code>`).join(' ')}
                </div>
                <h3>${escapeHtml(item.title)}</h3>
                <p>${escapeHtml(item.detail)}</p>
              </div>
            </li>
          `).join('')}
      </ol>
    </section>

    <section class="panel" id="ledger-section">
      <div class="panel-head">
        <div>
          <div class="section-eyebrow">Section 05</div>
          <h2>Full Filings Audit Ledger</h2>
          <p class="panel-sub">Showing ${filteredRecords.length === 0 ? 0 : pageStart + 1}–${Math.min(pageStart + ledgerPageSize, filteredRecords.length)} of ${filteredRecords.length} rows (click any row to inspect raw JSON).</p>
        </div>
        <input type="search" id="ledgerSearchInput" class="search-input" placeholder="Search ID, form, FY, lender…" value="${escapeHtml(ledgerSearch)}" aria-label="Search filings ledger" />
      </div>

      <div class="table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Form</th>
              <th>FY</th>
              <th>Filed Date</th>
              <th>Key Figures</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${pageSlice.length === 0 ? `
              <tr><td colspan="6" class="table-empty">No filings match "${escapeHtml(ledgerSearch)}".</td></tr>
            ` : pageSlice.map((r) => `
              <tr class="ledger-row row-${r.status}" data-row-index="${r.rowIndex}" tabindex="0">
                <td><code>${escapeHtml(r.id)}</code></td>
                <td>${escapeHtml(r.form)}${r.note ? ` <span class="note-chip">${escapeHtml(r.note)}</span>` : ''}</td>
                <td>${escapeHtml(r.financialYear || '—')}</td>
                <td class="nowrap">
                  ${escapeHtml(r.filedIso || r.filedRaw || '—')}
                  ${r.dateFormat === 'dmy' ? `<span class="mini-flag" title="Original date was ${escapeHtml(r.filedRaw)}">DMY</span>` : ''}
                </td>
                <td>${escapeHtml(summarizeRecord(r, displayUnit))}</td>
                <td>${renderStatusPills(r)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      ${totalPages > 1 ? `
        <div class="pagination">
          <button class="btn btn-secondary btn-sm" data-page="${safePage - 1}" ${safePage <= 1 ? 'disabled' : ''}>← Prev</button>
          <span>Page ${safePage} of ${totalPages}</span>
          <button class="btn btn-secondary btn-sm" data-page="${safePage + 1}" ${safePage >= totalPages ? 'disabled' : ''}>Next →</button>
        </div>
      ` : ''}
    </section>
  `;
}

function summarizeRecord(r, displayUnit) {
  if (r.formKey === 'accounts') {
    if (r.revenueInr === null) return `Invalid figures (${r.unitRaw ?? 'no unit'})`;
    return `Rev ${formatMoney(r.revenueInr, displayUnit)} · Profit ${formatMoney(r.profitInr, displayUnit)}`;
  }
  if (r.formKey === 'annual return') {
    return r.shareholders !== null ? `${r.shareholders} shareholders` : '—';
  }
  if (r.formKey === 'incorporation') {
    const cap = r.capitalInr !== null ? formatMoney(r.capitalInr, displayUnit) : '—';
    const dirs = r.directors?.length ? ` · ${r.directors.join(', ')}` : '';
    return `Capital ${cap}${dirs}`;
  }
  if (r.formKey === 'share allotment') {
    const price = r.shares && r.raisedInr ? ` (₹${Math.round(r.raisedInr / r.shares)}/share)` : '';
    return `${r.shares?.toLocaleString('en-IN') ?? '—'} shares · ${formatMoney(r.raisedInr, displayUnit)}${price}`;
  }
  if (r.formKey === 'director joined' || r.formKey === 'director left') {
    return r.directorName || '—';
  }
  if (r.formKey === 'loan registered' || r.formKey === 'loan repaid') {
    return `${r.lender} · ${formatMoney(r.amountInr, displayUnit)}`;
  }
  return r.note || '—';
}

function renderStatusPills(r) {
  const pills = [];
  if (r.status === 'duplicate') pills.push('<span class="badge badge-warning">Duplicate</span>');
  else if (r.status === 'superseded') pills.push('<span class="badge badge-muted">Superseded</span>');
  else pills.push('<span class="badge badge-ok">Active</span>');

  if (r.flags.includes('suspect-unit')) pills.push('<span class="badge badge-critical">Suspect unit</span>');
  if (r.flags.includes('date-conflict')) pills.push('<span class="badge badge-critical">Date conflict</span>');
  if (r.flags.includes('revised')) pills.push('<span class="badge badge-info">Revised</span>');
  if (r.flags.includes('late-filing')) pills.push('<span class="badge badge-muted">Late</span>');
  if (r.flags.includes('id-conflict')) pills.push('<span class="badge badge-critical">ID conflict</span>');
  return `<div class="status-cell">${pills.join('')}</div>`;
}

function buildTimelineItems(analysis, viewMode, displayUnit) {
  const items = [];

  if (analysis.incorporation) {
    const inc = analysis.incorporation;
    items.push({
      sortKey: inc.filedTimestamp || 0,
      dateLabel: formatReadableDate(inc.filedIso || inc.filedRaw),
      group: 'governance',
      typeLabel: 'Incorporation',
      ids: [inc.id],
      title: `Founded with ${formatMoney(inc.capitalInr, displayUnit)} capital`,
      detail: inc.directors?.length ? `First directors: ${inc.directors.join(' and ')}.` : 'Founding record filed.',
      tone: 'blue',
      hasIssue: false,
      isDimmed: false,
    });
  }

  analysis.timelineYears.forEach((entry, idx) => {
    const prev = idx > 0 ? analysis.timelineYears[idx - 1] : null;
    if (entry.isGap) {
      items.push({
        sortKey: Date.UTC(entry.startYear + 1, 9, 30),
        dateLabel: `FY ${entry.fy}`,
        group: 'financials',
        typeLabel: 'Missing Filing',
        ids: [],
        title: `No Accounts filed for FY ${entry.fy}`,
        detail: 'Data gap between adjacent financial years. Left blank rather than estimated.',
        tone: 'critical',
        hasIssue: true,
        isDimmed: false,
      });
      return;
    }

    const { headline, detail, tone } = buildYearHeadline(entry, prev, viewMode, displayUnit);
    const hasIssue =
      entry.suspectUnit ||
      entry.lateFiling ||
      entry.record.flags.includes('revised') ||
      entry.record.flags.includes('had-duplicate');

    items.push({
      sortKey: entry.record.filedTimestamp || Date.UTC(entry.startYear + 1, 9, 30),
      dateLabel: `FY ${entry.fy}`,
      group: 'financials',
      typeLabel: entry.record.flags.includes('revised') ? 'Accounts (Revised)' : 'Accounts',
      ids: [entry.record.id, ...entry.superseded.map((s) => `${s.id} (orig)`)],
      title: headline,
      detail,
      tone: tone === 'loss' ? 'critical' : tone,
      hasIssue,
      isDimmed: false,
    });
  });

  for (const r of analysis.records) {
    if (r.status !== 'active') continue;
    if (r.formKey === 'share allotment') {
      const pps = r.shares && r.raisedInr ? ` at ₹${Math.round(r.raisedInr / r.shares).toLocaleString('en-IN')}/share` : '';
      items.push({
        sortKey: r.filedTimestamp || 0,
        dateLabel: formatReadableDate(r.filedIso || r.filedRaw),
        group: 'capital',
        typeLabel: 'Share Allotment',
        ids: [r.id],
        title: `Raised ${formatMoney(r.raisedInr, displayUnit)}`,
        detail: `Issued ${r.shares?.toLocaleString('en-IN') ?? '—'} new shares${pps}.`,
        tone: 'blue',
        hasIssue: false,
        isDimmed: false,
      });
    } else if (r.formKey === 'director left' || r.formKey === 'director joined') {
      const joined = r.formKey === 'director joined';
      items.push({
        sortKey: r.filedTimestamp || 0,
        dateLabel: formatReadableDate(r.filedIso || r.filedRaw),
        group: 'governance',
        typeLabel: joined ? 'Director Joined' : 'Director Left',
        ids: [r.id],
        title: `${r.directorName || 'Unnamed director'} ${joined ? 'joined the board' : 'stepped down'}`,
        detail: joined ? 'Recorded as an active director from this filing.' : 'Removed from active director roster.',
        tone: 'neutral',
        hasIssue: false,
        isDimmed: false,
      });
    } else if (r.formKey === 'loan registered' || r.formKey === 'loan repaid') {
      const conflict = r.flags.includes('date-conflict');
      items.push({
        sortKey: r.filedTimestamp || 0,
        dateLabel: formatReadableDate(r.filedIso || r.filedRaw),
        group: 'capital',
        typeLabel: r.formKey === 'loan registered' ? 'Loan Registered' : 'Loan Repaid',
        ids: [r.id],
        title: `${r.lender} · ${formatMoney(r.amountInr, displayUnit)}`,
        detail: conflict
          ? 'Date conflict detected: repayment is dated before loan registration. Verify against MCA charge index.'
          : (r.formKey === 'loan registered' ? 'New charge registered.' : 'Charge marked repaid.'),
        tone: conflict ? 'critical' : 'neutral',
        hasIssue: conflict,
        isDimmed: false,
      });
    } else if (r.formKey === 'annual return') {
      items.push({
        sortKey: r.filedTimestamp || 0,
        dateLabel: `FY ${r.financialYear || r.filedIso}`,
        group: 'governance',
        typeLabel: 'Annual Return',
        ids: [r.id],
        title: `${r.shareholders ?? '—'} shareholders reported`,
        detail: `Filed ${formatReadableDate(r.filedIso || r.filedRaw)}.`,
        tone: 'neutral',
        hasIssue: false,
        isDimmed: false,
      });
    }
  }

  return items.sort((a, b) => a.sortKey - b.sortKey);
}
