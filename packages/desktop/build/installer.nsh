; SIGNIN-01 (D-ONE-SIGNIN): uninstalling Girru asks clearly whether to delete this computer's data.
; - Never during an update (the old version is removed silently while the new one installs).
; - From Girru's own Uninstall window (silent run): data is deleted only when it passed --delete-app-data.
; - From Windows Settings › Apps: a Yes/No question; No (keep the data) is the default.
!include "FileFunc.nsh"

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "--delete-app-data" $R1
    ${ifNot} ${Errors}
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
    ${else}
      ${ifNot} ${Silent}
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your Girru data from this computer?$\r$\n$\r$\nYour agents, chats, memory and local backups. This cannot be undone.$\r$\nChoose No to keep them: install Girru again later and sign in, and everything is back." IDNO girru_keep_data
        RMDir /r "$APPDATA\${PRODUCT_NAME}"
        girru_keep_data:
      ${endIf}
    ${endIf}
  ${endIf}
!macroend
