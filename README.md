# FileSure — A Company's Story

A zero-build, responsive web app that transforms raw corporate filings JSON into a clear year-by-year story for business owners, CAs, and lawyers — while automatically catching data anomalies and preserving every raw filing without silent edits.

**Default audit mode:** **As-filed** (shows literal reported units and flags probable mistakes, with a one-click toggle to preview *If unit = crores* for FY `2023-24`).

---

## What It Shows (Tarangini Packaging Private Limited)

1. **60-Second Executive Brief & KPIs:** Plain-English story, founding details, active directors, equity raised, latest revenue/profit/margin, and count of flagged data issues.
2. **Revenue & Profit Chart (Year by Year):** Zero-baseline SVG bar chart so loss years dip below zero clearly, hatched gap slot for missing FY `2020-21`, dashed amber outline + `?`/`~` badge for suspect unit labels, and `R` badge for revised filings.
3. **Net Profit Margin % Check:** Raw `profit ÷ revenue` trend line showing why FY `2023-24` (`8.6%` margin) fits smoothly between FY `2022-23` (`8.5%`) and FY `2024-25` (`9.1%`), visually supporting the probable unit typo diagnosis.
4. **Problems Found & How We Handled Them:** Severity-ranked issue cards (`Critical`, `Check`, `Note`) plus a dedicated Loan & Charge Reconciliation card.
5. **Year-by-Year Story Timeline:** Chronological feed combining Accounts, Share Allotments, Director changes, Loans, Annual Returns, and missing-year gaps, with category filters (`All`, `Financials`, `Capital & Debt`, `Board & Returns`, `Issues Only`).
6. **Full Filings Audit Ledger:** Searchable, paginated (`25` rows/page) table where clicking any row opens the raw JSON filing inspector.

---

## Hidden Data Issues Caught Automatically

| # | Filing ID(s) | Issue Found | How Handled |
|---|---|---|---|
| 1 | `S1081` (×2) | Duplicate filing ID for FY `2018-19` Accounts | Deduplicated into one active record; duplicate remains visible in the ledger as `Duplicate`. |
| 2 | `S1081` | Mixed date format (`"29/10/2019"` vs `"2019-10-29"`) | Strictly validated and normalized to ISO `YYYY-MM-DD`; original raw date preserved (`DMY` flag). |
| 3 | `S1014`–`S1266` | Mixed currency units (`rupees`, `lakhs`, `crores`) | Converted internally to exact rounded INR before formatting into `Auto`, `₹ Lakhs`, or `₹ Crores`. |
| 4 | `S1239` (FY `2023-24`) | Probable unit typo: labeled `"lakhs"` (`8.91` rev / `0.77` profit) between `₹638 L` and `₹1,124.6 L` | **Defaults to As-filed** (`₹8.91 L`) with a warning flag and 1-click toggle to preview as crores (`₹8.91 Cr`). |
| 5 | `S1166` vs `S1171` | Revised Accounts for FY `2021-22` (`+₹10 L` rev, `−₹1.7 L` profit) | Active totals use revised `S1171`; `S1166` stays visible in the audit ledger as `Superseded`. |
| 6 | `S1190` vs `S1102` | Loan repaid (`2019-06-30`) dated **204 days before** loan registered (`2020-01-20`) | Never auto-corrected. Flagged as `Conflicting Dates` with the filing-ID sequence clue (`S1190` sits between late-2022 `S1171` and Oct-2023 `S1204`). |
| 7 | FY `2020-21` | Missing Accounts filing | Displayed as an explicit hatched gap slot (`No filing`) instead of bridging across it. |
| 8 | 6 of 9 FYs | Missing Annual Returns (`2018-19`–`2021-22`, `2023-24`, `2024-25`) | Flagged in compliance summary; notes shareholder jump `2 → 5` cannot be pinned to an exact year. |
| 9 | `S1129` (FY `2019-20`) | Late Accounts filing (`2021-01-12` vs Oct cycle) | Detected via median days post-FY end and noted as delayed (with pandemic extension context). |

---

## Edge-Case Handling

Click **Load / Test JSON** in the header to test:
- **Empty JSON** (`{ filings: [] }` or blank input)
- **Corrupted Rows** (invalid dates like `2020-02-31`, unknown units, non-numeric revenue, missing form)
- **Broken Syntax** (malformed JSON)
- **500 Filings** (25-year stress test with pagination & scrollable charts)
- **Long Names** (100+ character company, director, and lender names with overflow wrapping)

All uploaded text is escaped before rendering to prevent XSS.

---

## Architecture

Zero-build static ES modules styled as an **archival financial broadsheet / corporate filing dossier** (warm rag paper light mode + obsidian desk dark mode, serif headings + tabular monospace figures, hairline rules, oxblood/forest/brass seal palette, print-ready `@media print` stylesheet, and keyboard `←`/`→` year navigation) — deploys directly to **GitHub Pages** with no bundler or `node_modules` needed:

```text
.
├── index.html          # App shell, accessible modals & controls
├── styles.css          # Light editorial theme, responsive grid & mobile layout
├── filings.json        # Sample dataset (Tarangini Packaging Private Limited)
├── .nojekyll           # Serves ES modules cleanly on GitHub Pages
├── src/
│   ├── parser.js       # Strict date/FY/unit validation & INR normalization
│   ├── analyzer.js     # Dedup, revisions, gaps, unit-typo heuristic, loan & late checks
│   ├── narrative.js    # Plain-English story & currency formatting
│   ├── charts.js       # Responsive SVG Revenue/Profit & Margin % charts
│   ├── ui.js           # Safe HTML renderers, timeline, audit ledger & modals
│   ├── presets.js      # Built-in empty/broken/500-row/long-text test presets
│   └── app.js          # State management & event delegation
├── tests/
│   └── test_engine.mjs # Automated unit & edge-case tests
└── ai-chats/           # Place unedited Markdown exports of your AI chats here
```

---

## Run Locally

```bash
# Serve locally (ES modules + fetch require HTTP, not file://)
python -m http.server 8787
```

Open `http://127.0.0.1:8787`.

Run the automated test suite (Node.js):

```bash
node tests/test_engine.mjs
```

---

## Deploy to GitHub Pages

1. Push this folder as its own public GitHub repository (do not nest inside another repo).
2. Go to **Settings → Pages**.
3. Under **Source**, choose **Deploy from a branch**, select **`main`** and **`/ (root)`**, then click **Save**.
4. Your live link will be `https://<your-username>.github.io/<repo-name>/`.
