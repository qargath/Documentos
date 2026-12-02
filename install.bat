@echo off
chcp 65001 >nul
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where node >nul 2>&1
if errorlevel 1 goto :missing
where npm.cmd >nul 2>&1
if errorlevel 1 goto :missing

node scripts\windows-deps.mjs --force
if errorlevel 1 goto :fail
echo.
echo Instalacion completada. Ejecuta start.bat para abrir Documentos.
pause
exit /b 0

:missing
echo [ERROR] Instala Node.js 24 LTS desde https://nodejs.org/ y vuelve a abrir la consola.
pause
exit /b 1
:fail
echo [ERROR] Revisa el mensaje anterior.
pause
exit /b 1
