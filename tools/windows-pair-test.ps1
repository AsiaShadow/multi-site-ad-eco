[CmdletBinding()]
param([ValidateSet('A','B')][string]$Side,[string]$Run='ws-ab-pair02',[ValidateSet('fresh','deploy','stop','status','start','again','inspect')][string]$Mode='fresh')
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
 if(Test-Path -LiteralPath $base){throw 'already exists'}
 $set=@(Get-ChildItem -LiteralPath $top -Directory -Filter '专用部署包-*')
 if($set.Count -ne 1){throw 'expected one batch'}
 $set=$set[0].FullName
 $zip="$set\$Side.zip"
 $hash=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
 if("$hash  $Side.zip" -notin (Get-Content -LiteralPath "$set\SHA256SUMS.txt" -Encoding UTF8)){throw 'bad zip'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 [IO.Compression.ZipFile]::ExtractToDirectory($zip,$base)
 foreach($id in $apps){
   $cfg=Get-Content -LiteralPath "$base\$id\paired-install.json" -Encoding UTF8 -Raw|ConvertFrom-Json
   $addr=if($id -eq 'ads'){$cfg.origins.ads}else{$cfg.join.publicOrigin}
   if($addr -ne (@{ads='https://127.0.0.1:18443';mall='https://localhost:18444';news='https://localhost:18445';reels='https://localhost:18446'}[$id])){throw 'local rehearsal only'}
 }
 if((Test-Path -LiteralPath "$base\AdEco-runtime") -or (Test-Path -LiteralPath "$base\AdEco-cache") -or (Test-Path -LiteralPath "$base\transfer")){throw 'Unexpected dependency folder'}
 Write-Evidence "PASS $Side.zip $hash empty environment, no transfer and no developer tools"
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
if($Mode -in 'inspect'){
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

$action=@{fresh='00';deploy='00';again='00';start='01';status='02';stop='03'}[$Mode]
$hashes=@{}
foreach($id in $apps){
 $file="$base\$id\private\state.json"
 if($Mode -eq 'again'){$hashes[$id]=(Get-FileHash $file).Hash}
 if($Mode -eq 'fresh' -and (Test-Path $file)){throw 'not clean'}
}
$cmd=@(Get-ChildItem -LiteralPath $base -File -Filter "$action*.cmd")
if($cmd.Count -ne 1){throw "Entry $Side"}
Push-Location -LiteralPath $base
try{
 & $cmd[0].FullName
 if($LASTEXITCODE){throw "$Side $action failed"}
}finally{Pop-Location}
foreach($id in $apps){
 $root=Join-Path $base $id
 if($Mode -eq 'again' -and (Get-FileHash "$root\private\state.json").Hash -ne $hashes[$id]){throw "State changed on repeat $id"}
 $s=Get-Content -LiteralPath "$root\private\state.json" -Raw -Encoding UTF8|ConvertFrom-Json
 if($s.bind -ne '127.0.0.1'){throw 'Not loopback'}
 $log=Get-Content -LiteralPath "$root\private\setup.log" -Encoding UTF8
 foreach($tool in 'node','jdk','tomcat','mysql'){
   $dir=Join-Path $base "AdEco-runtime\$tool-"
   $line=$log|Where-Object {$_ -match "  $tool  "}|Select-Object -Last 1
   if(!$line -or !$line.Contains($dir)){throw "Wrong $tool location for $id"}
 }
 $event=if($action -eq "00" -and $Mode -ne "again"){"deploy"}else{$Mode}
 Write-Evidence "PASS $id $event $action actual CMD, runtime from $Side, loopback HTTPS"
}