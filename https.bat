@echo off
rem storesystem (Windows): make an https certificate for this computer (office network). Phones install the root certificate once.
rem Needs openssl (comes with Git for Windows). Files go to server\https (ca-key.pem is the private key: keep it here).
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
title storesystem https
if exist "runtime\python\python.exe" goto use_runtime
py -3 -c "import sys" >nul 2>nul
if not errorlevel 1 goto use_py
python server\https_cert.py
goto done
:use_runtime
"runtime\python\python.exe" server\https_cert.py
goto done
:use_py
py -3 server\https_cert.py
:done
echo.
pause
