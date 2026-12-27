/**
 * Generates plain-English storytelling copy from analyzed filings.
 * Dynamically adapts to "as-filed" vs "adjusted" interpretation mode.
 */

export function formatMoney(inr, unit = 'auto') {
  if (inr === null || inr === undefined || !Number.isFinite(inr)) return '—';
  const sign = inr < 0 ? '−' : '';
  const abs = Math.abs(inr);
  if (unit === 'crores') {
    return `${sign}₹${(abs / 10_000_000).toFixed(2)} Cr`;
  }
  if (unit === 'lakhs') {
    const val = abs / 100_000;
    const digits = val >= 100 ? 1 : 2;
    return `${sign}₹${val.toFixed(digits)} L`;
  }
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(2)} Cr`;
  if (abs >= 100_000) {
    const val = abs / 100_000;
    return `${sign}₹${val.toFixed(val >= 100 ? 1 : 2)} L`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

export function getRevProfit(yearEntry, viewMode = 'as-filed') {
  if (!yearEntry || yearEntry.isGap) return { rev: null, prof: null, isAdjusted: false };
  const useAdjusted = viewMode === 'adjusted' && yearEntry.suspectUnit;
  return {
    rev: useAdjusted ? yearEntry.adjustedRevenueInr : yearEntry.asFiledRevenueInr,
    prof: useAdjusted ? yearEntry.adjustedProfitInr : yearEntry.asFiledProfitInr,
    isAdjusted: useAdjusted,
  };
}

export function buildExecutiveStory(analysis, viewMode = 'as-filed', displayUnit = 'auto') {
  if (!analysis || analysis.totalRawRows === 0) {
    return 'No filings loaded yet. Upload or paste a company filings JSON to generate its story.';
  }

  const parts = [];
  if (analysis.incorporation) {
    const d = analysis.incorporation.filedIso || analysis.incorporation.filedRaw;
    const cap = analysis.initialCapitalInr !== null ? ` with ${formatMoney(analysis.initialCapitalInr, displayUnit)} initial capital` : '';
    const dirs = analysis.incorporation.directors?.length
      ? ` by ${analysis.incorporation.directors.join(' and ')}`
      : '';
    parts.push(`${analysis.company} was incorporated on ${formatReadableDate(d)}${dirs}${cap}.`);
  } else {
    parts.push(`${analysis.company} has ${analysis.totalRawRows} filings on record.`);
  }

  if (analysis.firstAccounts && analysis.latestAccounts && analysis.firstAccounts !== analysis.latestAccounts) {
    const first = getRevProfit(analysis.firstAccounts, viewMode);
    const latest = getRevProfit(analysis.latestAccounts, viewMode);
    const multiple = first.rev > 0 ? (latest.rev / first.rev) : null;
    const growthPhrase = multiple && multiple >= 1.5
      ? ` (${multiple.toFixed(1)}× growth)`
      : '';
    const profitState = latest.prof >= 0 ? 'profitable' : 'loss-making';
    const margin = latest.rev > 0 ? `${((latest.prof / latest.rev) * 100).toFixed(1)}% margin` : '';
    parts.push(
      `Revenue grew from ${formatMoney(first.rev, displayUnit)} in FY ${analysis.firstAccounts.fy} to ${formatMoney(latest.rev, displayUnit)} in FY ${analysis.latestAccounts.fy}${growthPhrase}, moving from ${first.prof < 0 ? `a ${formatMoney(Math.abs(first.prof), displayUnit)} loss` : `${formatMoney(first.prof, displayUnit)} profit`} to ${profitState} at ${formatMoney(latest.prof, displayUnit)}${margin ? ` (${margin})` : ''}.`
    );
  } else if (analysis.latestAccounts) {
    const latest = getRevProfit(analysis.latestAccounts, viewMode);
    parts.push(
      `Latest Accounts (FY ${analysis.latestAccounts.fy}) report ${formatMoney(latest.rev, displayUnit)} revenue and ${formatMoney(latest.prof, displayUnit)} profit.`
    );
  }

  if (analysis.totalCapitalRaisedInr > 0) {
    parts.push(`The company raised ${formatMoney(analysis.totalCapitalRaisedInr, displayUnit)} via share allotment.`);
  }

  const critical = analysis.severityCounts.critical;
  const suspect = analysis.annualSeries.find((s) => s.suspectUnit);
  const gapText = analysis.missingAccountFys.length > 0 ? `missing FY ${analysis.missingAccountFys.join(', ')} accounts` : null;
  const loanConflict = analysis.loans.find((l) => l.conflict);
  const highlights = [gapText];
  if (suspect) {
    highlights.push(
      viewMode === 'adjusted'
        ? `FY ${suspect.fy} adjusted to crores (flagged)`
        : `a probable unit typo in FY ${suspect.fy} (shown as-filed)`
    );
  }
  if (loanConflict) highlights.push('a loan repaid before its registration date');

  const cleanHighlights = highlights.filter(Boolean);
  if (cleanHighlights.length > 0) {
    parts.push(`Before relying on the numbers, note ${cleanHighlights.join(', ')} — ${critical} critical ${critical === 1 ? 'issue' : 'issues'} flagged below.`);
  } else if (analysis.issues.length > 0) {
    parts.push(`We flagged ${analysis.issues.length} minor filing ${analysis.issues.length === 1 ? 'note' : 'notes'} for review below.`);
  }

  return parts.join(' ');
}

export function buildYearHeadline(yearEntry, prevEntry, viewMode = 'as-filed', displayUnit = 'auto') {
  if (yearEntry.isGap) {
    return {
      headline: `Missing Accounts for FY ${yearEntry.fy}`,
      detail: 'No revenue or profit filing appears for this year. Left blank intentionally — never estimated.',
      tone: 'critical',
    };
  }

  const cur = getRevProfit(yearEntry, viewMode);
  const prev = prevEntry && !prevEntry.isGap ? getRevProfit(prevEntry, viewMode) : null;
  const margin = cur.rev > 0 ? (cur.prof / cur.rev) * 100 : null;
  const revStr = formatMoney(cur.rev, displayUnit);
  const profStr = formatMoney(cur.prof, displayUnit);

  let headline = `${revStr} revenue · ${cur.prof >= 0 ? profStr + ' profit' : formatMoney(Math.abs(cur.prof), displayUnit) + ' loss'}`;
  let tone = cur.prof < 0 ? 'loss' : 'good';

  const notes = [];
  if (yearEntry.suspectUnit) {
    tone = 'warning';
    notes.push(
      cur.isAdjusted
        ? `Adjusted to crores (raw filing says "${yearEntry.record.unitRaw}": ${yearEntry.record.rawRevenue} rev / ${yearEntry.record.rawProfit} profit).`
        : `Shown as-filed in "lakhs" — likely a unit typo for "crores" (${formatMoney(yearEntry.adjustedRevenueInr, displayUnit)} rev).`
    );
  }
  if (prev && prev.rev > 0 && cur.rev !== null) {
    const pct = ((cur.rev - prev.rev) / prev.rev) * 100;
    const sign = pct >= 0 ? '+' : '';
    notes.push(`${sign}${pct.toFixed(1)}% revenue vs FY ${prevEntry.fy}${margin !== null ? ` • ${margin.toFixed(1)}% net margin` : ''}.`);
  } else if (margin !== null) {
    notes.push(`Net margin: ${margin.toFixed(1)}%.`);
  }
  if (yearEntry.record.flags.includes('revised')) {
    notes.push(`Revised filing (${yearEntry.record.id}) supersedes original ${yearEntry.superseded.map((s) => s.id).join(', ')}.`);
  }
  if (yearEntry.record.flags.includes('had-duplicate')) {
    notes.push(`Duplicate copy of ${yearEntry.record.id} was removed automatically.`);
  }
  if (yearEntry.lateFiling) {
    notes.push(`Filed later than normal (${yearEntry.record.filedIso}).`);
  }

  return { headline, detail: notes.join(' '), tone };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatReadableDate(iso) {
  if (!iso || typeof iso !== 'string') return 'Unknown date';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  return `${Number(d)} ${MONTHS[Number(mo) - 1] || mo} ${y}`;
}
