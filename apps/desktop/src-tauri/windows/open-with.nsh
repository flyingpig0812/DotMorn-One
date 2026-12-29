; Advertise an editor for each extension without claiming the user's default.
; These IDs are owned by the native application only. Keep other installations intact.
!define DMONE_CAP "Software\DotMorn One\Capabilities"
!define DMONE_APPS "Software\RegisteredApplications"

!macro DotMornCheckOwner EXT
  ReadRegStr $R0 HKCU "Software\Classes\DotMorn.One.Native.${EXT}\shell\open\command" ""
  ${If} $R0 != ""
  ${AndIf} $R0 != '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
    StrCpy $R1 "busy"
  ${EndIf}
!macroend

!macro DotMornOffer EXT LABEL
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}" "" "${LABEL}"
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}" "AllowSilentDefaultTakeOver" ""
  WriteRegStr HKCU "Software\Classes\DotMorn.One.Native.${EXT}\DefaultIcon" "" '$\"$INSTDIR\file-types\${EXT}.ico$\",0'
  WriteRegStr HKCU "${DMONE_CAP}\FileAssociations" ".${EXT}" "DotMorn.One.Native.${EXT}"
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
  Push $R0
  Push $R1
  StrCpy $R1 ""
  !insertmacro DotMornCheckOwner "md"
  !insertmacro DotMornCheckOwner "canvas"
  !insertmacro DotMornCheckOwner "base"
  ReadRegStr $R0 HKCU "${DMONE_CAP}" "Owner"
  ${If} $R0 != ""
  ${AndIf} $R0 != "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $R1 "busy"
  ${EndIf}
  ReadRegStr $R0 HKCU "${DMONE_APPS}" "${PRODUCTNAME}"
  ${If} $R0 != ""
  ${AndIf} $R0 != "${DMONE_CAP}"
    StrCpy $R1 "busy"
  ${EndIf}
  ${If} $R1 == ""
    WriteRegStr HKCU "${DMONE_CAP}" "Owner" "$INSTDIR\${MAINBINARYNAME}.exe"
    WriteRegStr HKCU "${DMONE_CAP}" "ApplicationName" "${PRODUCTNAME}"
    WriteRegStr HKCU "${DMONE_CAP}" "ApplicationDescription" "DotMorn One • Markdown, Canvas & Base"
    WriteRegStr HKCU "${DMONE_CAP}" "ApplicationIcon" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0'
    ${If} $LANGUAGE == 2052
      !insertmacro DotMornOffer "md" "DotMorn One Markdown 笔记"
      !insertmacro DotMornOffer "canvas" "DotMorn One 白板"
      !insertmacro DotMornOffer "base" "DotMorn One 数据库视图"
    ${Else}
      !insertmacro DotMornOffer "md" "DotMorn One Markdown"
      !insertmacro DotMornOffer "canvas" "DotMorn One Canvas"
      !insertmacro DotMornOffer "base" "DotMorn One Base"
    ${EndIf}
    WriteRegStr HKCU "${DMONE_APPS}" "${PRODUCTNAME}" "${DMONE_CAP}"
  ${EndIf}
  Pop $R1
  Pop $R0
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro DotMornWithdrawNotifications
    !insertmacro DotMornWithdraw "md"
    !insertmacro DotMornWithdraw "canvas"
    !insertmacro DotMornWithdraw "base"
    Push $R0
    ReadRegStr $R0 HKCU "${DMONE_CAP}" "Owner"
    ${If} $R0 == "$INSTDIR\${MAINBINARYNAME}.exe"
      ReadRegStr $R0 HKCU "${DMONE_APPS}" "${PRODUCTNAME}"
      ${If} $R0 == "${DMONE_CAP}"
        DeleteRegValue HKCU "${DMONE_APPS}" "${PRODUCTNAME}"
      ${EndIf}
      DeleteRegKey HKCU "${DMONE_CAP}"
    ${EndIf}
    Pop $R0
  ${EndIf}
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
