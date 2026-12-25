# Đóng gói Windows x64 của Tmy LINK (P8 M6) - dùng chung cho CI PR (.github/workflows/flutter.yml) và phát hành
# (.github/workflows/release.yml). Đầu vào là thư mục `flutter build windows --release` ĐÃ dựng với
# `--build-name=<V> --build-number=0`; script KHÔNG tự dựng.
#
#   pwsh packaging/windows/build.ps1 -Version 26.12.0201 -Release apps/tmylink/build/windows/x64/runner/Release `
#        -Out out [-MsixRelease <thư mục dựng TMY_CHANNEL=msstore>]
#
# Ra (tên theo VERSIONING.md 2 + packaging/package.json "assets"/"msix"):
#   tsutmylink_<V>_windows-x64-setup.exe     NSIS cài theo người dùng (packaging/windows/tmylink.nsi)
#   tsutmylink_<V>_windows-x64-portable.zip  bản giải nén chạy ngay (Scoop)
#   tsutmylink_<V>_windows-x64.msix          CHỈ khi có -MsixRelease; chưa ký - nộp Microsoft Store (Store ký lại)
# Trước khi đóng gói: kiểm thông tin phiên bản của tmylink.exe (DISTRIBUTION_TRUST 1.1 điểm 4) - sai là dừng.
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $Release,
  [Parameter(Mandatory)] [string] $Out,
  [string] $MsixRelease = ''
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$pkg = Get-Content -Raw -Encoding utf8 (Join-Path $root 'packaging/package.json') | ConvertFrom-Json
$name = $pkg.name

if ($Version -notmatch '^(\d{2})\.([1-9]\d?)\.([0-3]\d\d{2})$') { throw "Phiên bản sai khuôn YY.M.DDNN: $Version" }
$v4str = "$Version.0"                                                     # chuỗi FileVersion: 26.12.0201.0
$v4num = '{0}.{1}.{2}.0' -f [int]$Matches[1], [int]$Matches[2], [int]$Matches[3]   # số: 26.12.201.0

New-Item -ItemType Directory -Force -Path $Out | Out-Null
$Out = (Resolve-Path $Out).Path

function Test-ExeVersion([string] $dir) {
  $exe = Join-Path $dir 'tmylink.exe'
  if (-not (Test-Path $exe)) { throw "Không thấy $exe" }
  $vi = (Get-Item $exe).VersionInfo
  $num = '{0}.{1}.{2}.{3}' -f $vi.FileMajorPart, $vi.FileMinorPart, $vi.FileBuildPart, $vi.FilePrivatePart
  $got = @($num, $vi.FileVersion, $vi.ProductVersion, $vi.CompanyName, $vi.ProductName) -join '|'
  # ProductName giữ tên cũ: Windows lấy nó làm tên thư mục dữ liệu (ADR-0027).
  $want = @($v4num, $v4str, $v4str, $pkg.publisher, 'Tsu Tmy LINK') -join '|' # ten-cu
  Write-Host "Thông tin phiên bản ${exe}: $got"
  if ($got -ne $want) { throw "Thông tin phiên bản sai: '$got' (cần '$want') - dựng với --build-name=$Version --build-number=0" }
  if ([string]::IsNullOrWhiteSpace($vi.LegalCopyright) -or [string]::IsNullOrWhiteSpace($vi.FileDescription)) {
    throw 'Thiếu LegalCopyright/FileDescription trong Runner.rc'
  }
}

Test-ExeVersion $Release

# 1. Bản portable (.zip, nội dung thư mục Release ở gốc zip).
$zip = Join-Path $Out "${name}_${Version}_windows-x64-portable.zip"
Remove-Item -Force -ErrorAction SilentlyContinue $zip
Compress-Archive -Path (Join-Path $Release '*') -DestinationPath $zip -CompressionLevel Optimal

# 2. Bộ cài NSIS theo người dùng. Cảnh báo = lỗi (-WX).
$nsis = (Get-Command makensis.exe -ErrorAction SilentlyContinue)?.Source
if (-not $nsis) { $nsis = Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe' }
if (-not (Test-Path $nsis)) { throw 'Không thấy makensis (NSIS 3) - runner windows-2022 có sẵn; máy dev: cài NSIS 3' }
$setup = Join-Path $Out "${name}_${Version}_windows-x64-setup.exe"
$icon = Join-Path $root 'apps/tmylink/windows/runner/resources/app_icon.ico'
& $nsis /WX /V2 /INPUTCHARSET UTF8 "/DVERSION=$Version" "/DVERSION4=$v4num" "/DSRC=$((Resolve-Path $Release).Path)" `
  "/DICON=$icon" "/DOUTFILE=$setup" (Join-Path $PSScriptRoot 'tmylink.nsi')
if ($LASTEXITCODE -ne 0) { throw "makensis lỗi (mã $LASTEXITCODE)" }
$sv = (Get-Item $setup).VersionInfo
# KN-0026 (VERSIONING.md mục 2.2): so DẠNG SỐ bốn phần (ngày 01-09 Windows bỏ số 0 đầu), kèm chuỗi FileVersion do NSIS ghi nguyên văn.
$svNum = '{0}.{1}.{2}.{3}' -f $sv.FileMajorPart, $sv.FileMinorPart, $sv.FileBuildPart, $sv.FilePrivatePart
if ($svNum -ne $v4num -or $sv.FileVersion -ne $v4str -or $sv.CompanyName -ne $pkg.publisher) {
  throw "Thông tin phiên bản bộ cài sai: $svNum / $($sv.FileVersion) / $($sv.CompanyName) (cần $v4num / $v4str)"
}

# 3. MSIX (chưa ký) từ bản dựng kênh msstore.
if ($MsixRelease) {
  Test-ExeVersion $MsixRelease
  $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  $makeappx = Get-ChildItem -Path $kits -Filter makeappx.exe -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match '\\x64\\' } | Sort-Object FullName | Select-Object -Last 1
  if (-not $makeappx) { throw "Không thấy makeappx.exe (Windows SDK) trong $kits" }
  $m = $pkg.msix
  $esc = { param($s) [System.Security.SecurityElement]::Escape([string]$s) }
  $stage = Join-Path ([System.IO.Path]::GetTempPath()) "tmylink-msix-$PID"
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $stage
  Copy-Item -Recurse $MsixRelease $stage
  Copy-Item -Recurse (Join-Path $PSScriptRoot 'msix/Assets') (Join-Path $stage 'Assets')
  $xml = (Get-Content -Raw -Encoding utf8 (Join-Path $PSScriptRoot 'msix/AppxManifest.xml.in')) `
    -replace '@@IDENTITY@@', (& $esc $m.identityName) `
    -replace '@@PUBLISHER@@', (& $esc $m.publisher) `
    -replace '@@VERSION4@@', $v4num `
    -replace '@@DISPLAYNAME@@', (& $esc $m.displayName) `
    -replace '@@PUBLISHER_DISPLAY@@', (& $esc $m.publisherDisplayName) `
    -replace '@@DESCRIPTION@@', (& $esc $pkg.description.vi) `
    -replace '@@MINVERSION@@', $m.minVersion `
    -replace '@@MAXVERSION@@', $m.maxVersionTested
  if ($xml -match '@@[A-Z_0-9]+@@') { throw "AppxManifest còn ô chưa điền: $($Matches[0])" }
  [System.IO.File]::WriteAllText((Join-Path $stage 'AppxManifest.xml'), $xml, [System.Text.UTF8Encoding]::new($false))
  $msix = Join-Path $Out ($m.file -replace '\{version\}', $Version)
  & $makeappx.FullName pack /o /h SHA256 /d $stage /p $msix
  if ($LASTEXITCODE -ne 0) { throw "makeappx lỗi (mã $LASTEXITCODE)" }
  Remove-Item -Recurse -Force $stage
}

Get-ChildItem $Out | ForEach-Object { Write-Host ('{0,12:N0}  {1}' -f $_.Length, $_.Name) }
