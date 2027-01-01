# Paired installer acceptance: disposable archives only, no cloud or firewall changes.
[CmdletBinding()]
param([string]$Run='ws-ab-pair02',[switch]$Peer)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$OutputEncoding=[Console]::OutputEncoding
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if($Run -notmatch '^ws-ab-[a-z0-9]{3,14}$'){throw 'Use rehearsal roots only'}
$top=Join-Path (Resolve-Path .runtime).Path $Run
$test="$top\pair-audit"
$builder=(Resolve-Path 'releases\AdEco-Windows-Server-V4.0-Connect\pair-build.ps1').Path
$origin=@(Get-ChildItem -LiteralPath $top -Directory -Filter '专用部署包-*')
if($origin.Length -ne 1){throw 'one test batch required'}
$origin=$origin[0].FullName
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Assert-Pair($ok,$name){
 if(!$ok){throw "FAIL $name"}
 Write-Host "PASS $name"
}
function Read-Role($folder,$id){
 $side=if($id -eq 'ads'){'A'}else{'B'}
 $z=[IO.Compression.ZipFile]::OpenRead("$folder\$side.zip")
 try{
  $reader=[IO.StreamReader]::new($z.GetEntry("$id/paired-install.json").Open())
  try{return ($reader.ReadToEnd()|ConvertFrom-Json)}finally{$reader.Dispose()}
 }finally{$z.Dispose()}
}
function Invoke-Negative([string]$batch,[string]$msg,[string]$title){
 $path="$top\B\mismatch\windows\bootstrap.ps1"
 $out=& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $path -Action deploy -Portable -PairBatch $batch
 $rc=$LASTEXITCODE
 if(!($out -match $msg)){throw "Unexpected failure for $title"}
 Assert-Pair ($rc -ne 0 -and !(Test-Path "$top\B\mismatch\private\state.json") -and !(Test-Path "$top\B\mismatch\private\data\auto.cnf")) $title
}
if(!$Peer){
 if(Test-Path -LiteralPath $test){throw 'Already run'}
 [void][IO.Directory]::CreateDirectory($test)
 foreach($param in @(@{AdsIP='127.0.0.1';BusinessIP='127.0.0.1';MallPort=18443},@{AdsIP='https://192.0.2.1';BusinessIP='198.51.100.2'},@{AdsIP='192.0.2.1';BusinessIP='198.51.100.2';AdsPort=65536})){
    $denied=$false
    try{$null=& $builder @param -OutputDirectory $test}catch{$denied=$_.Exception.Message -match '相同端口|IPv4|端口范围'}
    if(!$denied){throw 'validation failed'}
 }
 Assert-Pair (@(Get-ChildItem $test).Count -eq 0) 'Invalid origin, duplicate ports and port range rejected before generating files'
 $pub=& $builder -AdsIP 192.0.2.3 -BusinessIP 198.51.100.4 -AdsPort 443 -MallPort 443 -NewsPort 9333 -ReelsPort 9444 -OutputDirectory $test
 $a=Read-Role $pub 'ads'
 $m=Read-Role $pub 'mall'
 Assert-Pair ($a.origins.ads -eq 'https://192.0.2.3' -and $m.join.publicOrigin -eq 'https://198.51.100.4' -and $a.origins.reels -eq 'https://198.51.100.4:9444') 'Two IPv4 addresses, custom ports and 443 normalization (offline only)'
 $fresh=& $builder -AdsIP 127.0.0.1 -BusinessIP localhost -OutputDirectory $test
 $active=Read-Role $origin 'ads'
 $alt=Read-Role $fresh 'ads'
 Assert-Pair ($fresh -is [string] -and $alt.batch -ne $active.batch -and $alt.identity.publicPem -ne $active.identity.publicPem -and $alt.mallCertificate -ne $active.mallCertificate) 'New batch regenerates both independent identities'
 foreach($id in 'mall','news','reels'){
  $p=Read-Role $origin $id
  Assert-Pair ($p.batch -eq $active.batch -and $p.join.key -ceq $active.keys.$id -and $alt.keys.$id -cne $p.join.key -and $p.join.adsCertificate -ceq $active.identity.publicPem -and !$p.keys -and ($id -eq 'mall' -or !$p.identity)) "$id contains only scoped credentials and correct public trust"
  if($id -eq 'mall'){
    Assert-Pair ($p.identity.publicPem -ceq $active.mallCertificate -and $p.identity.pfxBase64 -cne $active.identity.pfxBase64 -and !($active|ConvertTo-Json -Depth 6|Select-String -SimpleMatch $p.identity.pfxBase64)) 'Mall private key isolated on B, Ads private key isolated on A'
  }
 }
 $z=[IO.Compression.ZipFile]::OpenRead("$fresh\B.zip")
 try{
  $dir="$top\B\mismatch"
  if(Test-Path $dir){throw 'Already extracted'}
  foreach($e in $z.Entries){
   if($e.FullName -notmatch '^mall/'){continue}
   $f=[IO.Path]::GetFullPath((Join-Path $dir $e.FullName.Substring(5)))
   if(!$f.StartsWith("$dir\")){throw 'bad path'}
   [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($f))
   [IO.Compression.ZipFileExtensions]::ExtractToFile($e,$f)
  }
 }finally{$z.Dispose()}
 $data="$dir\paired-install.json"
 $bytes=[IO.File]::ReadAllBytes($data)
 try{
   [IO.File]::WriteAllText($data,'{}')
   Invoke-Negative $alt.batch '配套文件缺失或损坏' 'Tampered pairing material blocked before database creation'
 }finally{[IO.File]::WriteAllBytes($data,$bytes)}
 Invoke-Negative $active.batch '配对编号或站点不一致' 'Launcher from another batch rejected'
}else{
 $alt=Get-Content "$top\B\mismatch\paired-install.json" -Raw -Encoding UTF8|ConvertFrom-Json
 if($alt.join.ads -cne 'https://127.0.0.1:18443' -or $alt.join.publicOrigin -cne 'https://localhost:18444' -or !(Test-Path "$top\B\AdEco-runtime\mysql-e799c423e1df\bin\mysqld.exe")){throw 'Fresh B runtime required'}
 Invoke-Negative $alt.batch '无法验证 A 机' 'Independent B package rejects running A of different batch at same IP and port'
}
