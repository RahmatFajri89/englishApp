@echo off
REM ================================================================
REM  EngLearn — Stop Local Dev Server
REM  --------------------------------------------------------------
REM  Mematikan process Vite dev (port 5173) dan production preview
REM  (port 4173) bila masih jalan. Hanya kill process pada port
REM  yang relevan -- tidak menyentuh proses Node lain di laptop.
REM ================================================================

setlocal enabledelayedexpansion

echo.
echo  ============================================================
echo   EngLearn  -  Stop Server
echo  ============================================================
echo.

set "KILLED_ANY=0"

REM Loop dua port: 5173 (dev) dan 4173 (preview production).
for %%P in (5173 4173) do (
    echo  Mencari process di port %%P ...

    set "FOUND=0"
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%%P" ^| findstr LISTENING') do (
        REM Hindari kill PID 0 yang ditulis OS untuk endpoint khusus.
        if not "%%a"=="0" (
            set "FOUND=1"
            echo    -^> Mematikan PID %%a
            taskkill /F /PID %%a >nul 2>&1
            if not errorlevel 1 (
                set "KILLED_ANY=1"
            )
        )
    )

    if "!FOUND!"=="0" (
        echo    (tidak ada process aktif di port %%P)
    )
)

echo.
if "!KILLED_ANY!"=="1" (
    echo  [v] Server berhasil dihentikan.
) else (
    echo  [i] Tidak ada server EngLearn yang aktif.
)
echo.

REM Beri jeda 2 detik agar user sempat membaca, lalu tutup.
timeout /t 2 /nobreak >nul

endlocal
