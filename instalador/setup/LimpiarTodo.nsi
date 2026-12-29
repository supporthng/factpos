; =====================================================================
; FactPOS · Desinstalador TOTAL de todos los Fact (FactPOS-Limpiar-Todo.exe)
; Un solo archivo: lleva dentro instalador\desinstalar-todo.ps1 y lo ejecuta.
; Deja la PC sin FactPOS, FactHome ni FactServi (servidor, cajas, bases de datos, tareas, accesos)
; para poder probar cada versión desde cero.
;   makensis -DVERSION=0.1.0 -DPAQUETE=../../paquete/FactPOS -DSALIDA=../../paquete/FactPOS-Limpiar-Todo-0.1.0.exe LimpiarTodo.nsi
; =====================================================================
ManifestDPIAware true
SetCompressor lzma
RequestExecutionLevel admin

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef PAQUETE
  !define PAQUETE "..\..\paquete\FactPOS"
!endif
!ifndef SALIDA
  !define SALIDA "FactPOS-Limpiar-Todo.exe"
!endif

Name "Fact · Limpieza total"
Caption "FactPOS ${VERSION} · Desinstalar y limpiar TODOS los Fact"
OutFile "${SALIDA}"
BrandingText "FactPOS ${VERSION}"
ShowInstDetails show

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "FactPOS"
VIAddVersionKey "FileDescription" "Desinstalador total de FactPOS, FactHome y FactServi"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "FactPOS"

!include "MUI2.nsh"
!include "LogicLib.nsh"

!define MUI_ICON "factpos.ico"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Function .onInit
  MessageBox MB_YESNO|MB_ICONSTOP|MB_DEFBUTTON2 "Se va a BORRAR todo FactPOS, FactHome y FactServi de esta computadora: servidor, cajas, bases de datos, ventas, tareas y accesos. Del PostgreSQL general solo se borra la base factpos.$\r$\n$\r$\nNo se puede deshacer. ¿Continuar?" IDYES siguiente
  Quit
  siguiente:
FunctionEnd

Section "Limpiar"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "${PAQUETE}\instalador\desinstalar-todo.ps1"
  StrCpy $0 "powershell.exe"
  ${If} ${FileExists} "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    StrCpy $0 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${EndIf}
  DetailPrint "Limpiando todos los Fact de esta PC…"
  nsExec::ExecToLog `"$0" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\desinstalar-todo.ps1" -Silencioso`
  Pop $1
  ${If} $1 == "0"
    MessageBox MB_OK|MB_ICONINFORMATION "Listo: no queda ningún Fact en esta PC.$\r$\n$\r$\nYa puede instalar la versión que quiera probar."
  ${Else}
    MessageBox MB_OK|MB_ICONEXCLAMATION "La limpieza terminó, pero algo no se pudo borrar (vea el detalle en la ventana).$\r$\n$\r$\nReinicie el equipo y ejecute esta limpieza otra vez."
  ${EndIf}
SectionEnd
