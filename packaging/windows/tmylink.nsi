; Bộ cài Windows của Tmy LINK - NSIS 3, cài THEO NGƯỜI DÙNG (không cần quyền quản trị, không UAC), chỉ x64.
; Chuẩn: DISTRIBUTION_TRUST.md 1.1 (asInvoker, thông tin phiên bản đủ), PACKAGING.md (winget `nullsoft`, scope user, `/S`),
; ADR-0009 bộ quy ước (Windows chỉ x64). Dựng bằng packaging/windows/build.ps1 - KHÔNG gọi tay với tham số khác:
;
;   makensis /INPUTCHARSET UTF8 /DVERSION=26.12.0201 /DVERSION4=26.12.201.0 /DSRC=<thư mục Release> /DICON=<app_icon.ico>
;            /DOUTFILE=<setup.exe> tmylink.nsi
;
; Dữ liệu người dùng (kho mã hoá, cài đặt) ở %APPDATA%\TsuMIND\Tsu Tmy LINK - gỡ cài đặt KHÔNG xoá (ADR-0008: dữ liệu ở thiết bị,
; người dùng tự quyết; xoá hẳn bằng tay hoặc bằng chức năng trong app).
;
; Cập nhật một chạm (ADR-0011 mục 2.1) - app chạy `setup.exe /S /UPDATE /RELAUNCH` rồi thoát:
;   /UPDATE    chờ app đóng (tối đa 60 giây), từ chối bản không mới hơn bản đã cài
;   /RELAUNCH  mở lại app với --after-update (kể cả khi cài lỗi: bản cũ được giữ nguyên và mở lại)
; Mã thoát: 1 không phải Windows 64-bit · 2 app đang chạy (/S thường) hoặc giải nén lỗi · 3 chờ app đóng quá lâu ·
;           4 không mới hơn bản đã cài · 5 không thay được thư mục cài (đã trả lại bản cũ)
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel user
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"

!ifndef VERSION | VERSION4 | SRC | ICON | OUTFILE
  !error "Thiếu /DVERSION /DVERSION4 /DSRC /DICON /DOUTFILE - dựng bằng packaging/windows/build.ps1"
!endif

!define PRODUCT "Tmy LINK"
; Tên trước 26/12/2026 (ADR-0027). Vẫn là tên thư mục cài, dữ liệu, nhật ký trên máy người dùng: đổi là app mở ra trống trơn.
; Còn là tiêu đề cửa sổ của bản cũ: bộ cài phải thấy bản cũ đang chạy để chờ nó đóng.
!define DIR_NAME "Tsu Tmy LINK" ; ten-cu
!define COMPANY "TsuMIND"
!define EXE "tmylink.exe"
; Khoá gỡ cài đặt = `productCode` trong packaging/package.json (winget dò bản đã cài theo khoá này) - KHÔNG đổi.
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\TsuTmyLINK"
!define WINDOW_CLASS "FLUTTER_RUNNER_WIN32_WINDOW"
; Mục khởi động cùng Windows do app ghi (windows/runner/autostart.cpp) - tên + lệnh phải khớp.
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define RUN_APPROVED_KEY "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
!define RUN_VALUE "TsuTmyLINK"

Name "${PRODUCT}"
OutFile "${OUTFILE}"
; INSTALL_LOCATIONS.md mục 2. Bản đã cài ở chỗ cũ giữ nguyên chỗ nhờ InstallDirRegKey.
InstallDir "$LOCALAPPDATA\Programs\${COMPANY}\${DIR_NAME}"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
BrandingText "${COMPANY}"
; Không giải nén được một tệp ⇒ dừng hẳn (mặc định của /S là bỏ qua tệp đó rồi báo thành công).
AllowSkipFiles off

Var CapNhat ; 1 = /UPDATE
Var MoLai   ; 1 = còn phải mở lại app (/RELAUNCH)
Var BanMoi  ; thư mục giải nén tạm, cạnh $INSTDIR (cùng ổ ⇒ đổi tên được)
Var BanCu   ; bản đang cài, giữ làm bản lùi tới khi thay xong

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

; Chỉ tiếng Việt (ADR-0021 bộ quy ước): máy đặt ngôn ngữ nào cũng thấy bộ cài tiếng Việt.
!insertmacro MUI_LANGUAGE "Vietnamese"

LangString MsgRunning ${LANG_VIETNAMESE} "${PRODUCT} đang chạy (có thể đang ẩn ở khay hệ thống cạnh đồng hồ). Hãy bấm chuột phải biểu tượng ở khay, chọn Thoát - hoặc đóng cửa sổ app - rồi bấm Thử lại."
LangString MsgNeed64 ${LANG_VIETNAMESE} "${PRODUCT} chỉ chạy trên Windows 10/11 64-bit."
LangString MsgSwapFailed ${LANG_VIETNAMESE} "Không thay được bản đang cài (tệp đang bị khoá). Bản cũ được giữ nguyên."
LangString MsgKeepData ${LANG_VIETNAMESE} "Dữ liệu của bạn (kho đã mã hoá) được GIỮ LẠI ở %APPDATA%\${COMPANY}\${DIR_NAME}."

; Cửa sổ app đang chạy ⇒ $0 (0 = không có). Bản từ ADR-0027 có tiêu đề PRODUCT, bản cũ hơn có tiêu đề DIR_NAME.
!macro TimCuaSo
  FindWindow $0 "${WINDOW_CLASS}" "${PRODUCT}"
  ${If} $0 = 0
    FindWindow $0 "${WINDOW_CLASS}" "${DIR_NAME}"
  ${EndIf}
!macroend

!macro DoiAppDong
  ; Ghi đè/xoá tệp của app đang chạy sẽ hỏng giữa chừng ⇒ app phải đóng trước. Chế độ Đơn vị: app chạy ẩn ở khay cả ngày ⇒ nhờ nó thoát
  ; (chỉ đồng ý khi đang ẩn - windows/runner/single_instance.h). Đang hiện cửa sổ: người dùng tự đóng; /S: thôi, mã thoát 2.
  System::Call 'user32::RegisterWindowMessageW(w "TsuMIND.TmyLINK.QuitIfHidden") i .r1'
  ${Do}
    !insertmacro TimCuaSo
    ${If} $0 = 0
      ${Break}
    ${EndIf}
    StrCpy $3 0
    System::Call 'user32::SendMessageTimeoutW(p r0, i r1, p 0, p 0, i 2, i 5000, *p .r3) p .r2'
    ${If} $2 <> 0
    ${AndIf} $3 = 1
      ${For} $2 1 20
        Sleep 500
        !insertmacro TimCuaSo
        ${If} $0 = 0
          Sleep 1000 ; cửa sổ mất trước tiến trình - chờ nhả tệp
          ${Break}
        ${EndIf}
      ${Next}
      ${If} $0 = 0
        ${Break}
      ${EndIf}
    ${EndIf}
    IfSilent 0 +3
      SetErrorLevel 2
      Quit
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(MsgRunning)" IDRETRY +2
    Quit
  ${Loop}
!macroend

; Mở lại app đúng một lần (APP_INTEGRITY.md 2.7.2, HD-0214) - chỉ khi app tự cập nhật (/RELAUNCH); người dùng tự chạy bộ cài thì
; không tự bật app. Mở lỗi ⇒ ghi nhật ký cục bộ (không gửi mạng, ADR-0008); người dùng vẫn mở tay bình thường.
Function MoLaiApp
  ${If} $MoLai = 1
    StrCpy $MoLai 0
    ${If} ${FileExists} "$INSTDIR\${EXE}"
      SetOutPath "$INSTDIR"
      ClearErrors
      Exec '"$INSTDIR\${EXE}" --after-update'
      ${If} ${Errors}
        StrCpy $R9 "không chạy được $INSTDIR\${EXE}"
        Call GhiNhatKyMoLai
      ${EndIf}
    ${Else}
      StrCpy $R9 "không thấy $INSTDIR\${EXE}"
      Call GhiNhatKyMoLai
    ${EndIf}
  ${EndIf}
FunctionEnd

; Thêm một dòng `<thời điểm> mở lại sau cập nhật lỗi: $R9` vào %LOCALAPPDATA%\TsuMIND\Tsu Tmy LINK\Logs\cap-nhat.log.
Function GhiNhatKyMoLai
  CreateDirectory "$LOCALAPPDATA\${COMPANY}\${DIR_NAME}\Logs"
  ${GetTime} "" "L" $0 $1 $2 $3 $4 $5 $6
  ClearErrors
  FileOpen $7 "$LOCALAPPDATA\${COMPANY}\${DIR_NAME}\Logs\cap-nhat.log" a
  ${IfNot} ${Errors}
    FileSeek $7 0 END $8
    ${If} $8 = 0
      FileWriteWord $7 0xFEFF ; BOM UTF-16LE - tệp mới, đọc đúng chữ Việt
    ${EndIf}
    FileWriteUTF16LE $7 "$2-$1-$0 $4:$5:$6 ${VERSION} mở lại sau cập nhật lỗi: $R9$\r$\n"
    FileClose $7
  ${EndIf}
FunctionEnd

; Đổi tên thư mục $R1 → $R2, thử lại 20 giây (app vừa thoát hoặc trình diệt virus còn giữ tệp). $R0 = 1 khi xong.
Function DoiTenThuMuc
  StrCpy $R0 0
  ${For} $R3 1 40
    ClearErrors
    Rename "$R1" "$R2"
    ${IfNot} ${Errors}
      StrCpy $R0 1
      ${Break}
    ${EndIf}
    Sleep 500
  ${Next}
FunctionEnd

; Xoá bản lùi. Tệp người dùng để chung thư mục (không thuộc app) được chuyển sang bản mới TRƯỚC; chuyển không được ⇒ giữ
; nguyên bản lùi, lần cài sau dọn tiếp.
Function DonBanCu
  StrCpy $R4 0
  FindFirst $R0 $R1 "$BanCu\*.*"
  ${DoWhile} $R1 != ""
    StrCpy $R2 $R1 "" -4
    ${If} $R1 != "."
    ${AndIf} $R1 != ".."
    ${AndIf} $R1 != "data"
    ${AndIf} $R2 != ".dll"
    ${AndIfNot} ${FileExists} "$INSTDIR\$R1"
      ClearErrors
      Rename "$BanCu\$R1" "$INSTDIR\$R1"
      ${If} ${Errors}
        StrCpy $R4 1
      ${EndIf}
    ${EndIf}
    FindNext $R0 $R1
  ${Loop}
  FindClose $R0
  ${If} $R4 = 0
    RMDir /r "$BanCu"
  ${EndIf}
FunctionEnd

; Giải nén lỗi (hết chỗ...): chưa đụng bản đang cài ⇒ chỉ dọn tạm rồi mở lại bản cũ.
Function .onInstFailed
  SetOutPath "$TEMP"
  RMDir /r "$BanMoi"
  Call MoLaiApp
FunctionEnd

Function .onInstSuccess
  Call MoLaiApp
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "$(MsgNeed64)" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  SetRegView 64
  StrCpy $CapNhat 0
  StrCpy $MoLai 0
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    StrCpy $CapNhat 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/RELAUNCH" $R1
  ${IfNot} ${Errors}
    StrCpy $MoLai 1
  ${EndIf}
  ClearErrors
FunctionEnd

Function un.onInit
  SetRegView 64
FunctionEnd

Section "Install"
  ; Hậu tố riêng của app: `.old`/`.new` trơn có thể trùng thư mục người dùng tự đặt cạnh đó.
  StrCpy $BanMoi "$INSTDIR.tmylink-new"
  StrCpy $BanCu "$INSTDIR.tmylink-old"

  ${If} $CapNhat = 1
    StrCpy $R5 0
    ${Do}
      !insertmacro TimCuaSo
      ${If} $0 = 0
        ${Break}
      ${EndIf}
      ${If} $R5 >= 120
        SetErrorLevel 3
        Quit
      ${EndIf}
      Sleep 500
      IntOp $R5 $R5 + 1
    ${Loop}
  ${Else}
    !insertmacro DoiAppDong
  ${EndIf}

  ; App gọi bộ cài với thư mục làm việc = thư mục cài ⇒ rời đi, không thì chính bộ cài khoá việc đổi tên.
  SetOutPath "$TEMP"

  ; Lần cài trước bị cắt ngang (mất điện) giữa hai lần đổi tên ⇒ trả lại bản cũ; thay xong mà chưa dọn ⇒ dọn.
  ${If} ${FileExists} "$BanCu\*.*"
    ${If} ${FileExists} "$INSTDIR\${EXE}"
      Call DonBanCu
    ${Else}
      RMDir "$INSTDIR"
      Rename "$BanCu" "$INSTDIR"
    ${EndIf}
  ${EndIf}
  RMDir /r "$BanMoi"
  ClearErrors

  ; Chống hạ cấp lần hai (app đã kiểm phiên bản trong mô tả gói có chữ ký).
  ${If} $CapNhat = 1
  ${AndIf} ${FileExists} "$INSTDIR\${EXE}"
    ReadRegStr $0 HKCU "${UNINST_KEY}" "DisplayVersion"
    ${If} $0 != ""
      ${VersionCompare} "${VERSION}" "$0" $1
      ${If} $1 <> 1
        Call MoLaiApp
        SetErrorLevel 4
        Quit
      ${EndIf}
    ${EndIf}
  ${EndIf}

  ${If} ${FileExists} "$INSTDIR\${EXE}"
    ; Cài đè: giải nén đủ ra cạnh bên rồi mới đổi chỗ hai thư mục - lỗi ở bước nào bản cũ vẫn chạy được.
    SetOutPath "$BanMoi"
    File /r "${SRC}\*.*"
    WriteUninstaller "$BanMoi\uninstall.exe"
    SetOutPath "$TEMP"
    StrCpy $R1 "$INSTDIR"
    StrCpy $R2 "$BanCu"
    Call DoiTenThuMuc
    ${If} $R0 = 1
      StrCpy $R1 "$BanMoi"
      StrCpy $R2 "$INSTDIR"
      Call DoiTenThuMuc
      ${If} $R0 = 0
        StrCpy $R1 "$BanCu"
        Call DoiTenThuMuc
        StrCpy $R0 0
      ${EndIf}
    ${EndIf}
    ${If} $R0 = 0
      RMDir /r "$BanMoi"
      Call MoLaiApp
      SetErrorLevel 5
      Abort "$(MsgSwapFailed)"
    ${EndIf}
    Call DonBanCu
  ${Else}
    SetOutPath "$INSTDIR"
    File /r "${SRC}\*.*"
    WriteUninstaller "$INSTDIR\uninstall.exe"
  ${EndIf}
  SetOutPath "$INSTDIR"

  ; Lối tắt ở nhóm TsuMIND (INSTALL_LOCATIONS.md mục 2). Xoá lối tắt mang tên cũ: ở gốc Start Menu và trong nhóm.
  Delete "$SMPROGRAMS\${DIR_NAME}.lnk"
  Delete "$SMPROGRAMS\${COMPANY}\${DIR_NAME}.lnk"
  CreateDirectory "$SMPROGRAMS\${COMPANY}"
  CreateShortCut "$SMPROGRAMS\${COMPANY}\${PRODUCT}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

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
  Delete "$SMPROGRAMS\${DIR_NAME}.lnk"
  Delete "$SMPROGRAMS\${COMPANY}\${DIR_NAME}.lnk"
  Delete "$SMPROGRAMS\${COMPANY}\${PRODUCT}.lnk"
  ; Chỉ xoá khi rỗng (sản phẩm TsuMIND khác dùng chung nhóm).
  RMDir "$SMPROGRAMS\${COMPANY}"
  ; Chỉ xoá tệp của app trong $INSTDIR, KHÔNG `RMDir /r $INSTDIR` (thư mục do người dùng chọn có thể chứa tệp khác).
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    RMDir /r "$INSTDIR\data"
  ${EndIf}
  ; Mục khởi động cùng Windows: chỉ xoá khi trỏ vào bản đang gỡ (bản portable khác giữ mục của nó).
  ReadRegStr $0 HKCU "${RUN_KEY}" "${RUN_VALUE}"
  ${If} $0 == '"$INSTDIR\${EXE}" --tray'
    DeleteRegValue HKCU "${RUN_KEY}" "${RUN_VALUE}"
    DeleteRegValue HKCU "${RUN_APPROVED_KEY}" "${RUN_VALUE}"
  ${EndIf}
  Delete "$INSTDIR\*.exe"
  Delete "$INSTDIR\*.dll"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DetailPrint "$(MsgKeepData)"
SectionEnd
