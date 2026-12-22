param(
  [string]$ArchivePath = ""
)

$ErrorActionPreference = "Stop"

function Get-StreamSha256Hex {
  param([Parameter(Mandatory = $true)][System.IO.Stream]$Stream)

  $sha256 = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = $sha256.ComputeHash($Stream)
    return ([System.BitConverter]::ToString($bytes)).Replace("-", "").ToLowerInvariant()
  }
  finally {
    $sha256.Dispose()
  }
}

$projectRoot = if ([string]::IsNullOrWhiteSpace($PSScriptRoot)) {
  (Get-Location).Path
} else {
  (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

if ([string]::IsNullOrWhiteSpace($ArchivePath)) {
  $latestGuide = Join-Path $projectRoot "artifacts/coze/LATEST-UPLOAD.md"
  if (-not (Test-Path -LiteralPath $latestGuide)) {
    throw "LATEST-UPLOAD.md does not exist; pass -ArchivePath explicitly"
  }
  $guideText = Get-Content -LiteralPath $latestGuide -Raw -Encoding UTF8
  $match = [regex]::Match($guideText, "zhiduoxing-coze-[0-9]{8}-[0-9]{6}\.zip")
  if (-not $match.Success) {
    throw "Unable to find the latest ZIP name in LATEST-UPLOAD.md"
  }
  $ArchivePath = Join-Path $projectRoot "artifacts/coze/$($match.Value)"
}

$resolvedArchive = (Resolve-Path -LiteralPath $ArchivePath).Path
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$stream = [System.IO.File]::OpenRead($resolvedArchive)
try {
  $archive = New-Object System.IO.Compression.ZipArchive(
    $stream,
    [System.IO.Compression.ZipArchiveMode]::Read,
    $false
  )
  try {
    $entries = @($archive.Entries)
    $entryByName = @{}
    $duplicates = @()
    foreach ($entry in $entries) {
      if ($entryByName.ContainsKey($entry.FullName)) {
        $duplicates += $entry.FullName
      } else {
        $entryByName[$entry.FullName] = $entry
      }
    }

    $requiredEntries = @(
      "package.json",
      "pnpm-lock.yaml",
      ".coze",
      ".cozeproj/scripts/deploy_build.sh",
      ".cozeproj/scripts/deploy_run.sh",
      "DELIVERY_MANIFEST.json",
      "DELIVERY_CHECKSUMS.sha256",
      "scripts/verify-coze-package.ps1"
    )
    $missing = @($requiredEntries | Where-Object { -not $entryByName.ContainsKey($_) })
    $requiredPatterns = @(
      @{ Label = "docs/00 delivery guide"; Pattern = "^docs/00-.*\.md$" },
      @{ Label = "docs/02 Coze deployment guide"; Pattern = "^docs/02-Coze.*\.md$" },
      @{ Label = "docs/03 business logic guide"; Pattern = "^docs/03-.*\.md$" }
    )
    foreach ($requiredPattern in $requiredPatterns) {
      if (-not ($entries | Where-Object { $_.FullName -match $requiredPattern.Pattern } | Select-Object -First 1)) {
        $missing += $requiredPattern.Label
      }
    }
    $forbiddenComponents = @(".env", ".env.local", ".git", ".next", "artifacts", "node_modules", "output")
    $unsafe = @($entries | Where-Object {
      $parts = $_.FullName -split "/"
      ($parts | Where-Object { $forbiddenComponents -contains $_ }).Count -gt 0 -or
        $_.FullName.Contains("\") -or $_.FullName.EndsWith(".log")
    } | ForEach-Object FullName)

    $checksumEntry = $entryByName["DELIVERY_CHECKSUMS.sha256"]
    $checksumStream = $checksumEntry.Open()
    try {
      $reader = New-Object System.IO.StreamReader($checksumStream, [System.Text.Encoding]::UTF8, $true)
      try { $checksumText = $reader.ReadToEnd() }
      finally { $reader.Dispose() }
    }
    finally { $checksumStream.Dispose() }

    $checksumFailures = @()
    $checkedFiles = 0
    foreach ($line in ($checksumText -split "`r?`n")) {
      $cleanLine = $line.Trim().TrimStart([char]0xFEFF)
      if (-not $cleanLine) { continue }
      $parts = $cleanLine -split "\s{2}", 2
      if ($parts.Count -ne 2 -or -not $entryByName.ContainsKey($parts[1])) {
        $checksumFailures += $cleanLine
        continue
      }
      $payloadStream = $entryByName[$parts[1]].Open()
      try { $actual = Get-StreamSha256Hex -Stream $payloadStream }
      finally { $payloadStream.Dispose() }
      if ($actual -ne $parts[0].ToLowerInvariant()) {
        $checksumFailures += $parts[1]
      }
      $checkedFiles += 1
    }

    $valid = $missing.Count -eq 0 -and $unsafe.Count -eq 0 -and $duplicates.Count -eq 0 -and $checksumFailures.Count -eq 0
    [pscustomobject]@{
      valid = $valid
      archive = $resolvedArchive
      entryCount = $entries.Count
      checksumFilesChecked = $checkedFiles
      missingRequiredEntries = $missing
      unsafeEntries = $unsafe
      duplicateEntries = $duplicates
      checksumFailures = $checksumFailures
    } | ConvertTo-Json -Depth 4

    if (-not $valid) { exit 1 }
  }
  finally { $archive.Dispose() }
}
finally { $stream.Dispose() }
