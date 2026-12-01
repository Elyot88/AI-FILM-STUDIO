# AI FILM STUDIO - installation Windows.
# Par defaut, le studio est installe dans le dossier "AI FILM STUDIO" du Bureau (sous-dossier programme),
# avec ses raccourcis et son icone. -SurPlace : installe dans le dossier actuel, sans rien copier.
param([switch]$SansFFmpeg, [switch]$SansBlender, [switch]$SansRaccourci, [switch]$SurPlace)

$ErrorActionPreference = "Stop"
$Projet = Split-Path -Parent $PSScriptRoot
Set-Location $Projet

function Titre($t) { Write-Host ""; Write-Host "== $t ==" -ForegroundColor Cyan }
function Ok($t)    { Write-Host "  [OK] $t" -ForegroundColor Green }
function Info($t)  { Write-Host "  ... $t" -ForegroundColor Gray }
function Alerte($t){ Write-Host "  [!] $t" -ForegroundColor Yellow }
function A-Commande($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Recharger-Path {
  $m = [Environment]::GetEnvironmentVariable("Path", "Machine")
  $u = [Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$m;$u;$env:APPDATA\npm"
}
function Installer-Winget($id, $nom) {
  if (-not (A-Commande "winget")) { throw "winget est absent : installez '$nom' manuellement puis relancez INSTALLER.bat." }
  Info "Installation de $nom via winget..."
  winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
  Recharger-Path
}

Write-Host ""
Write-Host "  AI FILM STUDIO - installation" -ForegroundColor White

# Emplacement : le dossier "AI FILM STUDIO" du Bureau
$Bureau = [Environment]::GetFolderPath("Desktop")
$Dossier = Join-Path $Bureau "AI FILM STUDIO"
$Prog = Join-Path $Dossier "programme"
$Range = $false
$Ancien = $null
if (-not $SurPlace) {
  if ($Projet.TrimEnd('\') -ieq $Prog) {
    $Range = $true
    # reinstallation sur ce PC : le studio ouvert bloquerait la compilation
    $lanceur = Join-Path $Projet "scripts\lancer.ps1"
    if (Test-Path -LiteralPath $lanceur) { & powershell -NoProfile -ExecutionPolicy Bypass -File $lanceur -Arreter | Out-Host }
  } elseif (Test-Path -LiteralPath (Join-Path $Prog "package.json")) {
    Alerte "Un studio est deja installe dans $Prog : il n'est pas touche. Installation dans le dossier actuel."
  } else {
    Titre "0/5  Dossier AI FILM STUDIO sur le Bureau"
    New-Item -ItemType Directory -Force -Path $Prog | Out-Null
    robocopy "$Projet" "$Prog" /E /XD node_modules .next /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copie vers $Prog impossible (code robocopy $LASTEXITCODE)." }
    $global:LASTEXITCODE = 0
    $Ancien = $Projet
    $Projet = $Prog
    Set-Location -LiteralPath $Projet
    $Range = $true
    Ok "Programme copie dans $Prog"
  }
}
Write-Host "  Dossier : $Projet" -ForegroundColor DarkGray

Titre "1/5  Prerequis"
Recharger-Path
$nodeOk = $false
if (A-Commande "node") {
  $v = (node -v).TrimStart("v").Split(".")
  if ([int]$v[0] -gt 22 -or ([int]$v[0] -eq 22 -and [int]$v[1] -ge 15)) { $nodeOk = $true }
  else { Alerte "Node $(node -v) trop ancien (22.15 minimum)." }
}
if (-not $nodeOk) { Installer-Winget "OpenJS.NodeJS.LTS" "Node.js LTS" }
if (-not (A-Commande "node")) { throw "Node.js introuvable apres installation. Fermez la session Windows, rouvrez-la et relancez." }
Ok "Node $(node -v)"

if (-not (A-Commande "pnpm")) {
  Info "Installation de pnpm..."
  try { corepack enable pnpm 2>$null } catch {}
  Recharger-Path
  if (-not (A-Commande "pnpm")) { npm install -g pnpm@10 | Out-Host; Recharger-Path }
}
if (-not (A-Commande "pnpm")) { throw "pnpm introuvable. Lancez 'npm install -g pnpm' puis relancez." }
Ok "pnpm $(pnpm -v)"

if (-not $SansFFmpeg) {
  if (-not (A-Commande "ffmpeg")) {
    try { Installer-Winget "Gyan.FFmpeg" "FFmpeg" } catch { Alerte $_.Exception.Message }
  }
  if (A-Commande "ffmpeg") { Ok "ffmpeg" } else { Alerte "FFmpeg absent : l'export du film sera indisponible (STUDIO_FFMPEG_PATH)." }
}

if (-not $SansBlender) {
  $blender = Get-ChildItem -Path "$env:ProgramFiles\Blender Foundation" -Filter blender.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $blender) {
    try { Installer-Winget "BlenderFoundation.Blender" "Blender" } catch { Alerte $_.Exception.Message }
    $blender = Get-ChildItem -Path "$env:ProgramFiles\Blender Foundation" -Filter blender.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  }
  if ($blender) { Ok "Blender : $($blender.FullName)" } else { Alerte "Blender absent : installez-le depuis blender.org (scenes 3D)." }
}

Titre "2/5  Dependances"
pnpm install | Out-Host
if ($LASTEXITCODE -ne 0) { throw "pnpm install a echoue." }
Ok "Dependances installees"

Titre "3/5  Configuration"
$envFile = Join-Path $Projet ".env.local"
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $Projet ".env.example") $envFile
  Ok ".env.local cree (generation payante desactivee)"
} else { Ok ".env.local deja present, inchange" }

Titre "4/5  Compilation"
pnpm build | Out-Host
if ($LASTEXITCODE -ne 0) { throw "La compilation a echoue." }
Ok "Studio compile"

Titre "5/5  Raccourcis"
if ($Range) {
  $ico = Join-Path $Prog "public\studio.ico"
  New-Item -ItemType Directory -Force -Path (Join-Path $Prog "exports") | Out-Null
  $sh = New-Object -ComObject WScript.Shell
  function Raccourci([string]$nom, [string]$cible, [string]$desc, [bool]$icone) {
    $l = $sh.CreateShortcut((Join-Path $Dossier "$nom.lnk"))
    $l.TargetPath = $cible
    $l.WorkingDirectory = $Prog
    $l.Description = $desc
    if ($icone -and (Test-Path -LiteralPath $ico)) { $l.IconLocation = "$ico,0" }
    $l.Save()
  }
  Raccourci "Lancer AI FILM STUDIO" (Join-Path $Prog "LANCER-STUDIO.bat") "Démarre le studio et l'ouvre dans le navigateur" $true
  Raccourci "Mode d'emploi" (Join-Path $Prog "docs\Mode-emploi.html") "Guide du studio" $false
  Raccourci "Installer WanGP" (Join-Path $Prog "INSTALLER-WANGP.bat") "Installe la génération locale gratuite (WanGP)" $false
  Raccourci "Installer VoiceStudio" (Join-Path $Prog "INSTALLER-VOICESTUDIO.bat") "Installe les voix locales (VoiceStudio)" $false
  Raccourci "Installer Unreal Engine" (Join-Path $Prog "INSTALLER-UNREAL.bat") "Ouvre le lanceur Epic Games pour installer Unreal Engine 5" $false
  Raccourci "Recompiler (après une mise à jour)" (Join-Path $Prog "RECOMPILER.bat") "Arrête le studio et recompile le code" $false
  Raccourci "Mes films exportés" (Join-Path $Prog "exports") "Films montés et packs DaVinci" $false
  # icone du dossier
  $ini = Join-Path $Dossier "desktop.ini"
  if (Test-Path -LiteralPath $ini) { attrib -h -s -r "$ini" | Out-Null }
  $texte = "[.ShellClassInfo]`r`nIconResource=programme\public\studio.ico,0`r`nInfoTip=AI FILM STUDIO - studio de courts-métrages IA`r`n"
  [IO.File]::WriteAllText($ini, $texte, [Text.Encoding]::Unicode)
  attrib +h +s "$ini" | Out-Null
  attrib +r "$Dossier" | Out-Null
  try { Start-Process -FilePath "ie4uinit.exe" -ArgumentList "-show" -WindowStyle Hidden } catch { }
  Ok "Dossier 'AI FILM STUDIO' pret sur le Bureau (raccourcis, mode d'emploi, icone)"
} elseif (-not $SansRaccourci) {
  $lnk = Join-Path $Bureau "AI FILM STUDIO.lnk"
  $sh = New-Object -ComObject WScript.Shell
  $s = $sh.CreateShortcut($lnk)
  $s.TargetPath = Join-Path $Projet "LANCER-STUDIO.bat"
  $s.WorkingDirectory = $Projet
  $s.Description = "AI FILM STUDIO"
  $s.Save()
  Ok "Raccourci 'AI FILM STUDIO' cree sur le Bureau"
}

Write-Host ""
Write-Host "  Studio pret." -ForegroundColor Green
Write-Host "   1. Ouvrez $Projet\.env.local et renseignez ANTHROPIC_API_KEY"
if ($Range) { Write-Host "   2. Dossier 'AI FILM STUDIO' du Bureau > 'Lancer AI FILM STUDIO'" } else { Write-Host "   2. Double-cliquez sur 'AI FILM STUDIO' (Bureau)" }
Write-Host "   3. Parametres > Connecter la cle API (open.higgsfield.ai/api-keys)"
Write-Host "   4. Pour depenser vraiment : STUDIO_PAID_GENERATION_ENABLED=true dans .env.local, puis relancer"
if ($Ancien) { Write-Host "   Le dossier decompresse ($Ancien) ne sert plus : tu peux le supprimer." -ForegroundColor DarkGray }
if ($Range) { Start-Process -FilePath "explorer.exe" -ArgumentList "`"$Dossier`"" }
Write-Host ""
