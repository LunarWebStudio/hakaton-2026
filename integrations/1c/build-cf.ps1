[CmdletBinding()]
param(
    [string] $Platform,
    [string] $OutputPath = (Join-Path $PSScriptRoot 'OT-PB-Demo.cf')
)

$ErrorActionPreference = 'Stop'

function Find-Designer {
    if ($Platform) {
        $candidate = Get-Item -LiteralPath $Platform
        if ($candidate.PSIsContainer -or $candidate.Extension -ne '.exe') {
            throw 'Pass the path to 1cv8.exe or 1cv8t.exe in -Platform.'
        }
        return $candidate.FullName
    }

    $fromPath = Get-Command '1cv8.exe', '1cv8t.exe' -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($fromPath) { return $fromPath.Source }

    $programFiles = @($env:ProgramW6432, $env:ProgramFiles, ${env:ProgramFiles(x86)}) |
        Where-Object { $_ } | Select-Object -Unique
    $installations = foreach ($directory in $programFiles) {
        foreach ($product in @('1cv8', '1cv8t')) {
            $root = Join-Path $directory $product
            if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
            Get-ChildItem -LiteralPath $root -Directory | ForEach-Object {
                $executable = Join-Path $_.FullName "bin/$product.exe"
                if ($_.Name -match '^\d+\.\d+\.\d+\.\d+$' -and (Test-Path -LiteralPath $executable -PathType Leaf)) {
                    [pscustomobject]@{ Version = [version] $_.Name; Path = $executable }
                }
            }
        }
    }
    $newest = $installations | Sort-Object Version -Descending | Select-Object -First 1
    if ($newest) { return $newest.Path }

    throw '1C:Enterprise Designer (1cv8.exe or 1cv8t.exe) was not found. Install the platform or specify -Platform.'
}

function Invoke-Designer([string] $Step, [string] $Arguments, [string] $Log) {
    Write-Host $Step
    $commandLine = '{0} /Out "{1}"' -f $Arguments, $Log
    $process = Start-Process -FilePath $designer -ArgumentList $commandLine -WorkingDirectory $scratch `
        -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) {
        if (Test-Path -LiteralPath $Log -PathType Leaf) { Get-Content -LiteralPath $Log | Write-Host }
        throw "1C returned exit code $($process.ExitCode). See $Log."
    }
}

$designer = Find-Designer
$configDirectory = Join-Path $PSScriptRoot 'config'
if (-not (Test-Path -LiteralPath (Join-Path $configDirectory 'Configuration.xml') -PathType Leaf)) {
    throw "Configuration.xml is missing from $configDirectory. Extract the complete package."
}

$outputFile = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
if ([System.IO.Path]::GetExtension($outputFile) -ne '.cf') { throw 'OutputPath must have a .cf extension.' }
if (Test-Path -LiteralPath $outputFile) { throw "The output already exists: $outputFile. Choose a new -OutputPath." }
if (-not (Test-Path -LiteralPath (Split-Path -Parent $outputFile) -PathType Container)) {
    throw "The output directory does not exist: $(Split-Path -Parent $outputFile)."
}

$scratch = Join-Path ([System.IO.Path]::GetTempPath()) ('ot-pb-1c-' + [guid]::NewGuid().ToString('N'))
$base = Join-Path $scratch 'base'
$stagedFile = Join-Path $scratch 'package.cf'
[void] (New-Item -ItemType Directory -Path $scratch)
[void] (New-Item -ItemType Directory -Path $base)
Write-Host "Temporary infobase and logs: $scratch"

# 1C expects literal quotes inside File="..." and parses this raw command line itself.
Invoke-Designer 'Creating an empty file infobase...' ('CREATEINFOBASE File="{0}" /DisableStartupDialogs' -f $base) (Join-Path $scratch '01-create.log')
$databaseFile = Join-Path $base '1Cv8.1CD'
if (-not (Test-Path -LiteralPath $databaseFile -PathType Leaf) -or (Get-Item -LiteralPath $databaseFile).Length -eq 0) {
    throw "1C did not create an infobase. See $scratch."
}

$connection = 'DESIGNER /F "{0}" /DisableStartupDialogs /DisableStartupMessages' -f $base
Invoke-Designer 'Loading configuration XML...' ('{0} /LoadConfigFromFiles "{1}"' -f $connection, $configDirectory) (Join-Path $scratch '02-load.log')
Invoke-Designer 'Applying the configuration to the infobase...' ('{0} /UpdateDBCfg' -f $connection) (Join-Path $scratch '03-update.log')
Invoke-Designer 'Exporting the configuration file...' ('{0} /DumpCfg "{1}"' -f $connection, $stagedFile) (Join-Path $scratch '04-export.log')

if (-not (Test-Path -LiteralPath $stagedFile -PathType Leaf) -or (Get-Item -LiteralPath $stagedFile).Length -eq 0) {
    throw "1C did not produce a non-empty .cf file. See $scratch."
}

[System.IO.File]::Move($stagedFile, $outputFile)
Write-Output "Configuration exported to $outputFile"
