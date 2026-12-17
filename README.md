# Recruitment Tool (demo)

An offline-first desktop app for a freelance recruiter working with Canadian clients: clients and CAD fee cards, job description parsing, talent pool and match scoring, Kanban pipeline, Right-to-Represent and privacy consent tracking (PIPEDA / Quebec Law 25 / BC & AB PIPA), Word submission summaries and small-supplier (no GST/HST) invoicing.

This repository contains **code only, no real data**. Everything shown in the demo is fictional.

## Try the browser demo

Needs [Node.js 20+](https://nodejs.org).

```
cd app
npm install
npm run dev
```

Open http://localhost:1420 and click **Load sample data** on the Today page. The demo runs in memory: nothing is saved, and reloading the page clears it. On Windows you can also double-click `Start-Browser-App.cmd`.

## Desktop app

Built with Tauri 2 + React/TypeScript + SQLite. See [app/README.md](app/README.md) for building it (needs Rust and the Visual Studio C++ Build Tools).

## Docs

- [Architecture](docs/01-architecture.md)
- [Database schema](docs/02-schema.sql)
- [Wireframes & navigation](docs/03-wireframes-navigation.md)
- [Roadmap](docs/04-roadmap.md)
