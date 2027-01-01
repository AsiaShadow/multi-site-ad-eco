[CmdletBinding()]
param([Parameter(Mandatory)][ValidateSet('apply','rollback')][string]$Action)
$ErrorActionPreference='Stop'
function Assert-RegularPath([string]$Path){
    if((Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "不支持链接目录 $Path"}
}
function Find-Executable($Paths){
    foreach($file in $Paths){
        if($file -and (Test-Path -LiteralPath $file -PathType Leaf)){
            Assert-RegularPath $file
            return $file
        }
    }
    throw '未找到原安装的 Node.js 或 MySQL，请使用原部署账户并保留同级 AdEco-runtime 目录。'
}
function Get-InstalledSites([string]$Folder){
    foreach($site in 'ads','mall','news','reels'){
        if(Test-Path -LiteralPath "$Folder\$site\private\state.json" -PathType Leaf){$site}
    }
}
try{
    $parent=Split-Path -Parent $PSScriptRoot
    $sites=@(Get-InstalledSites $parent)
    if(!$sites.Count -and (Split-Path -Leaf $parent) -like 'demo-accounts*'){
        $parent=Split-Path -Parent $parent
        $sites=@(Get-InstalledSites $parent)
    }
    if(!$sites.Count){throw '未找到已部署站点。请将 demo-accounts 解压到与 ads 或分站并列的位置，使用原部署账户运行。'}
    Assert-RegularPath $parent
    $runtime=Join-Path $parent 'AdEco-runtime'
    $cmd=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $node=Find-Executable @("$runtime\node-4263b6f719b2\node.exe",$cmd.Source,"$env:ProgramFiles\nodejs\node.exe")
    $bins=@("$runtime\mysql-e799c423e1df\bin\mysql.exe")
    if($env:ECO_MYSQL){$bins+="$env:ECO_MYSQL\bin\mysql.exe"}
    $mysql=Find-Executable ($bins+@("$env:ProgramFiles\MySQL\MySQL Server 9.6\bin\mysql.exe"))
    $env:MYSQL_PWD=$null
    $env:NODE_OPTIONS=$null
    $confirm='local'
    $external=$false
    foreach($site in $sites){
        $root=Join-Path $parent $site
        foreach($dir in $root,"$root\private","$root\private\state.json","$root\config.json"){Assert-RegularPath $dir}
        $origin=(Get-Content -LiteralPath "$root\config.json" -Raw -Encoding UTF8 | ConvertFrom-Json).publicOrigin
        if(([uri]$origin).Host -notin 'localhost','127.0.0.1'){$external=$true}
        Write-Host "  $site   $origin/$site/"
    }
    if($Action -eq 'apply' -and $external){
        Write-Host '列出的站点将使用公开的固定演示密码，包含管理员。请先限制防火墙来源，仅允许演示成员及必要的站点服务器访问。' -ForegroundColor Yellow
        $confirm=Read-Host '确认已限制访问，输入 DEMO 继续，其他输入取消'
        if($confirm -cne 'DEMO'){throw '已取消，没有更改任何密码。'}
    }
    foreach($site in $sites){
        $root=Join-Path $parent $site
        $lock=$null
        try{
            try{$lock=[IO.File]::Open("$root\private\control.lock",'OpenOrCreate','ReadWrite','None')}catch{throw "$site 正在执行其他操作，稍后再试。"}
            & $node "$PSScriptRoot\demo-update.mjs" $Action $root $mysql $confirm
            if($LASTEXITCODE){throw "$site 未完成。各站单独处理，修复后可重新运行。"}
        }finally{if($lock){$lock.Dispose()}}
    }
    Write-Host '完成。请退出旧会话，用隐私窗口重新登录。' -ForegroundColor Green
}catch{
    Write-Host ("操作终止  "+$_.Exception.Message) -ForegroundColor Red
    exit 1
}
