[CmdletBinding()]
param([string]$InputDirectory='.runtime\v3-rc-zips-p2b986dc',[string]$Destination='releases\AdEco-Windows-Server',[switch]$V4,[switch]$Connect,[string]$AcmeArchive='')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
. "$PSScriptRoot\windows-login-release.ps1"
$utf8=[Text.UTF8Encoding]::new($false)
if($Connect){$V4=$true}
if($V4){
    if(!$PSBoundParameters.ContainsKey('InputDirectory')){throw 'V4 requires an explicit clean-tested package directory.'}
    if(!$PSBoundParameters.ContainsKey('Destination')){$Destination=if($Connect){'releases\AdEco-Windows-Server-V4.0-Connect'}else{'releases\AdEco-Windows-Server-V4.0-P0'}}
    $guideRoot=Join-Path $PSScriptRoot $(if($Connect){'windows\connect'}else{'windows\v4'})
}else{$guideRoot=Join-Path $PSScriptRoot 'windows'}
$source=(Resolve-Path -LiteralPath $InputDirectory).Path
$out=[IO.Path]::GetFullPath($Destination)
[void][IO.Directory]::CreateDirectory($out)
$base=Join-Path (Resolve-Path '.runtime').Path ('windows-pack-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($base)
if($AcmeArchive){
    if(!$Connect){throw 'ACME requires a Connect build'}
    $archivePath=(Resolve-Path -LiteralPath $AcmeArchive).Path
    if((Get-FileHash -LiteralPath $archivePath).Hash -ne '05a5433f6d64b1d8998e9cea2a18c78cbae1741a08ff3e2be4c34d33d88883d3'){throw 'Unexpected lego archive; expected official Windows x64 v5.10.3'}
    [IO.Compression.ZipFile]::ExtractToDirectory($archivePath,"$base\lego")
    if((Get-FileHash -LiteralPath "$base\lego\lego.exe").Hash -ne '73029398d87a666f6a3f1632d033a6ba720ff6a540e40e5950294ed24a9c9eb9'){throw 'lego payload mismatch'}
}
$entrypoints=[ordered]@{'00_一键部署.cmd'='deploy';'01_启动网站.cmd'='start';'02_检查状态.cmd'='status';'03_停止网站.cmd'='stop'}
$hashes=@()
foreach($site in 'ads','mall','news','reels'){
    $archive=if($V4){Join-Path $source "$site-v4.0-p0.zip"}else{Join-Path $source "$site-v3.0-rc.zip"}
    [IO.Compression.ZipFile]::ExtractToDirectory($archive,$base)
    $role=Join-Path $base $site
    Push-Location -LiteralPath $role
    try{
        node role.mjs verify
        if($LASTEXITCODE){throw "Invalid input package $site"}
        $list=Get-Content -LiteralPath 'checksums.json' -Raw -Encoding UTF8|ConvertFrom-Json
        if((Get-Content 'role.json' -Raw -Encoding UTF8|ConvertFrom-Json).site -ne $site){throw 'Wrong package'}
        foreach($file in Get-ChildItem -Recurse -File -Force){
            $relative=$file.FullName.Substring($role.Length+1).Replace('\','/')
            if($relative -ne 'checksums.json' -and !$list.$relative){throw "Unexpected input file $relative"}
        }
        if($V4){
            [IO.File]::WriteAllText("$role/role.json",(@{site=$site;release=$(if($Connect){'4.0-Connect'}else{'4.0-P0'})}|ConvertTo-Json),$utf8)
            $list.'role.json'=(Get-FileHash -LiteralPath "$role/role.json").Hash.ToLowerInvariant()
            $spec=Get-Content -LiteralPath "$role/adpulse-api.json" -Raw -Encoding UTF8|ConvertFrom-Json
            if($spec.info.version -ne '4.0.0'){throw "Invalid V4 contract in $site"}
            $war=[IO.Compression.ZipFile]::OpenRead("$role/$site.war")
            try{
                if(!$war.GetEntry('WEB-INF/classes/eco/SiteContract.class') -or $war.GetEntry('WEB-INF/runtime.properties')){throw "Unsafe or outdated WAR $site"}
                if($Connect -and $site -eq 'ads'){
                    foreach($needed in 'WEB-INF/classes/eco/BillingRules.class','WEB-INF/classes/eco/WebCatalog.class','connect/publisher.zip','connect/commerce.zip','connect/index.html','adpulse.js','sdk.js','web-card.css','web-card.js','WEB-INF/classes/eco/WebAds.class','WEB-INF/classes/eco/WebPlacement.class'){
                        if(!$war.GetEntry($needed)){throw "Missing Connect component $needed"}
                    }
                    if(!(Test-Path -LiteralPath "$role/ads/v4-connect.sql")){throw 'Missing Connect migration'}
                }
                if($site -eq 'ads' -and !$war.GetEntry('WEB-INF/classes/eco/CommerceIntake.class')){throw 'Missing intake service'}
            }finally{$war.Dispose()}
        }
        if($site -eq 'ads'){
            New-AdsLoginRelease -RoleRoot $role -Output $out -Stage $base -ToolDir $PSScriptRoot -FullBuild:$V4
            $list.'ads.war'=(Get-FileHash -LiteralPath "$role\ads.war").Hash.ToLowerInvariant()
        }
        Copy-Item -LiteralPath "$PSScriptRoot\role.mjs" -Destination "$role\role.mjs" -Force
        $list.'role.mjs'=(Get-FileHash -LiteralPath "$role\role.mjs").Hash.ToLowerInvariant()
        [void][IO.Directory]::CreateDirectory("$role\windows")
        $newFiles=@('windows/server.mjs','windows/demo-users.mjs','windows/bootstrap.ps1','windows/dependencies.json')
        if($AcmeArchive){$newFiles+=@('windows/acme.mjs','windows/CertificateClock.java')}
        foreach($file in $newFiles){Copy-Item -LiteralPath "$PSScriptRoot\$file" -Destination "$role\$file"}
        if($AcmeArchive -and $site -in 'ads','mall'){
            Copy-Item -LiteralPath "$base\lego\lego.exe" -Destination "$role\windows\lego.exe"
            Copy-Item -LiteralPath "$base\lego\LICENSE" -Destination "$role\windows\lego-LICENSE.txt"
            $newFiles+=@('windows/lego.exe','windows/lego-LICENSE.txt')
        }
        foreach($name in $entrypoints.Keys){
            $template=Get-Content "$PSScriptRoot\windows\entry.cmd" -Raw -Encoding ASCII
            [IO.File]::WriteAllText("$role\$name",$template.Replace('ACTION',$entrypoints[$name]),[Text.Encoding]::ASCII)
            $newFiles+=$name
        }
        $guide=Get-Content "$guideRoot\使用说明.txt" -Raw -Encoding UTF8
        [IO.File]::WriteAllText("$role\部署前先读.txt",$guide,[Text.UTF8Encoding]::new($true))
        $newFiles+='部署前先读.txt'
        foreach($file in $newFiles){
            $list | Add-Member -MemberType NoteProperty -Name $file -Value (Get-FileHash -Algorithm SHA256 -LiteralPath "$role\$file").Hash.ToLowerInvariant()
        }
        [IO.File]::WriteAllText("$role\checksums.json",($list|ConvertTo-Json -Depth 5),$utf8)
        node role.mjs verify
        if($LASTEXITCODE){throw "Invalid output $site"}
    }finally{Pop-Location}
    $name=if($Connect){"$site-v4.0-connect-windows-x64.zip"}elseif($V4){"$site-v4.0-p0-windows-x64.zip"}else{"$site-v3.0-windows-x64.zip"}
    $tmp=Join-Path $base $name
    # .NET Framework uses the UTF8 singleton to set the ZIP language bit on Chinese names.
    [IO.Compression.ZipFile]::CreateFromDirectory($role,$tmp,[IO.Compression.CompressionLevel]::Fastest,$true,[Text.Encoding]::UTF8)
    $verify=[IO.Compression.ZipFile]::OpenRead($tmp)
    try{
        $names=@($verify.Entries | ForEach-Object {$_.FullName.Replace('\','/')})
        foreach($entryName in $entrypoints.Keys){if("$site/$entryName" -notin $names){throw "ZIP entry name mismatch: $entryName"}}
    }finally{$verify.Dispose()}
    Copy-Item -LiteralPath $tmp -Destination "$out\$name" -Force
    $hashes+=((Get-FileHash "$out\$name" -Algorithm SHA256).Hash.ToLowerInvariant()+'  '+$name)
}
if(!$V4){
$hashes+=((Get-FileHash "$out\ads-login-update.zip" -Algorithm SHA256).Hash.ToLowerInvariant()+'  ads-login-update.zip')
$patch=Join-Path $base 'demo-accounts'
[void][IO.Directory]::CreateDirectory($patch)
foreach($file in 'demo-users.mjs','demo-update.mjs','demo-update.ps1','演示账号更新.txt'){
    Copy-Item -LiteralPath "$PSScriptRoot\windows\$file" -Destination $patch
}
$entry=(Get-Content "$PSScriptRoot\windows\entry.cmd" -Raw -Encoding ASCII).Replace('.\windows\bootstrap.ps1','.\demo-update.ps1')
[IO.File]::WriteAllText("$patch\01-apply.cmd",$entry.Replace('ACTION','apply'),[Text.Encoding]::ASCII)
[IO.File]::WriteAllText("$patch\02-rollback.cmd",$entry.Replace('ACTION','rollback'),[Text.Encoding]::ASCII)
$name='demo-accounts-update.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($patch,"$base\$name",[IO.Compression.CompressionLevel]::Optimal,$true,$utf8)
Copy-Item -LiteralPath "$base\$name" -Destination "$out\$name" -Force
$hashes+=((Get-FileHash "$out\$name" -Algorithm SHA256).Hash.ToLowerInvariant()+'  '+$name)
}
if($Connect){
    foreach($file in '00_生成双机部署包.cmd','pair-build.ps1','pair-tls.ps1','pair-ui.ps1','pair-offline.ps1'){
        Copy-Item -LiteralPath "$guideRoot\$file" -Destination "$out\$file" -Force
        $hashes+=((Get-FileHash -LiteralPath "$out\$file" -Algorithm SHA256).Hash.ToLowerInvariant()+'  '+$file)
    }
}
[IO.File]::WriteAllText("$out\SHA256SUMS.txt",($hashes -join [Environment]::NewLine),$utf8)
Copy-Item -LiteralPath "$guideRoot\使用说明.txt" -Destination "$out\部署前先读.txt" -Force
Copy-Item -LiteralPath "$guideRoot\部署助手.html" -Destination "$out\部署助手.html" -Force
Write-Output $out
