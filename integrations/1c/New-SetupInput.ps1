param(
    [string] $TabNoForDemo1 = 'ОТПБ-ДЕМО-01',
    [string] $TabNoForDemo2 = 'ОТПБ-ДЕМО-02'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($TabNoForDemo1) -or [string]::IsNullOrWhiteSpace($TabNoForDemo2) -or
    $TabNoForDemo1 -eq $TabNoForDemo2 -or $TabNoForDemo1.Length -gt 20 -or $TabNoForDemo2.Length -gt 20 -or
    $TabNoForDemo1.Trim() -ne $TabNoForDemo1 -or $TabNoForDemo2.Trim() -ne $TabNoForDemo2) {
    throw 'Provide two distinct employee numbers of up to 20 characters without surrounding spaces.'
}

$key = Read-Host 'Enter the same ONE_C_EXCHANGE_TOKEN used in the local API environment' -AsSecureString
if ($key.Length -lt 32 -or $key.Length -gt 140) {
    throw 'The exchange token must contain 32 to 140 characters.'
}

$directory = Join-Path ([System.IO.Path]::GetTempPath()) ('ot-pb-1c-setup-' + [guid]::NewGuid().ToString('N'))
[void] (New-Item -Path $directory -ItemType Directory)
$inputPath = Join-Path $directory 'setup.json'
$nativeKey = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($key)
try {
    $token = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($nativeKey)
    if ($token.Trim() -ne $token) { throw 'The exchange token must have no surrounding spaces.' }
    $payload = @{ token = $token; tabNoForDemo1 = $TabNoForDemo1; tabNoForDemo2 = $TabNoForDemo2 }
    $jsonText = ConvertTo-Json -InputObject $payload -Compress
    [System.IO.File]::WriteAllText($inputPath, $jsonText, [System.Text.UTF8Encoding]::new($false))
}
finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($nativeKey)
    $key.Dispose()
}

Write-Output $inputPath
