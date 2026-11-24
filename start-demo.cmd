@echo off
cd /d "%~dp0"
echo Problem Case Desk DEMO - close this window to stop.
start "" http://localhost:5178
node server\mock-api-server.js
pause
