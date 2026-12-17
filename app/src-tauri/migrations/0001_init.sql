-- =====================================================================
-- Recruitment Tool · SQLite schema v1 (migration 0001_init.sql)
-- Conventions:
--   * ids: INTEGER PRIMARY KEY; human codes (CLI-0001, REQ-0001, CAN-0001)
--   * money: INTEGER cents, CAD only
--   * timestamps: TEXT ISO-8601 UTC ('2027-01-10T15:00:00Z'); dates: 'YYYY-MM-DD'
--   * enums enforced with CHECK; lists stored in child tables
--   * file paths: relative to the data root
-- =====================================================================
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- ---------------------------------------------------------------------
-- 0. Settings, reference data
-- ---------------------------------------------------------------------
CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,            -- JSON-encoded
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
-- keys: business_profile, data_root, tax_mode ('small_supplier'|'registered'),
-- gst_number, qst_number, tax_registered_on, small_supplier_threshold_cents (3000000),
-- threshold_warn_pct (80), sla_feedback_hours (48), sla_escalate_hours (72),
-- default_timezone, invoice_next_number, retention_default_months, backup_path

CREATE TABLE provinces (
  code        TEXT PRIMARY KEY CHECK (length(code)=2),  -- ON, QC, NL ...
  name        TEXT NOT NULL,
  name_fr     TEXT NOT NULL,
  default_tz  TEXT NOT NULL,            -- IANA, e.g. America/St_Johns
  privacy_law TEXT NOT NULL CHECK (privacy_law IN ('PIPEDA','QC_LAW25','BC_PIPA','AB_PIPA'))
);

CREATE TABLE tax_rates (               -- data-driven so rate changes need no code
  id             INTEGER PRIMARY KEY,
  province_code  TEXT NOT NULL REFERENCES provinces(code),
  tax_type       TEXT NOT NULL CHECK (tax_type IN ('GST','HST','QST','PST')),
  rate_bp        INTEGER NOT NULL,      -- numerator; rate = rate_bp / rate_scale
  rate_scale     INTEGER NOT NULL DEFAULT 10000, -- rate = rate_bp / rate_scale  (5% = 500/10000; 9.975% = 99750/1000000)
  effective_from TEXT NOT NULL,
  effective_to   TEXT,
  applies_to_services INTEGER NOT NULL DEFAULT 1  -- PST usually not on recruitment services
);
CREATE INDEX ix_tax_rates_prov ON tax_rates(province_code, effective_from);

CREATE TABLE skills (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  category    TEXT                      -- 'technical','tool','soft','domain','certification','language'
);
CREATE TABLE skill_aliases (
  alias       TEXT PRIMARY KEY COLLATE NOCASE,   -- 'JS' -> JavaScript
  skill_id    INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE
);

CREATE TABLE tags (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color  TEXT
);

-- ---------------------------------------------------------------------
-- 1. Clients & requisition intake
-- ---------------------------------------------------------------------
CREATE TABLE clients (
  id              INTEGER PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,            -- CLI-0001
  name            TEXT NOT NULL,
  legal_name      TEXT,
  industry        TEXT,
  website         TEXT,
  address_line1   TEXT, address_line2 TEXT, city TEXT,
  province_code   TEXT REFERENCES provinces(code), -- drives place-of-supply tax
  postal_code     TEXT,
  billing_email   TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'EN' CHECK (preferred_language IN ('EN','FR')),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('prospect','active','paused','inactive')),
  folder_path     TEXT,
  notes           TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  archived_at     TEXT
);

CREATE TABLE client_contacts (
  id          INTEGER PRIMARY KEY,
  client_id   INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL,
  title       TEXT,
  email       TEXT,
  phone       TEXT,
  timezone    TEXT,                     -- IANA
  role        TEXT CHECK (role IN ('hiring_manager','hr','billing','executive','other')),
  is_primary  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_contacts_client ON client_contacts(client_id);

CREATE TABLE fee_agreements (           -- "fee card"
  id                 INTEGER PRIMARY KEY,
  client_id          INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name               TEXT NOT NULL,     -- 'Standard 2027', 'Exec search'
  fee_type           TEXT NOT NULL CHECK (fee_type IN ('contingency_pct','flat_fee','retainer','hourly')),
  pct_bp             INTEGER,           -- 2000 = 20% of first-year base
  flat_fee_cents     INTEGER,
  retainer_total_cents INTEGER,
  retainer_schedule  TEXT,              -- JSON: [{"milestone":"engagement","pct":33}, ...]
  hourly_rate_cents  INTEGER,
  fee_basis          TEXT DEFAULT 'base_salary' CHECK (fee_basis IN ('base_salary','total_comp','fixed')),
  min_fee_cents      INTEGER,
  guarantee_days     INTEGER NOT NULL DEFAULT 90,
  guarantee_remedy   TEXT NOT NULL DEFAULT 'replacement' CHECK (guarantee_remedy IN ('replacement','prorated_refund','full_refund','credit','none')),
  payment_terms_days INTEGER NOT NULL DEFAULT 30,   -- Net 30
  late_interest_bp   INTEGER,
  candidate_ownership_months INTEGER DEFAULT 12,     -- ownership window after submission
  effective_from     TEXT NOT NULL,
  effective_to       TEXT,
  agreement_document_id INTEGER REFERENCES documents(id),
  is_default         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_fee_client ON fee_agreements(client_id);

CREATE TABLE requisitions (
  id                 INTEGER PRIMARY KEY,
  code               TEXT NOT NULL UNIQUE,           -- REQ-0001
  client_id          INTEGER NOT NULL REFERENCES clients(id),
  hiring_contact_id  INTEGER REFERENCES client_contacts(id),
  fee_agreement_id   INTEGER REFERENCES fee_agreements(id),
  title              TEXT NOT NULL,
  department         TEXT,
  seniority          TEXT CHECK (seniority IN ('intern','junior','intermediate','senior','lead','manager','director','executive')),
  years_min          INTEGER, years_max INTEGER,
  openings           INTEGER NOT NULL DEFAULT 1,
  city               TEXT,
  province_code      TEXT REFERENCES provinces(code),
  work_mode          TEXT CHECK (work_mode IN ('onsite','hybrid','remote')),
  hybrid_days_onsite INTEGER,
  worker_class       TEXT NOT NULL DEFAULT 'T4' CHECK (worker_class IN ('T4','T4A_CONTRACTOR','EOR')),
  employment_type    TEXT DEFAULT 'permanent' CHECK (employment_type IN ('permanent','contract','temp_to_perm','part_time')),
  contract_months    INTEGER,
  salary_min_cents   INTEGER, salary_max_cents INTEGER,
  salary_period      TEXT NOT NULL DEFAULT 'year' CHECK (salary_period IN ('year','hour','day')),
  language_req       TEXT NOT NULL DEFAULT 'EN' CHECK (language_req IN ('EN','FR','BILINGUAL')),
  bonus_notes        TEXT,
  benefits_notes     TEXT,
  priority           INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  status             TEXT NOT NULL DEFAULT 'intake' CHECK (status IN ('intake','open','on_hold','filled','cancelled','lost')),
  probability_pct    INTEGER NOT NULL DEFAULT 30,   -- for weighted forecast
  est_fee_cents      INTEGER,                       -- computed on save from fee card
  is_existing_vacancy INTEGER,                      -- posting compliance (e.g. ON)
  uses_ai_screening  INTEGER NOT NULL DEFAULT 0,    -- posting AI disclosure
  description_md     TEXT,
  raw_jd             TEXT,
  job_import_id      INTEGER REFERENCES job_imports(id),
  folder_path        TEXT,
  intake_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  opened_at          TEXT,
  first_submit_at    TEXT,                          -- time-to-submit
  filled_at          TEXT,                          -- time-to-fill
  closed_at          TEXT,
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX ix_req_client_status ON requisitions(client_id, status);

CREATE TABLE requisition_skills (
  requisition_id INTEGER NOT NULL REFERENCES requisitions(id) ON DELETE CASCADE,
  skill_id       INTEGER NOT NULL REFERENCES skills(id),
  kind           TEXT NOT NULL CHECK (kind IN ('must','nice')),
  weight         INTEGER NOT NULL DEFAULT 1,
  min_years      INTEGER,
  PRIMARY KEY (requisition_id, skill_id)
);

CREATE TABLE requisition_provinces (    -- eligible provinces/territories
  requisition_id INTEGER NOT NULL REFERENCES requisitions(id) ON DELETE CASCADE,
  province_code  TEXT NOT NULL REFERENCES provinces(code),
  PRIMARY KEY (requisition_id, province_code)
);

CREATE TABLE requisition_work_auth (    -- accepted authorization types
  requisition_id INTEGER NOT NULL REFERENCES requisitions(id) ON DELETE CASCADE,
  work_auth      TEXT NOT NULL CHECK (work_auth IN ('CITIZEN','PR','OPEN_WP','CLOSED_WP','LMIA_REQUIRED')),
  PRIMARY KEY (requisition_id, work_auth)
);

CREATE TABLE match_weights (            -- per-req overrides of scoring weights
  requisition_id INTEGER PRIMARY KEY REFERENCES requisitions(id) ON DELETE CASCADE,
  must_skills INTEGER NOT NULL DEFAULT 40, nice_skills INTEGER NOT NULL DEFAULT 10,
  seniority   INTEGER NOT NULL DEFAULT 15, location    INTEGER NOT NULL DEFAULT 15,
  language    INTEGER NOT NULL DEFAULT 10, salary      INTEGER NOT NULL DEFAULT 10
);

-- ---------------------------------------------------------------------
-- 2. Imports (job postings + candidate profiles)
-- ---------------------------------------------------------------------
CREATE TABLE job_imports (
  id            INTEGER PRIMARY KEY,
  source        TEXT NOT NULL CHECK (source IN ('indeed_ca','linkedin','job_bank','career_page','rss','file','paste')),
  source_url    TEXT,
  external_id   TEXT,
  raw_content   TEXT,                   -- html/text as fetched or pasted
  parsed_json   TEXT,                   -- JobDraft
  parse_confidence REAL,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewed','converted','ignored','failed')),
  error         TEXT,
  fetched_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (source, external_id)
);

CREATE TABLE job_feeds (                -- saved RSS/API feeds (e.g. Job Bank searches)
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  source      TEXT NOT NULL,
  url         TEXT NOT NULL,
  last_polled_at TEXT,
  is_active   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE candidate_imports (
  id            INTEGER PRIMARY KEY,
  method        TEXT NOT NULL CHECK (method IN ('linkedin_pdf','recruiter_csv','paste','resume_file','manual')),
  file_document_id INTEGER REFERENCES documents(id),
  raw_content   TEXT,
  parsed_json   TEXT,
  candidate_id  INTEGER REFERENCES candidates(id),
  duplicate_of_candidate_id INTEGER REFERENCES candidates(id),
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','merged','created','ignored','failed')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- ---------------------------------------------------------------------
-- 3. Candidates & talent pool
-- ---------------------------------------------------------------------
CREATE TABLE candidates (
  id                 INTEGER PRIMARY KEY,
  code               TEXT NOT NULL UNIQUE,             -- CAN-0001
  first_name         TEXT NOT NULL,
  last_name          TEXT NOT NULL,
  preferred_name     TEXT,
  email              TEXT COLLATE NOCASE,
  phone              TEXT,
  linkedin_url       TEXT,
  city               TEXT,
  province_code      TEXT REFERENCES provinces(code),
  timezone           TEXT,                             -- IANA
  current_title      TEXT,
  current_employer   TEXT,
  seniority          TEXT CHECK (seniority IN ('intern','junior','intermediate','senior','lead','manager','director','executive')),
  years_experience   REAL,
  languages          TEXT NOT NULL DEFAULT 'EN' CHECK (languages IN ('EN','FR','BILINGUAL')),
  french_level       TEXT CHECK (french_level IN ('none','basic','intermediate','advanced','native')),
  work_auth          TEXT CHECK (work_auth IN ('CITIZEN','PR','OPEN_WP','CLOSED_WP','LMIA_REQUIRED')),
  work_permit_expiry TEXT,
  open_to_relocate   INTEGER NOT NULL DEFAULT 0,
  work_mode_pref     TEXT CHECK (work_mode_pref IN ('onsite','hybrid','remote','any')),
  salary_expect_min_cents INTEGER,
  salary_expect_max_cents INTEGER,
  salary_period      TEXT NOT NULL DEFAULT 'year' CHECK (salary_period IN ('year','hour','day')),
  worker_class_pref  TEXT CHECK (worker_class_pref IN ('T4','T4A_CONTRACTOR','EOR','any')),
  notice_period_weeks INTEGER,
  source             TEXT,                             -- linkedin, referral, job_board, inbound
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','passive','placed','do_not_contact','archived')),
  is_silver_medalist INTEGER NOT NULL DEFAULT 0,
  rating             INTEGER CHECK (rating BETWEEN 1 AND 5),
  summary            TEXT,
  resume_text        TEXT,                             -- extracted text for search/matching
  folder_path        TEXT,
  next_follow_up_at  TEXT,
  last_contacted_at  TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  anonymized_at      TEXT                              -- set when retention purges PII
);
CREATE INDEX ix_cand_email ON candidates(email);
CREATE INDEX ix_cand_prov ON candidates(province_code, languages);
CREATE INDEX ix_cand_followup ON candidates(next_follow_up_at);

CREATE TABLE candidate_skills (
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  skill_id     INTEGER NOT NULL REFERENCES skills(id),
  years        REAL,
  level        INTEGER CHECK (level BETWEEN 1 AND 5),
  PRIMARY KEY (candidate_id, skill_id)
);

CREATE TABLE candidate_experience (
  id           INTEGER PRIMARY KEY,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  employer     TEXT, title TEXT, start_date TEXT, end_date TEXT, description TEXT,
  sort_order   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE candidate_education (
  id           INTEGER PRIMARY KEY,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  institution  TEXT, credential TEXT, field TEXT, end_year INTEGER
);

CREATE TABLE candidate_tags (
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  tag_id       INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (candidate_id, tag_id)
);

CREATE TABLE talent_pools (             -- named lists, e.g. "Bilingual Data Analysts QC"
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT,
  saved_filter_json TEXT                -- optional smart pool
);
CREATE TABLE talent_pool_members (
  pool_id      INTEGER NOT NULL REFERENCES talent_pools(id) ON DELETE CASCADE,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  added_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (pool_id, candidate_id)
);

CREATE TABLE boolean_searches (
  id             INTEGER PRIMARY KEY,
  requisition_id INTEGER REFERENCES requisitions(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  platform       TEXT NOT NULL CHECK (platform IN ('linkedin','linkedin_recruiter','google_xray','indeed_resume','generic')),
  query          TEXT NOT NULL,
  generated      INTEGER NOT NULL DEFAULT 1,
  results_note   TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- ---------------------------------------------------------------------
-- 4. Pipeline
-- ---------------------------------------------------------------------
CREATE TABLE pipeline_stages (
  id          INTEGER PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE,     -- sourced, reached_out, screen_scheduled, client_submitted, interview, offer, placed
  label       TEXT NOT NULL,
  sort_order  INTEGER NOT NULL,
  is_terminal INTEGER NOT NULL DEFAULT 0,
  default_probability_pct INTEGER NOT NULL DEFAULT 0  -- forecast weight
);

CREATE TABLE applications (             -- candidate x requisition
  id               INTEGER PRIMARY KEY,
  candidate_id     INTEGER NOT NULL REFERENCES candidates(id),
  requisition_id   INTEGER NOT NULL REFERENCES requisitions(id),
  stage_id         INTEGER NOT NULL REFERENCES pipeline_stages(id),
  interview_round  INTEGER NOT NULL DEFAULT 0,
  kanban_order     REAL NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','rejected','withdrawn','on_hold','placed')),
  outcome_reason   TEXT,                -- rejection / withdrawal reason code
  outcome_by       TEXT CHECK (outcome_by IN ('client','candidate','recruiter')),
  match_score      INTEGER,
  match_breakdown  TEXT,                -- JSON {must:32,nice:6,...,gaps:[...]}
  matched_at       TEXT,
  sourced_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  stage_entered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  closed_at        TEXT,
  UNIQUE (candidate_id, requisition_id)
);
CREATE INDEX ix_app_req_stage ON applications(requisition_id, stage_id);
CREATE INDEX ix_app_cand ON applications(candidate_id);

CREATE TABLE stage_history (
  id              INTEGER PRIMARY KEY,
  application_id  INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  from_stage_id   INTEGER REFERENCES pipeline_stages(id),
  to_stage_id     INTEGER NOT NULL REFERENCES pipeline_stages(id),
  changed_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  note            TEXT
);
CREATE INDEX ix_stage_hist_app ON stage_history(application_id, changed_at);

CREATE TABLE scorecard_templates (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  criteria_json TEXT NOT NULL           -- [{"key":"communication","label":"Communication","weight":1}, ...]
);

CREATE TABLE screening_scorecards (
  id              INTEGER PRIMARY KEY,
  application_id  INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  template_id     INTEGER REFERENCES scorecard_templates(id),
  stage           TEXT NOT NULL DEFAULT 'recruiter_screen',
  overall_rating  INTEGER CHECK (overall_rating BETWEEN 1 AND 5),
  recommendation  TEXT CHECK (recommendation IN ('strong_yes','yes','maybe','no')),
  motivation      TEXT,
  salary_confirmed_cents INTEGER,
  notice_confirmed_weeks INTEGER,
  work_auth_confirmed TEXT,
  notes           TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE scorecard_answers (
  scorecard_id INTEGER NOT NULL REFERENCES screening_scorecards(id) ON DELETE CASCADE,
  criterion_key TEXT NOT NULL,
  rating        INTEGER CHECK (rating BETWEEN 1 AND 5),
  comment       TEXT,
  PRIMARY KEY (scorecard_id, criterion_key)
);

CREATE TABLE interviews (
  id              INTEGER PRIMARY KEY,
  application_id  INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('recruiter_screen','client_interview','technical','final','reference')),
  round           INTEGER NOT NULL DEFAULT 1,
  starts_at_utc   TEXT NOT NULL,
  duration_min    INTEGER NOT NULL DEFAULT 45,
  candidate_tz    TEXT NOT NULL,        -- e.g. America/St_Johns (UTC-3:30)
  client_tz       TEXT,
  location        TEXT,                 -- address or video link
  interviewer_contact_id INTEGER REFERENCES client_contacts(id),
  status          TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('proposed','scheduled','completed','no_show','cancelled')),
  feedback        TEXT,
  ics_document_id INTEGER REFERENCES documents(id)
);
CREATE INDEX ix_interviews_start ON interviews(starts_at_utc);

-- ---------------------------------------------------------------------
-- 5. Submissions & SLA
-- ---------------------------------------------------------------------
CREATE TABLE submissions (
  id                    INTEGER PRIMARY KEY,
  application_id        INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  submitted_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  submitted_to_contact_id INTEGER REFERENCES client_contacts(id),
  is_blind              INTEGER NOT NULL DEFAULT 0,
  summary_document_id   INTEGER REFERENCES documents(id),
  resume_document_id    INTEGER REFERENCES documents(id),
  rtr_consent_id        INTEGER REFERENCES consents(id),   -- must exist before submit
  feedback_due_at       TEXT NOT NULL,  -- submitted_at + sla_feedback_hours (business hours aware)
  escalate_at           TEXT NOT NULL,  -- submitted_at + sla_escalate_hours
  feedback_received_at  TEXT,
  feedback_outcome      TEXT CHECK (feedback_outcome IN ('interview','hold','rejected','duplicate')),
  feedback_notes        TEXT,
  sla_snoozed_until     TEXT
);
CREATE INDEX ix_sub_sla ON submissions(feedback_received_at, feedback_due_at);

-- ownership: who "owns" a candidate at a client (conflict detection)
CREATE TABLE candidate_client_ownership (
  id            INTEGER PRIMARY KEY,
  candidate_id  INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  client_id     INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  submission_id INTEGER REFERENCES submissions(id),
  starts_at     TEXT NOT NULL,
  expires_at    TEXT NOT NULL,          -- from fee_agreements.candidate_ownership_months
  disputed      INTEGER NOT NULL DEFAULT 0,
  note          TEXT,                   -- e.g. "client says already in their ATS"
  UNIQUE (candidate_id, client_id, starts_at)
);

-- ---------------------------------------------------------------------
-- 6. Compliance & privacy
-- ---------------------------------------------------------------------
CREATE TABLE consents (
  id             INTEGER PRIMARY KEY,
  candidate_id   INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('privacy_collection','right_to_represent','reference_check','marketing','cross_border_transfer')),
  client_id      INTEGER REFERENCES clients(id),        -- RTR is per client
  requisition_id INTEGER REFERENCES requisitions(id),   -- and usually per role
  method         TEXT NOT NULL CHECK (method IN ('signed_form','email','verbal_logged','web_form')),
  jurisdiction   TEXT NOT NULL DEFAULT 'PIPEDA' CHECK (jurisdiction IN ('PIPEDA','QC_LAW25','BC_PIPA','AB_PIPA')),
  granted_at     TEXT NOT NULL,
  expires_at     TEXT,                  -- RTR often 30–90 days; privacy re-consent per policy
  withdrawn_at   TEXT,
  document_id    INTEGER REFERENCES documents(id),
  evidence_note  TEXT
);
CREATE INDEX ix_consent_cand ON consents(candidate_id, type);
CREATE INDEX ix_consent_exp ON consents(expires_at);

CREATE TABLE retention_policies (
  id                INTEGER PRIMARY KEY,
  jurisdiction      TEXT NOT NULL UNIQUE CHECK (jurisdiction IN ('PIPEDA','QC_LAW25','BC_PIPA','AB_PIPA')),
  retain_months     INTEGER NOT NULL,   -- since last meaningful activity
  reconsent_months  INTEGER NOT NULL,   -- ask before this
  action            TEXT NOT NULL DEFAULT 'anonymize' CHECK (action IN ('anonymize','delete','review')),
  notes             TEXT
);

CREATE TABLE privacy_requests (         -- access / correction / deletion / portability
  id             INTEGER PRIMARY KEY,
  candidate_id   INTEGER REFERENCES candidates(id) ON DELETE SET NULL,
  requester_name TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('access','correction','deletion','withdraw_consent','portability')),
  received_at    TEXT NOT NULL,
  due_at         TEXT NOT NULL,         -- typically 30 days
  completed_at   TEXT,
  response_notes TEXT
);

CREATE TABLE privacy_incidents (        -- Law 25 requires an incident register
  id            INTEGER PRIMARY KEY,
  occurred_at   TEXT, discovered_at TEXT NOT NULL,
  description   TEXT NOT NULL,
  records_affected INTEGER,
  risk_of_serious_injury INTEGER NOT NULL DEFAULT 0,
  reported_to   TEXT,                   -- CAI, OPC, OIPC-BC, OIPC-AB
  reported_at   TEXT,
  measures      TEXT
);

CREATE TABLE compliance_rules (         -- posting checklist, data-driven & editable
  id             INTEGER PRIMARY KEY,
  province_code  TEXT REFERENCES provinces(code),   -- NULL = federal / all
  code           TEXT NOT NULL UNIQUE,              -- ON_SALARY_RANGE, ON_AI_DISCLOSURE, QC_FRENCH ...
  label          TEXT NOT NULL,
  detail         TEXT,
  applies_when   TEXT,                  -- JSON condition, e.g. {"employees_min":25}
  effective_from TEXT,
  source_url     TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE requisition_compliance_checks (
  requisition_id INTEGER NOT NULL REFERENCES requisitions(id) ON DELETE CASCADE,
  rule_id        INTEGER NOT NULL REFERENCES compliance_rules(id),
  status         TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','done','not_applicable')),
  checked_at     TEXT,
  note           TEXT,
  PRIMARY KEY (requisition_id, rule_id)
);

-- ---------------------------------------------------------------------
-- 7. Offers, placements, guarantee
-- ---------------------------------------------------------------------
CREATE TABLE offers (
  id               INTEGER PRIMARY KEY,
  application_id   INTEGER REFERENCES applications(id) ON DELETE CASCADE,
  candidate_id     INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  source           TEXT NOT NULL DEFAULT 'client' CHECK (source IN ('client','competing','counter_offer')),
  employer_name    TEXT,                -- for competing/counter offers
  version          INTEGER NOT NULL DEFAULT 1,
  base_cents       INTEGER,
  bonus_target_bp  INTEGER,             -- % of base
  bonus_fixed_cents INTEGER,
  signing_bonus_cents INTEGER,
  rrsp_match_bp    INTEGER,             -- employer RRSP/DPSP match %
  vacation_days    INTEGER,
  equity_desc      TEXT,
  equity_value_cents INTEGER,
  benefits_desc    TEXT,
  work_mode        TEXT,
  start_date       TEXT,
  expires_at       TEXT,
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','extended','negotiating','accepted','declined','rescinded')),
  document_id      INTEGER REFERENCES documents(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX ix_offers_cand ON offers(candidate_id);

CREATE TABLE placements (
  id                INTEGER PRIMARY KEY,
  application_id    INTEGER NOT NULL UNIQUE REFERENCES applications(id),
  offer_id          INTEGER REFERENCES offers(id),
  fee_agreement_id  INTEGER REFERENCES fee_agreements(id),
  accepted_at       TEXT NOT NULL,
  start_date        TEXT NOT NULL,
  base_salary_cents INTEGER NOT NULL,
  fee_cents         INTEGER NOT NULL,   -- computed, editable
  guarantee_ends_on TEXT NOT NULL,      -- start_date + guarantee_days
  status            TEXT NOT NULL DEFAULT 'pending_start' CHECK (status IN ('pending_start','active','guarantee_complete','fell_off','replaced','refunded')),
  fell_off_on       TEXT,
  replacement_application_id INTEGER REFERENCES applications(id),
  notes             TEXT
);

CREATE TABLE placement_checkins (
  id            INTEGER PRIMARY KEY,
  placement_id  INTEGER NOT NULL REFERENCES placements(id) ON DELETE CASCADE,
  day_mark      INTEGER NOT NULL CHECK (day_mark IN (1,30,60,90)),
  with_party    TEXT NOT NULL CHECK (with_party IN ('candidate','client')),
  due_on        TEXT NOT NULL,
  completed_at  TEXT,
  sentiment     INTEGER CHECK (sentiment BETWEEN 1 AND 5),
  notes         TEXT,
  UNIQUE (placement_id, day_mark, with_party)
);

-- ---------------------------------------------------------------------
-- 8. Invoicing (small supplier default, tax toggle ready)
-- ---------------------------------------------------------------------
CREATE TABLE invoices (
  id                INTEGER PRIMARY KEY,
  number            TEXT NOT NULL UNIQUE,              -- INV-2027-0001
  client_id         INTEGER NOT NULL REFERENCES clients(id),
  placement_id      INTEGER REFERENCES placements(id),
  fee_agreement_id  INTEGER REFERENCES fee_agreements(id),
  issue_date        TEXT NOT NULL,
  due_date          TEXT NOT NULL,                     -- issue + payment_terms_days
  supply_province   TEXT REFERENCES provinces(code),   -- place of supply (client billing province)
  tax_mode          TEXT NOT NULL CHECK (tax_mode IN ('small_supplier','registered')), -- snapshot at issue time
  subtotal_cents    INTEGER NOT NULL DEFAULT 0,
  tax_total_cents   INTEGER NOT NULL DEFAULT 0,
  total_cents       INTEGER NOT NULL DEFAULT 0,
  tax_note          TEXT,               -- 'Small Supplier — No GST/HST charged'
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','partially_paid','paid','overdue','void','credited')),
  sent_at           TEXT,
  document_id       INTEGER REFERENCES documents(id),
  notes             TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX ix_inv_client ON invoices(client_id, status);
CREATE INDEX ix_inv_issue ON invoices(issue_date);

CREATE TABLE invoice_lines (
  id            INTEGER PRIMARY KEY,
  invoice_id    INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description   TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL DEFAULT 1000,       -- 1.000; hours for hourly work
  unit_price_cents INTEGER NOT NULL,
  amount_cents  INTEGER NOT NULL,
  is_taxable    INTEGER NOT NULL DEFAULT 1,
  sort_order    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE invoice_taxes (            -- empty while small supplier
  invoice_id    INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  tax_type      TEXT NOT NULL CHECK (tax_type IN ('GST','HST','QST')),
  rate_text     TEXT NOT NULL,          -- '13%' (snapshot)
  amount_cents  INTEGER NOT NULL,
  registration_no TEXT,
  PRIMARY KEY (invoice_id, tax_type)
);

CREATE TABLE payments (
  id           INTEGER PRIMARY KEY,
  invoice_id   INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  received_on  TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  method       TEXT CHECK (method IN ('eft','e_transfer','cheque','wire','other')),
  reference    TEXT
);

CREATE TABLE credit_notes (             -- guarantee refunds
  id           INTEGER PRIMARY KEY,
  invoice_id   INTEGER NOT NULL REFERENCES invoices(id),
  number       TEXT NOT NULL UNIQUE,
  issue_date   TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  reason       TEXT
);

-- ---------------------------------------------------------------------
-- 9. Documents, templates, activity, reminders, audit
-- ---------------------------------------------------------------------
CREATE TABLE documents (
  id            INTEGER PRIMARY KEY,
  entity_type   TEXT NOT NULL CHECK (entity_type IN ('client','requisition','candidate','application','placement','invoice')),
  entity_id     INTEGER NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('resume','blind_resume','client_agreement','rtr_form','privacy_consent','offer_letter','submission_summary','feedback_letter','invoice','jd','report','ics','other')),
  rel_path      TEXT NOT NULL,          -- relative to data root
  file_name     TEXT NOT NULL,
  mime          TEXT,
  size_bytes    INTEGER,
  sha256        TEXT,
  is_generated  INTEGER NOT NULL DEFAULT 0,
  template_id   INTEGER REFERENCES doc_templates(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  missing_since TEXT                    -- set by rescan if file disappears
);
CREATE INDEX ix_docs_entity ON documents(entity_type, entity_id);
CREATE INDEX ix_docs_hash ON documents(sha256);

CREATE TABLE doc_templates (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('submission_summary','blind_resume','feedback_letter','rejection_letter','invoice','rtr_form','offer_summary')),
  language    TEXT NOT NULL DEFAULT 'EN' CHECK (language IN ('EN','FR')),
  name        TEXT NOT NULL,
  rel_path    TEXT NOT NULL,            -- .docx in Templates/
  is_default  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE email_templates (          -- outreach, feedback, rejection, follow-up
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('outreach','follow_up','screen_invite','rejection','feedback','client_nudge','reconsent','checkin')),
  language    TEXT NOT NULL DEFAULT 'EN' CHECK (language IN ('EN','FR')),
  name        TEXT NOT NULL,
  subject     TEXT NOT NULL,
  body        TEXT NOT NULL             -- {{candidate.first_name}} placeholders
);

CREATE TABLE activities (               -- timeline: notes, calls, emails (logged), meetings
  id            INTEGER PRIMARY KEY,
  entity_type   TEXT NOT NULL CHECK (entity_type IN ('client','requisition','candidate','application','placement')),
  entity_id     INTEGER NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('note','call','email_out','email_in','linkedin_msg','meeting','system')),
  subject       TEXT,
  body          TEXT,
  occurred_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX ix_act_entity ON activities(entity_type, entity_id, occurred_at);

CREATE TABLE reminders (                -- one queue for every alert type
  id            INTEGER PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('follow_up','sla_feedback','sla_escalate','rtr_expiry','reconsent','retention_purge','checkin','invoice_due','invoice_overdue','threshold','work_permit_expiry','custom')),
  entity_type   TEXT NOT NULL,
  entity_id     INTEGER NOT NULL,
  title         TEXT NOT NULL,
  due_at        TEXT NOT NULL,
  severity      TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warn','urgent')),
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','snoozed','done','dismissed')),
  snoozed_until TEXT,
  completed_at  TEXT,
  dedupe_key    TEXT UNIQUE             -- e.g. 'sla:submission:12' so the scheduler never duplicates
);
CREATE INDEX ix_rem_due ON reminders(status, due_at);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  action      TEXT NOT NULL CHECK (action IN ('create','update','delete','export','generate','anonymize','consent_change','settings_change')),
  entity_type TEXT NOT NULL,
  entity_id   INTEGER,
  diff_json   TEXT
);
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id);

-- ---------------------------------------------------------------------
-- 10. Full-text search (talent pool + jobs)
-- ---------------------------------------------------------------------
CREATE VIRTUAL TABLE candidates_fts USING fts5(
  full_name, current_title, current_employer, city, summary, resume_text, skills,
  content='', tokenize='unicode61 remove_diacritics 2'
);
CREATE VIRTUAL TABLE requisitions_fts USING fts5(
  title, client_name, city, description_md,
  content='', tokenize='unicode61 remove_diacritics 2'
);
-- (contentless; the Rust layer upserts rows by rowid = entity id on save)

-- ---------------------------------------------------------------------
-- 11. Views for dashboard & alerts
-- ---------------------------------------------------------------------

-- Revenue recognised for the small-supplier test = taxable supplies billed (invoice subtotal, not void)
CREATE VIEW v_revenue_by_quarter AS
SELECT strftime('%Y', issue_date) || '-Q' || ((CAST(strftime('%m', issue_date) AS INTEGER) + 2) / 3) AS quarter,
       SUM(subtotal_cents) AS revenue_cents
FROM invoices
WHERE status NOT IN ('draft','void')
GROUP BY quarter;

-- Rolling 12 months by issue date (dashboard tracker); CRA test uses last 4 calendar quarters (app checks both)
CREATE VIEW v_revenue_rolling_12m AS
SELECT COALESCE(SUM(subtotal_cents),0) AS revenue_cents
FROM invoices
WHERE status NOT IN ('draft','void')
  AND issue_date >= date('now','-12 months');

-- Submissions waiting on client feedback
CREATE VIEW v_sla_overdue AS
SELECT s.id AS submission_id, a.id AS application_id, c.first_name || ' ' || c.last_name AS candidate,
       r.title, cl.name AS client, s.submitted_at, s.feedback_due_at, s.escalate_at,
       CASE WHEN strftime('%Y-%m-%dT%H:%M:%SZ','now') >= s.escalate_at THEN 'urgent'
            WHEN strftime('%Y-%m-%dT%H:%M:%SZ','now') >= s.feedback_due_at THEN 'warn'
            ELSE 'ok' END AS sla_state
FROM submissions s
JOIN applications a ON a.id = s.application_id
JOIN candidates c   ON c.id = a.candidate_id
JOIN requisitions r ON r.id = a.requisition_id
JOIN clients cl     ON cl.id = r.client_id
WHERE s.feedback_received_at IS NULL AND a.status = 'active'
  AND (s.sla_snoozed_until IS NULL OR s.sla_snoozed_until < strftime('%Y-%m-%dT%H:%M:%SZ','now'));

-- Weighted pipeline forecast: best active application per open req x stage probability x est fee
CREATE VIEW v_pipeline_forecast AS
SELECT r.id AS requisition_id, cl.name AS client, r.title, r.est_fee_cents,
       MAX(ps.default_probability_pct) AS best_stage_pct,
       CAST(r.est_fee_cents * MAX(ps.default_probability_pct) / 100 AS INTEGER) AS weighted_fee_cents
FROM requisitions r
JOIN clients cl ON cl.id = r.client_id
LEFT JOIN applications a ON a.requisition_id = r.id AND a.status = 'active'
LEFT JOIN pipeline_stages ps ON ps.id = a.stage_id
WHERE r.status IN ('open','on_hold')
GROUP BY r.id;

-- Per-client funnel counts (reached at least this stage, from stage_history)
CREATE VIEW v_client_funnel AS
SELECT cl.id AS client_id, cl.name AS client,
  COUNT(DISTINCT CASE WHEN ps.key = 'client_submitted' THEN sh.application_id END) AS submitted,
  COUNT(DISTINCT CASE WHEN ps.key = 'interview'        THEN sh.application_id END) AS interviewed,
  COUNT(DISTINCT CASE WHEN ps.key = 'offer'            THEN sh.application_id END) AS offered,
  COUNT(DISTINCT CASE WHEN ps.key = 'placed'           THEN sh.application_id END) AS placed
FROM stage_history sh
JOIN pipeline_stages ps ON ps.id = sh.to_stage_id
JOIN applications a ON a.id = sh.application_id
JOIN requisitions r ON r.id = a.requisition_id
JOIN clients cl ON cl.id = r.client_id
GROUP BY cl.id;

-- Duplicate / ownership conflicts: candidate active at the same client via different reqs, or owned already
CREATE VIEW v_ownership_conflicts AS
SELECT o.candidate_id, o.client_id, o.expires_at, a.id AS application_id, r.title
FROM candidate_client_ownership o
JOIN requisitions r ON r.client_id = o.client_id
JOIN applications a ON a.requisition_id = r.id AND a.candidate_id = o.candidate_id
WHERE o.expires_at >= date('now') AND (o.submission_id IS NULL
      OR o.submission_id NOT IN (SELECT id FROM submissions WHERE application_id = a.id));

-- ---------------------------------------------------------------------
-- 12. Seed data
-- ---------------------------------------------------------------------
INSERT INTO provinces (code, name, name_fr, default_tz, privacy_law) VALUES
 ('AB','Alberta','Alberta','America/Edmonton','AB_PIPA'),
 ('BC','British Columbia','Colombie-Britannique','America/Vancouver','BC_PIPA'),
 ('MB','Manitoba','Manitoba','America/Winnipeg','PIPEDA'),
 ('NB','New Brunswick','Nouveau-Brunswick','America/Moncton','PIPEDA'),
 ('NL','Newfoundland and Labrador','Terre-Neuve-et-Labrador','America/St_Johns','PIPEDA'),
 ('NS','Nova Scotia','Nouvelle-Écosse','America/Halifax','PIPEDA'),
 ('NT','Northwest Territories','Territoires du Nord-Ouest','America/Yellowknife','PIPEDA'),
 ('NU','Nunavut','Nunavut','America/Iqaluit','PIPEDA'),
 ('ON','Ontario','Ontario','America/Toronto','PIPEDA'),
 ('PE','Prince Edward Island','Île-du-Prince-Édouard','America/Halifax','PIPEDA'),
 ('QC','Quebec','Québec','America/Toronto','QC_LAW25'),
 ('SK','Saskatchewan','Saskatchewan','America/Regina','PIPEDA'),
 ('YT','Yukon','Yukon','America/Whitehorse','PIPEDA');
-- Note: Labrador mostly uses America/Goose_Bay; NU spans 3 zones (Iqaluit, Rankin_Inlet, Cambridge_Bay);
-- candidate/contact rows store their own IANA zone, province default is only a fallback.

-- Sales tax for services (verify against CRA before enabling tax mode). rate = rate_bp / rate_scale
INSERT INTO tax_rates (province_code, tax_type, rate_bp, rate_scale, effective_from) VALUES
 ('AB','GST',500,10000,'2008-01-01'),('BC','GST',500,10000,'2008-01-01'),
 ('MB','GST',500,10000,'2008-01-01'),('SK','GST',500,10000,'2008-01-01'),
 ('NT','GST',500,10000,'2008-01-01'),('NU','GST',500,10000,'2008-01-01'),
 ('YT','GST',500,10000,'2008-01-01'),
 ('ON','HST',1300,10000,'2010-07-01'),
 ('NB','HST',1500,10000,'2016-07-01'),('NL','HST',1500,10000,'2016-07-01'),
 ('PE','HST',1500,10000,'2016-10-01'),
 ('NS','HST',1400,10000,'2025-04-01'),
 ('QC','GST',500,10000,'2008-01-01'),('QC','QST',99750,1000000,'2013-01-01');

INSERT INTO pipeline_stages (key, label, sort_order, is_terminal, default_probability_pct) VALUES
 ('sourced','Sourced',1,0,5),
 ('reached_out','Reached Out',2,0,10),
 ('screen_scheduled','Screen Scheduled',3,0,15),
 ('client_submitted','Client Submitted',4,0,25),
 ('interview','Interview Stages',5,0,45),
 ('offer','Offer',6,0,75),
 ('placed','Placed',7,1,100);

INSERT INTO retention_policies (jurisdiction, retain_months, reconsent_months, action, notes) VALUES
 ('PIPEDA',24,18,'anonymize','Keep only as long as needed for identified purpose; default editable'),
 ('QC_LAW25',24,12,'anonymize','Consent must be specific; destroy/anonymize once purpose achieved; incident register required'),
 ('BC_PIPA',24,18,'anonymize','Retain at least 1 year if used to make a decision about the individual'),
 ('AB_PIPA',24,18,'anonymize','Retain only as long as reasonably required');

INSERT INTO compliance_rules (province_code, code, label, detail, effective_from) VALUES
 ('ON','ON_SALARY_RANGE','Expected pay or pay range disclosed','Range spread limits apply; employers with 25+ employees','2026-01-01'),
 ('ON','ON_AI_DISCLOSURE','AI-use disclosure','State if AI is used to screen, assess or select applicants','2026-01-01'),
 ('ON','ON_VACANCY_STATUS','Existing vacancy disclosed','State whether the posting is for an existing vacancy','2026-01-01'),
 ('ON','ON_NO_CDN_EXPERIENCE','No "Canadian experience" requirement','Remove Canadian-experience requirements from posting/forms','2026-01-01'),
 ('ON','ON_45_DAY_RESPONSE','Notify interviewed applicants within 45 days','Track via SLA after final interview','2026-01-01'),
 ('BC','BC_SALARY_RANGE','Expected pay or pay range disclosed','BC Pay Transparency Act','2023-11-01'),
 ('PE','PE_SALARY_RANGE','Expected pay or pay range disclosed','PEI pay transparency rules','2025-01-01'),
 ('NL','NL_SALARY_RANGE','Expected pay or pay range disclosed','NL Pay Transparency Act','2025-04-01'),
 ('QC','QC_FRENCH_POSTING','Posting available in French','Charter of the French Language; justify any non-French language requirement','2022-06-01'),
 ('QC','QC_LANG_REQ_JUSTIFIED','Non-French language requirement justified','Employer must show English is required for the role','2022-06-01'),
 (NULL,'ALL_PRIVACY_NOTICE','Privacy notice in posting/application','Purpose of collection, contact for privacy questions',NULL);
-- These are starting points to verify; edit in Settings > Compliance rules.

INSERT INTO settings (key, value) VALUES
 ('tax_mode','"small_supplier"'),
 ('small_supplier_threshold_cents','3000000'),
 ('threshold_warn_pct','80'),
 ('sla_feedback_hours','48'),
 ('sla_escalate_hours','72'),
 ('default_timezone','"America/Toronto"'),
 ('invoice_next_number','1'),
 ('small_supplier_note','"Small Supplier — No GST/HST charged"');
