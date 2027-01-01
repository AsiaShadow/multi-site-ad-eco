# Build the server-only UI separately so local builds keep their demo identities.
function New-AdsLoginRelease([string]$RoleRoot,[string]$Output,[string]$Stage,[string]$ToolDir,[switch]$FullBuild){
    $war=Join-Path $RoleRoot 'ads.war'
    $original=(Get-FileHash -LiteralPath $war -Algorithm SHA256).Hash.ToLowerInvariant()
    $patch=Join-Path $Stage 'ads-login-update'
    $ui=Join-Path $patch 'payload'
    [void][IO.Directory]::CreateDirectory($patch)
    Push-Location -LiteralPath "$ToolDir\..\ads\frontend"
    try{
        npm.cmd run build:server -- --outDir $ui | Out-Host
        if($LASTEXITCODE){throw 'Server frontend build failed'}
    }finally{Pop-Location}
    $files=@(Get-ChildItem -LiteralPath "$ui\assets" -File)
    if(!$files.Count){throw 'Missing built assets'}
    $manifest=[ordered]@{originalWar=$original;before='';after=(Get-FileHash -LiteralPath "$ui\index.html").Hash;assets=[ordered]@{}}
    foreach($file in $files){
        if($file.Name -notmatch '^[A-Za-z0-9_-]+\.(js|css)$'){throw "Unexpected UI file $file"}
        $manifest.assets[$file.Name]=(Get-FileHash -LiteralPath $file.FullName).Hash
        if($file.Extension -eq '.js' -and (Get-Content -LiteralPath $file.FullName -Encoding UTF8 -Raw) -match 'Demo@2026|演示身份|演示发布商|本地演示环境'){
            throw "Demo login found in $file"
        }
    }
    # The RC archive may predate the split-site catalogue. Include only these two
    # files from the current Java build, never the site's live WEB-INF settings.
    $backend=@('WEB-INF/classes/eco/MallProducts.class','mall-products.jsp')
    if($FullBuild){$backend=@()}
    $manifest.backend=[ordered]@{}
    if(!$FullBuild){
    $build=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath "$ToolDir\..\ads\target\ads.war").Path)
    try{
        foreach($name in $backend){
            $part=$build.GetEntry($name)
            if(!$part){throw "Rebuild ads.war first. Missing $name"}
            $file=Join-Path $ui $name
            [void][IO.Directory]::CreateDirectory((Split-Path -Parent $file))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($part,$file)
            $manifest.backend[$name]=(Get-FileHash -LiteralPath $file).Hash
        }
    }finally{$build.Dispose()}
    if((Get-FileHash -LiteralPath "$ToolDir\..\ads\src\main\webapp\mall-products.jsp").Hash -ne $manifest.backend['mall-products.jsp']){
        throw 'Rebuild ads.war to include the current catalogue handler'
    }
    }
    $archive=[IO.Compression.ZipFile]::Open($war,[IO.Compression.ZipArchiveMode]::Update)
    try{
        foreach($name in $backend){
            $part=$archive.GetEntry($name)
            if($part){$part.Delete()}
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $ui $name),$name)
        }
        $old=$archive.GetEntry('index.html')
        $prev=Join-Path $Stage 'old-index.html'
        [IO.Compression.ZipFileExtensions]::ExtractToFile($old,$prev)
        $manifest.before=(Get-FileHash -LiteralPath $prev).Hash
        $old.Delete()
        foreach($entry in @($archive.Entries|Where-Object FullName -match '^assets/[^/]+\.(js|css)$')){$entry.Delete()}
        foreach($asset in $files){
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$asset.FullName,('assets/'+$asset.Name))
        }
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,"$ui\index.html",'index.html')
    }finally{$archive.Dispose()}
    if($FullBuild){return}
    $utf=[Text.UTF8Encoding]::new($false)
    [IO.File]::WriteAllText("$patch\manifest.json",($manifest|ConvertTo-Json -Depth 5),$utf)
    Copy-Item -LiteralPath "$ToolDir\windows\login-update.ps1" -Destination "$patch\login-update.ps1"
    Copy-Item -LiteralPath "$ToolDir\windows\登录页更新.txt" -Destination "$patch\使用说明.txt"
    $template=(Get-Content "$ToolDir\windows\entry.cmd" -Raw -Encoding ASCII).Replace('.\windows\bootstrap.ps1','.\login-update.ps1')
    foreach($item in '01-update','02-rollback'){
        [IO.File]::WriteAllText("$patch\$item.cmd",$template.Replace('ACTION',$item.Substring(3)),[Text.Encoding]::ASCII)
    }
    $zip=Join-Path $Stage 'ads-login-update.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($patch,$zip,[IO.Compression.CompressionLevel]::Optimal,$true,$utf)
    Copy-Item -LiteralPath $zip -Destination "$Output\ads-login-update.zip" -Force
}
