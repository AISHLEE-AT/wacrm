@echo off
echo =======================================================
echo Building SuprO by Aisology Android APK (Flutter Flagship)
echo Split-Per-ABI + R8 Shrink + Tree-Shake Icons
echo =======================================================

cd /d "%~dp0\apps\supro_flutter"
call flutter pub get
if %ERRORLEVEL% NEQ 0 exit /b %ERRORLEVEL%

call flutter build apk --release --split-per-abi
if %ERRORLEVEL% NEQ 0 (
    echo BUILD FAILED!
    exit /b %ERRORLEVEL%
)

call flutter build apk --release
if %ERRORLEVEL% NEQ 0 exit /b %ERRORLEVEL%

cd /d "%~dp0"
echo.
echo Built APKs in apps\supro_flutter\build\app\outputs\flutter-apk\
echo Done!
