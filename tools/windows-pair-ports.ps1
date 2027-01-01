[CmdletBinding()]
param([ValidateSet('A','B')][string]$Side,[ValidateSet('deploy','status','stop','again')][string]$Mode)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$OutputEncoding=[Console]::OutputEncoding
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$r=(Resolve-Path -LiteralPath '.runtime/ws-ab-pair03').Path
$src=(Resolve-Path -LiteralPath ".runtime/ws-ab-pair02/A/AdEco-runtime").Path
$dest=Join-Path $r $Side
$apps=if($Side -eq 'A'){'ads'}else{'mall','news','reels'}
$ports=@{ads=28443;mall=28444;news=20081;reels=24361}
if($Mode -eq 'deploy' -and !(Test-Path -LiteralPath $dest)){
 $set=(Get-ChildItem -LiteralPath $r -Filter '专用部署包-*' -Directory)[0].FullName
 $file="$set\$Side.zip"
 if(((Get-FileHash $file).Hash.ToLowerInvariant()+'  '+$Side+'.zip') -notin (Get-Content -LiteralPath "$set\SHA256SUMS.txt" -Encoding UTF8)){throw 'hash mismatch'}
 $deps=Get-Content -LiteralPath tools/windows/dependencies.json -Encoding UTF8 -Raw|ConvertFrom-Json
 $names=foreach($key in 'node','jdk','mysql','tomcat'){
  $name=$key+'-'+$deps.$key.sha256.Substring(0,12)+'.zip'
  if((Get-FileHash -LiteralPath "$src\$name").Hash -ne $deps.$key.sha256){throw 'zip not fresh'}
  $name
 }
 [IO.Compression.ZipFile]::ExtractToDirectory($file,$dest)
 [void][IO.Directory]::CreateDirectory("$dest\AdEco-runtime",(Get-Acl -LiteralPath $src))
 foreach($f in $names){Copy-Item -LiteralPath "$src\$f" -Destination "$dest\AdEco-runtime\$f"}
 [void][IO.Directory]::CreateDirectory("$dest\temp")
}
$env:PATH="$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
$env:TMP="$dest\temp";$env:TEMP=$env:TMP
$env:ADECO_NO_PAUSE='1'
$hashes=@{}
foreach($id in $apps){
 $conf=Get-Content -LiteralPath "$dest\$id\paired-install.json" -Encoding UTF8 -Raw|ConvertFrom-Json
 if(!$conf.reservedPorts -or (($conf.reservedPorts -join ',') -ne '28443,28444,20081,24361')){throw 'expected reserved ports'}
 $url=if($id -eq 'ads'){$conf.origins.ads}else{$conf.join.publicOrigin}
 if($url -cne ('https://127.0.0.1:'+$ports[$id])){throw 'local only'}
 if($Mode -eq 'again'){$hashes[$id]=(Get-FileHash -LiteralPath "$dest\$id\private\state.json").Hash}
}
$no=@{deploy='00';status='02';again='00';stop='03'}[$Mode]
$cmd=(Get-ChildItem -LiteralPath $dest -Filter "$no*.cmd")[0]
Push-Location -LiteralPath $dest
try{& $cmd.FullName;if($LASTEXITCODE -ne 0){throw 'Root command failed'}}finally{Pop-Location}
foreach($id in $apps){
 $st=Get-Content -LiteralPath "$dest\$id\private\state.json" -Raw -Encoding UTF8|ConvertFrom-Json
 if($st.bind -ne '127.0.0.1' -or !$st.installed -or $st.config.publicOrigin -ne ('https://127.0.0.1:'+$ports[$id])){throw 'Bad state'}
 if($Mode -eq 'again' -and $hashes[$id] -ne (Get-FileHash -LiteralPath "$dest\$id\private\state.json").Hash){throw 'Modified state'}
 foreach($port in $st.config.port,$st.config.mysqlPort,$st.shutdownPort){if($port -in $ports.Values){throw 'collision'}}
 $line="PASS $id $Mode $no external $($ports[$id]) internal $($st.config.port) database $($st.config.mysqlPort) shutdown $($st.shutdownPort)"
 Write-Host $line
 Add-Content -LiteralPath "$r/proof/ports.log" -Value $line -Encoding UTF8
}
