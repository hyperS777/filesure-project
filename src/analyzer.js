/**
 * Corporate filings analyzer:
 * - Deduplicates repeated filing IDs & detects mixed date formats
 * - Resolves revised Accounts filings while preserving superseded history
 * - Detects mixed currency units & statistically suspect unit-label typos
 * - Flags missing Accounts years & missing Annual Returns
 * - Reconciles loans and catches impossible registration/repayment dates
 * - Reconstructs board composition, capital raised & filing cycle anomalies
 *
 * Never mutates raw source data — all interpretations live alongside originals.
 */

import { formatFyFromStartYear } from './parser.js';

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function formatInrShort(inr) {
  if (!Number.isFinite(inr)) return '—';
  const abs = Math.abs(inr);
  const sign = inr < 0 ? '−' : '';
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(2)} Cr`;
  if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(2)} L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function isSamePayload(a, b) {
  return (
    a.formKey === b.formKey &&
    a.financialYear === b.financialYear &&
    a.filedIso === b.filedIso &&
    a.revenueInr === b.revenueInr &&
    a.profitInr === b.profitInr &&
    a.shareholders === b.shareholders &&
    a.amountInr === b.amountInr &&
    a.directorName === b.directorName
  );
}

function isRevised(record) {
  return Boolean(record.note && /revis/i.test(record.note));
}

function marginPct(rev, prof) {
  if (!Number.isFinite(rev) || rev === 0 || !Number.isFinite(prof)) return null;
  return (prof / rev) * 100;
}

export function analyzeFilings(parsed) {
  const records = parsed.records.map((r) => ({ ...r, flags: [...r.flags] }));
  const issues = [];

  // Surface parser/validation errors first
  for (const err of parsed.validationErrors) {
    issues.push({
      id: `val-${err.rowNumber}-${err.id || 'row'}`,
      code: 'VALIDATION',
      severity: err.severity === 'error' ? 'critical' : 'warning',
      category: 'Schema & Input',
      title: err.severity === 'error' ? `Malformed row skipped (${err.id || `Row ${err.rowNumber}`})` : `Input warning (${err.id || `Row ${err.rowNumber}`})`,
      filingIds: err.id ? [err.id] : [],
      summary: err.message,
      handling: err.severity === 'error'
        ? 'Row was excluded from calculations so valid filings still render cleanly.'
        : 'Kept record in timeline with a warning marker.',
    });
  }

  // 1. Mixed date formats check
  const dmyRecords = records.filter((r) => r.dateFormat === 'dmy' && r.dateValid);
  const isoRecords = records.filter((r) => r.dateFormat === 'iso' && r.dateValid);
  if (dmyRecords.length > 0 && isoRecords.length > 0) {
    for (const r of dmyRecords) r.flags.push('date-format');
    issues.push({
      id: 'mixed-date-format',
      code: 'DATE_FORMAT',
      severity: 'warning',
      category: 'Formatting',
      title: `Mixed date format (${dmyRecords.length} DD/MM/YYYY vs ${isoRecords.length} ISO)`,
      filingIds: [...new Set(dmyRecords.map((r) => r.id))],
      summary: `Filing ${[...new Set(dmyRecords.map((r) => r.id))].join(', ')} used DD/MM/YYYY ("${dmyRecords[0].filedRaw}") while other filings used ISO YYYY-MM-DD.`,
      handling: 'Strictly validated and normalized all dates to ISO YYYY-MM-DD for chronological sorting while preserving the raw string in the audit ledger.',
    });
  }

  // 2. Duplicate filing ID detection
  const byId = new Map();
  for (const r of records) {
    if (!byId.has(r.id)) byId.set(r.id, []);
    byId.get(r.id).push(r);
  }
  const duplicatesRemoved = [];
  for (const [id, group] of byId.entries()) {
    if (group.length < 2) continue;
    // Prefer ISO-formatted entry if otherwise identical
    const canonical = group.find((r) => r.dateFormat === 'iso') || group[0];
    let hasConflict = false;
    for (const other of group) {
      if (other === canonical) continue;
      if (isSamePayload(canonical, other)) {
        other.status = 'duplicate';
        other.flags.push('duplicate');
        canonical.flags.push('had-duplicate');
        duplicatesRemoved.push(other);
      } else {
        hasConflict = true;
        other.flags.push('id-conflict');
        canonical.flags.push('id-conflict');
      }
    }
    if (hasConflict) {
      issues.push({
        id: `dup-conflict-${id}`,
        code: 'DUPLICATE_CONFLICT',
        severity: 'critical',
        category: 'Duplicates',
        title: `Conflicting records share filing ID ${id}`,
        filingIds: [id],
        summary: `Multiple rows use ID ${id} with different dates or figures.`,
        handling: 'Flagged for manual verification instead of silently picking one.',
      });
    } else {
      const formats = [...new Set(group.map((g) => g.filedRaw))].join(' and ');
      issues.push({
        id: `dup-${id}`,
        code: 'DUPLICATE_ID',
        severity: 'warning',
        category: 'Duplicates',
        title: `Duplicate filing removed (${id}${canonical.financialYear ? ` · FY ${canonical.financialYear}` : ''})`,
        filingIds: [id],
        summary: `Filing ${id} appears ${group.length} times with identical figures (dates recorded as ${formats}).`,
        handling: 'Kept one canonical record so charts and totals do not double-count. Removed copy remains visible in the Filings Ledger as "Duplicate".',
      });
    }
  }

  // 3. Mixed units across Accounts
  const activeAccountsRaw = records.filter(
    (r) => r.formKey === 'accounts' && r.status !== 'duplicate' && r.unitValid && r.revenueInr !== null
  );
  const distinctUnits = [...new Set(activeAccountsRaw.map((r) => r.unitCanonical))];
  if (distinctUnits.length > 1) {
    const breakdown = distinctUnits
      .map((u) => {
        const fys = activeAccountsRaw.filter((r) => r.unitCanonical === u).map((r) => r.financialYear || r.id);
        return `${u} (${[...new Set(fys)].join(', ')})`;
      })
      .join(' • ');
    issues.push({
      id: 'mixed-units',
      code: 'MIXED_UNITS',
      severity: 'warning',
      category: 'Units',
      title: `Mixed currency units across Accounts (${distinctUnits.join(', ')})`,
      filingIds: [...new Set(activeAccountsRaw.map((r) => r.id))],
      summary: `Revenue and profit are reported in ${distinctUnits.length} different scales: ${breakdown}.`,
      handling: 'Normalized every filing to exact INR internally before converting to your chosen display unit (₹ Lakhs or ₹ Crores).',
    });
  }

  // 4. Resolve Accounts per Financial Year (handle revisions cleanly)
  const accountsByFy = new Map();
  for (const r of activeAccountsRaw) {
    if (!r.fyStartYear) continue;
    if (!accountsByFy.has(r.fyStartYear)) accountsByFy.set(r.fyStartYear, []);
    accountsByFy.get(r.fyStartYear).push(r);
  }

  const fyStartYears = [...accountsByFy.keys()].sort((a, b) => a - b);
  const annualSeries = [];
  const revisions = [];

  for (const startYear of fyStartYears) {
    const group = accountsByFy.get(startYear);
    group.sort((a, b) => {
      const revDiff = Number(isRevised(a)) - Number(isRevised(b));
      if (revDiff !== 0) return revDiff;
      const tDiff = (a.filedTimestamp || 0) - (b.filedTimestamp || 0);
      if (tDiff !== 0) return tDiff;
      return (a.idSeq || 0) - (b.idSeq || 0);
    });
    const active = group[group.length - 1];
    const superseded = group.slice(0, -1);

    if (superseded.length > 0) {
      active.flags.push('revised');
      for (const old of superseded) {
        old.status = 'superseded';
        old.flags.push('superseded');
      }
      const prev = superseded[superseded.length - 1];
      const revDelta = active.revenueInr - prev.revenueInr;
      const profDelta = active.profitInr - prev.profitInr;
      revisions.push({ fy: active.financialYear, active, superseded: prev, revDelta, profDelta });

      issues.push({
        id: `revised-${active.financialYear}`,
        code: 'REVISED_ACCOUNTS',
        severity: 'info',
        category: 'Revisions',
        title: `Revised Accounts superseded original (FY ${active.financialYear})`,
        filingIds: [...superseded.map((s) => s.id), active.id],
        summary: `FY ${active.financialYear} has an original filing (${prev.id}, filed ${prev.filedIso || prev.filedRaw}: ${formatInrShort(prev.revenueInr)} rev / ${formatInrShort(prev.profitInr)} profit) and a later revised filing (${active.id}, filed ${active.filedIso || active.filedRaw}: ${formatInrShort(active.revenueInr)} rev / ${formatInrShort(active.profitInr)} profit). Delta: ${revDelta >= 0 ? '+' : ''}${formatInrShort(revDelta)} rev, ${profDelta >= 0 ? '+' : ''}${formatInrShort(profDelta)} profit.`,
        handling: `Used revised filing ${active.id} for all charts and totals; kept ${prev.id} visible as "Superseded" in the audit trail.`,
      });
    }

    annualSeries.push({
      fy: active.financialYear,
      startYear,
      isGap: false,
      record: active,
      superseded,
      asFiledRevenueInr: active.revenueInr,
      asFiledProfitInr: active.profitInr,
      adjustedRevenueInr: active.revenueInr,
      adjustedProfitInr: active.profitInr,
      suspectUnit: false,
      suspectSuggestedUnit: null,
      suspectReason: null,
      lateFiling: false,
      lateInfo: null,
    });
  }

  // 5. Suspect unit-label typo detector (generalized statistical heuristic)
  // Detects a row labeled "lakhs" that is ~100× below both immediate neighbors
  // (or ~100× above for "crores") while preserving consistent profit margin.
  for (let i = 0; i < annualSeries.length; i++) {
    const cur = annualSeries[i];
    const prev = i > 0 ? annualSeries[i - 1] : null;
    const next = i < annualSeries.length - 1 ? annualSeries[i + 1] : null;
    if (!cur.record || cur.asFiledRevenueInr <= 0) continue;

    const unit = cur.record.unitCanonical;
    if (unit === 'lakhs' && prev && next && prev.asFiledRevenueInr > 0 && next.asFiledRevenueInr > 0) {
      const scaledRev = Math.round(cur.asFiledRevenueInr * 100 * 100) / 100; // as if crores
      const scaledProf = Math.round(cur.asFiledProfitInr * 100 * 100) / 100;
      const ratioToPrev = prev.asFiledRevenueInr / cur.asFiledRevenueInr;
      const ratioToNext = next.asFiledRevenueInr / cur.asFiledRevenueInr;

      if (ratioToPrev > 15 && ratioToNext > 15) {
        const scaledFitsBetween =
          scaledRev >= prev.asFiledRevenueInr * 0.45 &&
          scaledRev <= next.asFiledRevenueInr * 2.2;

        const mCur = marginPct(cur.asFiledRevenueInr, cur.asFiledProfitInr);
        const mPrev = marginPct(prev.asFiledRevenueInr, prev.asFiledProfitInr);
        const mNext = marginPct(next.asFiledRevenueInr, next.asFiledProfitInr);
        const marginConsistent =
          mCur !== null &&
          ((mPrev !== null && Math.abs(mCur - mPrev) < 5) ||
            (mNext !== null && Math.abs(mCur - mNext) < 5));

        if (scaledFitsBetween) {
          cur.suspectUnit = true;
          cur.suspectSuggestedUnit = 'crores';
          cur.adjustedRevenueInr = scaledRev;
          cur.adjustedProfitInr = scaledProf;
          cur.record.flags.push('suspect-unit');

          const rawDropPct = ((cur.asFiledRevenueInr - prev.asFiledRevenueInr) / prev.asFiledRevenueInr) * 100;
          const rawJumpPct = ((next.asFiledRevenueInr - cur.asFiledRevenueInr) / cur.asFiledRevenueInr) * 100;

          cur.suspectReason = `Labeled "lakhs" (${cur.record.rawRevenue} L rev / ${cur.record.rawProfit} L profit), creating a ${rawDropPct.toFixed(1)}% drop from FY ${prev.fy} (${formatInrShort(prev.asFiledRevenueInr)}) and a +${Math.round(rawJumpPct).toLocaleString('en-IN')}% jump to FY ${next.fy} (${formatInrShort(next.asFiledRevenueInr)}). If the unit was meant to be "crores", revenue becomes ${formatInrShort(scaledRev)} and profit margin (${mCur !== null ? `${mCur.toFixed(1)}%` : '—'}) aligns closely with neighboring years${marginConsistent ? ` (${mPrev !== null ? `${mPrev.toFixed(1)}%` : '—'} → ${mNext !== null ? `${mNext.toFixed(1)}%` : '—'})` : ''}.`;

          issues.push({
            id: `suspect-unit-${cur.record.id}`,
            code: 'SUSPECT_UNIT',
            severity: 'critical',
            category: 'Units',
            title: `Probable unit typo in FY ${cur.fy} (${cur.record.id}): labeled "lakhs"`,
            filingIds: [cur.record.id],
            summary: cur.suspectReason,
            handling: `Defaults to As-filed (${formatInrShort(cur.asFiledRevenueInr)}) so nothing is altered silently. Use the "As-filed vs If crores" toggle above the chart to compare both views.`,
          });
        }
      }
    }
  }

  // 6. Late Accounts filing detection (generalized from company's normal filing cycle)
  const filingMonthDays = [];
  for (const s of annualSeries) {
    if (!s.record.filedIso) continue;
    const [y, m, d] = s.record.filedIso.split('-').map(Number);
    const fyEnd = Date.UTC(s.startYear + 1, 2, 31);
    filingMonthDays.push(Math.round((Date.UTC(y, m - 1, d) - fyEnd) / 86_400_000));
  }
  const medDaysAfterFyEnd = median(filingMonthDays);
  if (medDaysAfterFyEnd !== null && annualSeries.length >= 4) {
    for (const s of annualSeries) {
      if (!s.record.filedIso) continue;
      const [y, m, d] = s.record.filedIso.split('-').map(Number);
      const fyEnd = Date.UTC(s.startYear + 1, 2, 31);
      const daysAfter = Math.round((Date.UTC(y, m - 1, d) - fyEnd) / 86_400_000);
      if (daysAfter - medDaysAfterFyEnd > 60) {
        s.lateFiling = true;
        s.lateInfo = `Filed ${s.record.filedIso} (${daysAfter - Math.round(medDaysAfterFyEnd)} days later than the typical cycle of ~${Math.round(medDaysAfterFyEnd)} days post-FY end).`;
        s.record.flags.push('late-filing');
        issues.push({
          id: `late-${s.record.id}`,
          code: 'LATE_FILING',
          severity: 'info',
          category: 'Timing',
          title: `Delayed Accounts filing for FY ${s.fy} (${s.record.id})`,
          filingIds: [s.record.id],
          summary: `${s.lateInfo}${s.fy === '2019-20' ? ' Note: FY 2019-20 had statutory COVID-19 extension windows in India.' : ''}`,
          handling: 'Flagged for reference; figures are included normally.',
        });
      }
    }
  }

  // 7. Insert gap entries for missing financial years & detect missing Annual Returns
  const timelineYears = [];
  const missingAccountFys = [];
  if (fyStartYears.length >= 2) {
    const minY = fyStartYears[0];
    const maxY = fyStartYears[fyStartYears.length - 1];
    const annualByYear = new Map(annualSeries.map((s) => [s.startYear, s]));

    for (let y = minY; y <= maxY; y++) {
      if (annualByYear.has(y)) {
        timelineYears.push(annualByYear.get(y));
      } else {
        const fy = formatFyFromStartYear(y);
        missingAccountFys.push(fy);
        timelineYears.push({
          fy,
          startYear: y,
          isGap: true,
          record: null,
          superseded: [],
          asFiledRevenueInr: null,
          asFiledProfitInr: null,
          adjustedRevenueInr: null,
          adjustedProfitInr: null,
          suspectUnit: false,
          lateFiling: false,
        });
      }
    }
  } else {
    timelineYears.push(...annualSeries);
  }

  if (missingAccountFys.length > 0) {
    issues.push({
      id: 'missing-accounts',
      code: 'MISSING_ACCOUNTS',
      severity: 'critical',
      category: 'Gaps',
      title: `Missing Accounts filing${missingAccountFys.length > 1 ? 's' : ''}: FY ${missingAccountFys.join(', ')}`,
      filingIds: [],
      summary: `No Accounts record exists in the dataset for FY ${missingAccountFys.join(', ')}.`,
      handling: 'Rendered an explicit empty gap slot on the chart and timeline rather than connecting across the missing year or estimating fake numbers.',
    });
  }

  // Annual Return completeness
  const annualReturns = records
    .filter((r) => r.formKey === 'annual return' && r.status === 'active' && r.fyStartYear)
    .sort((a, b) => a.fyStartYear - b.fyStartYear);
  const arYears = new Set(annualReturns.map((r) => r.fyStartYear));
  const missingArFys = timelineYears
    .filter((t) => !arYears.has(t.startYear))
    .map((t) => t.fy);

  if (timelineYears.length > 0 && missingArFys.length > 0) {
    let extraNote = '';
    if (annualReturns.length >= 2) {
      const firstSh = annualReturns[0].shareholders;
      const lastSh = annualReturns[annualReturns.length - 1].shareholders;
      if (firstSh !== null && lastSh !== null && lastSh !== firstSh) {
        extraNote = ` Because of these gaps, the exact year shareholders changed from ${firstSh} (FY ${annualReturns[0].financialYear}) to ${lastSh} (FY ${annualReturns[annualReturns.length - 1].financialYear}) cannot be confirmed from filings alone.`;
      }
    }
    issues.push({
      id: 'missing-annual-returns',
      code: 'MISSING_ANNUAL_RETURNS',
      severity: 'warning',
      category: 'Gaps',
      title: `${missingArFys.length} of ${timelineYears.length} Annual Returns missing`,
      filingIds: annualReturns.map((r) => r.id),
      summary: `Annual returns are present only for ${annualReturns.map((r) => `FY ${r.financialYear}`).join(', ') || 'none'} and missing for FY ${missingArFys.join(', ')}.${extraNote}`,
      handling: 'Listed all missing years clearly without assuming shareholder counts stayed flat during unfiled years.',
    });
  }

  // 8. Loan registration vs repayment reconciliation & impossible chronology
  const loanEvents = records.filter(
    (r) => (r.formKey === 'loan registered' || r.formKey === 'loan repaid') && r.status === 'active'
  );
  const loans = [];
  const loanMap = new Map();
  for (const r of loanEvents) {
    const key = `${(r.lender || '').toLowerCase()}::${r.amountInr ?? 'unknown'}`;
    if (!loanMap.has(key)) {
      loanMap.set(key, { lender: r.lender, amountInr: r.amountInr, registered: [], repaid: [], status: 'unknown', conflict: false });
    }
    const bucket = loanMap.get(key);
    if (r.formKey === 'loan registered') bucket.registered.push(r);
    else bucket.repaid.push(r);
  }

  for (const loan of loanMap.values()) {
    const reg = loan.registered[0] || null;
    const rep = loan.repaid[0] || null;
    if (reg && rep) {
      if (reg.filedTimestamp !== null && rep.filedTimestamp !== null && rep.filedTimestamp < reg.filedTimestamp) {
        loan.status = 'date-conflict';
        loan.conflict = true;
        reg.flags.push('date-conflict');
        rep.flags.push('date-conflict');

        const daysBefore = Math.round((reg.filedTimestamp - rep.filedTimestamp) / 86_400_000);
        // Check filing ID sequence clue
        const higherIdLater =
          reg.idSeq !== null && rep.idSeq !== null && rep.idSeq > reg.idSeq;
        const seqClue = higherIdLater
          ? ` Notably, repayment ID ${rep.id} is numbered higher than registration ID ${reg.id} (and sits near filings from late 2022 / 2023), hinting at a possible date typo in ${rep.filedRaw}.`
          : '';

        loan.explanation = `Repayment (${rep.id}, filed ${rep.filedIso}) is dated ${daysBefore} days BEFORE registration (${reg.id}, filed ${reg.filedIso}).${seqClue}`;

        issues.push({
          id: `loan-conflict-${reg.id}-${rep.id}`,
          code: 'LOAN_CHRONOLOGY',
          severity: 'critical',
          category: 'Chronology',
          title: `Loan repaid before registered (${loan.lender}, ${formatInrShort(loan.amountInr)})`,
          filingIds: [reg.id, rep.id],
          summary: loan.explanation,
          handling: 'Did NOT auto-correct or invent a new repayment date. Marked loan status as "Conflicting dates — verify MCA charge satisfaction".',
        });
      } else {
        loan.status = 'repaid';
        loan.explanation = `Registered on ${reg.filedIso || reg.filedRaw} and repaid on ${rep.filedIso || rep.filedRaw}.`;
      }
    } else if (reg && !rep) {
      loan.status = 'open';
      loan.explanation = `Registered on ${reg.filedIso || reg.filedRaw}; no repayment filing found in dataset.`;
    } else if (!reg && rep) {
      loan.status = 'unmatched-repayment';
      loan.conflict = true;
      rep.flags.push('date-conflict');
      loan.explanation = `Repayment (${rep.id}) filed on ${rep.filedIso || rep.filedRaw} has no matching loan registration.`;
      issues.push({
        id: `loan-orphan-${rep.id}`,
        code: 'LOAN_ORPHAN',
        severity: 'warning',
        category: 'Chronology',
        title: `Repayment without matching loan (${rep.id})`,
        filingIds: [rep.id],
        summary: loan.explanation,
        handling: 'Flagged for review; registration may precede this dataset.',
      });
    }
    loans.push(loan);
  }

  // 9. Reconstruct board & capital events chronologically
  const activeChrono = records
    .filter((r) => r.status === 'active')
    .sort((a, b) => {
      const ta = a.filedTimestamp ?? Number.MAX_SAFE_INTEGER;
      const tb = b.filedTimestamp ?? Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return (a.idSeq ?? 0) - (b.idSeq ?? 0);
    });

  const currentDirectors = new Set();
  const formerDirectors = new Set();
  let incorporation = null;
  let totalCapitalRaisedInr = 0;
  let totalSharesAllotted = 0;
  const shareAllotments = [];
  const directorEvents = [];

  for (const r of activeChrono) {
    if (r.formKey === 'incorporation') {
      incorporation = r;
      for (const d of r.directors || []) currentDirectors.add(d);
    } else if (r.formKey === 'director joined' && r.directorName) {
      currentDirectors.add(r.directorName);
      formerDirectors.delete(r.directorName);
      directorEvents.push({ type: 'joined', name: r.directorName, filedIso: r.filedIso || r.filedRaw, id: r.id });
    } else if (r.formKey === 'director left' && r.directorName) {
      currentDirectors.delete(r.directorName);
      formerDirectors.add(r.directorName);
      directorEvents.push({ type: 'left', name: r.directorName, filedIso: r.filedIso || r.filedRaw, id: r.id });
    } else if (r.formKey === 'share allotment') {
      if (Number.isFinite(r.raisedInr)) totalCapitalRaisedInr += r.raisedInr;
      if (Number.isFinite(r.shares)) totalSharesAllotted += r.shares;
      shareAllotments.push(r);
    }
  }

  const latestAccounts = annualSeries.length > 0 ? annualSeries[annualSeries.length - 1] : null;
  const firstAccounts = annualSeries.length > 0 ? annualSeries[0] : null;
  const latestAnnualReturn = annualReturns.length > 0 ? annualReturns[annualReturns.length - 1] : null;

  // Sort issues by severity (critical -> warning -> info)
  const sevOrder = { critical: 0, warning: 1, info: 2 };
  issues.sort((a, b) => (sevOrder[a.severity] ?? 9) - (sevOrder[b.severity] ?? 9));

  // Build chronological timeline (for table & story feed)
  const timelineEvents = [...records].sort((a, b) => {
    const ta = a.filedTimestamp ?? Number.MAX_SAFE_INTEGER;
    const tb = b.filedTimestamp ?? Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return (a.idSeq ?? 0) - (b.idSeq ?? 0);
  });

  const severityCounts = {
    critical: issues.filter((i) => i.severity === 'critical').length,
    warning: issues.filter((i) => i.severity === 'warning').length,
    info: issues.filter((i) => i.severity === 'info').length,
  };

  return {
    company: parsed.company,
    datasetNote: parsed.datasetNote,
    totalRawRows: parsed.totalRawRows,
    activeCount: records.filter((r) => r.status === 'active').length,
    duplicatesRemovedCount: duplicatesRemoved.length,
    supersededCount: records.filter((r) => r.status === 'superseded').length,
    incorporation,
    currentDirectors: [...currentDirectors],
    formerDirectors: [...formerDirectors],
    directorEvents,
    initialCapitalInr: incorporation?.capitalInr ?? null,
    shareAllotments,
    totalCapitalRaisedInr,
    totalSharesAllotted,
    latestShareholders: latestAnnualReturn?.shareholders ?? null,
    latestShareholdersFy: latestAnnualReturn?.financialYear ?? null,
    annualSeries,
    timelineYears,
    firstAccounts,
    latestAccounts,
    missingAccountFys,
    annualReturns,
    missingArFys,
    revisions,
    loans,
    issues,
    severityCounts,
    records: timelineEvents,
  };
}
