@echo off
cd /d "%~dp0"
echo Starting Meridian...
start "" http://127.0.0.1:4173
npm.cmd run dashboard
