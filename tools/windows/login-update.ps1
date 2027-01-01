[CmdletBinding()]
param([ValidateSet('update','rollback')][string]$Action='update',[string]$AdsDirectory)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$lock=$null
function Assert-Hash([string]$File,[string]$Expected){
    if(!(Test-Path -LiteralPath $File -PathType Leaf) -or (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $Expected){
        throw "文件缺失或与预期版本不符。未覆盖 $File"
    }
}
function Assert-Regular([string]$File){
    if((Test-Path -LiteralPath $File) -and ((Get-Item -LiteralPath $File -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){
        throw "拒绝更新链接或联接点 $File"
    }
}
function Install-File($From,$To,$Digest,[switch]$Replace){
    Assert-Regular $To
    if(!$Replace -and (Test-Path -LiteralPath $To)){
        Assert-Hash $To $Digest
        return
    }
    $temp=Join-Path (Split-Path -Parent $To) ('.login-'+[Guid]::NewGuid().ToString('N')+'.tmp')
    try{
        [IO.File]::Copy($From,$temp,$false)
        Assert-Hash $temp $Digest
        if($Replace){[IO.File]::Replace($temp,$To,[System.Management.Automation.Language.NullString]::Value)}else{[IO.File]::Move($temp,$To)}
    }finally{
        if([IO.File]::Exists($temp)){[IO.File]::Delete($temp)}
    }
}
try{
    $manifest=Get-Content -Raw -Encoding UTF8 -LiteralPath "$PSScriptRoot\manifest.json"|ConvertFrom-Json
    if(!$AdsDirectory){
        $parent=Split-Path -Parent $PSScriptRoot
        $options=@($parent,"$parent\ads")
        if((Split-Path -Leaf $parent) -like 'ads-login-update*'){$options+=Join-Path (Split-Path -Parent $parent) 'ads'}
        $matchesFound=@($options|Where-Object {Test-Path -LiteralPath "$_\private\run\webapps\ads\index.html"})
        if($matchesFound.Count -ne 1){throw '找不到唯一的聚量实例。请将 ads-login-update 文件夹解压到 ads 文件夹旁边，例如 C:\AdEco\ads-login-update。'}
        $AdsDirectory=$matchesFound[0]
    }
    $root=(Resolve-Path -LiteralPath $AdsDirectory).Path
    $private=Join-Path $root 'private'
    $web="$private\run\webapps\ads"
    $index="$web\index.html"
    $backup="$private\catalog-backup-$($manifest.after.Substring(0,12))"
    foreach($f in @($root,$private,"$private\control.lock","$private\run","$private\run\webapps",$web,"$web\assets",$index,$backup,"$backup\index.html")){Assert-Regular $f}
    if((Get-Content -Raw -LiteralPath "$root\role.json" -Encoding UTF8|ConvertFrom-Json).site -ne 'ads'){throw '请选择已安装的聚量智投目录'}
    try{$lock=[IO.File]::Open("$private\control.lock",'OpenOrCreate','ReadWrite','None')}catch{throw '无法锁定站点。请用原部署账户操作，并确认没有其他部署任务。'}
    Write-Host "聚量智投  $root" -ForegroundColor Cyan
    $current=(Get-FileHash -LiteralPath $index -Algorithm SHA256).Hash
    # Accept the original Windows build and the later server-only login page.
    $login='1DB9DD935C459DAD631FC10C8DE61DC6251841B693AFBF16F1D5D2EA0518756F'
    $loginWar='1524DBA0E666A91BBB520EF4547AA9D1532F104B3600ACC84B90CAA30C299CDB'
    $prior=@($manifest.before,$login)
    if($current -notin ($prior+@($manifest.after))){throw '当前首页与补丁不匹配。为保护其他版本及自定义页面，已停止。'}
    if($Action -eq 'rollback'){
        if($current -in $prior){Write-Host '当前已经是更新前的版本。'}
        else{
            $previous=(Get-FileHash -LiteralPath "$backup\index.html").Hash
            if($previous -notin $prior){throw '找不到可靠的首页备份。'}
            Install-File "$backup\index.html" $index $previous -Replace
            Write-Host '已恢复原首页。'
        }
    }else{
        Assert-Hash "$PSScriptRoot\payload\index.html" $manifest.after
        foreach($p in $manifest.assets.PSObject.Properties){
            if($p.Name -notmatch '^[A-Za-z0-9_-]+\.(css|js)$'){throw '资源清单无效'}
            Assert-Hash "$PSScriptRoot\payload\assets\$($p.Name)" $p.Value
            if(Test-Path -LiteralPath "$web\assets\$($p.Name)"){Assert-Hash "$web\assets\$($p.Name)" $p.Value}
        }
        $names=@('WEB-INF/classes/eco/MallProducts.class','mall-products.jsp')
        foreach($dir in "$web\WEB-INF","$web\WEB-INF\classes","$web\WEB-INF\classes\eco"){ Assert-Regular $dir }
        foreach($name in $names){
            $hash=$manifest.backend.$name
            Assert-Hash "$PSScriptRoot\payload\$name" $hash
            Assert-Regular "$web\$name"
            if(Test-Path -LiteralPath "$web\$name"){Assert-Hash "$web\$name" $hash}
        }
        if($current -in $prior){
            $war=(Get-FileHash -LiteralPath "$root\ads.war").Hash
            if($war -ne $manifest.originalWar -and !($current -eq $login -and $war -eq $loginWar)){
                throw '当前 WAR 与支持的版本不匹配，已停止。'
            }
            [void][IO.Directory]::CreateDirectory($backup)
            Install-File $index "$backup\index.html" $current
        }
        foreach($name in $names){
            Install-File "$PSScriptRoot\payload\$name" "$web\$name" $manifest.backend.$name
        }
        foreach($p in $manifest.assets.PSObject.Properties){
            Install-File "$PSScriptRoot\payload\assets\$($p.Name)" "$web\assets\$($p.Name)" $p.Value
        }
        if($current -in $prior){
            Assert-Hash $index $current
            Install-File "$PSScriptRoot\payload\index.html" $index $manifest.after -Replace
            Write-Host "已更新投放工作台。旧首页备份在 $backup"
        }else{Write-Host '工作台已是新版本，已核对资源。'}
    }
    Write-Host '无需重启。请等待约 10 秒，在浏览器按 Ctrl + F5 刷新。' -ForegroundColor Green
}catch{
    Write-Host ('操作失败  '+$_.Exception.Message) -ForegroundColor Red
    exit 1
}finally{
    if($lock){$lock.Dispose()}
}
