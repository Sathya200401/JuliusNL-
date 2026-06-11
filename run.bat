@echo off
echo ===================================================
echo   Starting JuliusNL (NL2SQL + Data Analyst App)
echo ===================================================

echo [1/2] Launching Backend Server (FastAPI)...
start cmd /k "cd backend && pip install -r requirements.txt && uvicorn main:app --reload --port 8000"

echo [2/2] Launching Frontend Server (Next.js)...
start cmd /k "cd frontend && npm install && npm run dev"

echo All systems initialized. Opening local browser...
timeout /t 5
start http://localhost:3000

echo Done! Feel free to close this window, the servers are running in separate terminals.
pause
