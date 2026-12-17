# 01 · Tech Stack, Folder Architecture & Office Generation

## 1. Recommendation: Tauri 2 + React + TypeScript + SQLite

| Factor | Tauri 2 | Electron |
|---|---|---|
| Installer size | ~8–15 MB | ~90–150 MB |
| Idle RAM | ~60–120 MB (uses OS WebView2 / WKWebView) | ~250–400 MB (bundles Chromium) |
| File-system / shell access | Rust core, scoped permissions (`fs`, `shell`, `opener`, `dialog`) | Full Node access (larger attack surface) |
| SQLite | `rusqlite` (bundled SQLite + FTS5) in Rust | `better-sqlite3` (native rebuilds per Electron version) |
| Web fetch without CORS | `tauri-plugin-http` (Rust `reqwest`) | Node `fetch` |
| Auto-update, signing | Built in | Built in |

**Choice: Tauri.** It is lighter, faster to start, and its Rust side gives safe, direct file-system and SQLite access. Everything you need (folders, drag-drop, Office files, URL fetching) works offline-first. Trade-off: some Rust for the backend commands, which is small and well-bounded here.

### Stack
| Layer | Library |
|---|---|
| Shell | Tauri 2 (Windows first, macOS second) |
| UI | React 18 + TypeScript + Vite |
| Styling | Tailwind CSS + Radix UI primitives (accessible, unstyled) |
| State / data | TanStack Query (cache over Tauri commands) + Zustand (UI state) |
| Routing | TanStack Router |
| Kanban drag-drop | `@dnd-kit/core` |
| Charts | Recharts |
| DB | SQLite via `rusqlite` (bundled, WAL mode, FTS5), SQL migrations in `src-tauri/migrations` |
| Validation | Zod (shared schemas for forms + parsed imports) |
| `.docx` | `docxtemplater` + `pizzip` (fill Word templates) and `docx` (build from code) |
| `.xlsx` | `exceljs` |
| PDF / DOCX reading | `pdfjs-dist` (text), `mammoth` (docx → text) |
| Dates / time zones | `date-fns` + `date-fns-tz` (IANA zones) |
| Tests | Vitest (TS), `cargo test` (Rust), Playwright (smoke) |

Palette: sage `#8A9A7B`, deep sage `#5F6F52`, soft white `#FAF8F4`, warm grey `#A39E93`, charcoal text `#2F2E2B`, clay accent `#C08A6B`. Font: Inter (bundled, offline).

## 2. Runtime architecture

```
React UI (WebView)
  │  invoke("command", payload)   ← typed via tauri-specta
  ▼
Rust core (src-tauri)
  ├─ db/        rusqlite pool, migrations, repositories
  ├─ files/     folder creation, move/copy, hashing, open-in-Explorer/Finder
  ├─ fetch/     job URL fetch (reqwest), RSS/XML feeds
  ├─ jobs/      background scheduler (reminders, SLA, retention, threshold) every 15 min + at launch
  └─ backup/    nightly zip of DB + optional data folder to a chosen path
```
Office generation and text parsing run in the UI (TypeScript), then bytes are saved through a Rust `save_file` command into the right linked folder.

## 3. Folder architecture

### 3a. Source code
```
recruitment-tool/
├─ src/                      React app
│  ├─ app/                   router, layout, theme
│  ├─ features/
│  │  ├─ clients/  requisitions/  sourcing/  candidates/
│  │  ├─ pipeline/ submissions/  compliance/ offers/
│  │  ├─ invoicing/ analytics/   settings/
│  ├─ lib/
│  │  ├─ office/             docx + xlsx generators, templates registry
│  │  ├─ parsing/            JD parser, profile parser, boolean builder
│  │  ├─ matching/           scoring engine
│  │  ├─ tax/                small-supplier + GST/HST/QST calc
│  │  └─ tz/                 Canadian time-zone helpers
│  ├─ components/            shared UI (Card, Table, Drawer, Kanban)
│  └─ api/                   typed Tauri command wrappers
├─ src-tauri/
│  ├─ src/ (db, files, fetch, jobs, backup, commands)
│  ├─ migrations/            0001_init.sql (= docs/02-schema.sql) ...
│  └─ tauri.conf.json
├─ templates/                default .docx templates shipped with app
└─ docs/                     these design files
```

### 3b. Your data (user-chosen root, default `Documents\RecruitmentData`)
```
RecruitmentData/
├─ recruit.db                 SQLite database (+ -wal/-shm)
├─ Clients/
│  └─ Acme Corp/
│     ├─ _Agreements/         client agreements, fee schedules
│     ├─ _Invoices/           INV-2027-0001.docx/.pdf
│     └─ Senior Data Analyst (REQ-0012)/
│        ├─ JD/               original posting + parsed snapshot
│        ├─ Submissions/      Submission_JaneDoe_2027-01-10.docx, Blind_*.docx
│        └─ Offers/
├─ Candidates/
│  └─ Jane Doe (CAN-0045)/
│     ├─ Resumes/
│     ├─ Consent/             Right-to-Represent, privacy consent
│     ├─ Offers/
│     └─ Notes/
├─ Templates/                 your editable .docx templates (override defaults)
├─ Exports/                   .xlsx reports, dated
└─ Backups/
```
- Folder names are sanitized (Windows-illegal chars removed) and include the record ID, so renames never break links. The DB stores paths **relative** to the root, so the whole folder can move drives.
- Drag-drop onto any client, requisition or candidate: Rust copies the file into the right subfolder, hashes it (SHA-256, for duplicates), and records it in `documents`.
- “Open folder” uses `tauri-plugin-opener` (`explorer.exe` / `open`). “Open file” opens it in Word/Excel/Acrobat.
- A “Rescan” action picks up files you add directly in Explorer.

## 4. Local Microsoft Office generation

**Approach: Word templates you can edit, filled offline.**
1. The app ships default templates (`submission.docx`, `blind_resume.docx`, `feedback_letter.docx`, `invoice.docx`) made in Word with placeholders like `{candidate.name}`, `{#skills}{name}{/skills}`, `{%logo}`.
2. You can copy any template into `RecruitmentData/Templates/` and restyle it in Word (fonts, logo, colours). The app uses your copy if present.
3. `docxtemplater` fills the template with data from SQLite → bytes → saved via Rust to the linked folder → row in `generated_documents` → “Open in Word”.
4. **Blind resume**: same data with redaction rules (name → initials/ID, contact, LinkedIn URL, employer names optional, addresses, dates of birth, photos never included).
5. **Invoice**: number sequence `INV-YYYY-####`; small-supplier note “Small Supplier — No GST/HST charged” while tax mode is off; GST/HST/QST lines appear only when on.
6. Optional PDF: Word itself can “Save as PDF”; later phase can call Word via COM on Windows (`docx → pdf`) when installed. No cloud converters.

**Excel (`exceljs`)**: pipeline report, client submission tracker, revenue log, 12-month threshold tracker. Real Excel tables (filters on), frozen header, CAD number format `$#,##0.00`, date cells as true dates, one sheet per section, and formulas kept simple (SUM/SUBTOTAL) so files stay editable.

## 5. Online bridges (optional, when connected)

**Job import pipeline** (`lib/parsing/jd`): `Source adapter → raw text/HTML → extractor → Zod-validated JobDraft → review screen → save`.
| Source | Method | Fallback |
|---|---|---|
| Company career pages (Greenhouse, Lever, Workday, Ashby, SmartRecruiters…) | Fetch URL; read `schema.org/JobPosting` JSON-LD first; Greenhouse/Lever public JSON APIs | Paste text |
| Job Bank Canada | Fetch posting page (JSON-LD), plus Government of Canada open-data job-posting files where available | Paste text |
| Indeed Canada | Try URL fetch (JSON-LD); often blocked → user-initiated copy/paste or "Save page" HTML/PDF import | Paste / file |
| LinkedIn Jobs | **No automated fetch.** Paste text or import PDF | — |
| Any file | PDF/DOCX/TXT drag-drop | — |

Extractor: rules + dictionaries (skills taxonomy, province/city list, "remote/hybrid/on-site", salary regex for `$85,000–$100,000`, `$45/hr`, `85K`), with every field editable on a review screen. Optional later: local LLM (Ollama) or Claude API, off by default.

**LinkedIn compliant sourcing**: generate Boolean strings from the parsed JD (titles OR-group, must-have skills AND-group, exclusions NOT, location), copy-to-clipboard per platform (LinkedIn basic, Recruiter, Google X-ray). Import candidates only from user-exported files: LinkedIn profile "Save to PDF", Recruiter CSV export, or paste. No scraping, no browser automation.

**Matching engine** (local, explainable, 0–100):
| Factor | Weight (default, editable per req) |
|---|---|
| Must-have skills coverage | 40 |
| Nice-to-have skills | 10 |
| Seniority / years fit | 15 |
| Location (province eligibility, city, remote fit) | 15 |
| Language (EN/FR/Bilingual) | 10 (hard fail flag if French required and missing) |
| CAD salary fit (overlap of expectation vs band) | 10 |
Work-authorization mismatch = red flag, not a score. Output stores per-factor breakdown + list of gaps.

## 6. Security & reliability
- DB in WAL mode; daily automatic backup (keep 14); manual “Backup now”.
- Optional DB encryption later (SQLCipher) for laptops.
- Every create/update/delete goes to `audit_log` (supports Law 25 accountability).
- No telemetry. Network calls only on explicit import actions.
