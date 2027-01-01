[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$utf8=[Text.UTF8Encoding]::new($false)
$old=@{
 'windows/bootstrap.ps1'='657714045d52822c7d0acbdf958e510b651f0c9db1af5a74a4efbe6f8a76a752'
 'windows/server.mjs'='4f0b6122827a830727206d9fe7f77a86b894f8d80cb53b78b14a73bb72d98c13'
}
$new=@{
 'windows/bootstrap.ps1'='BOOTSTRAP_SHA256'
 'windows/server.mjs'='SERVER_SHA256'
}
function Assert-PlainPath($file){
    if((Get-Item -LiteralPath $file -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "不支持链接路径 $file"}
}
function Get-Digest($file){
    Assert-PlainPath $file
    return (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Set-VerifiedFile($file,[byte[]]$bytes){
    $tmp=$file+'.'+[guid]::NewGuid().ToString('N')+'.tmp'
    $backup=$tmp+'.old'
    [IO.File]::WriteAllBytes($tmp,$bytes)
    try{
        for($n=0;;$n++){
            try{[IO.File]::Replace($tmp,$file,$backup);break}
            catch{
                if($n -ge 4 -or ![IO.File]::Exists($tmp)){throw}
                Start-Sleep -Milliseconds 250
            }
        }
    }finally{if([IO.File]::Exists($tmp)){[IO.File]::Delete($tmp)}}
    try{[IO.File]::Delete($backup)}catch{Write-Warning "临时备份已保留 $backup"}
}
$locks=@()
$changes=@()
$done=@()
try{
    $base=Split-Path -Parent $PSScriptRoot
    if(!(Test-Path -LiteralPath "$base\00_一键部署.cmd") -and (Split-Path -Leaf $base) -like 'AdEco-LogFix*'){
        $base=Split-Path -Parent $base
    }
    if(!(Test-Path -LiteralPath "$base\00_一键部署.cmd") -or !(Test-Path -LiteralPath "$base\请先阅读.txt")){
        throw '请把整个 AdEco-LogFix 文件夹放在解压后的双机包根目录，与 00_一键部署.cmd 并列。'
    }
    Assert-PlainPath $base
    Assert-PlainPath $PSScriptRoot
    $apps=@('ads','mall','news','reels' | Where-Object {Test-Path -LiteralPath "$base\$_" -PathType Container})
    if(($apps -join ',') -notin 'ads','mall,news,reels'){throw '未识别到完整的 V4.0 Connect 双机包。'}
    foreach($key in $new.Keys){
        $source=Join-Path $PSScriptRoot (Split-Path -Leaf $key)
        if((Get-Digest $source) -cne $new[$key]){throw "补丁不完整 $key"}
    }
    foreach($id in $apps){
        $dir=Join-Path $base $id
        foreach($f in $dir,"$dir\windows","$dir\role.json","$dir\checksums.json"){Assert-PlainPath $f}
        if(Test-Path -LiteralPath "$dir\private"){
            Assert-PlainPath "$dir\private"
            $lock="$dir\private\control.lock"
            if(Test-Path -LiteralPath $lock){Assert-PlainPath $lock}
            try{$locks+=[IO.File]::Open($lock,'OpenOrCreate','ReadWrite','None')}
            catch{throw "$id 正在操作或没有访问权限。请用原账户，等部署或状态检查结束后重试。"}
        }
        $role=Get-Content -LiteralPath "$dir\role.json" -Raw -Encoding UTF8 | ConvertFrom-Json
        $index="$dir\checksums.json"
        $original=[IO.File]::ReadAllText($index,$utf8)
        $manifest=$original | ConvertFrom-Json
        if($role.site -cne $id -or $role.release -cne '4.0-Connect' -or (Get-Digest "$dir\role.json") -cne $manifest.'role.json' -or
           (Get-Digest "$dir\paired-install.json") -cne $manifest.'paired-install.json'){throw "$id 配套包校验失败。请检查原始文件。"}
        $next=$original
        foreach($key in 'windows/bootstrap.ps1','windows/server.mjs'){
            $dest=Join-Path $dir $key
            $actual=Get-Digest $dest
            # A known new file and an old index can occur after an interrupted repair.
            if($manifest.$key -cnotin $old[$key],$new[$key] -or $actual -cnotin $old[$key],$new[$key]){
                throw "$id 的 $key 不是适用版本。不会替换自定义文件。"
            }
            if($actual -ceq $old[$key]){
                $source=Join-Path $PSScriptRoot (Split-Path -Leaf $key)
                $changes+=@{file=$dest;before=[IO.File]::ReadAllBytes($dest);after=[IO.File]::ReadAllBytes($source)}
            }
            if($manifest.$key -ceq $old[$key]){
                if([regex]::Matches($next,$old[$key]).Count -ne 1){throw "$id 校验清单异常"}
                $next=$next.Replace($old[$key],$new[$key])
            }
        }
        if($next -cne $original){
            $changes+=@{file=$index;before=[IO.File]::ReadAllBytes($index);after=$utf8.GetBytes($next)}
        }
    }
    foreach($c in $changes){
        Set-VerifiedFile $c.file $c.after
        $done+=$c
    }
    foreach($id in $apps){
        $manifest=Get-Content -LiteralPath "$base\$id\checksums.json" -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach($key in $new.Keys){
            if((Get-Digest "$base\$id\$key") -cne $new[$key] -or $manifest.$key -cne $new[$key]){throw "$id 修复后校验失败"}
        }
        Write-Host "[$id] 日志处理程序已核对。"
    }
    Write-Host 'AdEco log fix OK.' -ForegroundColor Green
    Write-Host "请返回 $base 继续运行原来的 00_一键部署.cmd。已部署成功的站点可直接运行 02_检查状态.cmd。"
}catch{
    Write-Host ("修复未完成  "+$_.Exception.Message) -ForegroundColor Red
    [array]::Reverse($done)
    foreach($c in $done){
        try{Set-VerifiedFile $c.file $c.before}
        catch{Write-Host ("请保留目录并重试修复，未恢复 "+$c.file) -ForegroundColor Red}
    }
    exit 1
}finally{
    foreach($l in $locks){$l.Dispose()}
}
