param(
  [string]$OutputDirectory = "artifacts/coze"
)

$ErrorActionPreference = "Stop"

function Get-Sha256Hex {
  param([Parameter(Mandatory = $true)][string]$LiteralPath)

  $stream = [System.IO.File]::OpenRead($LiteralPath)
  try {
    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    try {
      $bytes = $sha256.ComputeHash($stream)
      return ([System.BitConverter]::ToString($bytes)).Replace("-", "").ToLowerInvariant()
    }
    finally {
      $sha256.Dispose()
    }
  }
  finally {
    $stream.Dispose()
  }
}

$projectRoot = if ([string]::IsNullOrWhiteSpace($PSScriptRoot)) {
  (Get-Location).Path
} else {
  (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}
$outputRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputDirectory))
$artifactsRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot "artifacts"))
if (-not $outputRoot.StartsWith($artifactsRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "OutputDirectory must stay inside $artifactsRoot"
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$packageName = "zhiduoxing-coze-$timestamp"
$stageRoot = Join-Path ([System.IO.Path]::GetTempPath()) $packageName
$zipPath = Join-Path $outputRoot "$packageName.zip"
$tarPath = Join-Path $outputRoot "$packageName.tar.gz"
$uploadGuidePath = Join-Path $outputRoot "LATEST-UPLOAD.md"

$requiredPaths = @(
  ".coze",
  ".cozeproj",
  "app",
  "db",
  "docs",
  "domain",
  "public",
  "scripts",
  "server",
  "specs",
  "tests",
  ".env.example",
  "AGENTS.md",
  "Dockerfile",
  "README.md",
  "COZE_DEPLOY.md",
  "docker-compose.local-db.yml",
  "eslint.config.mjs",
  "next.config.ts",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "postcss.config.mjs",
  "tsconfig.json",
  "ui.md"
)

$missing = @($requiredPaths | Where-Object { -not (Test-Path -LiteralPath (Join-Path $projectRoot $_)) })
if ($missing.Count -gt 0) {
  throw "Missing required package paths: $($missing -join ', ')"
}

New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
if (Test-Path -LiteralPath $stageRoot) {
  $resolvedStage = [System.IO.Path]::GetFullPath($stageRoot)
  $resolvedTemp = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
  if (-not $resolvedStage.StartsWith($resolvedTemp, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to clean staging path outside the temporary directory"
  }
  Remove-Item -LiteralPath $resolvedStage -Recurse -Force
}
New-Item -ItemType Directory -Path $stageRoot | Out-Null

try {
  foreach ($relativePath in $requiredPaths) {
    $source = Join-Path $projectRoot $relativePath
    $target = Join-Path $stageRoot $relativePath
    $targetParent = Split-Path -Parent $target
    New-Item -ItemType Directory -Path $targetParent -Force | Out-Null
    Copy-Item -LiteralPath $source -Destination $target -Recurse -Force
  }

  Get-ChildItem -LiteralPath $stageRoot -File -Recurse -Force -Filter "*.log" |
    Remove-Item -Force

  $forbiddenComponents = @(".env", ".env.local", ".git", ".next", "artifacts", "node_modules", "output")
  $unsafeEntries = @(Get-ChildItem -LiteralPath $stageRoot -Recurse -Force | Where-Object {
    $relative = $_.FullName.Substring($stageRoot.Length).TrimStart("\", "/")
    $components = $relative -split "[\\/]"
    ($components | Where-Object { $forbiddenComponents -contains $_ }).Count -gt 0 -or
      (-not $_.PSIsContainer -and $_.Extension -eq ".log")
  })
  if ($unsafeEntries.Count -gt 0) {
    $unsafeNames = @($unsafeEntries | ForEach-Object {
      $_.FullName.Substring($stageRoot.Length).TrimStart("\", "/")
    })
    throw "Forbidden paths entered the staging directory: $($unsafeNames -join ', ')"
  }

  $payloadFiles = @(Get-ChildItem -LiteralPath $stageRoot -File -Recurse -Force | Sort-Object FullName)
  $payloadEntries = @($payloadFiles | ForEach-Object {
    $relativePath = $_.FullName.Substring($stageRoot.Length).TrimStart("\", "/").Replace("\", "/")
    [ordered]@{
      path = $relativePath
      bytes = $_.Length
      sha256 = Get-Sha256Hex -LiteralPath $_.FullName
    }
  })
  $manifest = [ordered]@{
    package = $packageName
    generatedAt = (Get-Date).ToUniversalTime().ToString("o")
    runtime = "Node.js 24"
    packageManager = "pnpm 11.19.0"
    uploadFile = "$packageName.zip"
    entryDocuments = @(
      "docs/00-交付包使用说明.md",
      "docs/01-项目说明.md",
      "docs/02-Coze部署操作手册.md",
      "docs/03-业务逻辑与二次开发指南.md",
      "docs/04-Coze直接修改提示词.md",
      "docs/05-教师完整教学包操作手册.md"
    )
    payloadFileCount = $payloadEntries.Count
    payloadBytes = ($payloadFiles | Measure-Object -Property Length -Sum).Sum
    files = $payloadEntries
  }
  $manifestPath = Join-Path $stageRoot "DELIVERY_MANIFEST.json"
  $manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

  $checksumFiles = @(Get-ChildItem -LiteralPath $stageRoot -File -Recurse -Force | Sort-Object FullName)
  $checksumLines = @($checksumFiles | ForEach-Object {
    $relativePath = $_.FullName.Substring($stageRoot.Length).TrimStart("\", "/").Replace("\", "/")
    $hash = Get-Sha256Hex -LiteralPath $_.FullName
    "$hash  $relativePath"
  })
  $checksumLines | Set-Content -LiteralPath (Join-Path $stageRoot "DELIVERY_CHECKSUMS.sha256") -Encoding UTF8

  foreach ($archivePath in @($zipPath, $tarPath)) {
    if (Test-Path -LiteralPath $archivePath) {
      Remove-Item -LiteralPath $archivePath -Force
    }
  }

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zipStream = [System.IO.File]::Open($zipPath, [System.IO.FileMode]::CreateNew)
  try {
    $zipArchiveWriter = New-Object System.IO.Compression.ZipArchive(
      $zipStream,
      [System.IO.Compression.ZipArchiveMode]::Create,
      $false
    )
    try {
      foreach ($sourceFile in (Get-ChildItem -LiteralPath $stageRoot -File -Recurse -Force | Sort-Object FullName)) {
        $entryName = $sourceFile.FullName.Substring($stageRoot.Length).TrimStart("\", "/").Replace("\", "/")
        $entry = $zipArchiveWriter.CreateEntry($entryName, [System.IO.Compression.CompressionLevel]::Optimal)
        $entryStream = $entry.Open()
        $sourceStream = [System.IO.File]::OpenRead($sourceFile.FullName)
        try {
          $sourceStream.CopyTo($entryStream)
        }
        finally {
          $sourceStream.Dispose()
          $entryStream.Dispose()
        }
      }
    }
    finally {
      $zipArchiveWriter.Dispose()
    }
  }
  finally {
    $zipStream.Dispose()
  }

  & tar.exe -czf $tarPath -C $stageRoot .
  if ($LASTEXITCODE -ne 0) {
    throw "tar failed with exit code $LASTEXITCODE"
  }

  $zipArchive = Get-Item -LiteralPath $zipPath
  $tarArchive = Get-Item -LiteralPath $tarPath
  $zipHash = Get-Sha256Hex -LiteralPath $zipPath
  $tarHash = Get-Sha256Hex -LiteralPath $tarPath
  @(
    "# 智多星最新 Coze 上传包",
    "",
    "- 优先上传：$($zipArchive.Name)",
    "- 文件大小：$($zipArchive.Length) bytes",
    "- SHA-256：$zipHash",
    "- 备用归档：$($tarArchive.Name)",
    "- 备用归档 SHA-256：$tarHash",
    "",
    "上传和部署步骤见压缩包内 docs/00-交付包使用说明.md 与 docs/02-Coze部署操作手册.md。"
  ) -join [System.Environment]::NewLine |
    Set-Content -LiteralPath $uploadGuidePath -Encoding UTF8

  [pscustomobject]@{
    package = $packageName
    zip = [ordered]@{
      path = $zipArchive.FullName
      bytes = $zipArchive.Length
      sha256 = $zipHash
    }
    tarGz = [ordered]@{
      path = $tarArchive.FullName
      bytes = $tarArchive.Length
      sha256 = $tarHash
    }
    uploadGuide = $uploadGuidePath
    payloadFileCount = $payloadEntries.Count
    payloadBytes = $manifest.payloadBytes
    createdAt = $zipArchive.LastWriteTime.ToString("s")
  } | ConvertTo-Json -Depth 4 -Compress
}
finally {
  if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
}
