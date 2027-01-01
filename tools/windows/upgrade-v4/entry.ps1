[CmdletBinding()]
param(
  [ValidateSet('check','apply','rollback')][string]$Action='check',
  [ValidateSet('ads','mall','news','reels')][string]$Site
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$OutputEncoding=[Console]::OutputEncoding
$parent=Split-Path -Parent $PSScriptRoot
$Action=$Action.ToLowerInvariant()
if(!$Site){
    $available=@('ads','mall','news','reels' | Where-Object {Test-Path -LiteralPath "$parent\$_\private\state.json" -PathType Leaf})
    if(!$available.Count){throw '未发现已部署站点。请将整个 upgrade-v4 目录解压到与 ads、mall、news 或 reels 同级的位置。'}
    Write-Host "操作 $Action    已部署站点 $($available -join '  ')"
    $Site=Read-Host '输入一个站点的英文名称后回车，按 Ctrl+C 取消'
    if($available -notcontains $Site){throw '所选站点未部署'}
}
$selected=$Site.ToLowerInvariant()
$root=Join-Path $parent $selected
Set-Location -LiteralPath $root
$private=Join-Path $root 'private'
$tools=Join-Path $parent 'AdEco-runtime'
$lock=$null
$toolLock=$null

# BOOTSTRAP_FUNCTIONS

try {
    if($env:OS -ne 'Windows_NT' -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -or ![Environment]::Is64BitProcess -or $PSVersionTable.PSVersion.Major -lt 5){throw '请使用 Windows x64 的 64 位 PowerShell 5.1 或更新版本'}
    if($root -notmatch '^[A-Za-z]:\\' -or $root.Length -gt 110 -or $root.Contains(';')){throw '需要短路径的本地 Windows Server 站点目录'}
    foreach($f in @($parent,$PSScriptRoot,$root,$private,$tools)){Assert-PlainDirectory $f}
    foreach($f in @('private\state.json','private\data\auto.cnf','config.json','checksums.json','windows\dependencies.json','role.json')){
        if(!(Test-Path -LiteralPath "$root\$f" -PathType Leaf)){throw "缺少 $f。仅支持已完成安装的 V3 站点"}
    }
    New-PrivateDirectory $private
    try{$lock=[IO.File]::Open("$private\control.lock",'OpenOrCreate','ReadWrite','None')}catch{throw '本站已有操作正在执行'}
    if(!(Test-Digest "$PSScriptRoot\upgrade.mjs" 'NODE_DIGEST')){throw '升级程序校验失败，请重新解压'}
    $manifest=Get-Content -LiteralPath 'checksums.json' -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach($file in 'windows/dependencies.json','windows/bootstrap.ps1','windows/server.mjs','role.json','role.mjs'){
        if(!(Test-Digest "$root\$file" $manifest.$file)){throw "原站控制程序不完整或已被修改 $file"}
    }
    if((Get-Content -LiteralPath 'role.json' -Raw -Encoding UTF8|ConvertFrom-Json).site -cne $selected){throw '站点标识与目录不一致'}
    $deps=Get-Content -LiteralPath "$root\windows\dependencies.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    Write-Stage "[$selected] V4.0 P0  $Action   $root"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $Portable=$false
    # BOOTSTRAP_ENVIRONMENT
    foreach($name in 'node','jdk','tomcat','mysql'){
        $dest=Join-Path $tools ($name+'-'+$deps.$name.sha256.Substring(0,12))
        Assert-PlainDirectory $dest
        foreach($dir in (@($dest)+$places.$name)){
            if(Test-Tool $name $dir){$resolved[$name]=$dir;break}
        }
        if(!$resolved.$name){throw "未找到本站使用的 $name。请恢复原站运行环境，勿重新安装站点"}
    }
    $toolLock.Dispose()
    $env:ECO_JDK=$resolved.jdk
    $env:ECO_TOMCAT=$resolved.tomcat
    $env:ECO_MYSQL=$resolved.mysql
    $env:ECO_CONFIG=$null
    $env:ECO_BASE=$null
    $env:ADECO_PFX_PASSWORD=$null
    & "$($resolved.node)\node.exe" "$PSScriptRoot\upgrade.mjs" $Action $selected
    if($LASTEXITCODE){throw "操作未完成，详情见 $private\setup.log"}
    Write-Stage "[$selected] 完成"
}catch{
    Write-Host ("操作终止  "+$_.Exception.Message) -ForegroundColor Red
    exit 1
}finally{
    if($toolLock){$toolLock.Dispose()}
    if($lock){$lock.Dispose()}
}
