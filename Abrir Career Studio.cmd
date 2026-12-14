@echo off
rem Modo DESENVOLVIMENTO: compila o codigo atual e abre o app com dados separados
rem (%APPDATA%\YARG Career Studio (dev)). Para uso normal, instale pelo Setup.exe.
rem Para testar com os dados reais: npm run dev:seed (copia, sem alterar os originais).
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias pela primeira vez...
  call npm install || goto :erro
)
echo Preparando o Career Studio...
call npm run -s app:build || goto :erro
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0apps\desktop"
exit /b 0

:erro
echo.
echo Nao foi possivel abrir o Career Studio. Veja a mensagem acima.
pause
