# Installe Inko, le démarre, vérifie qu'il répond, puis le désinstalle.
# RÉSERVÉ À LA CI : sur un PC où Inko est installé, il remplacerait puis
# retirerait la vraie application. Le script refuse donc de tourner ailleurs.
param([Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Réservé à la CI : ce script désinstalle Inko.' }

$dossier = Join-Path $env:LOCALAPPDATA 'Inko'
$journal = Join-Path $env:TEMP 'inko-tauri.log'
$base = 'http://127.0.0.1:8088'

try {
    Start-Process $Setup -ArgumentList '/S' -Wait
    $exe = Get-ChildItem $dossier -Filter '*.exe' | Where-Object Name -match '^inko' | Select-Object -First 1
    if (-not $exe) { throw "application absente de $dossier" }
    Write-Host "  ok   installée : $($exe.FullName)"

    # PLT-06 / PLT-07 : les liens inko:// et les fichiers CBZ/EPUB mènent à Inko.
    $commande = (Get-ItemProperty 'HKCU:\Software\Classes\inko\shell\open\command' -ErrorAction SilentlyContinue).'(default)'
    if ($commande -notlike "*$($exe.Name)*%1*") { throw "lien inko:// non enregistré ($commande)" }
    foreach ($ext in '.cbz', '.epub') {
        if (-not (Test-Path "HKCU:\Software\Classes\$ext")) { throw "association $ext absente" }
    }
    Write-Host '  ok   liens inko:// et fichiers CBZ, EPUB associés'

    Start-Process $exe.FullName
    $sante = $null
    foreach ($i in 1..90) {
        try { $sante = Invoke-RestMethod "$base/api/health" -TimeoutSec 5; if ($sante.ok) { break } } catch { }
        Start-Sleep 2
    }
    if (-not $sante.ok) { throw 'le serveur embarqué ne répond pas après trois minutes' }
    Write-Host "  ok   démarrée : $($sante | ConvertTo-Json -Compress)"

    if ((Invoke-WebRequest "$base/accueil.html" -TimeoutSec 20).StatusCode -ne 200) { throw 'accueil.html ne s''ouvre pas' }
    $sources = @((Invoke-WebRequest "$base/api/sources" -TimeoutSec 30).Content | ConvertFrom-Json | ForEach-Object { $_ })
    if ($sources.Count -lt 5) { throw "seulement $($sources.Count) source(s) chargée(s)" }
    Write-Host "  ok   $($sources.Count) sources chargées"

    # La base livrée est MariaDB : une requête propre à MySQL y bloque le schéma.
    $lignes = Get-Content $journal
    if ($lignes -match 'migration échouée|PAS À JOUR|ER_PARSE_ERROR') { throw 'le schéma de la base embarquée n''est pas à jour' }
    if (-not ($lignes -match '\[migrate\]')) { throw 'aucune trace des migrations dans le journal' }
    Write-Host '  ok   schéma à jour sur la base embarquée'

    $licences = (Invoke-WebRequest "$base/assets/licences.txt" -TimeoutSec 20).Content
    foreach ($mot in 'MariaDB', 'GNU GENERAL PUBLIC LICENSE', 'express', 'tauri') {
        if ($licences -notmatch [regex]::Escape($mot)) { throw "licences.txt ne cite pas « $mot »" }
    }
    Write-Host "  ok   licences : $([regex]::Matches($licences, '(?m)^• ').Count) composants"

    Start-Process (Join-Path $dossier 'uninstall.exe') -ArgumentList '/S' -Wait
    foreach ($i in 1..30) { if (-not (Test-Path $exe.FullName)) { break }; Start-Sleep 1 }
    if (Test-Path $exe.FullName) { throw 'l''application est encore là après désinstallation' }
    if (Get-Process | Where-Object { $_.Path -like "$dossier\*" }) { throw 'un processus d''Inko survit à la désinstallation' }
    if (Test-Path 'HKCU:\Software\Classes\inko') { throw 'le lien inko:// survit à la désinstallation' }
    Write-Host '  ok   désinstallée, aucun processus restant'
} catch {
    Write-Host "::error::$_"
    if (Test-Path $journal) { Get-Content $journal -Tail 60 }
    exit 1
}
