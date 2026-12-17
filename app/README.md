# Recruitment Tool (Phase 0 + MVP)

Offline-first desktop app for a Canadian freelance recruiter. Tauri 2 + React + TypeScript + SQLite.

## Run it (Windows)
1. Install Node 20+, Rust (rustup), and Visual Studio Build Tools ("Desktop development with C++"). WebView2 ships with Windows 11.
2. In this folder: `npm install` then `npm run tauri dev`.
3. Installer: `npm run tauri build` (output in `src-tauri/target/release/bundle`).

Data lives in `Documents\RecruitmentData\` (database `recruit.db`, plus Clients/ and Candidates/ folders).

## Preview without Rust
`npm run dev` opens the UI in a browser with a throwaway in-memory database (nothing saved, no real folders).

## Tests
`npm test` covers JD parsing, tax, SLA, fees, the whole workflow against the real schema, and Word generation.

## What's in the MVP
Clients + fee cards + folders, requisitions (paste a JD to auto-fill), talent pool with filters and duplicate check, Kanban pipeline,
Right-to-Represent gate, submission `.docx` (blind option) with 48/72h alerts, placements with Day 1/30/60/90 check-ins,
invoices (`.docx`, small supplier by default, GST/HST/QST toggle), rolling $30k tracker, reminders, backup.
