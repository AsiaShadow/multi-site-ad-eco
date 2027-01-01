[CmdletBinding()]
param(
    [ValidateSet('deploy','start','status','stop','prepare','renew')][string]$Action='deploy',
    [switch]$Portable,
    [string]$PairBatch='',
    [switch]$Offline
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$OutputEncoding=[Console]::OutputEncoding
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$parent=Split-Path -Parent $root
$private=Join-Path $root 'private'
$tools=Join-Path $parent 'AdEco-runtime'
$cache=Join-Path $parent 'AdEco-cache'
$site=(Get-Content -LiteralPath 'role.json' -Raw -Encoding UTF8|ConvertFrom-Json).site
$deps=Get-Content -LiteralPath "$PSScriptRoot\dependencies.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$manifest=Get-Content -LiteralPath 'checksums.json' -Raw -Encoding UTF8 | ConvertFrom-Json
$canInstall=$Action -in 'deploy','prepare'
$lock=$null
$toolLock=$null
function Write-Stage([string]$message){
    Write-Host $message -ForegroundColor Cyan
    # WinPS Add-Content can request exclusive access. Log readers must not
    # prevent deployment. The separate control.lock stays exclusive.
    if($script:logDisabled){return}
    if(!$script:setupName){$script:setupName='setup.log'}
    $line="{0:s}  {1}{2}" -f (Get-Date),$message,[Environment]::NewLine
    for($attempt=0;;$attempt++){
        try{
            $stream=[IO.File]::Open((Join-Path $private $script:setupName),'Append','Write','ReadWrite')
            try{
                $utf8=[Text.Encoding]::UTF8
                if(!$stream.Length){$lineToWrite=[char]0xfeff+$line}else{$lineToWrite=$line}
                $bytes=$utf8.GetBytes($lineToWrite)
                $stream.Write($bytes,0,$bytes.Length)
            }finally{$stream.Dispose()}
            return
        }catch{
            $cause=$_.Exception.GetBaseException()
            if($cause -isnot [IO.IOException] -and $cause -isnot [UnauthorizedAccessException]){throw}
            $code=$cause.HResult -band 65535
            if($code -in 32,33 -and $attempt -lt 3){
                Start-Sleep -Milliseconds (120*($attempt+1))
                continue
            }
            if($script:setupName -eq 'setup.log'){
                $script:setupName='setup-'+[guid]::NewGuid().ToString('N')+'.log'
                Write-Warning "setup.log 暂时无法写入（系统错误 $code），改用 $private\$script:setupName"
                continue
            }
            $script:logDisabled=$true
            Write-Warning "备用部署日志无法写入（系统错误 $code）。请保留本窗口输出。"
            return
        }
    }
}
function Assert-PlainDirectory($folder){
    if(Test-Path -LiteralPath $folder){
        $item=Get-Item -Force -LiteralPath $folder
        if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "拒绝使用链接目录或同名文件 $folder"}
    }
}
function New-PrivateDirectory($folder){
    Assert-PlainDirectory $folder
    $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
    if(Test-Path -LiteralPath $folder){
        $acl=Get-Acl -LiteralPath $folder
        if(!$acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $sid.Value,'S-1-5-32-544'){
            throw "目录权限或所有者不匹配。请用原账户登录，确认目录未被替换，勿覆盖数据。$folder"
        }
        foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
            if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $sid.Value,'S-1-5-18'){
                throw "目录存在其他授权，请检查 NTFS 权限 $folder"
            }
        }
        return
    }
    $acl=[Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    foreach($identity in @($sid,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'))){
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    }
    if($PSVersionTable.PSVersion.Major -le 5){
        [void][IO.Directory]::CreateDirectory($folder,$acl)
    }else{
        [IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($folder),$acl)
    }
}
function Test-Digest($file,$expected){
    if(!(Test-Path -LiteralPath $file -PathType Leaf)){return $false}
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash -eq $expected
}
function Receive-File($uri,$output){
    if($Offline){throw '离线模式未找到所需文件'}
    if(!($uri.StartsWith('https://'))){throw '仅使用 HTTPS 下载'}
    $curl="$env:SystemRoot\System32\curl.exe"
    if(Test-Path -LiteralPath $curl){
        Push-Location -LiteralPath (Split-Path -Parent $output)
        try{
            & $curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 20 --speed-limit 1024 --speed-time 90 --retry 2 --output (Split-Path -Leaf $output) $uri
            if($LASTEXITCODE -ne 0){throw "下载失败 $LASTEXITCODE"}
        }finally{Pop-Location}
    }else{
        [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -UseBasicParsing -Uri $uri -OutFile $output -TimeoutSec 1800
    }
}
function Install-VisualRuntime {
    $missing=@('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll') | Where-Object {!(Test-Path -LiteralPath "$env:SystemRoot\System32\$_")}
    if(!$missing){return}
    if(!$canInstall){throw '缺少 Microsoft Visual C++ x64 运行库，请重新运行 00'}
    Write-Stage '缺少 VC++ x64 运行库。安装微软签名的组件时可能需要确认 UAC。'
    $file=Join-Path $tools 'vc_redist.x64.exe'
    if(Test-Path -LiteralPath "$cache\vc_redist.x64.exe"){
        Copy-Item -LiteralPath "$cache\vc_redist.x64.exe" -Destination $file -Force
    }elseif(!$Offline){
        Receive-File 'https://aka.ms/vc14/vc_redist.x64.exe' $file
    }else{throw '请将微软签名的 vc_redist.x64.exe 放进 AdEco-cache'}
    $sig=Get-AuthenticodeSignature -LiteralPath $file
    if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)'){throw 'VC++ 运行库签名校验失败，已停止'}
    $r=Start-Process -FilePath $file -ArgumentList '/install','/passive','/norestart' -Wait -PassThru -WindowStyle Hidden
    if($r.ExitCode -eq 3010){throw 'VC++ 运行库安装完成，请重启服务器后重试'}
    if($r.ExitCode -notin 0,1638){throw "VC++ 安装失败 $($r.ExitCode)"}
}
function Test-Tool([string]$name,$dir){
    if(!$dir -or !(Test-Path -LiteralPath $dir -PathType Container)){return $false}
    try{
        switch($name){
            node {
                if(!(Test-Path -LiteralPath "$dir\node.exe")){return $false}
                $v=& "$dir\node.exe" -p "process.versions.node"
                return $LASTEXITCODE -eq 0 -and ([version]$v -ge [version]'22.13.0')
            }
            jdk {
                foreach($exe in 'java','jar','keytool','javac'){if(!(Test-Path -LiteralPath "$dir\bin\$exe.exe")){return $false}}
                return (Get-Content "$dir\release" -Raw) -match '(?m)^JAVA_VERSION="(2[1-9]|[3-9]\d)(\.|")'
            }
            tomcat {
                foreach($f in 'bin\bootstrap.jar','bin\tomcat-juli.jar','lib\catalina.jar','conf\web.xml','conf\jaspic-providers.xml'){
                    if(!(Test-Path -LiteralPath "$dir\$f")){return $false}
                }
                $zip=[IO.Compression.ZipFile]::OpenRead("$dir\lib\catalina.jar")
                try{
                    $reader=[IO.StreamReader]::new($zip.GetEntry('org/apache/catalina/util/ServerInfo.properties').Open())
                    try{return $reader.ReadToEnd() -match 'server\.number\s*=\s*11\.0\.'}finally{$reader.Dispose()}
                }finally{$zip.Dispose()}
            }
            mysql {
                foreach($exe in 'mysql','mysqld','mysqladmin'){if(!(Test-Path -LiteralPath "$dir\bin\$exe.exe")){return $false}}
                $v=& "$dir\bin\mysqld.exe" --no-defaults --version
                return $LASTEXITCODE -eq 0 -and $v -match 'Ver 9\.6\.'
            }
        }
    }catch{return $false}
    return $false
}
function Install-PinnedTool($name,$dest){
    $spec=$deps.$name
    $id=$name+'-'+$spec.sha256.Substring(0,12)
    $archive="$cache\$id.zip"
    if(!(Test-Digest $archive $spec.sha256)){
        if($Offline){throw "离线文件缺失或损坏 $archive"}
        $archive="$tools\$id.zip"
        if(!(Test-Digest $archive $spec.sha256)){
            foreach($url in $spec.urls){
                Write-Stage "下载 $name，保存在项目所在盘。$url"
                $part="$tools\$id.part"
                try{
                    Receive-File $url $part
                    if(!(Test-Digest $part $spec.sha256)){throw 'SHA-256 校验失败'}
                    Move-Item -LiteralPath $part -Destination $archive -Force
                    break
                }catch{Write-Stage ("无法使用该下载地址 "+$_.Exception.Message)}
            }
            if(!(Test-Digest $archive $spec.sha256)){throw "无法下载并校验 $name。可将已提供的 AdEco-cache 文件夹复制到 $parent 后重试。"}
        }
    }
    Write-Stage "SHA-256 已核对，正在解压 $name"
    $stage=Join-Path $tools ('stage-'+[guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($stage)
    # Work relative to the package parent so Windows command-line encoding cannot change it.
    if(Test-Path -LiteralPath "$env:SystemRoot\System32\tar.exe"){
        Push-Location -LiteralPath $parent
        try{
            & "$env:SystemRoot\System32\tar.exe" -xf (Resolve-Path -Relative -LiteralPath $archive) -C (Resolve-Path -Relative -LiteralPath $stage) --strip-components 1
            if($LASTEXITCODE){throw "解压 $name 失败，请检查路径长度和剩余磁盘空间"}
        }finally{Pop-Location}
        $src=$stage
    }else{
        [IO.Compression.ZipFile]::ExtractToDirectory($archive,$stage)
        $src=(Get-ChildItem -LiteralPath $stage -Directory | Select-Object -First 1).FullName
    }
    if(!(Test-Tool $name $src)){throw "$name 文件不完整或无法运行，请检查 Windows 版本及运行库"}
    if(Test-Path -LiteralPath $dest){throw "工具目录已损坏，未覆盖。请先检查 $dest"}
    # Windows may briefly hold a newly executed tool open after the version check.
    # Retry only this rename. Never merge an extraction into an existing installation.
    Assert-PlainDirectory $src
    $sourcePath=(Resolve-Path -LiteralPath $src).Path
    $targetPath=[IO.Path]::GetFullPath($dest)
    if(($sourcePath -ne $stage -and (Split-Path -Parent $sourcePath) -ne $stage) -or
        (Split-Path -Parent $stage) -ne $tools -or $targetPath -ne (Join-Path $tools $id)){throw '工具路径异常，未移动目录'}
    for($attempt=0;;$attempt++){
        try{
            [IO.Directory]::Move($sourcePath,$targetPath)
            break
        }catch{
            $cause=$_.Exception.GetBaseException()
            if($attempt -ge 10 -or (Test-Path -LiteralPath $targetPath) -or
                ($cause -isnot [IO.IOException] -and $cause -isnot [UnauthorizedAccessException])){throw}
            if(!$attempt){Write-Stage "正在等待 Windows 释放 $name 文件，自动重试中"}
            Start-Sleep -Milliseconds 700
        }
    }
}
try{
    if($env:OS -ne 'Windows_NT' -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -or ![Environment]::Is64BitProcess -or $PSVersionTable.PSVersion.Major -lt 5){throw '请在 Windows Server x64 的 64 位 PowerShell 5.1 以上运行'}
    if($root -notmatch '^[A-Za-z]:\\' -or $root.Length -gt 110 -or $root.Contains(';')){throw '请在本地短路径解压，比如 D:\AdEco\ads'}
    if($site -notin 'ads','mall','news','reels'){throw '站点标识错误'}
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Assert-PlainDirectory $root
    Assert-PlainDirectory $parent
    Assert-PlainDirectory $cache
    if(!$canInstall -and !(Test-Path "$private\state.json")){throw '未找到本机站点配置。请先运行 00 一键部署。'}
    New-PrivateDirectory $private
    try{$lock=[IO.File]::Open("$private\control.lock",'OpenOrCreate','ReadWrite','None')}catch{throw '本站已有操作正在执行'}
    Write-Stage "[$site] $Action   $root"
    foreach($file in 'windows/dependencies.json','windows/bootstrap.ps1','windows/server.mjs','windows/demo-users.mjs','role.json','role.mjs'){
        if(!(Test-Digest "$root\$file" $manifest.$file)){throw "安装文件不完整或已改变 $file"}
    }
    $pairFile=Join-Path $root 'paired-install.json'
    if($PairBatch -or $manifest.'paired-install.json' -or (Test-Path -LiteralPath $pairFile)){
        if(!$manifest.'paired-install.json' -or !(Test-Digest $pairFile $manifest.'paired-install.json')){throw '配套文件缺失或损坏，请使用原批次的完整 ZIP，不要合并目录。'}
        if((Get-Item -LiteralPath $pairFile -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw '配套文件不能为链接'}
        $pair=Get-Content -LiteralPath $pairFile -Raw -Encoding UTF8|ConvertFrom-Json
        if($pair.site -cne $site -or $pair.release -cne '4.0-Connect' -or $PairBatch -cnotmatch '^[a-f0-9]{32}$' -or $pair.batch -cne $PairBatch){throw '配对编号或站点不一致。请使用 A 或 B 根目录的脚本，不要混用不同批次。'}
        if($pair.tlsMode -and $Action -ne 'stop'){
            if($pair.tlsMode -cnotin 'letsencrypt-ip','loopback-acme'){throw '证书模式未识别'}
            foreach($part in 'windows/acme.mjs','windows/CertificateClock.java'){
                if(!(Test-Digest "$root\$part" $manifest.$part)){throw "证书组件已改变 $part"}
            }
            $lead=if($site -eq 'ads'){'ads'}else{'mall'}
            if(!(Test-Digest "$parent\$lead\windows\lego.exe" '73029398d87a666f6a3f1632d033a6ba720ff6a540e40e5950294ed24a9c9eb9')){throw '缺少正确版本的官方 lego.exe。请从同批次压缩包恢复。'}
            $tls=Join-Path $parent 'AdEco-tls'
            New-PrivateDirectory $tls
            $consent=Join-Path $tls 'consent.txt'
            if(!(Test-Path -LiteralPath $consent)){
                if($Action -ne 'deploy'){throw '证书配置缺失，请从原目录运行 00'}
                if($pair.tlsMode -eq 'loopback-acme'){
                    Write-Stage '回环测试 CA，无法用于公网。'
                }else{
                    Write-Stage '公网 IP 证书由 Let''s Encrypt 签发，会公开记录所申请的 IP。操作前请阅读订户协议 https://letsencrypt.org/repository/'
                    Write-Stage '需要出站 DNS、HTTPS 和一个空闲且长期允许公网入站的验证端口。推荐 TCP 80，备选 TCP 443。业务端口不变。'
                }
                $reply=(Read-Host '同意订户协议并授权自动续签，请输入 80 或 443 选定验证端口。直接回车取消')
                if($reply -cnotin '80','443'){throw '已取消，未申请证书'}
                [IO.File]::WriteAllText($consent,$reply,[Text.Encoding]::ASCII)
            }
            Write-Stage "验证端口 $(Get-Content -LiteralPath $consent -Encoding UTF8 -TotalCount 1)  ·  ACME 客户端已内置，首次签发及续签需要网络"
        }elseif($Action -eq 'renew'){throw '此包使用私有配对证书，无需申请公网证书'}
        $pair=$null
        if($Action -eq 'deploy' -and (Test-Path -LiteralPath '.\site.pfx')){throw '配套包已包含本站证书。自备 site.pfx 请使用单站安装包。'}
        if($Action -eq 'deploy'){Write-Stage '本包含固定演示密码。仅可在防火墙已限制来源的受控环境运行。不会自动开放端口。'}
    }
    if(!$PairBatch -and $site -ne 'ads' -and $Action -eq 'deploy' -and !(Test-Path -LiteralPath "$private\state.json") -and !(Test-Path -LiteralPath "$root\$site.join.json") -and !(Test-Path -LiteralPath "$parent\transfer\$site.join.json")){
        throw "请先部署 ads，再把 ads\private\transfer\$site.join.json 安全复制到 $root"
    }
    New-PrivateDirectory $tools
    try{$toolLock=[IO.File]::Open("$tools\prepare.lock",'OpenOrCreate','ReadWrite','None')}catch{throw '同机其他站点正在准备环境，等它完成后再试'}
    $env:TEMP=$private
    $env:TMP=$private
    $env:NODE_OPTIONS=$null
    $env:JAVA_TOOL_OPTIONS=$null
    $env:JDK_JAVA_OPTIONS=$null
    $env:_JAVA_OPTIONS=$null
    $env:MYSQL_PWD=$null
    Install-VisualRuntime
    $places=@{node=@();jdk=@();tomcat=@();mysql=@()}
    if(!$Portable){
        $cmd=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue |Select-Object -First 1
        if($cmd){$places.node+=Split-Path -Parent $cmd.Source}
        $places.node+="$env:ProgramFiles\nodejs"
        $places.jdk+=@($env:ECO_JDK,$env:JAVA_HOME)
        foreach($vendor in 'Java','Microsoft','Eclipse Adoptium'){
            $places.jdk+=@(Get-ChildItem -Path "$env:ProgramFiles\$vendor\jdk*" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -ExpandProperty FullName)
        }
        $places.tomcat+=@($env:ECO_TOMCAT,$env:CATALINA_HOME,"C:\Tomcat 11.0","$env:ProgramFiles\Apache Software Foundation\Tomcat 11.0")
        $places.mysql+=@($env:ECO_MYSQL,"$env:ProgramFiles\MySQL\MySQL Server 9.6")
    }
    $resolved=@{}
    $size=@{node=185;jdk=650;tomcat=60;mysql=1650}
    $need=0
    if(!(Test-Path -LiteralPath "$private\data\auto.cnf")){$need=700}
    foreach($name in 'node','jdk','tomcat','mysql'){
        $dest=Join-Path $tools ($name+'-'+$deps.$name.sha256.Substring(0,12))
        Assert-PlainDirectory $dest
        foreach($dir in (@($dest)+$places.$name)){
            if(Test-Tool $name $dir){$resolved[$name]=$dir;break}
        }
        if(!$resolved.$name){
            if(!$canInstall){throw "未找到 $name，请重新运行 00"}
            $need+=$size.$name
        }
    }
    $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($root))
    if($drive.AvailableFreeSpace -lt $need*1MB){throw "部署盘空间不足，请预留至少 $need MiB"}
    foreach($name in 'node','jdk','tomcat','mysql'){
        if(!$resolved.$name){
            $dest=Join-Path $tools ($name+'-'+$deps.$name.sha256.Substring(0,12))
            Install-PinnedTool $name $dest
            $resolved[$name]=$dest
        }
        Write-Stage "  $name  $($resolved[$name])"
    }
    $toolLock.Dispose()
    $env:ECO_JDK=$resolved.jdk
    $env:ECO_TOMCAT=$resolved.tomcat
    $env:ECO_MYSQL=$resolved.mysql
    $env:ECO_CONFIG=$null
    $env:ECO_BASE=$null
    if($Action -eq 'deploy' -and (Test-Path '.\site.pfx') -and !(Test-Path "$private\run\conf\site.p12")){
        $password=Read-Host '请输入自备 site.pfx 的导出密码' -AsSecureString
        $env:ADECO_PFX_PASSWORD=[Net.NetworkCredential]::new('',$password).Password
    }
    $env:ADECO_SETUP_LOG=$script:setupName
    & "$($resolved.node)\node.exe" "$PSScriptRoot\server.mjs" $Action
    if($LASTEXITCODE){throw "未完成。请查看上方报错和 $private 下最新的 setup*.log"}
    Write-Stage '完成'
}catch{
    Write-Host ("操作终止  "+$_.Exception.Message) -ForegroundColor Red
    exit 1
}finally{
    $env:ADECO_PFX_PASSWORD=$null
    if($toolLock){$toolLock.Dispose()}
    if($lock){$lock.Dispose()}
}
