# Regression for deployment log sharing on Windows. Only operates on disposable
# local pairs under .runtime. No site start, network connection or DB writes.
[CmdletBinding()]
param([Parameter(Mandatory)][ValidatePattern('^ws-ab-[a-z0-9]{3,14}$')][string]$Run)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$OutputEncoding=[Console]::OutputEncoding
$root=(Resolve-Path -LiteralPath "$PSScriptRoot\..\.runtime\$Run\A").Path
$dir="$root\ads"
$private="$dir\private"
$info=Get-Content -LiteralPath "$dir\paired-install.json" -Encoding UTF8 -Raw | ConvertFrom-Json
if($info.origins.ads -notmatch '^https://127\.0\.0\.1(:[0-9]+)?$' -or !(Test-Path -LiteralPath "$private\control.lock")){throw 'Use a previously prepared local QA pair'}
$batch=$info.batch
$info=$null
$exe="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$script="$dir\windows\bootstrap.ps1"
$log="$private\setup.log"
function Assert-Run($value,$label){
    if(!$value){throw "FAIL $label"}
    Write-Host "PASS $label"
}
function Get-FallbackNames{
    Get-ChildItem -LiteralPath $private -Filter 'setup-*.log' -File | Select-Object -ExpandProperty FullName
}
function Invoke-Prepare{
    & $exe -NoProfile -ExecutionPolicy Bypass -File $script -Action prepare -PairBatch $batch -Portable -Offline
}
function Get-LockedLog([string]$file,[string]$share){
    return [IO.File]::Open($file,'OpenOrCreate','ReadWrite',$share)
}
$before=@(Get-FallbackNames)
$hold=Get-LockedLog "$private\control.lock" 'None'
try{
    $output=Invoke-Prepare
    Assert-Run ($LASTEXITCODE -ne 0 -and ($output -match '本站已有操作正在执行')) 'same-site lock still blocks concurrent operations'
}finally{$hold.Dispose()}
$hold=Get-LockedLog $log 'ReadWrite'
try{
    $output=Invoke-Prepare
    Assert-Run ($LASTEXITCODE -eq 0 -and $hold.Length -gt 0 -and @(Get-FallbackNames).Count -eq $before.Count) 'shared reader/writer, main log retained'
}finally{$hold.Dispose()}
$hold=Get-LockedLog $log 'None'
try{
    $output=Invoke-Prepare
    $fallback=@(Get-FallbackNames|Where-Object {$_ -notin $before})
    Assert-Run ($LASTEXITCODE -eq 0 -and $fallback.Count -eq 1) 'exclusive log handle, one fallback'
    $text=Get-Content -LiteralPath $fallback[0] -Raw -Encoding UTF8
    Assert-Run ($text.Contains('[ads] prepare') -and $text.Contains('Verified ads') -and $text.Contains('完成')) 'both PowerShell and Node write the same UTF-8 fallback'
    $before=@(Get-FallbackNames)
    $env:ADECO_SETUP_LOG=$null
    $deps=Get-Content -LiteralPath "$dir\windows\dependencies.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    function Get-TestRuntime($id){return "$root\AdEco-runtime\$id-"+$deps.$id.sha256.Substring(0,12)}
    $env:ECO_JDK=Get-TestRuntime 'jdk'
    $env:ECO_MYSQL=Get-TestRuntime 'mysql'
    $env:ECO_TOMCAT=Get-TestRuntime 'tomcat'
    $node=Get-TestRuntime 'node'
    $output=& "$node\node.exe" "$dir\windows\server.mjs" prepare
    $fallback=@(Get-FallbackNames|Where-Object {$_ -notin $before})
    Assert-Run ($LASTEXITCODE -eq 0 -and $fallback.Count -eq 1 -and (Get-Content -LiteralPath $fallback[0] -Raw -Encoding UTF8).Contains('Verified ads')) 'lock first seen in Node, original log preserved'
    $output=& $exe -NoProfile -ExecutionPolicy Bypass -File $script -Action prepare -PairBatch ('0'*32) -Portable -Offline
    Assert-Run ($LASTEXITCODE -ne 0 -and ($output -match '配对编号或站点不一致')) 'real pairing error remains visible during log contention'
}finally{$hold.Dispose()}
$before=@(Get-FallbackNames)
$output=Invoke-Prepare
Assert-Run ($LASTEXITCODE -eq 0 -and @(Get-FallbackNames).Count -eq $before.Count -and (Get-Content $log -Raw -Encoding UTF8).Contains('Verified ads')) 'later commands return to main log'
