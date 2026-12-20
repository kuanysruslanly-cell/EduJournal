@echo off
title EduJournal
cd /d "%~dp0"

echo.
echo ===============================================
echo   EduJournal is starting, please wait...
echo ===============================================
echo.

if not exist "app.py" (
    echo ERROR: app.py not found in this folder.
    echo Please EXTRACT the whole zip first, then run start.bat from the extracted folder.
    echo.
    pause
    exit /b 1
)

python --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Python is not installed or not in PATH.
    echo Install Python from python.org and tick "Add python.exe to PATH".
    echo.
    pause
    exit /b 1
)

echo Installing required package (first time only)...
python -m pip install -r requirements.txt
echo.

echo Opening http://localhost:8000 in your browser in a moment...
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8000"

echo.
echo Other people on the same Wi-Fi can open the site at:
echo   http://YOUR-IP:8000   (run "ipconfig" to find IPv4 Address)
echo If Windows asks about firewall access, click "Allow access".
echo.
echo Server is running. Close this window to stop it.
echo.
set EDUJOURNAL_HOST=0.0.0.0
python app.py
pause
