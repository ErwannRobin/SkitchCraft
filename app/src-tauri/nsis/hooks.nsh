; Installer hooks (bundle.windows.nsis.installerHooks in tauri.conf.json), included near the top of Tauri's installer.nsi.
;
; Setup of the version that is already installed offers "Uninstall SkitchCraft". Tauri's setup then goes on with the
; install pages, as if the user wanted the app back. The hidden page below, just before the install directory page,
; closes the setup instead. "Uninstall before installing" (another version is installed) still goes on.
;
; Tauri has no hook between these pages, and a copy of its whole template would have to follow each Tauri release. So
; this adds the page to MUI_PAGE_DIRECTORY, whose body is otherwise the one of NSIS (Modern UI 2/Pages/Directory.nsh).

; The page reads variables of Tauri's template: fail the build, not the setup, if a Tauri update renames one.
!pragma warning error 6000

!macroundef MUI_PAGE_DIRECTORY
!macro MUI_PAGE_DIRECTORY
  PageEx custom
    PageCallbacks CloseAfterUninstall
  PageExEnd

  !verbose push
  !verbose ${MUI_VERBOSE}
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_DIRECTORY
  !verbose pop

  Function CloseAfterUninstall
    ; An update, or a passive setup, has no choice to make: it always installs.
    ${If} $PassiveMode <> 1
    ${AndIf} $UpdateMode <> 1
    ; Empty on a computer without the app.
    ${AndIf} $ExistingVersion != ""
    ${AndIf} $VersionCompareResult = 0
    ; 1: "Add/Reinstall components". The setup only gets here once the uninstall succeeded.
    ${AndIf} $ReinstallSelection <> 1
      Quit
    ${EndIf}
    ; Skips this page, which shows nothing.
    Abort
  FunctionEnd
!macroend
