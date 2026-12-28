; Advertise an editor for each extension without claiming the user's default.
; These IDs are owned by the native application only. Keep other installations intact.
!macro DotMornOffer EXT LABEL
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}" "" "${LABEL}"
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}" "AllowSilentDefaultTakeOver" ""
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}\DefaultIcon" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0'
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}\shell\open" "" "Open with ${PRODUCTNAME}"
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}\shell\open\command" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "DotMorn.One.Native.${EXT}" ""
!macroend

!macro DotMornWithdraw EXT
  Push $R0
  ReadRegStr $R0 HKCU "Software\Classes\DotMorn.One.Native.${EXT}\shell\open\command" ""
  ${If} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
    DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "DotMorn.One.Native.${EXT}"
    DeleteRegKey /ifempty HKCU "Software\Classes\.${EXT}\OpenWithProgids"
    DeleteRegKey /ifempty HKCU "Software\Classes\.${EXT}"
    DeleteRegKey HKCU "Software\Classes\DotMorn.One.Native.${EXT}"
  ${EndIf}
  Pop $R0
!macroend

; Only the installed, per-user executable owns this notification identity.
; A portable build must never take it over. Keep in sync with notifications.rs.
!define DOTMORN_NOTIFY_ID "{B7318791-B69C-4B57-80F7-3883E38CB5A6}"
!define DOTMORN_NOTIFY_APP "Software\Classes\AppUserModelId\${BUNDLEID}"
!define DOTMORN_NOTIFY_SERVER "Software\Classes\CLSID\${DOTMORN_NOTIFY_ID}\LocalServer32"

!macro DotMornRegisterNotifications
  Push $R0
  Push $R1
  ReadRegStr $R0 HKCU "${DOTMORN_NOTIFY_SERVER}" ""
  ReadRegStr $R1 HKCU "${DOTMORN_NOTIFY_APP}" "CustomActivator"
  ${If} $R0 == ""
  ${OrIf} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --dotmorn-notification-server'
    ${If} $R1 == ""
    ${OrIf} $R1 == "${DOTMORN_NOTIFY_ID}"
      WriteRegStr HKCU "${DOTMORN_NOTIFY_SERVER}" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --dotmorn-notification-server'
      WriteRegStr HKCU "${DOTMORN_NOTIFY_APP}" "DisplayName" "${PRODUCTNAME}"
      WriteRegStr HKCU "${DOTMORN_NOTIFY_APP}" "CustomActivator" "${DOTMORN_NOTIFY_ID}"
    ${EndIf}
  ${EndIf}
  Pop $R1
  Pop $R0
!macroend

!macro DotMornWithdrawNotifications
  Push $R0
  ReadRegStr $R0 HKCU "${DOTMORN_NOTIFY_SERVER}" ""
  ${If} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --dotmorn-notification-server'
    DeleteRegValue HKCU "${DOTMORN_NOTIFY_SERVER}" ""
    DeleteRegKey /ifempty HKCU "${DOTMORN_NOTIFY_SERVER}"
    DeleteRegKey /ifempty HKCU "Software\Classes\CLSID\${DOTMORN_NOTIFY_ID}"
    ReadRegStr $R0 HKCU "${DOTMORN_NOTIFY_APP}" "CustomActivator"
    ${If} $R0 == "${DOTMORN_NOTIFY_ID}"
      DeleteRegValue HKCU "${DOTMORN_NOTIFY_APP}" "CustomActivator"
      DeleteRegValue HKCU "${DOTMORN_NOTIFY_APP}" "DisplayName"
      DeleteRegKey /ifempty HKCU "${DOTMORN_NOTIFY_APP}"
    ${EndIf}
  ${EndIf}
  Pop $R0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro DotMornRegisterNotifications
  !insertmacro DotMornOffer "md" "Markdown document"
  !insertmacro DotMornOffer "canvas" "JSON Canvas document"
  !insertmacro DotMornOffer "base" "Base document"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro DotMornWithdrawNotifications
  ${EndIf}
  !insertmacro DotMornWithdraw "md"
  !insertmacro DotMornWithdraw "canvas"
  !insertmacro DotMornWithdraw "base"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; Keep in sync with src/login.rs. Compare the quoted path case-insensitively
; but the complete argument string exactly. Never delete a value by name alone.
!macro DotMornWithdrawRun ROOT
  ClearErrors
  ReadRegStr $R0 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${If} ${Errors}
    ClearErrors
  ${Else}
    StrLen $R1 '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
    StrCpy $R2 $R0 $R1
    StrCpy $R0 $R0 "" $R1
    ${If} $R2 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
      ${If} $R0 S== " --dotmorn-one-login"
      ${OrIf} $R0 S== " --dottask-login"
        DeleteRegValue ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
        ${If} ${Errors}
          DetailPrint "Could not remove the matching ${ROOT} login entry."
          ClearErrors
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro DotMornWithdrawLogin
  Push $R0
  Push $R1
  Push $R2
  !insertmacro DotMornWithdrawRun HKCU
  ; A previous elevated build could write here. Do not request elevation.
  !insertmacro DotMornWithdrawRun HKLM
  Pop $R2
  Pop $R1
  Pop $R0
!macroend
