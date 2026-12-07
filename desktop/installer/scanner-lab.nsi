; Independent experimental upgrade retaining Argo Lab identity and user data.
; Per-user installation, separate app ID, installation directory and shortcuts.
; Deliberately DOES NOT install, uninstall, or modify the original Lantern service.
Target amd64-unicode
RequestExecutionLevel user
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

!define LAB_NAME "LML VPN"
!define LAB_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LMLVPNArgoLab"
Name "${LAB_NAME} - experimental"
OutFile "../deliverables/LML-VPN-1.0.4.EXE"
InstallDir "$LOCALAPPDATA\Programs\LML VPN"
SetCompressor lzma
SetCompressorDictSize 16
VIProductVersion "1.0.4.0"
VIAddVersionKey "ProductName" "LML VPN (Experimental)"
VIAddVersionKey "ProductVersion" "1.0.4"
VIAddVersionKey "FileDescription" "LML VPN Scanner Lab independent installer"
VIAddVersionKey "FileVersion" "1.0.4.0"
VIAddVersionKey "CompanyName" "LML VPN contributors"
VIAddVersionKey "LegalCopyright" "LML VPN contributors and component authors"
!define MUI_ICON "../source/resources/icon.ico"
!define MUI_UNICON "../source/resources/icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_NOAUTOCLOSE
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "../runtime/resources/licenses/GPL-3.0.txt"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
 SetShellVarContext current
 ${IfNot} ${RunningX64}
  MessageBox MB_OK|MB_ICONSTOP "This experimental build requires 64-bit Windows." /SD IDOK
  Abort
 ${EndIf}
 ; Ignore any command-line directory override: this must never overwrite LML VPN.
 StrCpy $INSTDIR "$LOCALAPPDATA\Programs\LML VPN"
 FindWindow $0 "Chrome_WidgetWin_1" "LML VPN"
 ${If} $0 != 0
  MessageBox MB_OK|MB_ICONSTOP "Please close LML VPN completely before installing or reinstalling." /SD IDOK
  Abort
 ${EndIf}
FunctionEnd

Section "Install"
 SetShellVarContext current
 SetOutPath "$INSTDIR"
 SetOverwrite on
 File /r /x debug.log "../runtime/*"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateDirectory "$SMPROGRAMS\LML VPN"
 CreateShortcut "$SMPROGRAMS\LML VPN\LML VPN.lnk" "$INSTDIR\LML VPN.exe"
 CreateShortcut "$SMPROGRAMS\LML VPN\Uninstall LML VPN.lnk" "$INSTDIR\Uninstall.exe"
 CreateShortcut "$DESKTOP\LML VPN.lnk" "$INSTDIR\LML VPN.exe"
 WriteRegStr HKCU "${LAB_KEY}" "DisplayName" "LML VPN (Experimental)"
 WriteRegStr HKCU "${LAB_KEY}" "DisplayVersion" "1.0.4"
 WriteRegStr HKCU "${LAB_KEY}" "Publisher" "LML VPN contributors"
 WriteRegStr HKCU "${LAB_KEY}" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "${LAB_KEY}" "DisplayIcon" "$INSTDIR\LML VPN.exe"
 WriteRegStr HKCU "${LAB_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 WriteRegStr HKCU "${LAB_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
 WriteRegDWORD HKCU "${LAB_KEY}" "NoModify" 1
 WriteRegDWORD HKCU "${LAB_KEY}" "NoRepair" 1
SectionEnd

Function un.onInit
 SetShellVarContext current
 StrCmp $INSTDIR "$LOCALAPPDATA\Programs\LML VPN" +3 0
 MessageBox MB_OK|MB_ICONSTOP "The uninstaller is not in the expected Argo Lab installation directory. Nothing was removed." /SD IDOK
 Abort
 FindWindow $0 "Chrome_WidgetWin_1" "LML VPN"
 ${If} $0 != 0
  MessageBox MB_OK|MB_ICONSTOP "Close LML VPN completely, and restore proxy settings before uninstalling." /SD IDOK
  Abort
 ${EndIf}
 IfFileExists "$APPDATA\LML VPN\proxy-backup.json" 0 +3
 MessageBox MB_OK|MB_ICONSTOP "A proxy recovery record exists. First open Argo Lab and restore the proxy, or inspect your Windows proxy settings and backup before uninstalling." /SD IDOK
 Abort
FunctionEnd

Section "Uninstall"
 SetShellVarContext current
 ClearErrors
 RMDir /r "$INSTDIR"
 ${If} ${Errors}
  MessageBox MB_OK|MB_ICONSTOP "Some files could not be removed. Close Argo Lab completely and retry the uninstaller." /SD IDOK
  Abort
 ${EndIf}
 Delete "$DESKTOP\LML VPN.lnk"
 Delete "$SMPROGRAMS\LML VPN\LML VPN.lnk"
 Delete "$SMPROGRAMS\LML VPN\Uninstall LML VPN.lnk"
 RMDir "$SMPROGRAMS\LML VPN"
 DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LML VPN"
 DeleteRegKey HKCU "${LAB_KEY}"
 ; User data is deliberately retained. The original product and its services
 ; are never removed or edited by this installer or uninstaller.
SectionEnd
