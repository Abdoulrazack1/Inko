# Ouvre la version portable, vérifie qu'elle garde tout chez elle, puis la
# déplace : une clé change de lettre d'un ordinateur à l'autre.
# RÉSERVÉ À LA CI : il arrête les processus d'Inko et regarde %APPDATA%.
param([Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Réservé à la CI : ce script arrête Inko.' }

$cle = Join-Path $env:RUNNER_TEMP 'cle usb'
$base = 'http://127.0.0.1:8088'
$ailleurs = "$env:APPDATA\Inko", "$env:APPDATA\app.inko.reader", "$env:LOCALAPPDATA\app.inko.reader"
$dossier = Join-Path $cle 'Inko'

function Ouvrir($ou) {
    Start-Process (Join-Path $ou 'inko.exe')
    foreach ($i in 1..90) {
        try { $s = Invoke-RestMethod "$base/api/health" -TimeoutSec 5; if ($s.ok) { return $s } } catch { }
        Start-Sleep 2
    }
    throw 'le serveur embarqué ne répond pas après trois minutes'
}
function Fermer($ou) {
    # Fermer la fenêtre quitte vraiment : sur une clé, rien ne doit rester ouvert.
    $p = Get-Process | Where-Object { $_.Path -eq (Join-Path $ou 'inko.exe') } | Select-Object -First 1
    if (-not $p) { throw 'Inko ne tourne pas' }
    if (-not $p.CloseMainWindow()) { throw 'la fenêtre ne se ferme pas' }
    foreach ($i in 1..40) { if (-not (Get-Process | Where-Object { $_.Path -like "$ou\*" })) { return }; Start-Sleep 1 }
    throw "un processus reste ouvert : $((Get-Process | Where-Object { $_.Path -like "$ou\*" }).Name -join ', ')"
}

try {
    $avant = @($ailleurs | Where-Object { Test-Path $_ })
    Expand-Archive $Zip $cle
    $un = Ouvrir $dossier
    if (-not $un.portable) { throw 'le serveur ne se sait pas portable' }
    Write-Host "  ok   ouverte : $($un | ConvertTo-Json -Compress)"
    if (-not (Test-Path "$dossier\Donnees\Inko\db\mysql")) { throw 'la base n''est pas dans Donnees' }
    if (-not (Test-Path "$dossier\Donnees\Fenetre")) { throw 'les données de la fenêtre ne sont pas dans Donnees' }
    Fermer $dossier
    Write-Host '  ok   fermée, aucun processus restant'
    $traces = @($ailleurs | Where-Object { (Test-Path $_) -and ($avant -notcontains $_) })
    if ($traces) { Get-ChildItem $traces -Recurse -Depth 2 | ForEach-Object { Write-Host "  $($_.FullName)" }; throw "traces laissées sur l'ordinateur : $($traces -join ', ')" }
    Write-Host '  ok   rien dans les dossiers de l''utilisateur'

    $deplace = Join-Path $cle 'Ailleurs'
    Rename-Item $dossier $deplace
    $deux = Ouvrir $deplace
    if ($deux.hubId -ne $un.hubId) { throw 'la bibliothèque n''a pas suivi le déplacement' }
    Fermer $deplace
    Write-Host '  ok   déplacée, même bibliothèque'
} catch {
    Write-Host "::error::$_"
    Get-ChildItem $cle -Recurse -Filter 'inko-tauri.log' -ErrorAction SilentlyContinue | ForEach-Object { Get-Content $_.FullName -Tail 60 }
    Get-Process | Where-Object { $_.Path -like "$cle\*" } | Stop-Process -Force
    exit 1
}
