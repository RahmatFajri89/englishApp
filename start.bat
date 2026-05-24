@echo off
REM ================================================================
REM  EngLearn — Start Local Dev Server
REM  --------------------------------------------------------------
REM  Menjalankan Vite dev server di port 5173 dengan akses jaringan
REM  (--host) sehingga ponsel di Wi-Fi yang sama bisa connect untuk
REM  test PWA. Mode dev = HMR aktif, no service worker cache issue.
REM ================================================================

setlocal

REM Pindah ke folder script ini agar relative path konsisten.
cd /d "%~dp0"

echo.
echo  ============================================================
echo   EngLearn  -  Local Dev Server
echo  ============================================================
echo.
echo  Memulai Vite dev server (HMR aktif, no SW cache)...
echo.
echo  URL setelah server siap:
echo    - Laptop:  http://localhost:5173/
echo    - Jaringan: lihat IP yang muncul di output
echo.
echo  Tekan Ctrl+C untuk berhenti, atau jalankan stop.bat di tab
echo  Command Prompt baru.
echo  ------------------------------------------------------------
echo.

REM Cek node_modules. Kalau belum ada, install otomatis.
if not exist "node_modules\" (
    echo  [!] node_modules belum ada -- menjalankan: npm install
    echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo  [X] npm install gagal. Periksa internet / npm config.
        echo.
        pause
        exit /b 1
    )
    echo.
)

REM Jalankan dev server.
call npm run dev -- --host

REM Kalau exit code != 0, tampilkan info.
if errorlevel 1 (
    echo.
    echo  [X] Server berhenti dengan error.
    echo.
    pause
)

endlocal
