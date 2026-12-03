; Bộ cài Windows của Tsu Tmy LINK - NSIS 3, cài THEO NGƯỜI DÙNG (không cần quyền quản trị, không UAC), chỉ x64.
; Chuẩn: DISTRIBUTION_TRUST.md 1.1 (asInvoker, thông tin phiên bản đủ), PACKAGING.md (winget `nullsoft`, scope user, `/S`),
; ADR-0009 bộ quy ước (Windows chỉ x64). Dựng bằng packaging/windows/build.ps1 - KHÔNG gọi tay với tham số khác:
;
;   makensis /INPUTCHARSET UTF8 /DVERSION=26.12.0201 /DVERSION4=26.12.201.0 /DSRC=<thư mục Release> /DICON=<app_icon.ico>
;            /DOUTFILE=<setup.exe> tmylink.nsi
;
; Dữ liệu người dùng (kho mã hoá, cài đặt) ở %APPDATA%\TsuMIND\Tsu Tmy LINK - gỡ cài đặt KHÔNG xoá (ADR-0008: dữ liệu ở thiết bị,
; người dùng tự quyết; xoá hẳn bằng tay hoặc bằng chức năng trong app).
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel user
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!ifndef VERSION | VERSION4 | SRC | ICON | OUTFILE
  !error "Thiếu /DVERSION /DVERSION4 /DSRC /DICON /DOUTFILE - dựng bằng packaging/windows/build.ps1"
!endif

!define PRODUCT "Tsu Tmy LINK"
!define COMPANY "TsuMIND"
!define EXE "tmylink.exe"
; Khoá gỡ cài đặt = `productCode` trong packaging/package.json (winget dò bản đã cài theo khoá này) - KHÔNG đổi.
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\TsuTmyLINK"
!define WINDOW_CLASS "FLUTTER_RUNNER_WIN32_WINDOW"

Name "${PRODUCT}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${PRODUCT}"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
BrandingText "${COMPANY}"

VIProductVersion "${VERSION4}"
VIFileVersion "${VERSION4}"
VIAddVersionKey /LANG=0 "CompanyName" "${COMPANY}"
VIAddVersionKey /LANG=0 "ProductName" "${PRODUCT}"
VIAddVersionKey /LANG=0 "FileDescription" "${PRODUCT} - bộ cài đặt / Setup"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}.0"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}.0"
VIAddVersionKey /LANG=0 "LegalCopyright" "Copyright (C) 2026 ${COMPANY}. All rights reserved."
VIAddVersionKey /LANG=0 "OriginalFilename" "tsutmylink_${VERSION}_windows-x64-setup.exe"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${MUI_ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

; Tiếng Việt đứng đầu = ngôn ngữ mặc định; máy khác tiếng Việt tự chọn tiếng Anh theo ngôn ngữ hệ thống (không hỏi).
!insertmacro MUI_LANGUAGE "Vietnamese"
!insertmacro MUI_LANGUAGE "English"

LangString MsgRunning ${LANG_VIETNAMESE} "${PRODUCT} đang chạy. Hãy đóng app rồi bấm Thử lại."
LangString MsgRunning ${LANG_ENGLISH} "${PRODUCT} is running. Close the app, then click Retry."
LangString MsgNeed64 ${LANG_VIETNAMESE} "${PRODUCT} chỉ chạy trên Windows 10/11 64-bit."
LangString MsgNeed64 ${LANG_ENGLISH} "${PRODUCT} requires 64-bit Windows 10/11."
LangString MsgKeepData ${LANG_VIETNAMESE} "Dữ liệu của bạn (kho đã mã hoá) được GIỮ LẠI ở %APPDATA%\${COMPANY}\${PRODUCT}."
LangString MsgKeepData ${LANG_ENGLISH} "Your data (encrypted vault) is KEPT in %APPDATA%\${COMPANY}\${PRODUCT}."

!macro DoiAppDong
  ; Ghi đè/xoá tệp của app đang chạy sẽ hỏng giữa chừng ⇒ chờ người dùng đóng app (chế độ /S: thôi, mã thoát 2).
  ${Do}
    FindWindow $0 "${WINDOW_CLASS}" "${PRODUCT}"
    ${If} $0 = 0
      ${Break}
    ${EndIf}
    IfSilent 0 +3
      SetErrorLevel 2
      Quit
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(MsgRunning)" IDRETRY +2
    Quit
  ${Loop}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "$(MsgNeed64)" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  SetRegView 64
FunctionEnd

Function un.onInit
  SetRegView 64
FunctionEnd

Section "Install"
  !insertmacro DoiAppDong
  SetOutPath "$INSTDIR"
  ; Cài đè bản cũ: xoá thư mục mã cũ trước (tệp thừa của bản trước không được nạp nhầm); chỉ khi thư mục đúng là bản cài trước
  ; (có ${EXE}) - người dùng chọn nhầm thư mục có sẵn `data\` thì không đụng. Dữ liệu người dùng KHÔNG nằm ở đây.
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    RMDir /r "$INSTDIR\data"
  ${EndIf}
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\uninstall.exe"

  CreateShortCut "$SMPROGRAMS\${PRODUCT}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${COMPANY}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "URLInfoAbout" "https://tmylink.tsumind.com"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  !insertmacro DoiAppDong
  Delete "$SMPROGRAMS\${PRODUCT}.lnk"
  ; Chỉ xoá tệp của app trong $INSTDIR, KHÔNG `RMDir /r $INSTDIR` (thư mục do người dùng chọn có thể chứa tệp khác).
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    RMDir /r "$INSTDIR\data"
  ${EndIf}
  Delete "$INSTDIR\*.exe"
  Delete "$INSTDIR\*.dll"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DetailPrint "$(MsgKeepData)"
SectionEnd
