!include "Win\COM.nsh"
!include "Win\Propkey.nsh"

; Preserve the standard shortcut even if Windows cannot store the grouping ID.
Function SetDotMornOneIdentity
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("$R0",2).r2'
      ${If} $2 = 0
        ; Explicitly persist Unicode paths even on a non-Chinese system.
        ${IShellLink::SetPath} $0 '("$INSTDIR\DotMorn One.exe").r6'
        ${IShellLink::SetIconLocation} $0 '("$INSTDIR\resources\app\dist\desktop\dotmorn-one.ico",0).r6'
        ${IUnknown::QueryInterface} $0 '("${IID_IPropertyStore}",.r2)'
        ${If} $2 P<> 0
          System::Call '*${SYSSTRUCT_PROPERTYKEY}(${PKEY_AppUserModel_ID})p.r3'
          System::Call '*(&w64 "${DOTMORN_ONE_ID}")p.r4'
          System::Call '*${SYSSTRUCT_PROPVARIANT}(${VT_LPWSTR},,p r4)p.r5'
          ${IPropertyStore::SetValue} $2 '($3,$5).r6'
          ${If} $6 = 0
            ${IPropertyStore::Commit} $2 ""
            ${IPersistFile::Save} $1 '("$R0",1)'
          ${EndIf}
          System::Free $5
          System::Free $4
          System::Free $3
          ${IUnknown::Release} $2 ""
        ${EndIf}
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
FunctionEnd

!macro DotMornOneShortcut Link
  StrCpy $R0 "${Link}"
  ClearErrors
  CreateShortCut "$R0" "$INSTDIR\DotMorn One.exe" "" "$INSTDIR\resources\app\dist\desktop\dotmorn-one.ico" 0
  ${IfNot} ${Errors}
    Call SetDotMornOneIdentity
    ; SHCNE_UPDATEITEM / SHCNF_PATHW: refresh only this shortcut.
    System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x5, w "$R0", p 0)'
  ${EndIf}
!macroend
