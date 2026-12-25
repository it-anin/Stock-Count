@echo off
REM ============================================================
REM  Stock agent (MSSQL -> auto-r05). Called by Windows Task Scheduler.
REM  Usage: run_stock_agent.bat check | r05 | r05 --compare | notify-test
REM  KEEP THIS FILE PURE ASCII: Thai text in a .bat breaks cmd.exe.
REM  Documentation (Thai): README.md
REM ============================================================
set "LOG=%~dp0stock_agent.log"
REM --- log rotation: must happen before the >> handle is opened ---
if exist "%LOG%" (
  for %%F in ("%LOG%") do if %%~zF GTR 2097152 (
    if exist "%LOG%.1" del /q "%LOG%.1"
    move /y "%LOG%" "%LOG%.1" >nul
  )
)
REM --- locate Python: per-user install, all-users install, PATH, py launcher ---
set "PYEXE="
for %%C in (
  "%LOCALAPPDATA%\Programs\Python\Python313\python.exe"
  "%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
  "%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
  "C:\Program Files\Python313\python.exe"
  "C:\Program Files\Python312\python.exe"
  "C:\Program Files\Python311\python.exe"
) do if not defined PYEXE if exist %%C set "PYEXE=%%~C"
if not defined PYEXE for /f "delims=" %%P in ('where python 2^>nul') do if not defined PYEXE set "PYEXE=%%P"
if not defined PYEXE for /f "delims=" %%P in ('where py 2^>nul') do if not defined PYEXE set "PYEXE=%%P"
if not defined PYEXE (
  >>"%LOG%" echo [%DATE% %TIME%] ERROR: Python not found on this machine.
  exit /b 9
)
>>"%LOG%" echo [%DATE% %TIME%] --- run start "%*" using "%PYEXE%"
"%PYEXE%" "%~dp0stock_agent.py" %* >> "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
>>"%LOG%" echo [%DATE% %TIME%] --- run end, exit code %RC%
exit /b %RC%
