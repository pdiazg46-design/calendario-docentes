@echo off
chcp 65001 > nul
title Sistema Calendario Docente Mas - ATSIT
echo =======================================================
echo    SISTEMA DE CALENDARIO DOCENTE MAS - ATSIT
echo =======================================================
echo.
echo [1/2] Iniciando el servidor local...
echo.

start "" cmd /c "node server/server.js"

echo [2/2] Esperando 2 segundos para abrir el navegador...
timeout /t 2 /nobreak > nul

echo Abriendo la aplicacion en tu navegador...
start http://localhost:3000

echo.
echo =======================================================
echo  La aplicacion esta en ejecucion en: http://localhost:3000
echo.
echo  Credenciales de Acceso:
echo   - Patricio (Super Usuario): Pato123
echo   - Claudio (Admin):          Clau123
echo   - Barbara (Admin):          Barbi123
echo =======================================================
echo Puedes minimizar esta ventana. Para detener el servidor,
echo cierra la ventana de la consola de Node.js.
echo.
pause
