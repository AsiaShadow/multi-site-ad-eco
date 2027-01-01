# Local-only V3 -> V4 Windows upgrade regression. No real server settings accepted.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^ws-upgrade-v4-[0-9]{13}$')][string]$Name,
  [Parameter(Mandatory=$true)][ValidateSet('create','init','verify','freeze','stop','start','status','apply','rollback','check','stage','repeat','restart','A','B','smoke')][string]$Action,
  [ValidateSet('ads','mall','news','reels','all')][string]$Site='all',
  [ValidateSet('baseline','upgraded','restored','mixed')][string]$Phase='baseline'
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$OutputEncoding=[Console]::OutputEncoding
Set-Location -LiteralPath (Resolve-Path "$PSScriptRoot\..\..\..").Path
$dist=(Resolve-Path -LiteralPath 'releases\AdEco-Windows-Server').Path
$base=Join-Path (Resolve-Path -LiteralPath '.runtime').Path $Name
$env:ADECO_NO_PAUSE='1'
$env:PSModulePath="$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$sites='ads','mall','news','reels'
$ordered=if($Site -eq 'all'){$sites}else{@($Site)}
if($Action -eq 'rollback' -and $Site -eq 'all'){$ordered='reels','news','mall','ads'}
if($Action -eq 'create'){
  if(Test-Path -LiteralPath $base){throw 'Choose a new unique run number'}
  foreach($dll in @('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll')){
    if(!(Test-Path -LiteralPath "$env:SystemRoot\System32\$dll")){throw "Runtime missing: $dll"}
  }
  $listeners=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
  if($listeners | Where-Object {$_.Port -in @(27443,27444,27445,27446)}){throw 'A lab port is occupied'}
  if([IO.DriveInfo]::new([IO.Path]::GetPathRoot($base)).AvailableFreeSpace -lt 7GB){throw 'Insufficient disk space'}
  [void][IO.Directory]::CreateDirectory($base)
  [IO.File]::WriteAllText("$base\lab.txt",$Name)
}
if(!(Test-Path -LiteralPath "$base\lab.txt") -or [IO.File]::ReadAllText("$base\lab.txt") -ne $Name -or (Get-Item -LiteralPath $base).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)){throw 'Not our test directory'}
$env:TEMP=$base
Start-Transcript -Path "$base\$Action-$Site.log" -Append
$env:TMP=$base
function Invoke-LabEntry([string]$Id,[string]$Mode){
  $folder=Join-Path $base $Id
  if((Get-Item -LiteralPath $folder).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)){throw 'Invalid station directory'}
  if(Test-Path -LiteralPath "$folder\config.json"){
    $url=(Get-Content "$folder\config.json" -Raw -Encoding UTF8|ConvertFrom-Json).publicOrigin
    if($url -ne ('https://127.0.0.1:'+(27443+[array]::IndexOf($sites,$Id)))){throw 'Not our loopback deployment'}
  }
  Push-Location -LiteralPath $folder
  try{
    $entry=Get-ChildItem -LiteralPath $folder -File | Where-Object Name -like "$Mode*.cmd"
    if(@($entry).Count -ne 1){throw 'Missing entry'}
    if($Id -eq 'ads' -and $Mode -eq '00'){
      @('127.0.0.1','127.0.0.1','27443','27444','27445','27446') | & $entry.FullName
    }else{& $entry.FullName}
    if($LASTEXITCODE){throw "$Id $Mode failed"}
    Write-Host "PASS $Id $Mode"
  }finally{Pop-Location}
}
if($Action -eq 'create'){
  $checks=Get-Content -LiteralPath "$dist\SHA256SUMS.txt"
  foreach($id in $sites){
    $file="$id-v3.0-windows-x64.zip"
    $archive=Join-Path $dist $file
    $hash=(Get-FileHash -LiteralPath $archive).Hash.ToLower()
    if("$hash  $file" -notin $checks){throw "Checksum mismatch $file"}
    [IO.Compression.ZipFile]::ExtractToDirectory($archive,$base)
  }
  Copy-Item -LiteralPath "$dist\AdEco-cache" -Destination $base -Recurse
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$base\ads\windows\bootstrap.ps1" -Action prepare -Offline -Portable
  if($LASTEXITCODE){throw 'Offline install failed'}
}
if($Action -in 'create','init'){
  foreach($id in $ordered){
    Invoke-LabEntry $id '00'
    if($id -eq 'ads' -and !(Test-Path -LiteralPath "$base\transfer")){Copy-Item -LiteralPath "$base\ads\private\transfer" -Destination $base -Recurse}
    if($id -eq 'mall'){Copy-Item -LiteralPath "$base\mall\private\site-public.cer" -Destination "$base\ads\private\run\webapps\ads\WEB-INF\mall-public.cer"}
  }
}
if($Action -in 'stop','freeze'){
  $failures=@()
  foreach($id in @('reels','news','mall','ads')){
    if($id -notin $ordered -or ($Action -eq 'freeze' -and $id -eq 'ads')){continue}
    if(Test-Path -LiteralPath "$base\$id\private\state.json"){
      try{Invoke-LabEntry $id '03'}catch{$failures+=$id;Write-Warning $_}
    }
  }
  if($failures.Count){throw "Stop failed $failures"}
  if($Action -eq 'stop'){
    $expected=@()
    foreach($id in $ordered){
      if(!(Test-Path -LiteralPath "$base\$id\private\state.json")){continue}
      $state=Get-Content -LiteralPath "$base\$id\private\state.json" -Raw -Encoding UTF8|ConvertFrom-Json
      $expected+=@($state.shutdownPort,$state.config.mysqlPort,$state.config.port,([uri]$state.config.publicOrigin).Port)
    }
    for($i=0;$i -lt 20;$i++){
      $listeners=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
      $occupied=$listeners|Where-Object {$_.Port -in $expected}
      if(!$occupied){break}
      Start-Sleep -Milliseconds 500
    }
    if($occupied){throw 'A lab listener is still running'}
    Write-Host "PASS released $($expected.Count) lab ports"
  }
}
if($Action -in 'start','status'){
  foreach($id in $ordered){if($Action -eq 'start'){Invoke-LabEntry $id '01'}else{Invoke-LabEntry $id '02'}}
}
if($Action -eq 'verify'){
  & node "$PSScriptRoot\snapshot.mjs" $Name $Phase | Tee-Object -FilePath "$base\$Phase.log"
  if($LASTEXITCODE){throw "Snapshot check failed for $Phase"}
}
if($Action -eq 'restart'){
  foreach($id in $ordered){
    Invoke-LabEntry $id '03'
    Start-Sleep -Seconds 2
    Invoke-LabEntry $id '01'
    Invoke-LabEntry $id '02'
  }
}
if($Action -eq 'smoke'){
  if(!(Test-Path -LiteralPath "$base\baseline.json")){throw 'Baseline snapshot required'}
  & node tools/windows-smoke.mjs $base | Tee-Object -FilePath "$base\smoke-browser.log"
  if($LASTEXITCODE){throw 'Browser smoke test failed'}
}
if($Action -eq 'stage'){
  $upgradeDir=(Resolve-Path -LiteralPath 'releases\AdEco-Windows-Upgrade-V4.0-P0').Path
  $archive="$upgradeDir\upgrade-v4.zip"
  $hash=(Get-FileHash -LiteralPath $archive).Hash.ToLower()
  if("$hash  upgrade-v4.zip" -ne (Get-Content -LiteralPath "$upgradeDir\SHA256SUMS.txt" -Raw).Trim()){throw 'Upgrade package checksum mismatch'}
  $folder="$base\upgrade-v4"
  if(Test-Path -LiteralPath $folder){
    $previous=Get-Item -LiteralPath $folder
    if(!$previous.PSIsContainer -or $previous.FullName -ne $folder -or $previous.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)){throw 'Invalid upgrade package directory'}
    Rename-Item -LiteralPath $folder -NewName ('previous-upgrade-'+[DateTime]::UtcNow.Ticks)
  }
  [IO.Compression.ZipFile]::ExtractToDirectory($archive,$base)
  Write-Host "PASS staged upgrade-v4.zip $hash"
}
if($Action -in 'check','apply','rollback','repeat','A','B'){
  if(!(Test-Path -LiteralPath "$base\baseline.json")){throw 'Baseline snapshot required'}
  if((Get-Item -LiteralPath "$base\upgrade-v4").Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)){throw 'Invalid upgrade package directory'}
  foreach($id in $ordered){
    if((Get-Item -LiteralPath "$base\$id").Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)){throw 'Unexpected station directory'}
    $cfg=Get-Content -LiteralPath "$base\$id\config.json" -Raw -Encoding UTF8|ConvertFrom-Json
    if($cfg.publicOrigin -ne ('https://127.0.0.1:'+(27443+[array]::IndexOf($sites,$id))) -or $cfg.prefix -ne 'eco_v3_'){throw 'Unexpected test configuration'}
    if($Action -in 'A','B'){continue}
    $operation=$Action
    if($Action -eq 'repeat'){
      $operation='apply'
      $current="$base\$id\private\upgrade-v4\current.json"
      $hash=(Get-FileHash -LiteralPath $current).Hash
      if((Get-Content -LiteralPath $current -Raw -Encoding UTF8|ConvertFrom-Json).phase -ne 'active'){throw 'Active upgrade required'}
    }
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$base\upgrade-v4\upgrade.ps1" -Site $id -Action $operation
    if($LASTEXITCODE){throw "$Action $id failed"}
    if($Action -eq 'repeat' -and $hash -ne (Get-FileHash -LiteralPath $current).Hash){throw 'Repeated apply changed upgrade state'}
    Write-Host "PASS $Action $id"
  }
  if($Action -in 'A','B'){
    if($Site -ne 'all'){throw 'A/B commands always operate on full groups'}
    $command=if($Action -eq 'A'){'A_upgrade_ads.cmd'}else{'B_upgrade_sites.cmd'}
    & "$base\upgrade-v4\$command"
    if($LASTEXITCODE){throw "$Action group upgrade failed"}
    Write-Host "PASS $command"
  }
}
Stop-Transcript
