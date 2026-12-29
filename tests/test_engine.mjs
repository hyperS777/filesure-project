import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFilingDate, parseFinancialYear, normalizeUnit, parseFilingsPayload } from '../src/parser.js';
import { analyzeFilings } from '../src/analyzer.js';
import { buildExecutiveStory, formatMoney, getRevProfit } from '../src/narrative.js';
import { renderRevenueProfitChart, renderMarginChart } from '../src/charts.js';
import { renderAppContent, renderEmptyOrError } from '../src/ui.js';
import {
  generateEmptyPreset,
  generateBrokenPreset,
  generateSyntaxErrorPreset,
  generateStress500Preset,
  generateLongTextPreset,
} from '../src/presets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rawJson = fs.readFileSync(path.join(__dirname, '..', 'filings.json'), 'utf8');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

// 1. Date parser
test('parseFilingDate handles ISO and DD/MM/YYYY and rejects invalid calendar dates', () => {
  assert.equal(parseFilingDate('2019-10-29').iso, '2019-10-29');
  assert.equal(parseFilingDate('29/10/2019').iso, '2019-10-29');
  assert.equal(parseFilingDate('29/10/2019').format, 'dmy');
  assert.equal(parseFilingDate('2020-02-31').valid, false);
  assert.equal(parseFilingDate('2022-99-99').valid, false);
  assert.equal(parseFilingDate('').valid, false);
  assert.equal(parseFilingDate(null).valid, false);
});

// 2. FY parser & unit normalization
test('parseFinancialYear & normalizeUnit handle valid and invalid values', () => {
  assert.equal(parseFinancialYear('2016-17').startYear, 2016);
  assert.equal(parseFinancialYear('2022-2023').label, '2022-23');
  assert.equal(parseFinancialYear('2022-25').valid, false);
  assert.equal(normalizeUnit('rupees').factor, 1);
  assert.equal(normalizeUnit('lakhs').factor, 100_000);
  assert.equal(normalizeUnit('crores').factor, 10_000_000);
  assert.equal(normalizeUnit('dollars').valid, false);
});

// 3. Real Tarangini Packaging dataset audit
const parsed = parseFilingsPayload(rawJson);
const analysis = analyzeFilings(parsed);

test('Tarangini: basic counts & identity', () => {
  assert.equal(parsed.ok, true);
  assert.equal(analysis.company, 'Tarangini Packaging Private Limited');
  assert.equal(analysis.totalRawRows, 19);
  assert.equal(analysis.duplicatesRemovedCount, 1);
  assert.equal(analysis.supersededCount, 1);
  assert.equal(analysis.activeCount, 17);
  assert.deepEqual(analysis.currentDirectors, ['Meera Joshi', 'Farah Khan']);
  assert.deepEqual(analysis.formerDirectors, ['Arvind Rao']);
  assert.equal(analysis.initialCapitalInr, 100_000);
  assert.equal(analysis.totalCapitalRaisedInr, 4_500_000);
  assert.equal(analysis.latestShareholders, 5);
});

test('Tarangini: catches ALL hidden issues', () => {
  const codes = new Set(analysis.issues.map((i) => i.code));
  assert.ok(codes.has('DATE_FORMAT'), 'missing DATE_FORMAT');
  assert.ok(codes.has('DUPLICATE_ID'), 'missing DUPLICATE_ID');
  assert.ok(codes.has('MIXED_UNITS'), 'missing MIXED_UNITS');
  assert.ok(codes.has('REVISED_ACCOUNTS'), 'missing REVISED_ACCOUNTS');
  assert.ok(codes.has('SUSPECT_UNIT'), 'missing SUSPECT_UNIT');
  assert.ok(codes.has('MISSING_ACCOUNTS'), 'missing MISSING_ACCOUNTS');
  assert.ok(codes.has('MISSING_ANNUAL_RETURNS'), 'missing MISSING_ANNUAL_RETURNS');
  assert.ok(codes.has('LOAN_CHRONOLOGY'), 'missing LOAN_CHRONOLOGY');
  assert.ok(codes.has('LATE_FILING'), 'missing LATE_FILING');
});

test('Tarangini: exact normalized figures & revision handling', () => {
  const byFy = new Map(analysis.timelineYears.map((y) => [y.fy, y]));
  assert.equal(byFy.get('2016-17').asFiledRevenueInr, 1_840_000);
  assert.equal(byFy.get('2016-17').asFiledProfitInr, -310_000);
  assert.equal(byFy.get('2017-18').asFiledRevenueInr, 9_640_000);
  assert.equal(byFy.get('2018-19').asFiledRevenueInr, 21_470_000);
  assert.equal(byFy.get('2019-20').asFiledRevenueInr, 19_830_000);
  assert.equal(byFy.get('2019-20').asFiledProfitInr, -2_260_000);
  assert.equal(byFy.get('2019-20').lateFiling, true);

  assert.equal(byFy.get('2020-21').isGap, true);

  assert.equal(byFy.get('2021-22').record.id, 'S1171');
  assert.equal(byFy.get('2021-22').asFiledRevenueInr, 41_290_000);
  assert.equal(byFy.get('2021-22').asFiledProfitInr, 2_980_000);
  assert.equal(byFy.get('2021-22').superseded[0].id, 'S1166');

  assert.equal(byFy.get('2022-23').asFiledRevenueInr, 63_800_000);
  assert.equal(byFy.get('2022-23').asFiledProfitInr, 5_400_000);

  const fy2324 = byFy.get('2023-24');
  assert.equal(fy2324.suspectUnit, true);
  assert.equal(fy2324.asFiledRevenueInr, 891_000);
  assert.equal(fy2324.adjustedRevenueInr, 89_100_000);
  assert.equal(getRevProfit(fy2324, 'as-filed').rev, 891_000);
  assert.equal(getRevProfit(fy2324, 'adjusted').rev, 89_100_000);

  assert.equal(byFy.get('2024-25').asFiledRevenueInr, 112_460_000);
  assert.equal(byFy.get('2024-25').asFiledProfitInr, 10_230_000);

  assert.deepEqual(analysis.missingArFys, [
    '2018-19',
    '2019-20',
    '2020-21',
    '2021-22',
    '2023-24',
    '2024-25',
  ]);
  assert.equal(analysis.loans[0].status, 'date-conflict');
  assert.equal(analysis.loans[0].conflict, true);
});

test('Narrative & SVG rendering succeed in both modes', () => {
  const storyAsFiled = buildExecutiveStory(analysis, 'as-filed', 'auto');
  const storyAdj = buildExecutiveStory(analysis, 'adjusted', 'crores');
  assert.ok(storyAsFiled.includes('shown as-filed'));
  assert.ok(storyAdj.includes('adjusted to crores'));
  assert.equal(formatMoney(112_460_000, 'crores'), '₹11.25 Cr');

  const chartHtml = renderRevenueProfitChart(analysis, { viewMode: 'as-filed', displayUnit: 'auto', selectedFy: '2023-24' });
  const marginHtml = renderMarginChart(analysis, { selectedFy: '2023-24' });
  assert.ok(chartHtml.includes('<svg'));
  assert.ok(chartHtml.includes('gapHatch'));
  assert.ok(chartHtml.includes('var(--rev)'));
  assert.ok(chartHtml.includes('bar-val-text'));
  assert.ok(marginHtml.includes('<polyline'));

  const pageHtml = renderAppContent(analysis, {
    viewMode: 'as-filed',
    displayUnit: 'auto',
    selectedFy: '2023-24',
    timelineFilter: 'all',
    ledgerSearch: '',
    ledgerPage: 1,
    ledgerPageSize: 25,
    showAllIssues: false,
  });
  assert.ok(pageHtml.includes('Tarangini Packaging Private Limited'));
  assert.ok(pageHtml.includes('S1190'));
  assert.ok(pageHtml.includes('S1239'));
});

test('Edge cases: empty, broken syntax, corrupted rows, 500 filings, long text, XSS escaping', () => {
  const emptyParsed = parseFilingsPayload(generateEmptyPreset());
  assert.equal(emptyParsed.empty, true);
  assert.ok(renderEmptyOrError(emptyParsed).includes('Empty Records Private Limited'));

  const blankParsed = parseFilingsPayload('   ');
  assert.equal(blankParsed.empty, true);
  assert.ok(renderEmptyOrError(blankParsed).includes('empty'));

  const syntaxParsed = parseFilingsPayload(generateSyntaxErrorPreset());
  assert.equal(syntaxParsed.ok, false);
  assert.ok(syntaxParsed.fatalError.includes('Invalid JSON'));

  const brokenParsed = parseFilingsPayload(generateBrokenPreset());
  const brokenAnalysis = analyzeFilings(brokenParsed);
  assert.equal(brokenAnalysis.annualSeries.length, 1);
  assert.ok(brokenAnalysis.issues.length >= 3);

  const stressParsed = parseFilingsPayload(generateStress500Preset());
  const stressAnalysis = analyzeFilings(stressParsed);
  assert.equal(stressAnalysis.totalRawRows, 500);
  const stressHtml = renderAppContent(stressAnalysis, {
    viewMode: 'as-filed',
    displayUnit: 'auto',
    selectedFy: '2024-25',
    timelineFilter: 'all',
    ledgerSearch: '',
    ledgerPage: 1,
    ledgerPageSize: 25,
    showAllIssues: false,
  });
  assert.ok(stressHtml.includes('Page 1 of 20'));

  const longParsed = parseFilingsPayload(generateLongTextPreset());
  const longAnalysis = analyzeFilings(longParsed);
  assert.ok(longAnalysis.company.length > 100);

  const xssParsed = parseFilingsPayload(JSON.stringify({
    company: '<script>alert(1)</script> Safe Co',
    filings: [{ id: 'X1', form: 'Incorporation', filed: '2020-01-01', directors: ['<img src=x onerror=alert(1)>'], capital_inr: 100000 }],
  }));
  const xssAnalysis = analyzeFilings(xssParsed);
  const xssHtml = renderAppContent(xssAnalysis, {
    viewMode: 'as-filed',
    displayUnit: 'auto',
    selectedFy: null,
    timelineFilter: 'all',
    ledgerSearch: '',
    ledgerPage: 1,
    ledgerPageSize: 25,
    showAllIssues: false,
  });
  assert.ok(!xssHtml.includes('<script>alert(1)</script>'));
  assert.ok(!xssHtml.includes('<img src=x'));
  assert.ok(xssHtml.includes('&lt;script&gt;'));
});

console.log(`\nALL ${passed} TESTS PASSED`);
