@echo off
cd /d "C:\Projects\hexis-hermes\hermes-bridge"

if not exist logs mkdir logs

".\venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8765 >> ".\logs\fastapi-autostart.log" 2>&1
