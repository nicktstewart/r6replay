; Runs before the installer's first page (tauri.conf.json, bundle > windows > nsis > installerHooks).
; Up to 0.3.1 the installer remembered its folder under another publisher name. Without it here, "Uninstall before
; installing" starts the old uninstaller with no folder to remove and ends in "Unable to uninstall!".
!define MUI_CUSTOMFUNCTION_GUIINIT KnowOldFolder
Function KnowOldFolder
  Push $0
  ReadRegStr $0 HKCU "Software\r6replay contributors\r6replay" ""
  ${If} $0 == ""
    ReadRegStr $0 HKCU "Software\LOCAL FORM\r6replay" ""
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\uninstall.exe"
      WriteRegStr HKCU "Software\r6replay contributors\r6replay" "" $0
      StrCpy $INSTDIR $0
    ${EndIf}
  ${EndIf}
  Pop $0
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  DeleteRegKey HKCU "Software\LOCAL FORM\r6replay"
  DeleteRegKey /ifempty HKCU "Software\LOCAL FORM"
!macroend
