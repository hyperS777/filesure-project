/**
 * Responsive zero-dependency SVG chart renderers:
 * 1. Revenue & Profit Combo Bar Chart (with negative baseline, missing-FY gap hatch,
 *    suspect unit dashed outline + ? badge, and revision R marker)
 * 2. Profit Margin % Trend Line Chart (visual proof of FY 2023-24 margin continuity)
 */

import { formatMoney, getRevProfit } from './narrative.js';

function escapeAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function niceCeil(val) {
  if (val <= 0) return 100;
  const exp = Math.floor(Math.log10(val));
  const frac = val / Math.pow(10, exp);
  let nice;
  if (frac <= 1) nice = 1;
  else if (frac <= 2) nice = 2;
  else if (frac <= 2.5) nice = 2.5;
  else if (frac <= 5) nice = 5;
  else nice = 10;
  return nice * Math.pow(10, exp);
}

function niceStep(range, targetTicks = 4) {
  return niceCeil(range / Math.max(1, targetTicks));
}

function formatAxisTick(inr, displayUnit) {
  if (inr === 0) return '0';
  const sign = inr < 0 ? '−' : '';
  const abs = Math.abs(inr);
  if (displayUnit === 'crores' || (displayUnit === 'auto' && abs >= 10_000_000)) {
    const v = abs / 10_000_000;
    return `${sign}${v >= 10 ? v.toFixed(0) : v.toFixed(1)}Cr`;
  }
  const v = abs / 100_000;
  return `${sign}${v >= 10 ? v.toFixed(0) : v.toFixed(1)}L`;
}

export function renderRevenueProfitChart(analysis, { viewMode = 'as-filed', displayUnit = 'auto', selectedFy = null } = {}) {
  const years = analysis.timelineYears || [];
  if (!years.length) {
    return `<div class="chart-empty">No Accounts filings available to plot.</div>`;
  }

  const slotW = years.length > 14 ? 54 : 78;
  const padL = 56;
  const padR = 20;
  const padT = 30;
  const padB = 46;
  const innerW = Math.max(320, years.length * slotW);
  const width = padL + innerW + padR;
  const height = 300;
  const innerH = height - padT - padB;

  let maxVal = 0;
  let minVal = 0;
  const points = years.map((y) => {
    const { rev, prof, isAdjusted } = getRevProfit(y, viewMode);
    if (rev !== null) maxVal = Math.max(maxVal, rev);
    if (prof !== null) {
      maxVal = Math.max(maxVal, prof);
      minVal = Math.min(minVal, prof);
    }
    return { y, rev, prof, isAdjusted };
  });

  if (maxVal === 0 && minVal === 0) maxVal = 1_000_000;
  const totalRange = maxVal - Math.min(0, minVal);
  const step = niceStep(totalRange, 4);
  const yMax = Math.ceil(maxVal / step) * step;
  const yMin = minVal < 0 ? Math.floor(minVal / step) * step : 0;
  const span = Math.max(step, yMax - yMin);

  const yPos = (val) => padT + ((yMax - val) / span) * innerH;
  const zeroY = yPos(0);

  // Gridlines
  const gridLines = [];
  for (let v = yMin; v <= yMax + step * 0.001; v += step) {
    const yy = yPos(v);
    const isZero = Math.abs(v) < 0.01;
    gridLines.push(`
      <line x1="${padL}" y1="${yy.toFixed(1)}" x2="${(padL + innerW).toFixed(1)}" y2="${yy.toFixed(1)}"
        stroke="${isZero ? '#64748B' : '#E2E8F0'}" stroke-width="${isZero ? '1.3' : '1'}" />
      <text x="${padL - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="end" class="axis-text">${escapeAttr(formatAxisTick(v, displayUnit))}</text>
    `);
  }

  const labelStep = years.length > 18 ? 2 : 1;
  const bars = points.map((pt, idx) => {
    const { y, rev, prof, isAdjusted } = pt;
    const slotX = padL + idx * slotW;
    const cx = slotX + slotW / 2;
    const isSelected = selectedFy === y.fy;
    const selBg = isSelected
      ? `<rect x="${(slotX + 3).toFixed(1)}" y="${padT - 8}" width="${(slotW - 6).toFixed(1)}" height="${(innerH + 14).toFixed(1)}" rx="8" fill="#EFF6FF" stroke="#BFDBFE" stroke-width="1" />`
      : '';
    const fyLabel = idx % labelStep === 0 || idx === years.length - 1
      ? `<text x="${cx.toFixed(1)}" y="${height - 16}" text-anchor="middle" class="axis-text ${isSelected ? 'axis-active' : ''}">${escapeAttr(y.fy)}</text>`
      : '';

    if (y.isGap) {
      return `
        <g class="chart-slot" data-fy="${escapeAttr(y.fy)}" role="button" tabindex="0" aria-label="FY ${escapeAttr(y.fy)}: Missing Accounts filing">
          ${selBg}
          <rect x="${(cx - 18).toFixed(1)}" y="${padT + 8}" width="36" height="${(zeroY - padT - 12).toFixed(1)}" rx="4"
            fill="url(#gapHatch)" stroke="#CBD5E1" stroke-dasharray="4 3" />
          <text x="${cx.toFixed(1)}" y="${(padT + (zeroY - padT) / 2).toFixed(1)}" text-anchor="middle" class="gap-label">No</text>
          <text x="${cx.toFixed(1)}" y="${(padT + (zeroY - padT) / 2 + 12).toFixed(1)}" text-anchor="middle" class="gap-label">filing</text>
          ${fyLabel}
        </g>
      `;
    }

    const barW = Math.min(20, slotW * 0.28);
    const revX = cx - barW - 2;
    const profX = cx + 2;

    const revTop = yPos(Math.max(0, rev));
    const revH = Math.max(rev > 0 ? 3 : 0, Math.abs(zeroY - revTop));

    const profIsLoss = prof < 0;
    const profTop = profIsLoss ? zeroY : yPos(prof);
    const profH = Math.max(prof !== 0 ? 3 : 0, Math.abs(yPos(prof) - zeroY));

    const revFill = y.suspectUnit ? (isAdjusted ? '#FEF3C7' : '#FFFBEB') : '#1D4ED8';
    const revStroke = y.suspectUnit ? '#B45309' : 'none';
    const revDash = y.suspectUnit ? 'stroke-dasharray="4 2" stroke-width="1.8"' : '';

    const profFill = profIsLoss ? '#B91C1C' : (y.suspectUnit ? '#FDE68A' : '#047857');
    const profStroke = y.suspectUnit ? '#B45309' : 'none';
    const profDash = y.suspectUnit ? 'stroke-dasharray="3 2" stroke-width="1.5"' : '';

    const badges = [];
    if (y.suspectUnit) {
      const by = Math.max(14, revTop - 9);
      badges.push(`
        <g>
          <circle cx="${cx.toFixed(1)}" cy="${by.toFixed(1)}" r="8" fill="#B45309" />
          <text x="${cx.toFixed(1)}" y="${(by + 3.5).toFixed(1)}" text-anchor="middle" class="svg-badge-text">${isAdjusted ? '~' : '?'}</text>
        </g>
      `);
    } else if (y.record?.flags.includes('revised')) {
      const by = Math.max(14, revTop - 9);
      badges.push(`
        <g>
          <circle cx="${cx.toFixed(1)}" cy="${by.toFixed(1)}" r="8" fill="#475569" />
          <text x="${cx.toFixed(1)}" y="${(by + 3.5).toFixed(1)}" text-anchor="middle" class="svg-badge-text">R</text>
        </g>
      `);
    }

    const aria = `FY ${y.fy}: Revenue ${formatMoney(rev, displayUnit)}, Profit ${formatMoney(prof, displayUnit)}${y.suspectUnit ? ' (suspect unit label)' : ''}`;
    return `
      <g class="chart-slot" data-fy="${escapeAttr(y.fy)}" role="button" tabindex="0" aria-label="${escapeAttr(aria)}">
        ${selBg}
        <rect x="${slotX.toFixed(1)}" y="${padT}" width="${slotW}" height="${innerH}" fill="transparent" />
        <rect x="${revX.toFixed(1)}" y="${revTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${revH.toFixed(1)}" rx="3"
          fill="${revFill}" stroke="${revStroke}" ${revDash} />
        <rect x="${profX.toFixed(1)}" y="${profTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${profH.toFixed(1)}" rx="3"
          fill="${profFill}" stroke="${profStroke}" ${profDash} />
        ${badges.join('')}
        ${fyLabel}
      </g>
    `;
  }).join('');

  return `
    <div class="chart-scroll">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" style="min-width:${Math.min(width, Math.max(320, years.length * 52))}px" role="img" aria-label="Revenue and profit by financial year">
        <defs>
          <pattern id="gapHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="8" stroke="#CBD5E1" stroke-width="2" />
          </pattern>
        </defs>
        ${gridLines.join('')}
        ${bars}
      </svg>
    </div>
  `;
}

export function renderMarginChart(analysis, { selectedFy = null } = {}) {
  const years = analysis.timelineYears || [];
  if (!years.length) return '';

  const slotW = years.length > 14 ? 54 : 78;
  const padL = 56;
  const padR = 20;
  const padT = 22;
  const padB = 38;
  const innerW = Math.max(320, years.length * slotW);
  const width = padL + innerW + padR;
  const height = 185;
  const innerH = height - padT - padB;

  const margins = years.map((y) => {
    if (y.isGap || !y.asFiledRevenueInr || y.asFiledRevenueInr <= 0) return { y, m: null };
    return { y, m: (y.asFiledProfitInr / y.asFiledRevenueInr) * 100 };
  });

  const valid = margins.map((d) => d.m).filter((v) => v !== null);
  if (!valid.length) return '';
  const maxM = Math.max(10, Math.ceil(Math.max(...valid) / 5) * 5);
  const minM = Math.min(-5, Math.floor(Math.min(...valid) / 5) * 5);
  const span = Math.max(10, maxM - minM);
  const yPos = (val) => padT + ((maxM - val) / span) * innerH;
  const zeroY = yPos(0);

  const ticks = [minM, 0, Math.round(maxM / 2), maxM].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
  const grid = ticks.map((t) => `
    <line x1="${padL}" y1="${yPos(t).toFixed(1)}" x2="${(padL + innerW).toFixed(1)}" y2="${yPos(t).toFixed(1)}"
      stroke="${t === 0 ? '#64748B' : '#E2E8F0'}" stroke-width="${t === 0 ? '1.2' : '1'}" />
    <text x="${padL - 8}" y="${(yPos(t) + 4).toFixed(1)}" text-anchor="end" class="axis-text">${t}%</text>
  `).join('');

  // Break polyline across gap years
  const segments = [];
  let current = [];
  margins.forEach((d, idx) => {
    if (d.m === null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      return;
    }
    const cx = padL + idx * slotW + slotW / 2;
    current.push({ x: cx, y: yPos(d.m), m: d.m, entry: d.y });
  });
  if (current.length > 0) segments.push(current);

  const lines = segments
    .map((seg) => `<polyline fill="none" stroke="#0F172A" stroke-width="2" stroke-linejoin="round" points="${seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" />`)
    .join('');

  const labelStep = years.length > 18 ? 2 : 1;
  const dots = margins.map((d, idx) => {
    const cx = padL + idx * slotW + slotW / 2;
    const lbl = idx % labelStep === 0 || idx === years.length - 1
      ? `<text x="${cx.toFixed(1)}" y="${height - 12}" text-anchor="middle" class="axis-text ${selectedFy === d.y.fy ? 'axis-active' : ''}">${escapeAttr(d.y.fy)}</text>`
      : '';
    if (d.m === null) {
      return `<g data-fy="${escapeAttr(d.y.fy)}" class="chart-slot"><circle cx="${cx.toFixed(1)}" cy="${zeroY.toFixed(1)}" r="3.5" fill="#CBD5E1" />${lbl}</g>`;
    }
    const cy = yPos(d.m);
    const fill = d.y.suspectUnit ? '#B45309' : (d.m < 0 ? '#B91C1C' : '#047857');
    const r = selectedFy === d.y.fy ? 6.5 : 4.5;
    return `
      <g data-fy="${escapeAttr(d.y.fy)}" class="chart-slot" role="button" tabindex="0" aria-label="FY ${escapeAttr(d.y.fy)} net margin ${d.m.toFixed(1)}%">
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}" stroke="#fff" stroke-width="1.5" />
        ${lbl}
      </g>
    `;
  }).join('');

  return `
    <div class="chart-scroll">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" style="min-width:${Math.min(width, Math.max(320, years.length * 52))}px" role="img" aria-label="Net profit margin percentage trend">
        ${grid}
        ${lines}
        ${dots}
      </svg>
    </div>
  `;
}
