/**
 * Built-in edge-case presets for testing empty, malformed, very long,
 * and wide-text filings directly inside the browser.
 */

export function generateEmptyPreset() {
  return JSON.stringify(
    {
      note: 'Edge-case test: company exists with zero filings.',
      company: 'Empty Records Private Limited',
      filings: [],
    },
    null,
    2
  );
}

export function generateBrokenPreset() {
  return `{
  "company": "Broken Data Test Pvt Ltd",
  "filings": [
    { "id": "B101", "form": "Incorporation", "filed": "2020-02-31", "capital_inr": 100000 },
    { "id": "B102", "form": "Accounts", "filed": "2022-10-20", "financial_year": "2021-22", "unit": "dollars", "revenue": "abc", "profit": 50 },
    { "id": "B103", "filed": "not-a-date" },
    { "id": "B104", "form": "Accounts", "filed": "2023-10-28", "financial_year": "2022-23", "unit": "lakhs", "revenue": 150.5, "profit": 18.2 }
  ]
}`;
}

export function generateSyntaxErrorPreset() {
  return `{ "company": "Cut Off JSON", "filings": [ { "id": "X1", "form": "Accounts", `;
}

export function generateStress500Preset() {
  const filings = [
    {
      id: 'T1000',
      form: 'Incorporation',
      filed: '2001-04-12',
      financial_year: null,
      directors: ['Ananya Sharma', 'Vikram Patel'],
      capital_inr: 500000,
    },
  ];
  let seq = 1001;
  let rev = 42.0; // lakhs
  for (let year = 2001; year <= 2025; year++) {
    const fy = `${year}-${String(year + 1).slice(-2)}`;
    const isLoss = year === 2008 || year === 2020;
    const isGap = year === 2012;
    if (!isGap) {
      rev = rev * (isLoss ? 0.88 : 1.18);
      const prof = rev * (isLoss ? -0.09 : 0.08 + (year % 4) * 0.012);
      const useCrores = rev > 900;
      const factor = useCrores ? 100 : 1;
      filings.push({
        id: `T${seq++}`,
        form: 'Accounts',
        filed: `${year + 1}-10-${String(10 + (year % 18)).padStart(2, '0')}`,
        financial_year: fy,
        unit: useCrores ? 'crores' : 'lakhs',
        revenue: Number((rev / factor).toFixed(2)),
        profit: Number((prof / factor).toFixed(2)),
      });
    }
    filings.push({
      id: `T${seq++}`,
      form: 'Annual return',
      filed: `${year + 1}-11-${String(10 + (year % 15)).padStart(2, '0')}`,
      financial_year: fy,
      shareholders: 2 + Math.floor((year - 2001) / 3),
    });
  }

  // Pad to 500 rows with realistic governance, loan, and allotment events
  while (filings.length < 500) {
    const i = filings.length;
    const yr = 2002 + (i % 23);
    const mo = String(1 + (i % 12)).padStart(2, '0');
    const dy = String(1 + (i % 27)).padStart(2, '0');
    if (i % 3 === 0) {
      filings.push({
        id: `T${seq++}`,
        form: 'Share allotment',
        filed: `${yr}-${mo}-${dy}`,
        financial_year: null,
        shares: 500 + (i % 10) * 250,
        raised_inr: (500 + (i % 10) * 250) * 100,
      });
    } else if (i % 3 === 1) {
      filings.push({
        id: `T${seq++}`,
        form: 'Director joined',
        filed: `${yr}-${mo}-${dy}`,
        financial_year: null,
        name: `Director Member ${i}`,
      });
    } else {
      filings.push({
        id: `T${seq++}`,
        form: 'Director left',
        filed: `${yr}-${mo}-${dy}`,
        financial_year: null,
        name: `Director Member ${i - 1}`,
      });
    }
  }

  return JSON.stringify(
    {
      note: 'Synthetic 500-filing stress test across 25 financial years.',
      company: 'Long Horizon Industrial Components & Packaging Solutions (India) Private Limited',
      filings,
    },
    null,
    2
  );
}

export function generateLongTextPreset() {
  return JSON.stringify(
    {
      note: 'Edge-case test: extraordinarily long company, director, and lender names.',
      company:
        'Shree Venkateshwara Precision Flexible Corrugated Packaging, Industrial Logistics, Export Supply Chain & Sustainable Material Innovations Private Limited',
      filings: [
        {
          id: 'LNG-000001-INCORP-2020',
          form: 'Incorporation',
          filed: '2020-05-14',
          financial_year: null,
          directors: [
            'Rajeshwaramma Balasubramanian Chandrasekaran-Venkatachalam',
            'Mohammad Abdul Rahman Siddiqui Al-Mansoor',
          ],
          capital_inr: 2500000,
        },
        {
          id: 'LNG-000002-ACCOUNTS',
          form: 'Accounts',
          filed: '2021-10-28',
          financial_year: '2020-21',
          unit: 'lakhs',
          revenue: 342.5,
          profit: 28.4,
        },
        {
          id: 'LNG-000003-LOAN',
          form: 'Loan registered',
          filed: '2022-03-11',
          financial_year: null,
          lender: 'State Consortium of Industrial Development, MSME Export Refinance & Commercial Term Lending Bank of India (Connaught Place Specialised Corporate Branch)',
          amount_inr: 45000000,
        },
        {
          id: 'LNG-000004-ACCOUNTS',
          form: 'Accounts',
          filed: '2022-10-30',
          financial_year: '2021-22',
          unit: 'crores',
          revenue: 5.84,
          profit: -0.42,
        },
      ],
    },
    null,
    2
  );
}
