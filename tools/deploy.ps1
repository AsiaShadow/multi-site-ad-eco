[CmdletBinding()]
param(
    [ValidateSet("deploy","start","center","stop","reset","build","prepare")]
    [string]$Action="deploy",
    [switch]$Portable,
    [switch]$NoOpen
)
$ErrorActionPreference="Stop"
if($env:ECO_PORTABLE -eq "1"){$Portable=$true}
$ProgressPreference="SilentlyContinue"
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$run=Join-Path $root ".runtime"
$bin=Join-Path $run "bin"
$cache=Join-Path $run "downloads"
$manifest=Get-Content -Raw -Encoding UTF8 -LiteralPath "$PSScriptRoot\dependencies.json" | ConvertFrom-Json

# Pass only project-relative names to native download/extraction commands.
# Windows PowerShell and .NET keep the actual Chinese root path as Unicode.
function Get-LocalOutput([string]$name) {
    $full=[IO.Path]::GetFullPath($name)
    $prefix=$root.TrimEnd('\')+'\'
    if(!$full.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){
        throw "输出路径不在项目目录中：$full"
    }
    $rel=$full.Substring($prefix.Length)
    $dir=$root
    foreach($part in $rel.Split('\')){
        $dir=Join-Path $dir $part
        if(Test-Path -LiteralPath $dir){
            if((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){
                throw "项目输出路径含有链接或联接点：$dir"
            }
        }else{break}
    }
    return ".\$rel"
}

function Write-Step([string]$message) {
    Write-Host $message -ForegroundColor Cyan
    Add-Content -Encoding UTF8 -LiteralPath "$run\deploy.log" -Value ("{0:s}  {1}" -f (Get-Date),$message)
}
function Test-Digest($file,$hash) {
    if(!(Test-Path -LiteralPath $file -PathType Leaf)){return $false}
    $stream=[IO.File]::OpenRead($file)
    $algorithm=[Security.Cryptography.SHA256]::Create()
    try{return ([BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace("-","") -eq $hash)}
    finally{$stream.Dispose();$algorithm.Dispose()}
}
function Get-VerifiedFile($urls,$file,$hash) {
    [void](Get-LocalOutput $file)
    if(Test-Digest $file $hash){return}
    $part="$file.part"
    $partArg=Get-LocalOutput $part
    foreach($uri in $urls){
        if(!$uri){continue}
        Write-Step "下载 $uri"
        for($i=1;$i -le 4;$i++){
            & "$env:SystemRoot\System32\curl.exe" --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 20 --speed-limit 1024 --speed-time 90 --retry 2 --continue-at - --output $partArg $uri
            $code=$LASTEXITCODE
            if(Test-Digest $part $hash){
                Move-Item -Force -LiteralPath $part -Destination $file
                return
            }
            if($code -in 22,33,36){
                if(Test-Path -LiteralPath $part){Remove-Item -LiteralPath $part -Force}
                if($code -eq 22){break}
            }
            Write-Step "文件不完整或校验不通过，尝试续传 ($i/4)"
        }
        if(Test-Path -LiteralPath $part){Remove-Item -LiteralPath $part -Force}
    }
    throw "无法获取经过 SHA-256 校验的 $(Split-Path -Leaf $file)。请检查网络，稍后重试。"
}
function Install-LocalTool([string]$name){
    $info=$manifest.tools.$name
    $zip=Join-Path $cache "$name-$($info.sha256.Substring(0,12)).zip"
    Get-VerifiedFile $info.urls $zip $info.sha256
    Write-Step "校验通过，解压 $name 到项目目录"
    $stage=Join-Path $bin ("tmp-"+[guid]::NewGuid().ToString("N"))
    [void][IO.Directory]::CreateDirectory($stage)
    $archiveArg=Get-LocalOutput $zip
    $stageArg=Get-LocalOutput $stage
    & "$env:SystemRoot\System32\tar.exe" -xf $archiveArg -C $stageArg --strip-components 1
    if($LASTEXITCODE -ne 0){throw "解压 $name 失败。请将项目移至较短的可写路径并检查可用空间。"}
    $dest=Join-Path $bin $name
    if(Test-Path -LiteralPath $dest){
        Rename-Item -LiteralPath $dest -NewName ($name+"-old-"+[guid]::NewGuid().ToString("N"))
    }
    Move-Item -LiteralPath $stage -Destination $dest
    return $dest
}
function Get-ToolHome($exe){
    $app=Get-Command $exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if($app){return (Split-Path -Parent $app.Source)}
}
function Test-Tool($kind,$dir){
    if(!$dir -or !(Test-Path -LiteralPath $dir -PathType Container)){return $false}
    switch($kind){
        "node" {
            if(!(Test-Path -LiteralPath "$dir\node.exe") -or !(Test-Path -LiteralPath "$dir\npm.cmd")){return $false}
            $v=& "$dir\node.exe" -p "process.versions.node.split('.')[0]"
            return ($LASTEXITCODE -eq 0 -and [int]$v -ge 22)
        }
        "jdk" {
            foreach($cmd in "jar","java","javac"){if(!(Test-Path -LiteralPath "$dir\bin\$cmd.exe")){return $false}}
            return ((Get-Content -Raw -LiteralPath "$dir\release" -ErrorAction SilentlyContinue) -match '(?m)^JAVA_VERSION="(2[1-9]|[3-9]\d)(\.|")')
        }
        "tomcat" {
            foreach($item in "bin\bootstrap.jar","lib\servlet-api.jar","lib\catalina.jar","conf\server.xml","conf\web.xml","conf\jaspic-providers.xml"){
                if(!(Test-Path -LiteralPath "$dir\$item")){return $false}
            }
            $jar=[IO.Compression.ZipFile]::OpenRead("$dir\lib\catalina.jar")
            try{
                $entry=$jar.GetEntry("org/apache/catalina/util/ServerInfo.properties")
                if(!$entry){return $false}
                $reader=[IO.StreamReader]::new($entry.Open())
                try{return ($reader.ReadToEnd() -match 'server\.number\s*=\s*11\.0\.')}finally{$reader.Dispose()}
            }finally{$jar.Dispose()}
        }
        "mysql" {
            foreach($cmd in "mysql","mysqld","mysqladmin"){if(!(Test-Path -LiteralPath "$dir\bin\$cmd.exe")){return $false}}
            $v=& "$dir\bin\mysqld.exe" --no-defaults --version
            return ($LASTEXITCODE -eq 0 -and $v -match 'Ver 9\.6\.')
        }
    }
}
function Find-LocalTool($name,$places){
    $choices=@("$bin\$name")
    if(!$Portable){$choices+=$places}
    foreach($dir in $choices){
        if(Test-Tool $name $dir){
            Write-Step "使用 $name  $dir"
            return $dir
        }
    }
}

function Assert-InstallSpace($found) {
    # Approximate peak space for the pinned tools including archives, in MiB.
    $sizes=@{node=180; jdk=600; tomcat=60; mysql=1650}
    $required=0
    foreach($name in $sizes.Keys){
        if(!$found[$name]){$required+=$sizes[$name]}
    }
    if(!(Test-Path -LiteralPath "$run\data\auto.cnf")){$required+=650}
    if(!(Test-Path -LiteralPath "$root\node_modules\.eco-install")){$required+=700}
    if(!$required){return}
    $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($root))
    $free=[math]::Floor($drive.AvailableFreeSpace/1MB)
    Write-Step "项目盘 $($drive.Name) 可用 $free MiB，本次安装预计需 $required MiB"
    if($free -lt $required){
        throw "项目盘空间不足，下载前已停止。请将源码解压到可用空间至少 $required MiB 的磁盘，再运行 00。"
    }
}
function Resolve-LocalTool($name,$found){
    if($found){return $found}
    if($Action -eq "stop"){throw "找不到 $name，请先运行 00 一键部署。"}
    $dir=Install-LocalTool $name
    if(!(Test-Tool $name $dir)){throw "$name 无法运行。请检查系统架构，MySQL 需要 Microsoft Visual C++ x64 运行库。"}
    return $dir
}

$lock=$null
try{
    if(!$IsWindows -and $env:OS -ne "Windows_NT"){throw "需要 Windows 10/11 x64"}
    if(![Environment]::Is64BitProcess -or $env:PROCESSOR_ARCHITECTURE -ne "AMD64"){throw "请在 Windows x64 下运行。"}
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    foreach($p in $run,$bin,$cache,"$run\deploy.log","$run\deploy.lock","$run\repository","$run\npm","$run\browsers"){
        [void](Get-LocalOutput $p)
    }
    foreach($p in $run,$bin,$cache){[void][IO.Directory]::CreateDirectory($p)}
    try{$lock=[IO.File]::Open("$run\deploy.lock","OpenOrCreate","ReadWrite","None")}
    catch{throw "已有部署任务在运行或目录不可写，请稍后再试。"}
    Write-Step "[$Action] 检查运行环境和端口"
    if(!$env:JAVA_HOME){$env:JAVA_HOME=$env:ECO_JDK}
    $mysqlPlaces=@($env:ECO_MYSQL,"C:\Program Files\MySQL\MySQL Server 9.6")
    if($Action -ne "stop"){
        $jdkPlaces=@($env:ECO_JDK,$env:JAVA_HOME)
        $jdkCmd=Get-ToolHome javac.exe
        if($jdkCmd){$jdkPlaces+=Split-Path -Parent $jdkCmd}
        foreach($parent in "Java","Microsoft","Eclipse Adoptium"){
            $jdkPlaces+=@(Get-ChildItem -Path "$env:ProgramFiles\$parent\jdk*" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -ExpandProperty FullName)
        }
        $tomcatPlaces=@($env:ECO_TOMCAT,$env:CATALINA_HOME,"C:\Tomcat 11.0","C:\Program Files\Apache Software Foundation\Tomcat 11.0")
    }
    $found=@{}
    $found.node=Find-LocalTool node @((Get-ToolHome node.exe))
    $found.mysql=Find-LocalTool mysql $mysqlPlaces
    if($Action -ne "stop"){
        $found.jdk=Find-LocalTool jdk $jdkPlaces
        $found.tomcat=Find-LocalTool tomcat $tomcatPlaces
        Assert-InstallSpace $found
    }
    $nodeDir=Resolve-LocalTool node $found.node
    $env:Path="$nodeDir;$env:Path"
    $node="$nodeDir\node.exe"
    if($Action -ne "prepare"){
        & $node tools/instance.mjs
        if($LASTEXITCODE){throw "端口检查未通过。请先在原副本运行 03_停止项目.bat。"}
    }
    if($Action -ne "stop"){
        $env:ECO_JDK=Resolve-LocalTool jdk $found.jdk
        $env:JAVA_HOME=$env:ECO_JDK
        $env:Path="$env:ECO_JDK\bin;$env:Path"
        $env:ECO_TOMCAT=Resolve-LocalTool tomcat $found.tomcat
    }else{$env:Path="$bin\jdk\bin;$env:Path"}
    $env:ECO_MYSQL=Resolve-LocalTool mysql $found.mysql
    if($Action -ne "stop"){
        Write-Step "检查 Java 依赖"
        $env:ECO_REPO=Join-Path $run "repository"
        foreach($j in $manifest.jars){
            $target=Join-Path $env:ECO_REPO $j.file
            [void](Get-LocalOutput $target)
            if(Test-Digest $target $j.sha256){continue}
            [void][IO.Directory]::CreateDirectory((Split-Path -Parent $target))
            $existing=Join-Path "$env:USERPROFILE\.m2\repository" $j.file
            if(!$Portable -and (Test-Digest $existing $j.sha256)){
                Copy-Item -LiteralPath $existing -Destination $target -Force
            }else{
                Get-VerifiedFile @("https://repo.maven.apache.org/maven2/$($j.file)","https://repo1.maven.org/maven2/$($j.file)") $target $j.sha256
            }
        }
        $env:npm_config_cache="$run\npm"
        $env:PLAYWRIGHT_BROWSERS_PATH="$run\browsers"
        Write-Step "检查前端依赖和浏览器"
        & $node tools/prepare.mjs
        if($LASTEXITCODE){throw "依赖安装失败，请检查网络和上方 npm 或浏览器安装提示。"}
    }
    if($Action -ne "prepare"){
        $mode=$Action
        if($mode -eq "deploy"){$mode="start"}
        Write-Step "执行 $mode ，首次启动需等待建库和编译"
        & $node tools/launcher.mjs $mode
        if($LASTEXITCODE){throw "启动器执行失败。请查看上方输出和 .runtime 目录内的日志。"}
        if($mode -ne "stop"){
            $url="http://localhost:18280/ads/"
            if($mode -eq "center"){$url="http://127.0.0.1:18290/"}
            Write-Step "入口  $url"
            if(!$NoOpen -and $env:ECO_NO_OPEN -ne "1"){Start-Process -FilePath $url}
        }
    }
    Write-Step "完成"
}catch{
    $msg=$_.Exception.Message
    if($lock){Write-Step "失败  $msg"}
    Write-Host "$msg  (line $($_.InvocationInfo.ScriptLineNumber))" -ForegroundColor Red
    exit 1
}finally{if($lock){$lock.Dispose()}}
