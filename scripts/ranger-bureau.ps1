# AI FILM STUDIO - range le studio dans un dossier "AI FILM STUDIO" sur le Bureau,
# avec des raccourcis clairs, le mode d'emploi et une icone.
# Lance par RANGER-SUR-LE-BUREAU.bat (depuis une copie dans %TEMP%, pour pouvoir deplacer le dossier).
param([Parameter(Mandatory = $true)][string]$Source)

$ErrorActionPreference = "Stop"
function Titre($t) { Write-Host ""; Write-Host "== $t" -ForegroundColor Yellow }
function Ok($t) { Write-Host "   OK  $t" -ForegroundColor Green }
function Info($t) { Write-Host "   $t" }

$Src = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
$Bureau = [Environment]::GetFolderPath("Desktop")
$Dossier = Join-Path $Bureau "AI FILM STUDIO"
$Prog = Join-Path $Dossier "programme"

Write-Host ""
Write-Host "  AI FILM STUDIO - rangement sur le Bureau" -ForegroundColor Cyan
Info "Programme actuel : $Src"
Info "Nouveau dossier  : $Dossier"

try {
  if ($Src -ne $Prog) {
    if (Test-Path -LiteralPath $Prog) { throw "Le dossier $Prog existe déjà : rien n'a été déplacé." }

    Titre "1/5  Arrêt du studio"
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Src "scripts\lancer.ps1") -Arreter | Out-Host
    # Fenêtres du lanceur (LANCER-STUDIO, RECOMPILER...) restées ouvertes : elles bloquent le déplacement.
    $moi = $PID
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
      Where-Object { $_.ProcessId -ne $moi -and $_.CommandLine -and $_.CommandLine.IndexOf($Src, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $_.Name -match '^(cmd|powershell|pwsh|node|conhost|python)\.exe$' -and $_.CommandLine -notmatch 'aifs-ranger-bureau' } |
      ForEach-Object { Info "Fermeture : $($_.Name) ($($_.ProcessId))"; Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 2

    Titre "2/5  Déplacement du programme"
    New-Item -ItemType Directory -Force -Path $Dossier | Out-Null
    $moved = $false
    for ($i = 0; $i -lt 6 -and -not $moved; $i++) {
      try { Move-Item -LiteralPath $Src -Destination $Prog -ErrorAction Stop; $moved = $true }
      catch { Info "Dossier encore utilisé, nouvel essai dans 3 s..."; Start-Sleep -Seconds 3 }
    }
    if (-not $moved) {
      $suspects = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($Src, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $_.ProcessId -ne $PID } |
        ForEach-Object { "$($_.Name) ($($_.ProcessId))" }
      if ($suspects) { Info ("Programmes qui citent ce dossier : " + ($suspects -join ", ")) }
      throw "Impossible de déplacer $Src : un programme l'utilise encore (VS Code, Blender ou Unreal ouvert sur un de ses fichiers, une fenêtre de l'Explorateur ou un terminal ouvert dedans). Ferme-le puis relance RANGER-SUR-LE-BUREAU.bat. Rien n'a été modifié."
    }
    Ok "Programme déplacé dans $Prog"

    Titre "3/5  Réinstallation des dépendances (nouveaux chemins)"
    Set-Location -LiteralPath $Prog
    if (Test-Path -LiteralPath (Join-Path $Prog "node_modules")) {
      # liens pnpm (jonctions) vers l'ancien chemin : on repart d'un node_modules propre
      Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "rmdir", "/s", "/q", "`"$Prog\node_modules`"" -Wait -NoNewWindow
    }
    pnpm install | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "pnpm install a échoué : relance RECOMPILER.bat dans le dossier programme." }
    Ok "Dépendances installées"

    Titre "4/5  Compilation"
    pnpm build | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "La compilation a échoué : relance RECOMPILER.bat dans le dossier programme." }
    Ok "Studio compilé"
  } else {
    Info "Le programme est déjà rangé : mise à jour des raccourcis seulement."
  }

  Titre "5/5  Raccourcis, mode d'emploi et icône"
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
  Ok "Raccourcis créés dans $Dossier"

  # Anciens raccourcis (Bureau ou dossier du programme) : on les fait pointer vers le nouvel emplacement
  $anciens = @(Get-ChildItem -LiteralPath $Prog -Filter "*.lnk" -File -ErrorAction SilentlyContinue)
  $surBureau = Join-Path $Bureau "AI FILM STUDIO.lnk"
  if (Test-Path -LiteralPath $surBureau) { $anciens += Get-Item -LiteralPath $surBureau }
  foreach ($f in $anciens) {
    $l = $sh.CreateShortcut($f.FullName)
    if ($l.TargetPath -and $l.TargetPath.StartsWith($Src, [StringComparison]::OrdinalIgnoreCase)) {
      $l.TargetPath = $Prog + $l.TargetPath.Substring($Src.Length)
      $l.WorkingDirectory = $Prog
      if (Test-Path -LiteralPath $ico) { $l.IconLocation = "$ico,0" }
      $l.Save()
      Ok "Raccourci mis à jour : $($f.Name)"
    }
  }

  # Icône du dossier
  $ini = Join-Path $Dossier "desktop.ini"
  if (Test-Path -LiteralPath $ini) { attrib -h -s -r "$ini" | Out-Null }
  $texte = "[.ShellClassInfo]`r`nIconResource=programme\public\studio.ico,0`r`nInfoTip=AI FILM STUDIO - studio de courts-métrages IA`r`n"
  [IO.File]::WriteAllText($ini, $texte, [Text.Encoding]::Unicode)
  attrib +h +s "$ini" | Out-Null
  attrib +r "$Dossier" | Out-Null
  try { Start-Process -FilePath "ie4uinit.exe" -ArgumentList "-show" -WindowStyle Hidden } catch { }
  Ok "Icône du dossier posée"

  Write-Host ""
  Write-Host "  Terminé ! Le dossier « AI FILM STUDIO » est sur ton Bureau." -ForegroundColor Green
  Write-Host "  Le studio redémarre..." -ForegroundColor Green
  Start-Process -FilePath (Join-Path $Prog "LANCER-STUDIO.bat") -WorkingDirectory $Prog
  Start-Process -FilePath "explorer.exe" -ArgumentList "`"$Dossier`""
} catch {
  Write-Host ""
  Write-Host "  ERREUR : $($_.Exception.Message)" -ForegroundColor Red
}
Write-Host ""
Read-Host "  Appuie sur Entrée pour fermer cette fenêtre" | Out-Null
