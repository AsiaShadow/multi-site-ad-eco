[CmdletBinding()]
param([ValidateSet('A','B')][string]$Side,[string]$Run='ws-ab-1230d',[ValidateSet('fresh','resume','deploy','stop','status','start','again','vc','inspect','reject','transfer')][string]$Mode='fresh')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$OutputEncoding=[Console]::OutputEncoding
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if($Run -notmatch '^ws-ab-[a-z0-9]{3,14}$'){throw 'Bad run directory'}
$top=Join-Path (Resolve-Path .runtime).Path $Run
$base=Join-Path $top $Side
$proof=Join-Path $top 'proof'
$dist=(Resolve-Path -LiteralPath 'releases\AdEco-Windows-Server-V4.0-Connect').Path
$apps=if($Side -eq 'A'){'ads'}else{'mall','news','reels'}
$entry=if($Side -eq 'A'){'ads'}else{'mall'}
[void][IO.Directory]::CreateDirectory($proof)
function Write-Evidence($message) {
  Add-Content -LiteralPath "$proof\$Side-actions.log" -Value ("$(Get-Date -Format o) $message") -Encoding UTF8
  Write-Host $message
}
if($Mode -eq 'fresh'){
 if(Test-Path -LiteralPath $base){throw "Already exists $Side"}
 [void][IO.Directory]::CreateDirectory($base)
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $checks=Get-Content -LiteralPath "$dist\SHA256SUMS.txt" -Encoding utf8
 foreach($id in $apps){
  $name="$id-v4.0-connect-windows-x64.zip"
  $file=Join-Path $dist $name
  $hash=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
  if("$hash  $name" -notin $checks){throw "Checksum $id"}
  [IO.Compression.ZipFile]::ExtractToDirectory($file,$base)
  Write-Evidence "PASS $id ZIP $hash"
 }
 if((Test-Path -LiteralPath "$base\AdEco-runtime") -or (Test-Path -LiteralPath "$base\AdEco-cache")){throw 'Unexpected dependency folder'}
 Write-Evidence "PASS $Side new folder, no installed tool and no archive"
}
if(!(Test-Path "$base\$entry\role.json")){throw 'missing installation'}
foreach($sub in 'temp','empty','home','home\AppData\Local','home\AppData\Roaming'){[void][IO.Directory]::CreateDirectory("$base\$sub")}
$env:TMP="$base\temp"
$env:TEMP=$env:TMP
$env:USERPROFILE="$base\home"
$env:LOCALAPPDATA="$base\home\AppData\Local"
$env:APPDATA="$base\home\AppData\Roaming"
$env:PATH="$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
$env:ProgramFiles="$base\empty"
$env:ProgramW6432=$env:ProgramFiles
$env:PSModulePath="$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
$env:ADECO_NO_PAUSE='1'
foreach($name in 'CATALINA_HOME','CATALINA_BASE','ECO_JDK','ECO_TOMCAT','ECO_MYSQL','JAVA_HOME','CLASSPATH','MYSQL_HOME','MYSQL_PWD','ECO_CONFIG','NODE_PATH','NODE_OPTIONS','JAVA_TOOL_OPTIONS','JDK_JAVA_OPTIONS','_JAVA_OPTIONS','npm_config_cache','ECO_BASE','ECO_KEY','NODE_EXTRA_CA_CERTS','NODE_TLS_REJECT_UNAUTHORIZED'){[Environment]::SetEnvironmentVariable($name,$null,'Process')}
foreach($name in 'java.exe','node.exe','mysqld.exe','javac.exe','npm.cmd'){if(Get-Command $name -CommandType Application -ErrorAction SilentlyContinue){throw "Contamination $name"}}
if(Test-Path -LiteralPath "$base\AdEco-cache"){throw 'Cache forbidden'}
if($Mode -eq 'vc'){
 $out="$base\temp\vc_redist.x64.exe"
 if(Test-Path -LiteralPath $out){throw 'VC test already performed'}
 & "$env:SystemRoot\System32\curl.exe" -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 20 --speed-limit 1024 --speed-time 90 --retry 2 --output $out 'https://aka.ms/vc14/vc_redist.x64.exe'
 if($LASTEXITCODE){throw 'VC download failed'}
 $sig=Get-AuthenticodeSignature -LiteralPath $out
 if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)'){throw 'VC signature'}
 Write-Evidence "PASS $Side separate Microsoft VC download signature $($sig.Status) bytes $((Get-Item $out).Length) SHA256 $((Get-FileHash $out).Hash); not installed"
 exit 0
}
if($Mode -in 'fresh','resume'){
 Write-Evidence "START $Side clean Windows PATH. Use original portable online bootstrap to exclude hardcoded host Tomcat."
 & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$base\$entry\windows\bootstrap.ps1" -Action prepare -Portable
 if($LASTEXITCODE){throw 'Online bootstrap failed'}
}
if($Mode -in 'fresh','resume','inspect'){
 $d=Get-Content -LiteralPath "$base\$entry\windows\dependencies.json" -Encoding UTF8 -Raw|ConvertFrom-Json
 $logs=Get-Content -LiteralPath "$base\$entry\private\setup.log" -Encoding UTF8
 foreach($tool in 'node','jdk','tomcat','mysql'){
   $id=$tool+'-'+$d.$tool.sha256.Substring(0,12)
   $archive="$base\AdEco-runtime\$id.zip"
   $h=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
   if($h -ne $d.$tool.sha256){throw "unexpected hash $id"}
   if(!($logs -match ("下载 "+$tool+"，"))){throw "missing download record $tool"}
   Write-Evidence "PASS $Side $tool freshly downloaded $((Get-Item $archive).Length) bytes $h"
 }
 exit 0
}

if($Mode -eq 'reject'){
 if($Side -ne 'B' -or (Test-Path -LiteralPath "$base\transfer")){throw 'Requires clean B'}
 $m="$base\mall"
 $tmp="$m\mall.join.json"
 if((Test-Path -LiteralPath $tmp) -or (Test-Path -LiteralPath "$m\private\state.json")){throw 'Not a clean test'}
 $cmd=(Get-ChildItem -LiteralPath $m -Filter '00*.cmd' -File)[0].FullName
 Push-Location -LiteralPath $m
 try{
  foreach($test in 'missing','wrong-site','wrong-host'){
   $expected='请先部署 ads'
   if($test -ne 'missing'){
    $record=Get-Content -LiteralPath "$top\A\ads\private\transfer\mall.join.json" -Encoding UTF8 -Raw|ConvertFrom-Json
    $record.key='a'*64
    if($test -eq 'wrong-site'){$record.site='news';$expected='连接文件与本站不匹配'}
    if($test -eq 'wrong-host'){$record.ads='https://localhost:18443';$expected='证书的 SAN 与地址不匹配'}
    [IO.File]::WriteAllText($tmp,($record|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
   }
   try {
    $output=& $cmd
    $rc=$LASTEXITCODE
   } finally {
    if($test -ne 'missing' -and (Test-Path -LiteralPath $tmp)){
     [IO.File]::Move($tmp,"$base\temp\$test-$([guid]::NewGuid()).json")
    }
   }
   if(!$rc -or !($output -match $expected) -or (Test-Path "$m\private\state.json") -or (Test-Path "$m\private\data\auto.cnf")){
     $output|Select-Object -Last 4|Write-Host
     throw "Expected rejection: $test"
   }
   Write-Evidence "PASS mall $test refused by 00 before installation"
  }
 } finally {Pop-Location}
 exit 0
}
if($Mode -eq 'transfer'){
 if($Side -ne 'B'){throw 'Only to B'}
 $src="$top\A\ads\private\transfer"
 if(Test-Path "$base\transfer"){throw 'Already transferred'}
 if(@(Get-ChildItem $src -File).Count -ne 3){throw 'Expected 3 transfer files'}
 [void][IO.Directory]::CreateDirectory("$base\transfer")
 foreach($id in $apps){
   $source="$src\$id.join.json"
   $cfg=Get-Content -LiteralPath $source -Encoding UTF8 -Raw|ConvertFrom-Json
   if($cfg.site -ne $id -or $cfg.ads -ne 'https://127.0.0.1:18443'){throw 'Wrong transfer'}
   Copy-Item -LiteralPath $source -Destination "$base\transfer\$id.join.json"
   if((Get-FileHash $source).Hash -ne (Get-FileHash "$base\transfer\$id.join.json").Hash){throw 'Transfer changed'}
   Write-Evidence "PASS $id copied only .join.json with Ads public certificate"
 }
 exit 0
}
$action=@{deploy='00';again='00';start='01';status='02';stop='03'}[$Mode]
if($Mode -eq 'stop'){$apps=@($apps);[array]::Reverse($apps)}
foreach($id in $apps){
 $root=Join-Path $base $id
 if($Mode -eq 'stop' -and !(Test-Path -LiteralPath "$root\private\state.json")){continue}
 if($Mode -eq 'deploy' -and (Test-Path -LiteralPath "$root\private\state.json")){throw "Use again for $id"}
 if($Mode -eq 'again'){$prev=(Get-FileHash "$root\private\state.json").Hash}
 $cmd=@(Get-ChildItem -LiteralPath $root -File -Filter "$action*.cmd")
 if($cmd.Count -ne 1){throw "Entry $id"}
 Push-Location -LiteralPath $root
 try{
  if($Mode -eq 'deploy' -and $Side -eq 'A'){
   @('127.0.0.1','localhost','18443','18444','18445','18446')| & $cmd[0].FullName
  }else{& $cmd[0].FullName}
  if($LASTEXITCODE){throw "$id $action failed"}
 }finally{Pop-Location}
 if($Mode -eq 'again' -and (Get-FileHash "$root\private\state.json").Hash -ne $prev){throw "State changed on repeat $id"}
 $s=Get-Content -LiteralPath "$root\private\state.json" -Raw -Encoding UTF8|ConvertFrom-Json
 if($s.bind -ne '127.0.0.1'){throw 'Not loopback'}
 $log=Get-Content -LiteralPath "$root\private\setup.log" -Encoding UTF8
 foreach($tool in 'node','jdk','tomcat','mysql'){
   $dir=Join-Path $base "AdEco-runtime\$tool-"
   $line=$log|Where-Object {$_ -match "  $tool  "}|Select-Object -Last 1
   if(!$line -or !$line.Contains($dir)){throw "Wrong $tool location for $id"}
 }
 Write-Evidence "PASS $id $Mode $action actual CMD, runtime from $Side, loopback HTTPS"
}