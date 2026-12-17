# 04 · Phased Roadmap

Rule: every phase ends with a working installer you can use on real work. Estimates assume part-time pace with Claude doing most of the build (about 1–2 weeks each).

## Phase 0 · Foundations (≈3–5 days)
- Tauri + React + TS + Tailwind scaffold, app shell (sidebar, top bar, theme), migrations runner, DB backup, settings, data-root folder picker, audit log helper, i18n scaffolding, CI test + build.
- **Done when:** app launches, creates `RecruitmentData/` and `recruit.db`, restores a backup.

## Phase 1 · MVP: "run one search end to end" (≈2–3 weeks)
Everything needed to track a real client from intake to invoice.
1. **Clients & fee cards**, contacts, linked folders, drag-drop documents, Open in Explorer/Finder.
2. **Requisitions** with manual entry + paste/upload JD (basic parser: title, skills, CAD salary, province/city, mode), worker class, languages, work auth, eligible provinces.
3. **Candidates** (manual + resume drop, text extraction), Talent Pool list with search and filters, tags, follow-up dates.
4. **Pipeline Kanban** with the 7 stages, stage history, notes.
5. **Submission summary `.docx`** (default template, blind-resume toggle) + stamp `submitted_at`, SLA due dates.
6. **Reminders center** (follow-ups, 48/72h feedback alerts) with desktop notifications.
7. **Invoicing**: placement → invoice `.docx`, small-supplier note, payments, **rolling 12-month threshold tracker**.
8. Basic dashboard "Today".
- **Done when:** you can onboard a client, add a req, add candidates, submit one, get a nudge reminder, record a placement and issue a $0-tax invoice.

## Phase 2 · Sourcing & matching (≈2 weeks)
- URL fetch with JSON-LD parsing (company pages, Job Bank), RSS feed list, review-before-save screen; Indeed/LinkedIn via paste or file.
- Boolean string builder (LinkedIn, Recruiter, Google X-ray), saved searches.
- Candidate import: LinkedIn PDF, Recruiter CSV, paste; duplicate detection (email, LinkedIn URL, fuzzy name).
- Local matching engine with explainable breakdown and gaps; weights editable.
- Silver-medalist pool: smart pools and "who fits this new req" suggestion.
- Ownership/duplicate conflict alerts across clients.

## Phase 3 · Screening, scheduling & documents (≈2 weeks)
- Screening scorecards (templates), email drafts (outreach, feedback, rejection, nudge) EN/FR, copy to clipboard or `mailto:`.
- Interview scheduler with Canadian time zones (incl. Newfoundland) and `.ics` export.
- Editable Word templates in `Templates/`, feedback letters, offer summary.
- `.xlsx` exports: pipeline report, client submission tracker, revenue log.

## Phase 4 · Canadian compliance & offers (≈2 weeks)
- Consent register (privacy + Right-to-Represent per client/role), RTR gate before submission, expiry reminders.
- Retention engine for PIPEDA / Law 25 / BC & AB PIPA: re-consent queue, anonymize/delete with audit trail, privacy requests and incident register.
- Provincial job-posting checklists (editable rules table) and Quebec French-language flags.
- Offer log and comparison view, placement record, Day 1/30/60/90 check-ins, guarantee tracking, replacement and credit notes.

## Phase 5 · Tax toggle & analytics (≈1–2 weeks)
- Settings toggle for GST/HST/QST by client province (place of supply), registration numbers on invoice, tax-effective date, credit-note handling.
- Dashboard analytics: per-client funnel, time-to-submit/fill, weighted forecast, source effectiveness.
- Revenue alerts at 80% and 100% of $30,000, both rolling-12-month and last-4-quarters views.

## Phase 6 · Polish & ship (≈1 week)
- Windows installer (signed if possible), auto-update channel, macOS build, French UI, accessibility pass, import/export of the whole workspace, user guide.

## Optional later
- SQLCipher encryption, Word-to-PDF via Word COM, local LLM (Ollama) to improve JD/profile parsing, Gmail/Outlook draft creation, calendar sync, mobile read-only companion.

## Risks & decisions to confirm
| Item | Plan |
|---|---|
| Scraping Indeed/LinkedIn | Not automated; paste/file import only (ToS-safe). Public JSON-LD and Job Bank fetch are fine. |
| Tax rules and posting laws change | Rates and rules live in editable tables, with "verify with CRA / your accountant" notes. App is a tracker, not legal or tax advice. |
| $30,000 test | CRA counts taxable supplies over four consecutive calendar quarters or a single quarter. Tracker shows both rolling-12-month and quarterly. |
| Windows-first | macOS build in Phase 6; file paths are relative and cross-platform from day one. |
| Data loss | Daily automatic backups, WAL mode, file hash tracking, rescan. |
