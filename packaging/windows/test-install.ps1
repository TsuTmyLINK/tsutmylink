# Kiểm cài thật bộ cài NSIS (PACKAGING.md mục 7 `verify-install`, mục 9 "gỡ cài đặt sạch") - chạy trên runner Windows sạch:
#   cài im lặng theo người dùng → có tệp + khoá gỡ cài đặt HKCU đúng phiên bản → app khởi động, không thoát sớm → gỡ im lặng
#   → không còn khoá, lối tắt, tệp app; thư mục dữ liệu người dùng KHÔNG bị xoá.
#
#   pwsh packaging/windows/test-install.ps1 -Setup out/tsutmylink_26.12.0201_windows-x64-setup.exe -Version 26.12.0201
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Setup,
  [Parameter(Mandatory)] [string] $Version
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\TsuTmyLINK'
$dir = Join-Path $env:LOCALAPPDATA 'Programs\Tsu Tmy LINK'
$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Tsu Tmy LINK.lnk'
# Dữ liệu người dùng giả lập: gỡ cài đặt phải giữ nguyên (ADR-0008).
$data = Join-Path $env:APPDATA 'TsuMIND\Tsu Tmy LINK'
$canary = Join-Path $data 'kiem-cai-giu-lai.txt'
New-Item -ItemType Directory -Force -Path $data | Out-Null
Set-Content -Path $canary -Value 'giu' -Encoding utf8

function Wait-Until([scriptblock] $cond, [int] $sec, [string] $what) {
  $end = (Get-Date).AddSeconds($sec)
  while (-not (& $cond)) {
    if ((Get-Date) -gt $end) { throw "Quá $sec giây chờ: $what" }
    Start-Sleep -Milliseconds 500
  }
}

Write-Host "== Cài im lặng: $Setup"
$p = Start-Process -FilePath (Resolve-Path $Setup).Path -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "Bộ cài thoát mã $($p.ExitCode)" }
$exe = Join-Path $dir 'tmylink.exe'
foreach ($f in @($exe, (Join-Path $dir 'flutter_windows.dll'), (Join-Path $dir 'data\app.so'), (Join-Path $dir 'uninstall.exe'), $lnk)) {
  if (-not (Test-Path $f)) { throw "Thiếu sau khi cài: $f" }
}
$reg = Get-ItemProperty $key
if ($reg.DisplayVersion -ne $Version -or $reg.Publisher -ne 'TsuMIND' -or $reg.DisplayName -ne 'Tsu Tmy LINK') {
  throw "Khoá gỡ cài đặt sai: $($reg.DisplayName) / $($reg.DisplayVersion) / $($reg.Publisher)"
}
if ($reg.InstallLocation -ne $dir) { throw "InstallLocation sai: $($reg.InstallLocation)" }
Write-Host "Đã cài: $dir ($($reg.DisplayVersion))"

Write-Host '== Chạy thử từ thư mục cài'
$app = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 20
if ($app.HasExited) { throw "App đã cài thoát sớm (mã $($app.ExitCode))" }
Stop-Process -Id $app.Id
Wait-Until { $app.HasExited } 15 'app dừng'

Write-Host '== Gỡ im lặng'
# Trình gỡ NSIS tự chép ra thư mục tạm rồi chạy lại ⇒ không chờ được tiến trình, chờ khoá gỡ cài đặt biến mất.
Start-Process -FilePath (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait
Wait-Until { -not (Test-Path $key) } 60 'khoá gỡ cài đặt bị xoá'
Wait-Until { -not (Test-Path $exe) } 30 'tmylink.exe bị xoá'
foreach ($f in @($lnk, (Join-Path $dir 'data'), (Join-Path $dir 'flutter_windows.dll'))) {
  if (Test-Path $f) { throw "Còn sót sau khi gỡ: $f" }
}
if (-not (Test-Path $canary)) { throw "Gỡ cài đặt đã xoá dữ liệu người dùng: $data" }
Remove-Item -Force $canary
Write-Host 'Kiểm cài thật ĐẠT: cài, chạy, gỡ sạch, giữ dữ liệu người dùng.'
