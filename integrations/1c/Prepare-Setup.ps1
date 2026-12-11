param(
    [Parameter(Mandatory = $true)]
    [string] $DestinationConfig
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$source = Join-Path $PSScriptRoot 'config'
$overlay = Join-Path $PSScriptRoot 'setup'
$moduleName = 'НастройкаОбменаОТПБ'
if (Test-Path -LiteralPath $DestinationConfig) {
    throw 'The setup copy requires a new destination directory.'
}

Copy-Item -LiteralPath $source -Destination $DestinationConfig -Recurse
$target = (Resolve-Path -LiteralPath $DestinationConfig).Path
$configuration = Join-Path $target 'Configuration.xml'
$document = [System.Xml.XmlDocument]::new()
$document.PreserveWhitespace = $true
$document.Load($configuration)
$namespace = 'http://v8.1c.ru/8.3/MDClasses'
$namespaces = [System.Xml.XmlNamespaceManager]::new($document.NameTable)
$namespaces.AddNamespace('md', $namespace)
$children = $document.SelectSingleNode('/md:MetaDataObject/md:Configuration/md:ChildObjects', $namespaces)
$lastCommonModule = $children.SelectSingleNode('md:CommonModule[last()]', $namespaces)
if (-not $lastCommonModule) {
    throw 'The exchange configuration is missing its common modules.'
}

$separator = $document.CreateWhitespace("`r`n`t`t`t")
$setupNode = $document.CreateElement('CommonModule', $namespace)
$setupNode.InnerText = $moduleName
[void] $children.InsertAfter($separator, $lastCommonModule)
[void] $children.InsertAfter($setupNode, $separator)
$document.Save($configuration)

$modulePath = Join-Path $target "CommonModules/$moduleName/Ext"
[void] (New-Item -Path $modulePath -ItemType Directory)
Copy-Item -LiteralPath (Join-Path $overlay "$moduleName.xml") -Destination (Join-Path $target "CommonModules/$moduleName.xml")
$utf8Bom = [System.Text.UTF8Encoding]::new($true)
$serverText = [System.IO.File]::ReadAllText((Join-Path $overlay 'ServerModule.bsl'))
[System.IO.File]::WriteAllText((Join-Path $modulePath 'Module.bsl'), $serverText, $utf8Bom)
$clientText = [System.IO.File]::ReadAllText((Join-Path $overlay 'ManagedApplicationModule.bsl'))
[System.IO.File]::WriteAllText((Join-Path $target 'Ext/ManagedApplicationModule.bsl'), $clientText, $utf8Bom)

Write-Output $target
