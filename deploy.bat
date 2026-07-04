@echo off
setlocal enabledelayedexpansion
set EXE=C:\Program Files\HTTP Toolkit\HTTP Toolkit.exe
set ASAR_SRC=C:\tmp\app-patched-v3.asar
set ASAR_DST=C:\Program Files\HTTP Toolkit\resources\app.asar

echo === Deploying patched ASAR ===
copy /Y "%ASAR_SRC%" "%ASAR_DST%"

echo === Patching Electron fuses ===
powershell -Command "$bytes=[System.IO.File]::ReadAllBytes('%EXE%');$sentinel=[System.Text.Encoding]::ASCII.GetBytes('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');for($i=0;$i -lt $bytes.Length-32;$i++){$m=$true;for($j=0;$j -lt 32;$j++){if($bytes[$i+$j] -ne $sentinel[$j]){$m=$false;break}}if($m){$idx=$i;break}};Write-Output ('Sentinel at '+$idx);for($k=0;$k -lt 8;$k++){$bytes[$idx+34+$k]=0x31};[System.IO.File]::WriteAllBytes('%EXE%',$bytes);Write-Output 'All fuses DISABLED'"

echo === DONE ===
pause
