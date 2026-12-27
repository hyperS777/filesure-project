/**
 * Pure parsing & validation module for corporate filing JSON datasets.
 * Handles mixed date formats (YYYY-MM-DD, DD/MM/YYYY), mixed currency units
 * (rupees, lakhs, crores), malformed rows, and empty/invalid payloads.
 */

export const UNIT_FACTORS = {
  rupees: 1,
  rupee: 1,
  inr: 1,
  rs: 1,
  lakhs: 100_000,
  lakh: 100_000,
  lac: 100_000,
  lacs: 100_000,
  crores: 10_000_000,
  crore: 10_000_000,
  cr: 10_000_000,
};

export const CANONICAL_UNITS = {
  rupees: 'rupees',
  rupee: 'rupees',
  inr: 'rupees',
  rs: 'rupees',
  lakhs: 'lakhs',
  lakh: 'lakhs',
  lac: 'lakhs',
  lacs: 'lakhs',
  crores: 'crores',
  crore: 'crores',
  cr: 'crores',
};

/**
 * Validates calendar existence (rejects 2022-02-31, 2022-99-99, etc.).
 */
function isValidYMD(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1850 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Parses ISO (YYYY-MM-DD) or Indian DMY (DD/MM/YYYY or DD-MM-YYYY) dates.
 * Returns normalized metadata without discarding the raw string.
 */
export function parseFilingDate(raw) {
  if (typeof raw !== 'string') {
    return { valid: false, raw, iso: null, timestamp: null, format: 'missing', error: 'Date is missing or not text.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, raw, iso: null, timestamp: null, format: 'empty', error: 'Date is empty.' };
  }

  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    const [, y, m, d] = match;
    const year = Number(y), month = Number(m), day = Number(d);
    if (!isValidYMD(year, month, day)) {
      return { valid: false, raw, iso: null, timestamp: null, format: 'iso', error: `Invalid calendar date "${trimmed}".` };
    }
    const iso = `${y}-${m}-${d}`;
    return { valid: true, raw: trimmed, iso, timestamp: Date.UTC(year, month - 1, day), format: 'iso', error: null };
  }

  match = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(trimmed);
  if (match) {
    const [, d, m, y] = match;
    const year = Number(y), month = Number(m), day = Number(d);
    if (!isValidYMD(year, month, day)) {
      return { valid: false, raw, iso: null, timestamp: null, format: 'dmy', error: `Invalid calendar date "${trimmed}".` };
    }
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { valid: true, raw: trimmed, iso, timestamp: Date.UTC(year, month - 1, day), format: 'dmy', error: null };
  }

  return {
    valid: false,
    raw: trimmed,
    iso: null,
    timestamp: null,
    format: 'unknown',
    error: `Unrecognized date format "${trimmed}" (expected YYYY-MM-DD or DD/MM/YYYY).`,
  };
}

/**
 * Parses financial year strings like "2016-17" or "2016-2017".
 * Returns startYear (e.g. 2016) and canonical label "2016-17".
 */
export function parseFinancialYear(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return { valid: false, raw, label: String(raw), startYear: null };
  const trimmed = raw.trim();
  const match = /^(\d{4})\s*[-–]\s*(\d{2}|\d{4})$/.exec(trimmed);
  if (!match) return { valid: false, raw: trimmed, label: trimmed, startYear: null };
  const startYear = Number(match[1]);
  const endPart = match[2].length === 4 ? Number(match[2]) : Math.floor(startYear / 100) * 100 + Number(match[2]);
  if (endPart !== startYear + 1) {
    return { valid: false, raw: trimmed, label: trimmed, startYear: null };
  }
  const shortEnd = String(endPart).slice(-2);
  return { valid: true, raw: trimmed, label: `${startYear}-${shortEnd}`, startYear };
}

export function normalizeUnit(raw) {
  if (typeof raw !== 'string') return { valid: false, raw, canonical: null, factor: null };
  const key = raw.trim().toLowerCase();
  const factor = UNIT_FACTORS[key];
  if (!factor) return { valid: false, raw, canonical: null, factor: null };
  return { valid: true, raw: raw.trim(), canonical: CANONICAL_UNITS[key], factor };
}

export function extractIdSequence(id) {
  if (typeof id !== 'string') return null;
  const match = /(\d+)/.exec(id);
  return match ? Number(match[1]) : null;
}

function toFiniteNumber(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const cleaned = val.replace(/,/g, '').trim();
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

export function formatFyFromStartYear(startYear) {
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
}

/**
 * Validates and normalizes the raw JSON text or object.
 * Never throws: returns structured status, valid records, and row-level errors.
 */
export function parseFilingsPayload(input) {
  const result = {
    ok: false,
    empty: false,
    fatalError: null,
    company: 'Unknown Company',
    datasetNote: null,
    totalRawRows: 0,
    records: [],
    validationErrors: [],
  };

  let data = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) {
      result.empty = true;
      result.fatalError = 'The input is empty. Paste a filings JSON object or load the sample company.';
      return result;
    }
    try {
      data = JSON.parse(trimmed);
    } catch (err) {
      result.fatalError = `Invalid JSON syntax: ${err.message}`;
      return result;
    }
  }

  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    result.fatalError = 'Expected a JSON object containing a "company" string and a "filings" array.';
    return result;
  }

  if (typeof data.company === 'string' && data.company.trim()) {
    result.company = data.company.trim();
  }
  if (typeof data.note === 'string' && data.note.trim()) {
    result.datasetNote = data.note.trim();
  }

  if (!Array.isArray(data.filings)) {
    if (Object.keys(data).length === 0) {
      result.empty = true;
      result.fatalError = 'The JSON object is empty ({}). Expected a "filings" array.';
    } else {
      result.fatalError = 'Missing or invalid "filings" list. Expected "filings": [ ... ].';
    }
    return result;
  }

  result.totalRawRows = data.filings.length;
  if (data.filings.length === 0) {
    result.empty = true;
    result.ok = true;
    return result;
  }

  data.filings.forEach((rawRow, idx) => {
    const rowNumber = idx + 1;
    if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
      result.validationErrors.push({
        rowIndex: idx,
        rowNumber,
        id: null,
        severity: 'error',
        message: `Row ${rowNumber} is not a valid object and was skipped.`,
      });
      return;
    }

    const id = typeof rawRow.id === 'string' && rawRow.id.trim() ? rawRow.id.trim() : `ROW-${rowNumber}`;
    if (!rawRow.id || typeof rawRow.id !== 'string' || !rawRow.id.trim()) {
      result.validationErrors.push({
        rowIndex: idx,
        rowNumber,
        id,
        severity: 'warning',
        message: `Row ${rowNumber} is missing a filing "id"; assigned temporary ID ${id}.`,
      });
    }

    const form = typeof rawRow.form === 'string' && rawRow.form.trim() ? rawRow.form.trim() : null;
    if (!form) {
      result.validationErrors.push({
        rowIndex: idx,
        rowNumber,
        id,
        severity: 'error',
        message: `Filing ${id} (row ${rowNumber}) is missing a "form" type and was skipped.`,
      });
      return;
    }

    const dateInfo = parseFilingDate(rawRow.filed);
    if (!dateInfo.valid) {
      result.validationErrors.push({
        rowIndex: idx,
        rowNumber,
        id,
        severity: 'warning',
        message: `Filing ${id} (${form}): ${dateInfo.error}`,
      });
    }

    const fyInfo = parseFinancialYear(rawRow.financial_year);
    if (fyInfo && !fyInfo.valid) {
      result.validationErrors.push({
        rowIndex: idx,
        rowNumber,
        id,
        severity: 'warning',
        message: `Filing ${id} (${form}): invalid financial year "${rawRow.financial_year}".`,
      });
    }

    const formKey = form.toLowerCase();
    const record = {
      rowIndex: idx,
      rowNumber,
      id,
      idSeq: extractIdSequence(id),
      form,
      formKey,
      filedRaw: rawRow.filed ?? null,
      filedIso: dateInfo.iso,
      filedTimestamp: dateInfo.timestamp,
      dateFormat: dateInfo.format,
      dateValid: dateInfo.valid,
      financialYear: fyInfo?.valid ? fyInfo.label : null,
      fyStartYear: fyInfo?.valid ? fyInfo.startYear : null,
      note: typeof rawRow.note === 'string' ? rawRow.note.trim() : null,
      raw: rawRow,
      // Normalized form-specific fields
      revenueInr: null,
      profitInr: null,
      unitRaw: null,
      unitCanonical: null,
      unitValid: null,
      rawRevenue: null,
      rawProfit: null,
      shareholders: null,
      directors: null,
      directorName: null,
      capitalInr: null,
      shares: null,
      raisedInr: null,
      lender: null,
      amountInr: null,
      // Audit flags populated by analyzer.js
      status: 'active',
      flags: [],
    };

    if (formKey === 'accounts') {
      const unitInfo = normalizeUnit(rawRow.unit);
      const rev = toFiniteNumber(rawRow.revenue);
      const prof = toFiniteNumber(rawRow.profit);

      record.unitRaw = rawRow.unit ?? null;
      record.unitCanonical = unitInfo.canonical;
      record.unitValid = unitInfo.valid;
      record.rawRevenue = rev;
      record.rawProfit = prof;

      if (!unitInfo.valid) {
        result.validationErrors.push({
          rowIndex: idx,
          rowNumber,
          id,
          severity: 'error',
          message: `Accounts filing ${id}: unknown or missing unit "${rawRow.unit ?? ''}". Cannot normalize revenue/profit.`,
        });
      }
      if (rev === null || prof === null) {
        result.validationErrors.push({
          rowIndex: idx,
          rowNumber,
          id,
          severity: 'error',
          message: `Accounts filing ${id}: revenue or profit is not a valid number.`,
        });
      }
      if (unitInfo.valid && rev !== null && prof !== null) {
        record.revenueInr = Math.round(rev * unitInfo.factor * 100) / 100;
        record.profitInr = Math.round(prof * unitInfo.factor * 100) / 100;
      }
    } else if (formKey === 'annual return') {
      const sh = toFiniteNumber(rawRow.shareholders);
      record.shareholders = sh !== null && sh >= 0 ? Math.round(sh) : null;
    } else if (formKey === 'incorporation') {
      record.directors = Array.isArray(rawRow.directors)
        ? rawRow.directors.filter((d) => typeof d === 'string' && d.trim()).map((d) => d.trim())
        : [];
      record.capitalInr = toFiniteNumber(rawRow.capital_inr);
    } else if (formKey === 'share allotment') {
      record.shares = toFiniteNumber(rawRow.shares);
      record.raisedInr = toFiniteNumber(rawRow.raised_inr);
    } else if (formKey === 'director left' || formKey === 'director joined') {
      record.directorName = typeof rawRow.name === 'string' ? rawRow.name.trim() : null;
    } else if (formKey === 'loan registered' || formKey === 'loan repaid') {
      record.lender = typeof rawRow.lender === 'string' && rawRow.lender.trim() ? rawRow.lender.trim() : 'Unspecified Lender';
      record.amountInr = toFiniteNumber(rawRow.amount_inr);
    }

    result.records.push(record);
  });

  result.ok = result.records.length > 0 || result.validationErrors.length === 0;
  return result;
}
