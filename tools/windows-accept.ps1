# Local-only Windows packaging acceptance. All state is isolated under .runtime.
[CmdletBinding()]
param([switch]$Portable,[string]$PackageDirectory='releases\AdEco-Windows-Server',[switch]$LoginOnly,[switch]$V4,[switch]$Connect,[string]$CacheDirectory)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if($Connect){
    $V4=$true
    if(!$PSBoundParameters.ContainsKey('PackageDirectory')){$PackageDirectory='releases\AdEco-Windows-Server-V4.0-Connect'}
}
$dist=(Resolve-Path -LiteralPath $PackageDirectory).Path
$base=Join-Path (Resolve-Path -LiteralPath '.runtime').Path ('ws-服务器 验收-'+(Get-Date -Format yyyyMMddHHmmss))
[void][IO.Directory]::CreateDirectory($base)
Write-Host $base
$env:ADECO_NO_PAUSE='1'
$env:PSModulePath="$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$sites='ads','mall','news','reels'
function Invoke-Entry($site,$action,[switch]$First,[switch]$NoJoin){
    $apps=Get-ChildItem -LiteralPath (Join-Path $base $site) -File | Where-Object Name -like "$action*.cmd"
    if(@($apps).Count -ne 1){throw 'Missing entry'}
    Push-Location -LiteralPath "$base\$site"
    try{
        if($First){
            $ports=if($V4){'18443','18444','18445','18446'}else{'25443','25444','25445','25446'}
            @('127.0.0.1','127.0.0.1') + $ports | & $apps.FullName
        }else{
            & $apps.FullName
        }
        $status=$LASTEXITCODE
        if($NoJoin){
            if(!$status -or (Test-Path "$base\mall\private\state.json")){throw 'Expected missing join rejection'}
        }elseif($status){
            throw "$site $action failed"
        }
        Write-Host "PASS $site $action" $(if($NoJoin){'missing join rejected'})
    }finally{Pop-Location}
}
function Check-LoginAndLinks {
    node tools/windows-smoke.mjs "$base"
    if($LASTEXITCODE){throw 'API or browser smoke failed'}
}
$checks=Get-Content -LiteralPath "$dist\SHA256SUMS.txt"
foreach($site in $sites){
    $name=if($Connect){"$site-v4.0-connect-windows-x64.zip"}elseif($V4){"$site-v4.0-p0-windows-x64.zip"}else{"$site-v3.0-windows-x64.zip"}
    $archive=Join-Path $dist $name
    $hash=(Get-FileHash -LiteralPath $archive).Hash.ToLower()
    if("$hash  $name" -notin $checks){throw "Checksum mismatch $name"}
    [IO.Compression.ZipFile]::ExtractToDirectory($archive,$base)
}
if($Portable){
    if(!$CacheDirectory){$CacheDirectory="$dist\AdEco-cache"}
    Copy-Item -LiteralPath $CacheDirectory -Destination "$base\AdEco-cache" -Recurse
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$base\ads\windows\bootstrap.ps1" -Action prepare -Offline -Portable
    if($LASTEXITCODE){throw 'Offline install failed'}
}
$attempted=@()
try{
    Invoke-Entry mall '00' -NoJoin
    $attempted+='ads'
    Invoke-Entry ads '00' -First
    Copy-Item -LiteralPath "$base\ads\private\transfer" -Destination $base -Recurse
    foreach($site in 'mall','news','reels'){
        $attempted+=$site
        Invoke-Entry $site '00'
    }
    Copy-Item -LiteralPath "$base\mall\private\site-public.cer" -Destination "$base\ads\private\run\webapps\ads\WEB-INF\mall-public.cer"
    $prior=@{}
    foreach($site in $sites){
        $prior[$site]=(Get-FileHash -LiteralPath "$base\$site\private\state.json").Hash
        Invoke-Entry $site '02'
    }
    Check-LoginAndLinks
    if($LoginOnly){
        Write-Host 'PASS clean install, manual login, browser checks and links'
        return
    }
    foreach($site in 'reels','news','mall','ads'){Invoke-Entry $site '03'}
    foreach($site in $sites){
        Invoke-Entry $site '01'
        Invoke-Entry $site '00'
        if((Get-FileHash -LiteralPath "$base\$site\private\state.json").Hash -ne $prior[$site]){throw "Config changed $site"}
    }
    Check-LoginAndLinks
}finally{
    [array]::Reverse($attempted)
    $failures=@()
    foreach($site in $attempted){
        if(Test-Path -LiteralPath "$base\$site\private\state.json"){
            try{Invoke-Entry $site '03'}catch{$failures+=$site;Write-Warning $_}
        }
    }
    if($failures.Count){throw "Stop failed $failures"}
}
Write-Host 'PASS Windows four-package installation, status, login, browser, restart, idempotence and shutdown'
