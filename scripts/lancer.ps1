# AI FILM STUDIO - lanceur Windows
# - si le studio tourne deja avec la derniere compilation : ouvre le navigateur
#   (jamais deux instances, pour ne pas avoir deux moteurs de production sur les memes films)
# - si un studio d'une ANCIENNE compilation tourne encore (apres une mise a jour) :
#   il est arrete puis relance, sinon la page reste blanche
# - sinon : choisit un port libre a partir de 3210 et demarre le studio
# -Arreter : arrete seulement les studios ouverts (utilise par RECOMPILER.bat)
param([switch]$Dev, [switch]$Arreter)

$ErrorActionPreference = "Stop"
$Projet = Split-Path -Parent $PSScriptRoot
Set-Location $Projet

function Sante($port) {
  try {
    $r = Invoke-RestMethod -Uri "http://localhost:$port/api/studio-health" -TimeoutSec 2
    if ($r.app -eq "ai-film-studio") { return $r }
  } catch {}
  return $null
}

# Ports ou un programme ecoute deja. Get-NetTCPConnection est fiable meme quand Node
# ecoute en IPv6 double pile (un simple essai de reservation ne le voit pas toujours).
function Ports-Occupes {
  try {
    return ,@(Get-NetTCPConnection -State Listen -ErrorAction Stop | Select-Object -ExpandProperty LocalPort -Unique)
  } catch {
    return $null
  }
}

# Repli si Get-NetTCPConnection est indisponible : quelqu'un accepte-t-il une connexion ?
function Ecoute($port) {
  foreach ($famille in @("InterNetwork", "InterNetworkV6")) {
    $hote = if ($famille -eq "InterNetwork") { "127.0.0.1" } else { "::1" }
    $c = $null
    try {
      $c = New-Object System.Net.Sockets.TcpClient([System.Net.Sockets.AddressFamily]::$famille)
      if ($c.ConnectAsync($hote, $port).Wait(400) -and $c.Connected) { return $true }
    } catch {
    } finally {
      if ($c) { $c.Close() }
    }
  }
  return $false
}

function Occupe($port, $occupes) {
  if ($null -ne $occupes) { return ($occupes -contains $port) }
  return (Ecoute $port)
}

function Port-Libre($port) {
  try {
    $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $port)
    $l.Start(); $l.Stop()
  } catch { return $false }
  try {
    $l6 = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::IPv6Any, $port)
    $l6.Start(); $l6.Stop()
  } catch {
    # IPv6 desactive sur ce PC : seul IPv4 compte.
    if ($_.Exception.InnerException -and $_.Exception.InnerException.SocketErrorCode -eq "AddressAlreadyInUse") { return $false }
  }
  return $true
}

function Arreter-Studio($port, $sante) {
  $ids = @()
  if ($sante -and $sante.pid) { $ids += [int]$sante.pid }
  try {
    $ids += Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess
  } catch {}
  foreach ($id in ($ids | Sort-Object -Unique)) {
    $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -match "^node") {
      Write-Host "  Arret de l'ancien studio (processus $id, port $port)..." -ForegroundColor Yellow
      Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
    }
  }
  for ($i = 0; $i -lt 20; $i++) {
    if (-not (Sante $port)) { return }
    Start-Sleep -Milliseconds 500
  }
}

$buildFile = Join-Path $Projet ".next\BUILD_ID"
$buildLocal = if (Test-Path $buildFile) { (Get-Content $buildFile -Raw).Trim() } else { "" }

# Studios deja ouverts (3210 a 3230 ; 3000 pour les anciennes versions du lanceur)
$ports = @(3000) + (3210..3230)
$dejaOuvert = $null
$arretes = 0
$occupes = Ports-Occupes
foreach ($p in $ports) {
  if (-not (Occupe $p $occupes)) { continue }   # personne n'ecoute : inutile d'interroger
  $s = Sante $p
  if (-not $s) { continue }
  if ($Dev) { $aJour = ($s.buildId -eq "dev") }
  else { $aJour = [bool]$buildLocal -and ($s.buildId -eq $buildLocal) }
  if ($aJour -and -not $Arreter -and -not $dejaOuvert) { $dejaOuvert = $p; continue }
  if (-not $Arreter) { Write-Host "  Un studio d'une ancienne version tourne encore sur le port $p." -ForegroundColor Yellow }
  Arreter-Studio $p $s
  $arretes++
}

if ($Arreter) {
  if ($arretes -eq 0) { Write-Host "  Aucun studio ouvert." -ForegroundColor Gray }
  else { Write-Host "  Studio arrete." -ForegroundColor Gray }
  exit 0
}

if ($dejaOuvert) {
  Write-Host ""
  Write-Host "  AI FILM STUDIO est deja ouvert sur http://localhost:$dejaOuvert" -ForegroundColor Green
  Write-Host "  (une autre fenetre le fait tourner) : ouverture du navigateur." -ForegroundColor Gray
  Start-Process "http://localhost:$dejaOuvert"
  exit 0
}

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Write-Host "pnpm est introuvable. Lancez d'abord INSTALLER.bat." -ForegroundColor Yellow
  exit 1
}

$choisi = $null
$occupes = Ports-Occupes
for ($p = 3210; $p -le 3230; $p++) {
  if ((-not (Occupe $p $occupes)) -and (Port-Libre $p)) { $choisi = $p; break }
}
if (-not $choisi) {
  Write-Host "Aucun port libre entre 3210 et 3230." -ForegroundColor Red
  exit 1
}

if (-not (Test-Path (Join-Path $Projet "node_modules"))) {
  Write-Host "Installation des dependances..."
  pnpm install
  if ($LASTEXITCODE -ne 0) { exit 1 }
}
if (-not $Dev -and -not (Test-Path $buildFile)) {
  Write-Host "Compilation du studio, premiere fois uniquement..."
  pnpm build
  if ($LASTEXITCODE -ne 0) { Write-Host "La compilation a echoue." -ForegroundColor Red; exit 1 }
}

Write-Host ""
Write-Host "  AI FILM STUDIO : http://localhost:$choisi" -ForegroundColor Green
Write-Host "  Gardez cette fenetre ouverte pendant la production." -ForegroundColor Gray
Write-Host "  La fermer arrete le studio et suspend les productions en cours." -ForegroundColor Gray
Write-Host ""

# Ouvre le navigateur des que le studio repond.
Start-Job -ArgumentList $choisi -ScriptBlock {
  param($port)
  for ($i = 0; $i -lt 90; $i++) {
    try {
      $r = Invoke-RestMethod -Uri "http://localhost:$port/api/studio-health" -TimeoutSec 2
      if ($r.app -eq "ai-film-studio") { Start-Process "http://localhost:$port"; return }
    } catch {}
    Start-Sleep -Seconds 1
  }
} | Out-Null

if ($Dev) { pnpm exec next dev -p $choisi } else { pnpm exec next start -p $choisi }
