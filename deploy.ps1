$exePath = "C:\Program Files\HTTP Toolkit\HTTP Toolkit.exe"
$asarBak = "C:\Program Files\HTTP Toolkit\resources\app.asar.bak"
$asarDst = "C:\Program Files\HTTP Toolkit\resources\app.asar"

# 1. Restore original ASAR
Copy-Item -Path $asarBak -Destination $asarDst -Force
Write-Output "Original ASAR restored"

# 2. Restore original fuses (01001100)
$bytes = [System.IO.File]::ReadAllBytes($exePath)
$sentinel = [System.Text.Encoding]::ASCII.GetBytes("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX")
for ($i = 0; $i -lt $bytes.Length - 32; $i++) {
    $match = $true
    for ($j = 0; $j -lt 32; $j++) {
        if ($bytes[$i + $j] -ne $sentinel[$j]) { $match = $false; break }
    }
    if ($match) {
        $original = @(0x30, 0x31, 0x30, 0x30, 0x31, 0x31, 0x30, 0x30)
        for ($k = 0; $k -lt 8; $k++) { $bytes[$i + 34 + $k] = $original[$k] }
        [System.IO.File]::WriteAllBytes($exePath, $bytes)
        Write-Output "Fuses restored to original (01001100)"
        break
    }
}

# 3. Run patcher
Set-Location "C:\Users\Offenisve\Desktop\httptoolkit-pro-patcher"
npm install @electron/asar@4.2.0 2>&1 | Select-Object -Last 1
$env:HTK_EMAIL = "pro@patch.local"
node . patch --path "C:\Program Files\HTTP Toolkit"

# 4. Also disable fuse flag[3] (ASAR integrity - patcher uses wrong offset)
$bytes = [System.IO.File]::ReadAllBytes($exePath)
for ($i = 0; $i -lt $bytes.Length - 32; $i++) {
    $match = $true
    for ($j = 0; $j -lt 32; $j++) {
        if ($bytes[$i + $j] -ne $sentinel[$j]) { $match = $false; break }
    }
    if ($match) {
        if ($bytes[$i + 37] -eq 0x30) {
            $bytes[$i + 37] = 0x31
            [System.IO.File]::WriteAllBytes($exePath, $bytes)
            Write-Output "Also disabled fuse flag[3] (ASAR integrity)"
        }
        break
    }
}

Write-Output "ALL DONE - try launching HTTP Toolkit"
