[CmdletBinding()]
param([Parameter(Mandatory=$true)][string] $Platform)
$ErrorActionPreference = 'Stop'
$testDirectory = Join-Path ([IO.Path]::GetTempPath()) ('otpb-http-test-' + [guid]::NewGuid().ToString('N'))
$staged = Join-Path $testDirectory 'config'
$base = Join-Path $testDirectory 'base'
New-Item -ItemType Directory -Path $testDirectory,$base | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'config') -Destination $staged -Recurse
$utf8 = [Text.UTF8Encoding]::new($false)
$moduleName = 'ТестHTTPСервиса'
$moduleDirectory = Join-Path $staged "CommonModules/$moduleName/Ext"
New-Item -ItemType Directory -Path $moduleDirectory -Force | Out-Null
$metadata = [IO.File]::ReadAllText((Join-Path $staged 'CommonModules/ОбменСКабинетом.xml')).Replace('ОбменСКабинетом',$moduleName)
$metadata = [regex]::Replace($metadata, 'uuid="[^"]+"', ('uuid="'+[guid]::NewGuid().ToString()+'"'))
[IO.File]::WriteAllText((Join-Path $staged "CommonModules/$moduleName.xml"),$metadata,$utf8)
$module = [IO.File]::ReadAllText((Join-Path $staged 'HTTPServices/КабинетОТПБ/Ext/Module.bsl'))
$module += "`n" + [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'tests/HttpServiceTests.bsl'))
[IO.File]::WriteAllText((Join-Path $moduleDirectory 'Module.bsl'),$module,$utf8)
$configFile = Join-Path $staged 'Configuration.xml'
$config = [IO.File]::ReadAllText($configFile).Replace('<CommonModule>ОбменСКабинетом</CommonModule>', ('<CommonModule>ОбменСКабинетом</CommonModule><CommonModule>'+$moduleName+'</CommonModule>'))
[IO.File]::WriteAllText($configFile,$config,$utf8)
$report = Join-Path $testDirectory 'result.txt'
$startup = @"
Процедура ПриНачалеРаботыСистемы()
 ТестHTTPСервиса.ЗапуститьТесты("$report");
 ЗавершитьРаботуСистемы(Ложь);
КонецПроцедуры
"@
[IO.File]::WriteAllText((Join-Path $staged 'Ext/ManagedApplicationModule.bsl'),$startup,$utf8)
function Invoke-Platform([string] $Arguments, [string] $Step) {
 $log = Join-Path $testDirectory "$Step.log"
 $process = Start-Process -FilePath $Platform -ArgumentList ($Arguments+' /DisableStartupDialogs /Out "'+$log+'"') -WindowStyle Hidden -PassThru -Wait
 if ($process.ExitCode -ne 0) { Get-Content $log; throw "1C failed at $Step, logs: $testDirectory" }
}
Invoke-Platform ('CREATEINFOBASE File="'+$base+'"') 'create'
Invoke-Platform ('DESIGNER /F "'+$base+'" /LoadConfigFromFiles "'+$staged+'"') 'load'
Invoke-Platform ('DESIGNER /F "'+$base+'" /UpdateDBCfg') 'update'
Invoke-Platform ('DESIGNER /F "'+$base+'" /CheckConfig -Server -ThinClient -WebClient') 'check'
Invoke-Platform ('ENTERPRISE /F "'+$base+'" /DisableStartupMessages') 'test'
if (-not (Test-Path -LiteralPath $report)) { throw "Test report missing: $testDirectory" }
$result = [IO.File]::ReadAllText($report)
Write-Output $result
Write-Output "Logs: $testDirectory"
if (-not $result.StartsWith('PASS:')) { throw 'Native 1C HTTP service tests failed.' }
