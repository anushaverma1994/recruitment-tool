@echo off
rem Starts the browser demo of the Recruitment Tool (in-memory, nothing is saved) and opens it.
rem Note: start it from the real folder, not through a junction/symlink, or Vite shows a blank page.
cd /d "%~dp0app"
if not exist node_modules call npm install
start "" http://localhost:1420
npm run dev
