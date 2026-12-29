@echo off
setlocal
cd /d "%~dp0"

set "PY=%~dp0.venv\Scripts\python.exe"
if not exist "%PY%" (
  echo [df] .venv not found. Run: python -m venv .venv ^&^& .venv\Scripts\pip install -r requirements.txt
  exit /b 1
)

set "CMD=%~1"
if "%CMD%"=="" set "CMD=start"

if /i "%CMD%"=="start" goto :start
if /i "%CMD%"=="build" goto :build
if /i "%CMD%"=="web" goto :web
if /i "%CMD%"=="test" goto :test
if /i "%CMD%"=="score" goto :score
if /i "%CMD%"=="backtest" goto :backtest
if /i "%CMD%"=="update" goto :update
if /i "%CMD%"=="backfill" goto :backfill
if /i "%CMD%"=="eval" goto :eval
if /i "%CMD%"=="help" goto :help
if /i "%CMD%"=="-h" goto :help
if /i "%CMD%"=="--help" goto :help

echo [df] Unknown command: %CMD%
goto :help

:start
if not exist "frontend\dist\index.html" (
  echo [df] Frontend not built, running npm run build ...
  call :do_build
  if errorlevel 1 exit /b 1
)
"%PY%" run.py %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:build
call :do_build
exit /b %errorlevel%

:do_build
pushd "%~dp0frontend"
call npm run build
set "RC=%errorlevel%"
popd
exit /b %RC%

:web
pushd "%~dp0frontend"
call npm run dev
set "RC=%errorlevel%"
popd
exit /b %RC%

:test
"%PY%" -m pytest %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:score
"%PY%" scripts\score.py %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:backtest
"%PY%" scripts\backtest.py %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:update
"%PY%" scripts\update_daily.py %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:backfill
"%PY%" scripts\backfill.py %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:eval
"%PY%" scripts\evaluate.py %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:help
echo Usage: df [command] [args...]
echo.
echo   df            Start server (http://127.0.0.1:5000)
echo   df start      Same as df, extra args go to run.py
echo   df build      Build frontend to frontend/dist
echo   df web        Frontend dev server (Vite, hot reload)
echo   df test       Run pytest
echo   df score      Recompute scores (--full / --date YYYY-MM-DD)
echo   df backtest   Run backtest CLI (--no-grid etc.)
echo   df update     Update today's quotes only
echo   df backfill   Backfill historical data
echo   df eval       Factor evaluation
exit /b 0
