# 03 · Wireframes & Navigation Map

Look: soft-white canvas, sage accents, warm-grey borders, generous spacing, one primary action per screen, no heavy shadows. Alerts use muted amber/clay (never bright red except overdue invoices).

## 1. Navigation map

```
Left sidebar (collapsible)                 Top bar
┌──────────────────────┐                   [🔍 Global search  Ctrl+K]  [+ New ▾]  [🔔 3]  [Client filter ▾]
│ ● Today (Dashboard)  │
│ ▸ Clients            │   Clients ─ Client detail ─ Requisition detail
│ ▸ Requisitions       │   Requisitions ─ Job import ─ Boolean builder ─ Match results
│ ▸ Talent Pool        │   Talent Pool ─ Candidate profile ─ Import candidate
│ ▸ Pipeline (Kanban)  │   Pipeline ─ Application drawer ─ Scorecard ─ Schedule
│ ▸ Submissions        │   Submissions ─ SLA board ─ Generate summary
│ ▸ Offers & Placements│   Offer compare ─ Placement ─ Guarantee check-ins
│ ▸ Invoicing          │   Invoices ─ Invoice editor ─ Revenue & threshold
│ ▸ Compliance         │   Consents ─ Retention queue ─ Posting checklist ─ Privacy log
│ ▸ Analytics          │   Funnel ─ Time metrics ─ Forecast
│ ▸ Documents          │   Folder browser ─ Generated files ─ Templates
│ ⚙ Settings           │   Business ─ Tax ─ SLA ─ Folders ─ Backup ─ Templates ─ Rules
└──────────────────────┘
Status bar: DB ✓ · last backup 2h ago · online/offline dot
```
Global shortcuts: `Ctrl+K` search/command palette, `Ctrl+N` new, `Ctrl+Shift+F` focus talent search.

## 2. Key screens

### 2.1 Today (Dashboard)
```
┌──────────────────────────────────────────────────────────────────────┐
│ Good morning, Alex                               Thu, Dec 17         │
├───────────────────────────┬──────────────────────────────────────────┤
│ NEEDS ATTENTION (queue)   │ SMALL-SUPPLIER TRACKER                   │
│ ⚠ Feedback overdue 52h    │ Rolling 12-mo revenue  $21,400 / $30,000 │
│   J. Doe · Acme · Analyst │ ███████████████░░░░░  71%  ▲ warn at 80% │
│ ⏰ Follow up: 4 candidates │ Projected crossing: ~Mar 2027            │
│ 📄 RTR expires in 5 days  │ [Turn on GST/HST/QST ▸]                  │
│ 🔒 Re-consent due: 2      ├──────────────────────────────────────────┤
│ 🗓 Check-in Day 30: Lee   │ PIPELINE FORECAST (weighted CAD)         │
│ 💵 Invoice 0007 due Fri   │ $38,200  · by client bar chart           │
├───────────────────────────┴──────────────────────────────────────────┤
│ OPEN REQS: 6   Submitted this week: 4   Interviews: 3   Offers: 1    │
└──────────────────────────────────────────────────────────────────────┘
```

### 2.2 Client detail
```
Acme Corp  [Active]  ON · Net 30 · 20% contingency · 90-day guarantee      [Open folder] [+ Req]
Tabs: Overview | Fee Cards | Contacts | Requisitions | Candidates submitted | Invoices | Documents | Activity
Fee Cards tab:  ┌ Standard 2027 ─────────────────────────────┐
                │ Type: Contingency 20% of base  Min $12,000  │
                │ Guarantee 90d → Replacement   Net 30        │
                │ Ownership window 12 months    Agreement.pdf │
                └──────────────────────────────────────────────┘
Documents tab:  drop zone "Drop agreements, RTR templates…"  → saved into Clients/Acme Corp/_Agreements
```

### 2.3 Requisition intake (stepper form)
```
1 Source → 2 Role → 3 Terms → 4 Compliance → 5 Review
Step 1: [Paste URL] [Upload PDF/DOCX] [Paste text] [Job Bank feed] [Blank]   → parsed draft with confidence chips
Step 2: Title · seniority · skills (must ▪ nice chips) · city/province · remote/hybrid/onsite
Step 3: CAD salary band · worker class (T4 / T4A / EOR) · eligible provinces (multi-chip map)
        language (EN/FR/Bilingual) · work auth (Citizen, PR, Open WP, Closed WP, LMIA) · fee card · est. fee
Step 4: Posting checklist for the chosen province (salary range, AI disclosure, Quebec French…)
```

### 2.4 Sourcing workspace (per requisition)
```
REQ-0012 Senior Data Analyst · Acme · Toronto hybrid
┌ Boolean builder ───────────────────┬ Import candidates ──────────────────┐
│ Platform: [LinkedIn ▾]             │ [Drop LinkedIn PDFs] [CSV] [Paste]  │
│ ("Data Analyst" OR "BI Analyst")   │ → preview + duplicate check         │
│  AND (SQL AND (Tableau OR "Power BI"))                                   │
│  AND (Toronto OR "Greater Toronto") NOT intern                           │
│ [Copy] [Save] [Open LinkedIn ↗]    │                                     │
├────────────────────────────────────┴─────────────────────────────────────┤
│ MATCH RANKING            score  must-skills  location  lang  salary  gaps │
│ 1 Jane Doe               88     6/7          ✓ ON      EN    ✓      Tableau│
│ 2 Sam Roy                74     5/7          ✓ QC      Bil.  ~      SQL lvl│
│ ⚠ Duplicate: Sam Roy already submitted to Beta Inc (owned until Aug 2027)│
│ [Add to pipeline]                                                        │
└──────────────────────────────────────────────────────────────────────────┘
```

### 2.5 Talent Pool
Filters left: skills (type-ahead), province/city, language, work auth, salary expectation (CAD range slider), silver medalist, last contacted, tags. Table right with columns: name, title, location, skills chips, expectation, follow-up date, status. Row action: “Add to requisition…”. Duplicate/ownership alert banner appears on rows.

### 2.6 Candidate profile
```
Jane Doe · Senior Data Analyst · Toronto, ON · EN · PR           [Open folder] [Add to req ▾]
Tabs: Profile | Applications | Documents | Consents | Timeline | Offers
Right rail: ⚠ Ownership: Acme (until Mar 2027) · Next follow-up: Jan 5 [Snooze] · RTR for Acme ✓ (exp Feb 3)
Consents tab: Privacy ✓ 2026-11-02 (PIPEDA)   RTR – Acme ✓   [Log consent] [Email re-consent draft]
Documents: drag resume.pdf / .docx here (saved to Candidates/Jane Doe (CAN-0045)/Resumes)
```

### 2.7 Pipeline (Kanban)
```
Filter: [Req: Senior Data Analyst ▾]  [All clients]  [Show rejected ☐]
Sourced(5) │ Reached Out(3) │ Screen Sched(2) │ Client Submitted(2) │ Interviews(1) │ Offer(0) │ Placed(0)
 card: name · score 88 · ⏳ 2d in stage · 🕒 "10:00 NST" · SLA chip (amber 50h)
Drag a card → stage changes and logs history. Dropping into "Client Submitted" opens Submission dialog.
```
Application drawer: scorecard, interview scheduler, feedback/rejection email draft, notes, documents.

### 2.8 Scheduling dialog (time-zone aware)
```
Candidate  St. John's (NST/NDT, UTC−3:30)   Client  Vancouver (PT)
 Pick time in: ( ) my zone (•) candidate zone ( ) client zone
 Thu Jan 14  10:00 NST  =  8:30 AM ET  =  5:30 AM PT ⚠ early for client
 [Smart slots: overlap windows 9–5 for both]   [Create .ics] [Copy invite text]
```
Zones offered: PT, MT, CT (Regina no-DST), ET, AT, NT (Newfoundland), plus Yukon/Nunavut zones.

### 2.9 Submission generator
```
Candidate: Jane Doe → Acme · Hiring manager: Priya N.
[✓] Right-to-Represent on file (Feb 3)           ← blocks submit if missing
Template: Standard EN ▾     [ ] Blind resume (hide name/contact/employers)
Preview of fields: headline, match highlights, salary expectation (CAD), availability, work auth, languages, recruiter notes
[Generate .docx]  → saved to Clients/Acme/Senior Data Analyst/Submissions/ → [Open in Word] [Copy email text]
On submit: sets feedback due (48h) & escalate (72h), starts ownership window.
```

### 2.10 Submissions / SLA board
Columns: Waiting (<48h) · Due (48–72h) · Overdue (>72h) · Feedback received. One-click “Draft nudge email” (EN/FR), snooze, mark feedback.

### 2.11 Offers & placements
```
Offer compare: Jane Doe
              Acme (client)   Beta Inc (competing)   Counter
Base          $105,000        $110,000               $112,000
Bonus         10%             8%                     —
RRSP match    4%              3%                     —
Vacation      15 d            20 d                   —
Equity        —               RSUs ~$20k             —
Total cash/yr $115,500 ...
Placement: start Mar 1 · fee $21,000 · guarantee ends May 30
Check-ins: Day 1 ✓  Day 30 ○ due Mar 31  Day 60 ○  Day 90 ○     [Generate invoice]
```

### 2.12 Invoicing & revenue
```
Invoice editor: client, lines, due date (Net 30), footer note: "Small Supplier — No GST/HST charged"
Tax mode: Small supplier ▸ (with registration ON: GST/HST/QST lines auto by client province)
Revenue tab: rolling 12 mo chart, quarterly bars, threshold line at $30,000, "Last 4 quarters" CRA-style test,
             banner at 80%: "You may need to register once you exceed $30,000 in a single quarter or 4 consecutive quarters."
[Export revenue log .xlsx]
```

### 2.13 Compliance center
Tabs: Consent register · Retention queue (who to re-consent / anonymize, by law) · Posting checklists · Privacy requests · Incident register. Every action logs to the audit trail.

### 2.14 Analytics
Per-client funnel (submitted → interviewed → offered → placed, % conversions), time-to-submit and time-to-fill (median, by client), source effectiveness, weighted forecast by month, fee earned vs invoiced vs collected. Export `.xlsx`.

### 2.15 Settings
Business profile & logo · Data folder & rescan · Tax mode toggle (+ GST/QST numbers, effective date) · SLA hours · Retention policy per law · Scorecard templates · Email/doc templates (EN/FR) · Posting rules · Backup.

## 3. Cross-cutting UX rules
- Empty states explain the next step in one line; no clutter, max 2 buttons per header.
- Every list has saved filters; every record has a timeline.
- Autosave on forms, undo toast on destructive actions (soft archive first).
- Keyboard-first: tab order, Ctrl+K, Enter to open, Esc to close drawers.
- Bilingual UI (EN/FR) is a Phase 4 item; all strings go through i18n from day one.
- Accessibility: WCAG AA contrast on the sage palette, visible focus rings.
