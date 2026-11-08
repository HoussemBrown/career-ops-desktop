@echo off
cd /d "%~dp0.."
echo Starting your job manager in the browser (close this window to stop it)...
node my-dashboard\server.mjs --open
pause
