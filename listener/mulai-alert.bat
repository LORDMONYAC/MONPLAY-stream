@echo off
cd /d "%~dp0"
title MONPLAY stream
if exist "%~dp0..\node\node.exe" set "PATH=%~dp0..\node;%PATH%"
where node >nul 2>&1 || (echo Node.js belum terpasang. Unduh di https://nodejs.org lalu coba lagi. & pause & exit /b)
if not exist node_modules\youtube-chat (echo Memasang komponen, tunggu sebentar... & call npm ci --omit=dev --no-audit --no-fund || call npm install --omit=dev --no-audit --no-fund)
set TA_RESTART=
set COBA=0
:jalan
node listener.js
if %errorlevel%==0 goto selesai
if %errorlevel%==2 goto selesai
set /a COBA+=1
if %COBA% gtr 5 goto selesai
echo.
echo Program berhenti mendadak. Menyala lagi dalam 3 detik (percobaan %COBA% dari 5)...
timeout /t 3 /nobreak >nul
set TA_RESTART=1
goto jalan
:selesai
echo.
echo Alert berhenti. Tekan tombol apa saja untuk menutup.
pause >nul
