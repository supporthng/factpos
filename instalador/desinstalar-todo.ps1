<#
  Fact · Desinstalador TOTAL (Windows 10/11): deja la PC sin ningún FactPOS, FactHome ni FactServi
  para poder probar cada versión desde cero.

  Qué borra (TODO, incluidas las bases de datos y las ventas guardadas en esta PC):
    1. Cierra las cajas, el servidor y el túnel (cloudflared).
    2. Quita las tareas programadas («FactPOS Servidor», «FactPOS Respaldo», y las de cada instancia).
    3. Quita el servicio de PostgreSQL propio («FactPOS-PostgreSQL…») y su carpeta de datos.
    4. Quita las reglas del firewall, los accesos (escritorio, inicio, menú Inicio) y las entradas de
       «Programas y características».
    5. Borra las carpetas C:\FactPOS, C:\FactPOS-… (instancias) y lo guardado en cada usuario de Windows
       (configuración, caché y registros de la Caja y la Administración).
    6. Devuelve Windows a la normalidad (Explorador, Administrador de tareas).

  NO toca: Node.js ni otros programas. Del PostgreSQL general (postgresql-16, de instalaciones antiguas) solo borra
  la base y el usuario «factpos»; las demás bases del servicio quedan intactas.

  Uso (PowerShell como Administrador):
    powershell -ExecutionPolicy Bypass -File .\desinstalar-todo.ps1
    ... -Silencioso             # sin preguntas (lo usa FactPOS-Limpiar-Todo.exe, que ya pregunta antes)
    ... -ConservarRespaldos     # antes de borrar, guarda los respaldos (.fpbak) en C:\Respaldos-guardados-de-FactPOS
#>
param([switch]$Silencioso, [switch]$ConservarRespaldos)
$ErrorActionPreference = "Continue"
$fallos = New-Object System.Collections.Generic.List[string]
function Paso($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Listo($t) { Write-Host "   $t" -ForegroundColor Green }
function Aviso($t) { Write-Host "   $t" -ForegroundColor Yellow }
function Intentar($texto, [scriptblock]$bloque) {
  try { & $bloque } catch { $fallos.Add("$texto : $($_.Exception.Message)"); Aviso "No se pudo: $texto ($($_.Exception.Message))" }
}

# Solo se borra lo que lleva el nombre de un producto Fact (nunca otra carpeta por error)
$MARCA = '^(?i)Fact(POS|Home|Servi)'
function EsNuestro($ruta) {
  if (-not $ruta) { return $false }
  $hoja = Split-Path -Leaf ([string]$ruta).TrimEnd('\')
  return ($hoja -match $MARCA)
}
function Quitar($ruta) {
  if (-not (EsNuestro $ruta)) { return }
  if (Test-Path -LiteralPath $ruta) {
    Intentar "borrar $ruta" {
      try { Remove-Item -LiteralPath $ruta -Recurse -Force -ErrorAction Stop }
      catch {
        # «Acceso denegado» aun siendo administrador: la carpeta de datos de PostgreSQL solo da permiso a su cuenta de servicio.
        # Se toma posesión de la carpeta (el grupo Administradores), se da control total y se reintenta.
        Aviso "Sin permiso en $ruta : tomando posesión y reintentando…"
        $si = if ((Get-Culture).TwoLetterISOLanguageName -eq "es") { "S" } else { "Y" }
        & takeown.exe /F "$ruta" /R /A /D $si 2>&1 | Out-Null
        & icacls.exe "$ruta" /grant "*S-1-5-32-544:(OI)(CI)F" /T /C /Q 2>&1 | Out-Null
        try { Remove-Item -LiteralPath $ruta -Recurse -Force -ErrorAction Stop }
        catch { & cmd.exe /c "rd /s /q `"$ruta`"" 2>&1 | Out-Null }
        if (Test-Path -LiteralPath $ruta) { throw "no se pudo borrar (puede haber un programa usando archivos de esa carpeta: reinicie el equipo y ejecute esta limpieza otra vez)" }
      }
      Listo "Borrado: $ruta"
    }
  }
}

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Write-Host "Esta limpieza necesita PowerShell como Administrador (clic derecho > Ejecutar como administrador)." -ForegroundColor Red
  exit 2
}

if (-not $Silencioso) {
  Write-Host "Se va a BORRAR todo FactPOS / FactHome / FactServi de esta computadora, incluidas sus bases de datos y ventas." -ForegroundColor Yellow
  $r = Read-Host "¿Continuar? (S/N)"
  if ($r -notmatch '^[sSyY]') { Write-Host "Cancelado."; exit 0 }
}

# Que esta consola no quede dentro de una carpeta que se va a borrar
Set-Location -LiteralPath "$($env:SystemDrive)\"

# ------------------------------------------------ 0. Carpetas de instalación
Paso "Buscando las instalaciones"
$carpetas = New-Object System.Collections.Generic.List[string]
foreach ($d in @(Get-ChildItem -LiteralPath "$($env:SystemDrive)\" -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $MARCA })) { $carpetas.Add($d.FullName) }
# Carpetas que usan las tareas programadas (por si se instaló en otro disco o ruta)
$tareas = @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -match $MARCA })
foreach ($t in $tareas) {
  foreach ($a in @($t.Actions)) {
    if ($a.Arguments -match '-Carpeta\s+"([^"]+)"') { $c = $Matches[1].TrimEnd('\'); if ((EsNuestro $c) -and -not $carpetas.Contains($c)) { $carpetas.Add($c) } }
  }
}
if ($carpetas.Count -eq 0) { Listo "No hay carpetas de servidor" } else { $carpetas | ForEach-Object { Write-Host "   Encontrada: $_" } }
Write-Host ("   Tareas programadas: {0}" -f $tareas.Count)

# ------------------------------------------------ Respaldos (opcional)
if ($ConservarRespaldos) {
  Paso "Guardando los respaldos"
  $destino = "$($env:SystemDrive)\Respaldos-guardados-de-FactPOS"
  foreach ($c in $carpetas) {
    $rs = Join-Path $c "respaldos"
    if (Test-Path -LiteralPath $rs) {
      Intentar "guardar respaldos de $c" {
        $d = Join-Path $destino (Split-Path -Leaf $c)
        New-Item -ItemType Directory -Force -Path $d | Out-Null
        Copy-Item -Path (Join-Path $rs "*") -Destination $d -Recurse -Force -ErrorAction Stop
        Listo "Respaldos de $c copiados a $d"
      }
    }
  }
}

# ------------------------------------------------ 1. Cerrar todo
Paso "Cerrando cajas, servidor y túnel"
Intentar "detener las tareas" { foreach ($t in $tareas) { Stop-ScheduledTask -TaskName $t.TaskName -ErrorAction SilentlyContinue } }
Intentar "cerrar los programas" {
  Get-Process -Name "FactPOS-Escritorio" -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
  # Servidores Fact: node.exe que ejecuta apps\servidor\dist\index.js (de cualquier carpeta Fact) y su túnel
  Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='cloudflared.exe' OR Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object {
    ($_.CommandLine -match 'apps[\\/]servidor[\\/]dist[\\/]index\.js') -or
    ($_.CommandLine -match 'arrancar-servidor\.ps1') -or
    ($_.Name -eq 'cloudflared.exe' -and $_.CommandLine -match 'Fact(POS|Home|Servi)')
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*FactPOS\Caja*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
}
Listo "Todo cerrado"

# ------------------------------------------------ 2. Tareas programadas
Paso "Quitando las tareas programadas"
foreach ($t in $tareas) {
  Intentar "quitar la tarea $($t.TaskName)" { Unregister-ScheduledTask -TaskName $t.TaskName -Confirm:$false -ErrorAction Stop; Listo "Tarea quitada: $($t.TaskName)" }
}

# ------------------------------------------------ 3. PostgreSQL propio
Paso "Quitando el PostgreSQL propio de FactPOS"
$svcs = @(Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(?i)FactPOS-PostgreSQL' })
foreach ($s in $svcs) {
  Intentar "quitar el servicio $($s.Name)" {
    Stop-Service -Name $s.Name -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
    & sc.exe delete $s.Name | Out-Null
    Listo "Servicio quitado: $($s.Name)"
  }
}
if ($svcs.Count -eq 0) { Listo "No hay servicio propio de PostgreSQL" }
# PostgreSQL general (servicio postgresql-16, de instalaciones antiguas): NO se quita ni se toca nada de otros programas.
# Solo se borra la base «factpos» y el usuario «factpos» que dejó FactPOS (si no, la instalación nueva traería el negocio viejo).
$gen = Get-CimInstance Win32_Service -Filter "Name='postgresql-16'" -ErrorAction SilentlyContinue
if ($gen) {
  Intentar "borrar la base «factpos» del PostgreSQL general" {
    $rutaSvc = [string]$gen.PathName
    if ($rutaSvc -notmatch '-D\s+"([^"]+)"') { throw "no se pudo leer su carpeta de datos" }
    $datosPg = $Matches[1]
    $binPg = if ($rutaSvc -match '^"([^"]+)"') { Split-Path -Parent $Matches[1] } else { "" }
    $psql = Join-Path $binPg "psql.exe"
    $hba = Join-Path $datosPg "pg_hba.conf"
    $conf = Join-Path $datosPg "postgresql.conf"
    if (-not (Test-Path -LiteralPath $psql) -or -not (Test-Path -LiteralPath $hba)) { throw "no se encontró psql.exe o pg_hba.conf" }
    $puertoPg = 5432
    $mp = Select-String -LiteralPath $conf -Pattern '^\s*port\s*=\s*(\d+)' -ErrorAction SilentlyContinue | Select-Object -Last 1
    if ($mp) { $puertoPg = [int]$mp.Matches[0].Groups[1].Value }
    $original = [IO.File]::ReadAllBytes($hba)
    try {
      # Acceso local sin clave, solo para «postgres» y solo unos segundos; pg_hba.conf se restaura siempre.
      $texto = [Text.Encoding]::UTF8.GetString($original).TrimStart([char]0xFEFF)
      [IO.File]::WriteAllText($hba, "host all postgres 127.0.0.1/32 trust``
host all postgres ::1/128 trust``
" + $texto, (New-Object Text.UTF8Encoding $false))
      Restart-Service -Name "postgresql-16" -Force -ErrorAction Stop
      $limite = (Get-Date).AddSeconds(40)
      while (-not (Get-NetTCPConnection -State Listen -LocalPort $puertoPg -ErrorAction SilentlyContinue) -and (Get-Date) -lt $limite) { Start-Sleep -Seconds 2 }
      $hay = (& $psql -U postgres -h 127.0.0.1 -p $puertoPg -w -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='factpos'" 2>&1 | Out-String).Trim()
      if ($hay -eq "1") {
        & $psql -U postgres -h 127.0.0.1 -p $puertoPg -w -d postgres -c "DROP DATABASE factpos WITH (FORCE)" 2>&1 | Out-Null
        & $psql -U postgres -h 127.0.0.1 -p $puertoPg -w -d postgres -c "DROP ROLE IF EXISTS factpos" 2>&1 | Out-Null
        $sigue = (& $psql -U postgres -h 127.0.0.1 -p $puertoPg -w -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='factpos'" 2>&1 | Out-String).Trim()
        if ($sigue -eq "1") { throw "la base factpos sigue ahí" }
        Listo "Borrada la base «factpos» del PostgreSQL general (las demás bases no se tocaron)"
      } elseif ($hay -eq "") { Listo "El PostgreSQL general no tiene base «factpos»" }
      else { throw "no se pudo consultar el PostgreSQL general: $hay" }
    } finally {
      [IO.File]::WriteAllBytes($hba, $original)
      Restart-Service -Name "postgresql-16" -Force -ErrorAction SilentlyContinue
    }
  }
}

# ------------------------------------------------ 4. Firewall, accesos y Programas y características
Paso "Quitando firewall, accesos y entradas de programas"
Intentar "quitar reglas del firewall" {
  $reglas = @(Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match $MARCA })
  foreach ($r in $reglas) { Remove-NetFirewallRule -Name $r.Name -ErrorAction SilentlyContinue }
  Listo ("Reglas de firewall quitadas: {0}" -f $reglas.Count)
}
$sitios = @([Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("CommonDesktopDirectory"),
            [Environment]::GetFolderPath("Startup"), [Environment]::GetFolderPath("CommonStartup"),
            [Environment]::GetFolderPath("Programs"), [Environment]::GetFolderPath("CommonPrograms")) | Where-Object { $_ }
foreach ($d in $sitios) {
  foreach ($a in @(Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $MARCA })) { Quitar $a.FullName }
}
Intentar "quitar entradas de Programas y características" {
  foreach ($raiz in "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall", "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall") {
    foreach ($k in @(Get-ChildItem -Path $raiz -ErrorAction SilentlyContinue)) {
      $nombre = (Get-ItemProperty -Path $k.PSPath -Name DisplayName -ErrorAction SilentlyContinue).DisplayName
      if (($k.PSChildName -match $MARCA) -or ($nombre -match $MARCA)) { Remove-Item -Path $k.PSPath -Recurse -Force -ErrorAction SilentlyContinue; Listo "Entrada quitada: $($k.PSChildName)" }
    }
  }
}

# ------------------------------------------------ 5. Carpetas
Paso "Borrando las carpetas"
foreach ($c in $carpetas) { Quitar $c }
# Lo guardado en cada usuario de Windows
foreach ($u in @(Get-ChildItem -LiteralPath "$($env:SystemDrive)\Users" -Directory -Force -ErrorAction SilentlyContinue)) {
  foreach ($base in (Join-Path $u.FullName "AppData\Local"), (Join-Path $u.FullName "AppData\Roaming")) {
    foreach ($a in @(Get-ChildItem -LiteralPath $base -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $MARCA })) { Quitar $a.FullName }
  }
}
Get-ChildItem -Path $env:TEMP -Filter "fact*" -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $MARCA } | ForEach-Object { Quitar $_.FullName }

# ------------------------------------------------ 6. Windows a la normalidad
Paso "Devolviendo Windows a la normalidad"
Intentar "reactivar el Administrador de tareas" {
  $dir = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\System"
  if (Get-ItemProperty -Path $dir -Name "DisableTaskMgr" -ErrorAction SilentlyContinue) { Remove-ItemProperty -Path $dir -Name "DisableTaskMgr" -ErrorAction Stop }
}
Intentar "volver a abrir el Explorador" { if (-not (Get-Process -Name explorer -ErrorAction SilentlyContinue)) { Start-Process "explorer.exe" } }
Listo "Windows normal"

# ------------------------------------------------ Comprobación
Paso "Comprobando"
$quedan = New-Object System.Collections.Generic.List[string]
foreach ($c in $carpetas) { if (Test-Path -LiteralPath $c) { $quedan.Add("carpeta $c") } }
if (Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -match $MARCA }) { $quedan.Add("tareas programadas") }
if (Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(?i)FactPOS-PostgreSQL' }) { $quedan.Add("servicio de PostgreSQL (se borra al reiniciar)") }
$p3000 = Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue | Select-Object -First 1
if ($p3000) { $pr = Get-Process -Id $p3000.OwningProcess -ErrorAction SilentlyContinue; $quedan.Add("el puerto 3000 sigue ocupado por $(if ($pr) { $pr.ProcessName } else { 'PID ' + $p3000.OwningProcess })") }

Write-Host "`n========================================================" -ForegroundColor Green
if ($quedan.Count -eq 0 -and $fallos.Count -eq 0) {
  Write-Host " Todo limpio: no queda ningún FactPOS, FactHome ni FactServi." -ForegroundColor Green
  Write-Host " Ya puede instalar la versión que quiera probar."
} else {
  Write-Host " Quedó pendiente:" -ForegroundColor Yellow
  $quedan | ForEach-Object { Write-Host "   - $_" }
  $fallos | ForEach-Object { Write-Host "   - $_" }
  Write-Host " Reinicie el equipo y ejecute esta limpieza otra vez."
}
Write-Host "========================================================`n" -ForegroundColor Green
if ($quedan.Count -gt 0 -or $fallos.Count -gt 0) { exit 1 }
exit 0
