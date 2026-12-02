@echo off
chcp 65001 >nul
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where node >nul 2>&1
if errorlevel 1 goto :missing
where npm.cmd >nul 2>&1
if errorlevel 1 goto :missing

node scripts\windows-deps.mjs
if errorlevel 1 goto :fail
echo.
echo Documentos: http://localhost:4173
echo Pulsa Ctrl+C para detener el servidor.
call npm.cmd start
if errorlevel 1 goto :fail
exit /b 0

:missing
echo [ERROR] Instala Node.js 24 LTS desde https://nodejs.org/ y vuelve a abrir la consola.
pause
exit /b 1
:fail
echo [ERROR] Revisa el mensaje anterior.
pause
exit /b 1
