; LML VPN 1.0.4
;
; Per-machine installation, exactly like the official 1.0.3 line: the
; program is installed for every user of the machine and the internal
; LML Lantern service (LMLLanternSvc) is installed and removed together
; with the program. Without that service the Lantern engine has no
; owner of the named pipe and can never connect, so the service is a
; required part of the installation and not an optional extra.
;
; The user data in %APPDATA%\LML VPN is never touched: it belongs to the
; person, not to the program.
Target amd64-unicode
RequestExecutionLevel admin
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

!define APP_NAME "LML VPN"
!define APP_VERSION "1.0.4"
!define APP_PUBLISHER "LML VPN contributors"
!define APP_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LMLVPN"
!define LEGACY_USER_DIR "$LOCALAPPDATA\Programs\LML VPN"
!define LEGACY_USER_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LMLVPN"
!define LANTERN_SERVICE "LMLLanternSvc"

Name "${APP_NAME}"
OutFile "../deliverables/LML-VPN-1.0.4.EXE"
InstallDir "$PROGRAMFILES64\LML VPN"
SetCompressor lzma
SetCompressorDictSize 16
VIProductVersion "1.0.4.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileDescription" "${APP_NAME} installer"
VIAddVersionKey "FileVersion" "1.0.4.0"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "LegalCopyright" "${APP_PUBLISHER} and component authors"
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
 SetShellVarContext all
 SetRegView 64
 ${IfNot} ${RunningX64}
  MessageBox MB_OK|MB_ICONSTOP "This build requires 64-bit Windows." /SD IDOK
  Abort
 ${EndIf}
 ; The program must be closed, otherwise its files cannot be replaced.
 FindWindow $0 "Chrome_WidgetWin_1" "${APP_NAME}"
 ${If} $0 != 0
  MessageBox MB_OK|MB_ICONSTOP "Please close ${APP_NAME} completely before installing or reinstalling." /SD IDOK
  Abort
 ${EndIf}
FunctionEnd

; The older per-user build of LML VPN 1.0.4 installed the program for the
; current user only and never registered the Lantern service. Its files
; are removed so that the machine carries exactly one LML VPN.
Function RemoveLegacyUserInstall
 SetShellVarContext current
 IfFileExists "${LEGACY_USER_DIR}\LML VPN.exe" 0 done
 RMDir /r "${LEGACY_USER_DIR}"
 Delete "$DESKTOP\LML VPN.lnk"
 Delete "$SMPROGRAMS\LML VPN\LML VPN.lnk"
 Delete "$SMPROGRAMS\LML VPN\Uninstall LML VPN.lnk"
 RMDir "$SMPROGRAMS\LML VPN"
 DeleteRegKey HKCU "${LEGACY_USER_KEY}"
 done:
 SetShellVarContext all
FunctionEnd

Section "Install"
 SetShellVarContext all
 SetRegView 64
 SetOutPath "$INSTDIR"
 SetOverwrite on
 File /r /x debug.log "../runtime/*"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateDirectory "$SMPROGRAMS\LML VPN"
 CreateShortcut "$SMPROGRAMS\LML VPN\LML VPN.lnk" "$INSTDIR\LML VPN.exe"
 CreateShortcut "$SMPROGRAMS\LML VPN\Uninstall LML VPN.lnk" "$INSTDIR\Uninstall.exe"
 CreateShortcut "$DESKTOP\LML VPN.lnk" "$INSTDIR\LML VPN.exe"
 WriteRegStr HKLM "${APP_KEY}" "DisplayName" "${APP_NAME}"
 WriteRegStr HKLM "${APP_KEY}" "DisplayVersion" "${APP_VERSION}"
 WriteRegStr HKLM "${APP_KEY}" "Publisher" "${APP_PUBLISHER}"
 WriteRegStr HKLM "${APP_KEY}" "InstallLocation" "$INSTDIR"
 WriteRegStr HKLM "${APP_KEY}" "DisplayIcon" "$INSTDIR\LML VPN.exe"
 WriteRegStr HKLM "${APP_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 WriteRegStr HKLM "${APP_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
 WriteRegDWORD HKLM "${APP_KEY}" "NoModify" 1
 WriteRegDWORD HKLM "${APP_KEY}" "NoRepair" 1
 Call RemoveLegacyUserInstall
 ; ------------------------------------------------------------------
 ; The internal LML Lantern service. The engine talks to it over the
 ; named pipe \\.\pipe\LMLVPN\lantern and the helper verifies that the
 ; pipe is owned by this very service. Without the service the Lantern
 ; engine reports "service not running" and never connects.
 ; ------------------------------------------------------------------
 DetailPrint "Preparing the LML Lantern service owner..."
 nsExec::ExecToStack /TIMEOUT=30000 '"$INSTDIR\resources\bin\lml-lanternd.exe" owner'
 Pop $0
 Pop $1
 ${If} $0 == "0"
  DetailPrint "Installing the LML Lantern service..."
  nsExec::ExecToStack /TIMEOUT=120000 '"$INSTDIR\resources\bin\lml-lanternd.exe" install'
  Pop $0
  Pop $1
  ${If} $0 != "0"
   MessageBox MB_OK|MB_ICONEXCLAMATION "${APP_NAME} was installed, but its internal Lantern service could not be installed. The Lantern engine will not connect until the service is installed; Psiphon and the other engines remain available. Please run the installer again as administrator." /SD IDOK
  ${EndIf}
 ${Else}
  MessageBox MB_OK|MB_ICONEXCLAMATION "${APP_NAME} was installed, but its internal Lantern service could not be associated with the interactive user. The Lantern engine will not connect until the service is installed; Psiphon and the other engines remain available. Please run the installer again as administrator." /SD IDOK
 ${EndIf}
SectionEnd

Function un.onInit
 SetShellVarContext all
 SetRegView 64
 StrCmp $INSTDIR "$PROGRAMFILES64\LML VPN" +3 0
 MessageBox MB_OK|MB_ICONSTOP "The uninstaller is not in the expected ${APP_NAME} installation directory. Nothing was removed." /SD IDOK
 Abort
 FindWindow $0 "Chrome_WidgetWin_1" "${APP_NAME}"
 ${If} $0 != 0
  MessageBox MB_OK|MB_ICONSTOP "Close ${APP_NAME} completely, and restore the proxy settings before uninstalling." /SD IDOK
  Abort
 ${EndIf}
 IfFileExists "$APPDATA\LML VPN\proxy-backup.json" 0 +3
 MessageBox MB_OK|MB_ICONSTOP "A proxy recovery record exists. First open ${APP_NAME} and restore the proxy, or inspect your Windows proxy settings and the backup before uninstalling." /SD IDOK
 Abort
FunctionEnd

Section "Uninstall"
 SetShellVarContext all
 SetRegView 64
 ; Only LML's own service is removed, never a separately installed Lantern.
 nsExec::ExecToStack /TIMEOUT=30000 '"$SYSDIR\sc.exe" query ${LANTERN_SERVICE}'
 Pop $0
 Pop $1
 ${If} $0 == "0"
  nsExec::ExecToStack /TIMEOUT=120000 '"$INSTDIR\resources\bin\lml-lanternd.exe" uninstall'
  Pop $0
  Pop $1
  ${If} $0 != "0"
   MessageBox MB_OK|MB_ICONEXCLAMATION "Could not remove the LML Lantern service. The uninstallation was stopped; try again as administrator." /SD IDOK
   Abort
  ${EndIf}
 ${EndIf}
 DeleteRegKey HKLM "Software\LMLVPN\LanternService"
 ClearErrors
 RMDir /r "$INSTDIR"
 ${If} ${Errors}
  MessageBox MB_OK|MB_ICONSTOP "Some files could not be removed. Close ${APP_NAME} completely and retry the uninstaller." /SD IDOK
  Abort
 ${EndIf}
 Delete "$DESKTOP\LML VPN.lnk"
 Delete "$SMPROGRAMS\LML VPN\LML VPN.lnk"
 Delete "$SMPROGRAMS\LML VPN\Uninstall LML VPN.lnk"
 RMDir "$SMPROGRAMS\LML VPN"
 DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "LML VPN"
 DeleteRegKey HKLM "${APP_KEY}"
 ; The user data in %APPDATA%\LML VPN is deliberately retained.
SectionEnd
