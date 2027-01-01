[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$AdsIP,[Parameter(Mandatory)][string]$BusinessIP,
 [int]$AdsPort=18443,[int]$MallPort=18444,[int]$NewsPort=18445,[int]$ReelsPort=18446,
 [string]$OutputDirectory=$PSScriptRoot,[switch]$PublicIP
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$utf8=[Text.UTF8Encoding]::new($false)
$version='4.0-Connect'
$apps=@('ads','mall','news','reels')
$ports=@($AdsPort,$MallPort,$NewsPort,$ReelsPort)
$urls=[ordered]@{}
$packages=@{}
$hashes=Get-Content -LiteralPath "$PSScriptRoot\SHA256SUMS.txt" -Encoding UTF8
function Assert-PairDigest([string]$entry) {
 $file=Join-Path $PSScriptRoot $entry
 if(!(Test-Path -LiteralPath $file -PathType Leaf) -or ((Get-Item -LiteralPath $file).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "缺少原始文件或检测到链接。请重新解压完整交付包。$entry"}
 $hex=(Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant()
 if("$hex  $entry" -cnotin $hashes){throw "安装文件与校验清单不一致。请重新解压同一批原始文件。$entry"}
}
function Assert-Address([string]$value) {
 if($value -ceq 'localhost'){return}
 $ip=$null
 if(![Net.IPAddress]::TryParse($value,[ref]$ip) -or $ip.AddressFamily -ne 'InterNetwork' -or $ip.ToString() -cne $value -or $ip.GetAddressBytes()[0] -eq 0 -or $ip.GetAddressBytes()[0] -ge 224){
   throw '请输入标准的服务器 IPv4 地址，不含协议或端口。'
 }
 if($value.StartsWith('127.') -and $value -ne '127.0.0.1'){throw '本机测试请使用 127.0.0.1。'}
}
Assert-Address $AdsIP
Assert-Address $BusinessIP
if(($AdsIP -in '127.0.0.1','localhost') -ne ($BusinessIP -in '127.0.0.1','localhost')){throw '两台服务器之间请使用彼此可达的 IP，勿将本机地址和远程 IP 混用。'}
for($i=0;$i -lt 4;$i++){
 $server=if($i -eq 0){$AdsIP}else{$BusinessIP}
 $port=$ports[$i]
 if($port -lt 1 -or $port -gt 65535){throw '端口范围为 1–65535。'}
 $origin='https://'+$server
 if($port -ne 443){$origin+=':'+$port}
 if($origin -in $urls.Values -or ($AdsIP -in '127.0.0.1','localhost' -and $i -gt 0 -and $port -eq $AdsPort)){throw '同一台服务器上的站点不能使用相同端口。'}
 $urls[$apps[$i]]=$origin
}
foreach($app in $apps){
 $name="$app-v4.0-connect-windows-x64.zip"
 Assert-PairDigest $name
 $packages[$app]=Join-Path $PSScriptRoot $name
}
Assert-PairDigest 'pair-tls.ps1'
. "$PSScriptRoot\pair-tls.ps1"
$batchId=[guid]::NewGuid().ToString('N')
$secrets=[ordered]@{}
foreach($app in $apps[1..3]){$secrets[$app]=New-AdEcoRandomKey}
if($PublicIP){
 if($AdsIP -ceq '127.0.0.1' -and $BusinessIP -ceq '127.0.0.1'){
   $mode='loopback-acme'
 }else{
   if($AdsIP -in 'localhost','127.0.0.1' -or $BusinessIP -in 'localhost','127.0.0.1' -or $AdsIP -ceq $BusinessIP){throw '请提供两台服务器各自的公网 IPv4。'}
   $mode='letsencrypt-ip'
 }
 if(80 -in $ports -or 443 -in $ports){throw '本版将 80 和 443 留给 ACME 验证，请选择其他业务端口。'}
}else{
 $adsIdentity=New-AdEcoSiteIdentity -Address $AdsIP
 $mallIdentity=New-AdEcoSiteIdentity -Address $BusinessIP
}
function Get-InstallData($app) {
 $data=[ordered]@{batch=$batchId;site=$app;release=$version;reservedPorts=$ports}
 if($PublicIP){
   $data.tlsMode=$mode
   if($app -eq 'ads'){
     $data.origins=$urls
     $data.keys=$secrets
   }else{
     $data.join=[ordered]@{version=1;release=$version;site=$app;ads=$urls.ads;publicOrigin=$urls[$app];key=$secrets[$app]}
   }
   return ($data|ConvertTo-Json -Compress -Depth 8)
 }
 if($app -eq 'ads'){
   $data.origins=$urls
   $data.keys=$secrets
   $data.identity=$adsIdentity
   $data.mallCertificate=$mallIdentity.publicPem
 }else{
   $data.join=[ordered]@{version=1;release=$version;site=$app;ads=$urls.ads;publicOrigin=$urls[$app];key=$secrets[$app];adsCertificate=$adsIdentity.publicPem}
   if($app -eq 'mall'){$data.identity=$mallIdentity}
 }
 return ($data|ConvertTo-Json -Compress -Depth 8)
}
function Add-PairText($archive,$name,$value) {
 $stream=$archive.CreateEntry($name).Open()
 try{$bytes=$utf8.GetBytes($value);$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
}
function Add-App($archive,$app) {
 $zip=[IO.Compression.ZipFile]::OpenRead($packages[$app])
 try{
   $entry=$zip.GetEntry("$app/checksums.json")
   if(!$entry){$entry=$zip.GetEntry("$app\checksums.json")}
   $reader=[IO.StreamReader]::new($entry.Open(),$utf8)
   try{$sums=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}
   foreach($item in $zip.Entries){
     $name=$item.FullName.Replace('\','/')
     if(!$name.StartsWith("$app/") -or $name -match '(\.\.|:|//|(^|/)private/|paired-install\.json|\.join\.json|site\.pfx)'){throw "独立安装包目录异常。$app"}
     if($name -eq "$app/checksums.json" -or $name.EndsWith('/')){continue}
     $inputStream=$item.Open()
     try{
       $outputStream=$archive.CreateEntry($name,[IO.Compression.CompressionLevel]::Fastest).Open()
       try{$inputStream.CopyTo($outputStream)}finally{$outputStream.Dispose()}
     }finally{$inputStream.Dispose()}
   }
   if($PublicIP -and (!$sums.'windows/acme.mjs' -or !$sums.'windows/CertificateClock.java' -or ($app -in 'ads','mall' -and !$sums.'windows/lego.exe'))){throw "缺少公网申请组件，请重新构建 $app"}
   $body=Get-InstallData $app
   $digest=[Security.Cryptography.SHA256]::Create()
   try{$hash=[BitConverter]::ToString($digest.ComputeHash($utf8.GetBytes($body))).Replace('-','').ToLowerInvariant()}finally{$digest.Dispose()}
   $sums|Add-Member -MemberType NoteProperty -Name 'paired-install.json' -Value $hash
   Add-PairText $archive "$app/paired-install.json" $body
   Add-PairText $archive "$app/checksums.json" ($sums|ConvertTo-Json -Depth 5)
 }finally{$zip.Dispose()}
}
function Add-Launcher($archive,[string[]]$members,$name,$action) {
 $lines=@('@echo off','setlocal DisableDelayedExpansion','chcp 65001 >nul','set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules"','cd /d "%~dp0" || exit /b 1','set "RESULT=0"')
 if($action -eq 'stop'){[array]::Reverse($members)}
 foreach($app in $members){
  $lines+='echo ['+$app+'] '+$action
  $lines+='"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File ".\'+$app+'\windows\bootstrap.ps1" -Action '+$action+' -PairBatch '+$batchId+' -Portable'
  $lines+='if errorlevel 1 set "RESULT=1"'
  if($action -in 'deploy','start','renew'){$lines+='if "%RESULT%"=="1" goto :done'}
 }
 $lines+=':done'
 $lines+='if "%RESULT%"=="0" echo AdEco '+$action+' OK.'
 $lines+='if not "%RESULT%"=="0" echo AdEco '+$action+' failed. See above.'
 $lines+=@('if not "%ADECO_NO_PAUSE%"=="1" pause','exit /b %RESULT%','')
 Add-PairText $archive $name ($lines -join [Environment]::NewLine)
}
function New-ServerZip([string]$side,[string[]]$members) {
 $file=Join-Path $folder "$side.zip.partial"
 $stream=[IO.File]::Open($file,'CreateNew','Write','None')
 try{
   $archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true,[Text.Encoding]::UTF8)
   try{
     foreach($app in $members){Add-App $archive $app}
     Add-Launcher $archive $members '00_一键部署.cmd' 'deploy'
     Add-Launcher $archive $members '01_启动网站.cmd' 'start'
     Add-Launcher $archive $members '02_检查状态.cmd' 'status'
     Add-Launcher $archive $members '03_停止网站.cmd' 'stop'
     if($PublicIP){Add-Launcher $archive $members '04_检查续签.cmd' 'renew'}
     $note=@("聚量智投 V4.0 Connect    $side 机    配对编号 $batchId",'这是含敏感凭证的专用安装包。仅在受控演示环境使用，勿上传或分享。解压到仅供部署账户使用的本地目录。','先限制防火墙访问来源，再将本包解压到本机空目录。使用公开固定演示密码。','先运行 A 机的 00，再运行 B 机的 00。无需复制站点连接文件或证书。','B 机依次安装三站。失败后在同一目录重试根目录下的 00，不要换用其他批次或替换任何子目录。','证书仅供测试，访问者的浏览器和其他合作方需单独核验信任。重新配对仅限新安装。','本版提供网页极简投放。发布商审核后通过「站点管理 → 接入广告」选择广告位，每页引入一次 SDK 即可。','空库自带演示计划、模拟历史账单、流量复核、订单、稿件和作品示例。重复部署保留已有数据。','')
     if($PublicIP){
       $note=$note | Where-Object {$_ -notlike '证书仅供*'}
       $note+=@('【公网 IP 证书】依赖已备好。签发、续签需要联网，密钥在本机生成。首次由负责人阅读并同意 https://letsencrypt.org/repository/ 的订户协议，选择 80（HTTP 验证）或 443（TLS-ALPN 验证）。',
       '腾讯云与 Windows 防火墙均需允许所选验证端口的公网 TCP 入站，以及出站 DNS 和 HTTPS。验证端口要空闲且在以后续签时持续可达。脚本不自动放行端口。',
       '请限制四个业务端口仅对参与者和必要的对端开放，广告位访问者也必须能访问 A 的 HTTPS 端口。不要将演示后台公开。B 机无需复制证书。',
       '首次失败请看 AdEco-tls\renew.log，排除端口、网络或时钟问题再运行 00。若需更换验证方式，确认另一个端口可用后将 AdEco-tls\consent.txt 仅改为 80 或 443，保留其他文件。',
       '网站运行期间每 30 分钟自动检查，剩余不足 80 小时主动续签，已启动的站点自动重载。停止全部站点期间不续签，恢复运行时会先检查。04 可手动检查，到期前无须反复申请。02 查看当前状态。')
     }
     foreach($id in $apps){$note+=$id+'  '+$urls[$id]+'/'+$id+'/'}
     if(!$PublicIP){$note+='A SHA-256  '+$adsIdentity.fingerprint;$note+='Mall SHA-256  '+$mallIdentity.fingerprint}
     Add-PairText $archive '请先阅读.txt' ([string][char]0xfeff+($note -join [Environment]::NewLine))
   }finally{$archive.Dispose()}
 }finally{$stream.Dispose()}
}
$parent=[IO.Path]::GetFullPath($OutputDirectory)
if(!(Test-Path -LiteralPath $parent -PathType Container)){throw '请使用本地可写的输出目录。'}
$folder=Join-Path $parent ('专用部署包-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+$batchId.Substring(0,8))
$acl=[Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true,$false)
foreach($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'))){
 $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
}
if(Test-Path -LiteralPath $folder){throw '目录已存在，请重新生成。'}
if($PSVersionTable.PSVersion.Major -le 5){[void][IO.Directory]::CreateDirectory($folder,$acl)}
else{[void][IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($folder),$acl)}
New-ServerZip 'A' @('ads')
New-ServerZip 'B' @('mall','news','reels')
$hashLines=foreach($side in 'A','B'){
 [IO.File]::Move("$folder\$side.zip.partial","$folder\$side.zip")
 (Get-FileHash -LiteralPath "$folder\$side.zip" -Algorithm SHA256).Hash.ToLowerInvariant()+'  '+$side+'.zip'
}
[IO.File]::WriteAllText("$folder\SHA256SUMS.txt",($hashLines -join [Environment]::NewLine),$utf8)
Write-Output $folder
