@echo off
set SRC=C:\Users\Offenisve\AppData\Local\Temp\htk-unpacked
set DST=C:\Program Files\HTTP Toolkit\resources\app.asar.unpacked

echo Copying build/index.js...
if not exist "%DST%\build" mkdir "%DST%\build"
copy /Y "%SRC%\build\index.js" "%DST%\build\index.js"

echo Copying express...
robocopy "%SRC%\node_modules\express" "%DST%\node_modules\express" /E /NFL /NDL /NJH /NJS

echo Copying axios...
robocopy "%SRC%\node_modules\axios" "%DST%\node_modules\axios" /E /NFL /NDL /NJH /NJS

echo Copying https-proxy-agent...
robocopy "%SRC%\node_modules\https-proxy-agent" "%DST%\node_modules\https-proxy-agent" /E /NFL /NDL /NJH /NJS

echo ALL DONE
