@echo off
echo =======================================================
echo Building SuprO by Aisology Debug APK (Flutter Flagship)
echo =======================================================

cd /d "%~dp0\apps\supro_flutter"
call flutter build apk --debug
if %ERRORLEVEL% NEQ 0 (
    echo BUILD FAILED!
    exit /b %ERRORLEVEL%
)

cd /d "%~dp0"
adb install -r apps\supro_flutter\build\app\outputs\flutter-apk\app-debug.apk
echo Done!
