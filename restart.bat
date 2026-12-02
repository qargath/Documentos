@echo off
rem Alias de inicio nativo. Deten primero cualquier instancia anterior con Ctrl+C.
call "%~dp0start.bat"
exit /b %errorlevel%
