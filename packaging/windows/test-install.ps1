# Kiểm cài thật bộ cài NSIS (PACKAGING.md mục 7 `verify-install`, mục 9 "gỡ cài đặt sạch") - chạy trên runner Windows sạch:
#   cài im lặng theo người dùng → có tệp + khoá gỡ cài đặt HKCU đúng phiên bản → app khởi động, không thoát sớm → gỡ im lặng
#   → không còn khoá, lối tắt, tệp app; thư mục dữ liệu người dùng KHÔNG bị xoá.
# Rồi cập nhật một chạm (ADR-0011 mục 2.1, APP_INTEGRITY.md 2.7) trên bản cài ở CHỖ CŨ: chờ app đóng → thay → mở lại;
#   cùng phiên bản bị từ chối; tệp bị khoá ⇒ trả lại bản cũ. "Bản N" = cùng bộ cài với DisplayVersion hạ xuống.
#
#   pwsh packaging/windows/test-install.ps1 -Setup out/tsutmylink_26.12.0201_windows-x64-setup.exe -Version 26.12.0201
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Setup,
  [Parameter(Mandatory)] [string] $Version,
  # Bộ cài THẬT của bản phát hành gần nhất trước khi đổi tên (ADR-0027): kiểm nâng cấp giữ dữ liệu, chỗ cài, lối tắt.
  [string] $OldSetup = ''
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\TsuTmyLINK'
$dir = Join-Path $env:LOCALAPPDATA 'Programs\TsuMIND\Tsu Tmy LINK'
$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'TsuMIND\Tmy LINK.lnk'
$lnkTenCu = Join-Path ([Environment]::GetFolderPath('Programs')) 'TsuMIND\Tsu Tmy LINK.lnk'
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
if ($reg.DisplayVersion -ne $Version -or $reg.Publisher -ne 'TsuMIND' -or $reg.DisplayName -ne 'Tmy LINK') {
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

# TT5 B3b: một bản app mỗi phiên đăng nhập (single_instance.cpp) + mở ẩn ở khay (tray_icon.cpp).
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (-not (Test-Path $run)) { New-Item -Path $run -Force | Out-Null }
Write-Host '== Mở lần hai: bản sau tự thoát, bản đầu giữ nguyên'
$first = Start-Process -FilePath $exe -PassThru
Wait-Until { $first.Refresh(); $first.MainWindowHandle -ne 0 } 60 'cửa sổ app'
Add-Type -Namespace Tmy -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
'@
$h = $first.MainWindowHandle
[void][Tmy.Win]::ShowWindow($h, 6)                                    # thu nhỏ
Wait-Until { [Tmy.Win]::IsIconic($h) } 10 'cửa sổ thu nhỏ'
# `--tray` (Windows mở lúc đăng nhập) không được làm hiện cửa sổ; mở thường thì phải hiện lại.
foreach ($a in @('--tray', '--after-update')) {
  $second = Start-Process -FilePath $exe -ArgumentList $a -PassThru
  if (-not $second.WaitForExit(30000)) { throw "Bản mở lần hai ($a) không tự thoát" }
  if ($second.ExitCode -ne 0) { throw "Bản mở lần hai ($a) thoát mã $($second.ExitCode)" }
  if ([Tmy.Win]::IsIconic($h) -ne ($a -eq '--tray')) { throw "Mở lần hai ($a): trạng thái cửa sổ bản đầu sai" }
}
if ($first.HasExited) { throw 'Bản đầu bị đóng khi mở lần hai' }
Write-Host '== Máy không ở chế độ Đơn vị: nút X đóng app thật'
if (-not $first.CloseMainWindow()) { throw 'Không gửi được lệnh đóng cửa sổ' }
if (-not $first.WaitForExit(30000)) { throw 'Nút X không đóng app khi không ở chế độ Đơn vị' }
Write-Host '== Mở bằng --tray khi không ở chế độ Đơn vị: không hiện cửa sổ, xoá mục khởi động, tự thoát'
Set-ItemProperty $run TsuTmyLINK "`"$exe`" --tray"
$hidden = Start-Process -FilePath $exe -ArgumentList '--tray' -PassThru
$null = $hidden.Handle # giữ handle để đọc được mã thoát sau khi tiến trình kết thúc
$end = (Get-Date).AddSeconds(90)
while (-not $hidden.HasExited) {
  if ((Get-Date) -gt $end) { throw 'App mở ẩn không tự thoát sau 90 giây (HomeShell không được dựng khi cửa sổ ẩn?)' }
  $hidden.Refresh()
  if (-not $hidden.HasExited -and $hidden.MainWindowHandle -ne 0) { throw 'App mở bằng --tray lại hiện cửa sổ' }
  Start-Sleep -Milliseconds 200
}
if ($hidden.ExitCode -ne 0) { throw "App mở ẩn thoát mã $($hidden.ExitCode)" }
if ((Get-Item $run).GetValueNames() -contains 'TsuTmyLINK') { throw 'Còn mục khởi động cùng Windows dù máy không ở chế độ Đơn vị' }
# Bộ gỡ phải xoá mục khởi động trỏ vào bản đang gỡ.
Set-ItemProperty $run TsuTmyLINK "`"$exe`" --tray"

Write-Host '== Gỡ im lặng'
# Trình gỡ NSIS tự chép ra thư mục tạm rồi chạy lại ⇒ không chờ được tiến trình, chờ khoá gỡ cài đặt biến mất.
Start-Process -FilePath (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait
Wait-Until { -not (Test-Path $key) } 60 'khoá gỡ cài đặt bị xoá'
Wait-Until { -not (Test-Path $exe) } 30 'tmylink.exe bị xoá'
foreach ($f in @($lnk, (Join-Path $dir 'data'), (Join-Path $dir 'flutter_windows.dll'))) {
  if (Test-Path $f) { throw "Còn sót sau khi gỡ: $f" }
}
if ((Get-Item $run).GetValueNames() -contains 'TsuTmyLINK') { throw 'Còn mục khởi động cùng Windows sau khi gỡ' }
if (-not (Test-Path $canary)) { throw "Gỡ cài đặt đã xoá dữ liệu người dùng: $data" }

# ---- Cập nhật một chạm ----
$setupPath = (Resolve-Path $Setup).Path
$dir = Join-Path $env:LOCALAPPDATA 'Programs\Tsu Tmy LINK' # chỗ cài của bản 26.12.0401 - cập nhật phải giữ nguyên chỗ
$exe = Join-Path $dir 'tmylink.exe'
$old = '26.1.0101'
$oldLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Tsu Tmy LINK.lnk' # ten-cu: lối tắt của bản đầu ở gốc Start Menu

function Get-App { Get-Process -Name tmylink -ErrorAction SilentlyContinue }
function Stop-App {
  Get-App | Stop-Process -Force
  Wait-Until { @(Get-App).Count -eq 0 } 15 'app dừng'
}
function Start-Update { Start-Process -FilePath $setupPath -ArgumentList '/S /UPDATE /RELAUNCH' -WorkingDirectory $dir -PassThru }
function Wait-Setup($proc, [int] $code, [string] $what) {
  if (-not $proc.WaitForExit(120000)) { throw "$what`: bộ cài không kết thúc sau 120 giây" }
  if ($proc.ExitCode -ne $code) { throw "$what`: mã thoát $($proc.ExitCode), cần $code" }
}
function Assert-NoLeftover {
  foreach ($x in 'new', 'old') { if (Test-Path "$dir.tmylink-$x") { throw "Còn sót thư mục tạm: $dir.tmylink-$x" } }
}

Write-Host '== Cập nhật: cài bản N ở chỗ cũ, app đang chạy'
$p = Start-Process -FilePath $setupPath -ArgumentList "/S /D=$dir" -Wait -PassThru
if ($p.ExitCode -ne 0 -or -not (Test-Path $exe)) { throw "Cài ở chỗ cũ lỗi (mã $($p.ExitCode))" }
Start-Sleep -Seconds 3
# APP_INTEGRITY 2.7.2 điểm 3: người dùng tự chạy bộ cài (không /RELAUNCH) ⇒ KHÔNG tự bật app.
if (@(Get-App).Count -ne 0) { throw 'Bộ cài do người dùng chạy đã tự bật app' }
Set-ItemProperty $key DisplayVersion $old
Set-Content -Path $oldLnk -Value 'x'                                  # lối tắt của bản cũ ở gốc Start Menu
Set-Content -Path (Join-Path $dir 'data\tep-thua.txt') -Value 'x'     # tệp mã của bản cũ: phải mất
Set-Content -Path (Join-Path $dir 'tep-nguoi-dung.txt') -Value 'giu'  # tệp người dùng để chung: phải còn
$first = Start-Process -FilePath $exe -PassThru
Wait-Until { $first.Refresh(); $first.MainWindowHandle -ne 0 } 60 'cửa sổ app'
$u = Start-Update
Start-Sleep -Seconds 5
if ($u.HasExited) { throw "Bộ cài không chờ app đóng (mã $($u.ExitCode))" }
# Đổi tên thư mục tự thử lại 20 giây khi tệp bị khoá ⇒ còn chạy sau 5 giây chưa chứng tỏ đã thấy cửa sổ.
if (Test-Path "$dir.tmylink-new") { throw 'Bộ cài đã giải nén khi app còn chạy: không nhận ra cửa sổ app' }
if ((Get-ItemProperty $key).DisplayVersion -ne $old) { throw 'Bộ cài thay bản cài khi app còn chạy' }
Stop-App
Wait-Setup $u 0 'cập nhật N -> N+1'
Wait-Until { @(Get-App).Count -gt 0 } 30 'app tự mở lại'
$cmd = (Get-CimInstance Win32_Process -Filter "Name='tmylink.exe'" | Select-Object -First 1).CommandLine
if ($cmd -notmatch '--after-update') { throw "App mở lại thiếu --after-update: $cmd" }
Start-Sleep -Seconds 3
if (@(Get-App).Count -ne 1) { throw "App mở lại $(@(Get-App).Count) lần - cần đúng một lần (APP_INTEGRITY 2.7.2)" }
$reg = Get-ItemProperty $key
if ($reg.DisplayVersion -ne $Version -or $reg.InstallLocation -ne $dir) { throw "Sau cập nhật: $($reg.DisplayVersion) / $($reg.InstallLocation)" }
if (Test-Path (Join-Path $dir 'data\tep-thua.txt')) { throw 'Còn tệp mã của bản cũ' }
if (-not (Test-Path (Join-Path $dir 'tep-nguoi-dung.txt'))) { throw 'Cập nhật làm mất tệp người dùng để chung thư mục' }
if ((Test-Path $oldLnk) -or -not (Test-Path $lnk)) { throw 'Lối tắt chưa chuyển sang nhóm TsuMIND' }
Assert-NoLeftover
Stop-App

Write-Host '== Cập nhật: cùng phiên bản bị từ chối, app vẫn mở lại'
Wait-Setup (Start-Update) 4 'cùng phiên bản'
Wait-Until { @(Get-App).Count -gt 0 } 30 'app mở lại sau khi từ chối'
Stop-App

Write-Host '== Cập nhật: tệp bị khoá => giữ bản cũ'
Set-ItemProperty $key DisplayVersion $old
$lock = [IO.File]::Open((Join-Path $dir 'data\app.so'), 'Open', 'Read', 'Read')
try { Wait-Setup (Start-Update) 5 'tệp bị khoá' } finally { $lock.Dispose() }
if (-not (Test-Path $exe) -or (Get-ItemProperty $key).DisplayVersion -ne $old) { throw 'Cài lỗi nhưng bản cũ không còn nguyên' }
Wait-Until { @(Get-App).Count -gt 0 } 30 'bản cũ mở lại sau khi cài lỗi'
Assert-NoLeftover
Stop-App

Remove-Item -Force (Join-Path $dir 'tep-nguoi-dung.txt')
Start-Process -FilePath (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait
Wait-Until { -not (Test-Path $key) } 60 'gỡ bản vừa cập nhật'
if (-not (Test-Path $canary)) { throw "Cập nhật/gỡ đã xoá dữ liệu người dùng: $data" }
Remove-Item -Force $canary

# ---- Nâng cấp từ bản đã phát hành trước khi đổi tên (ADR-0027) ----
if ($OldSetup) {
  # Phần này XOÁ thư mục dữ liệu của app để bản cũ tạo kho mới: chỉ chạy trên runner CI, không bao giờ trên máy có người dùng.
  if ($env:GITHUB_ACTIONS -ne 'true') { throw '-OldSetup chỉ dùng trên GitHub Actions (xoá thư mục dữ liệu)' }
  Write-Host "== Nâng cấp từ bản đã phát hành: $OldSetup"
  $dir = Join-Path $env:LOCALAPPDATA 'Programs\TsuMIND\Tsu Tmy LINK'
  $exe = Join-Path $dir 'tmylink.exe'
  $db = Join-Path $data 'tmylink.db'
  $p = Start-Process -FilePath (Resolve-Path $OldSetup).Path -ArgumentList '/S' -Wait -PassThru
  if ($p.ExitCode -ne 0 -or -not (Test-Path $exe)) { throw "Cài bản cũ lỗi (mã $($p.ExitCode))" }
  if (-not (Test-Path $lnkTenCu)) { throw 'Bản cũ không tạo lối tắt mang tên cũ: bài kiểm này không còn đúng' }
  Remove-Item -Recurse -Force $data -ErrorAction SilentlyContinue
  $first = Start-Process -FilePath $exe -PassThru
  Wait-Until { $first.Refresh(); $first.MainWindowHandle -ne 0 } 60 'cửa sổ bản cũ'
  if ($first.MainWindowTitle -ne 'Tsu Tmy LINK') { throw "Tiêu đề bản cũ: $($first.MainWindowTitle)" } # ten-cu
  Wait-Until { Test-Path $db } 60 'bản cũ tạo kho dữ liệu'
  Start-Sleep -Seconds 5
  # 16 byte đầu là muối SQLCipher: đổi nếu kho bị tạo lại. Đọc chia sẻ vì app đang mở tệp.
  function Get-Salt {
    $f = [IO.File]::Open($db, 'Open', 'Read', 'ReadWrite,Delete')
    try { $b = [byte[]]::new(16); [void]$f.Read($b, 0, 16); [Convert]::ToHexString($b) } finally { $f.Dispose() }
  }
  $muoi = Get-Salt
  $dau = Join-Path $data 'kiem-nang-cap.txt'
  Set-Content -Path $dau -Value 'giu'
  # Phiên bản trong pubspec có thể bằng bản đã phát hành ⇒ hạ số đã ghi để bộ cài không từ chối.
  Set-ItemProperty $key DisplayVersion $old
  # Cập nhật khi bản cũ ĐANG CHẠY: bộ cài mới phải thấy cửa sổ mang tiêu đề cũ và chờ.
  $u = Start-Update
  Start-Sleep -Seconds 5
  if ($u.HasExited) { throw "Bộ cài mới không thấy bản cũ đang chạy (mã $($u.ExitCode))" }
  if (Test-Path "$dir.tmylink-new") { throw 'Bộ cài đã giải nén khi app còn chạy: không nhận ra cửa sổ app' }
  Stop-App
  Wait-Setup $u 0 'nâng cấp từ bản đã phát hành'
  Wait-Until { @(Get-App).Count -gt 0 } 30 'app mở lại sau nâng cấp'
  $moi = Get-App | Select-Object -First 1
  Wait-Until { $moi.Refresh(); $moi.MainWindowHandle -ne 0 } 60 'cửa sổ bản mới'
  if ($moi.MainWindowTitle -ne 'Tmy LINK') { throw "Tiêu đề bản mới: $($moi.MainWindowTitle)" }
  Start-Sleep -Seconds 5
  if (-not (Test-Path $db) -or -not (Test-Path $dau) -or (Get-Salt) -ne $muoi) { throw 'Kho dữ liệu của bản cũ không còn nguyên' }
  $khac = @(Get-ChildItem (Join-Path $env:APPDATA 'TsuMIND') -Directory | Where-Object Name -ne 'Tsu Tmy LINK') # ten-cu
  if ($khac.Count -ne 0) { throw "App mới mở kho ở chỗ khác: $($khac.FullName -join ', ')" }
  $reg = Get-ItemProperty $key
  if ($reg.InstallLocation -ne $dir -or $reg.DisplayName -ne 'Tmy LINK' -or $reg.DisplayVersion -ne $Version) { throw "Sau nâng cấp: $($reg.InstallLocation) / $($reg.DisplayName) / $($reg.DisplayVersion)" }
  if ((Test-Path $lnkTenCu) -or -not (Test-Path $lnk)) { throw 'Lối tắt mang tên cũ chưa được thay' }
  Assert-NoLeftover
  Stop-App
  Start-Process -FilePath (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait
  Wait-Until { -not (Test-Path $key) } 60 'gỡ sau nâng cấp'
  if (-not (Test-Path $db)) { throw 'Gỡ cài đặt đã xoá kho dữ liệu' }
}
Write-Host 'Kiểm cài thật ĐẠT: cài, chạy, cập nhật một chạm, gỡ sạch, giữ dữ liệu người dùng.'
