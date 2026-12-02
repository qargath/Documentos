@echo off
chcp 65001 >nul
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where git >nul 2>&1
if errorlevel 1 goto :fail
git rev-parse --is-inside-work-tree >nul 2>&1
if errorlevel 1 goto :fail
set "BRANCH="
for /f "delims=" %%B in ('git branch --show-current') do set "BRANCH=%%B"
if not "%BRANCH%"=="main" (
  echo [ERROR] Cambia a main antes de actualizar.
  goto :fail
)
git pull --ff-only origin main
if errorlevel 1 goto :fail
echo.
echo Actualizacion completada. Ejecuta start.bat; si cambio el lock, se actualizaran las dependencias.
pause
exit /b 0
:fail
echo [ERROR] No se pudo actualizar. Revisa Git y el remoto origin.
pause
exit /b 1
