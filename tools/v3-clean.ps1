# Local integration drill. Start with built WARs and running QA MySQL.
param([ValidatePattern('^[a-z0-9]{1,8}$')][string]$Run=([guid]::NewGuid().ToString('N').Substring(0,7)))
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:ECO_LAB_RUN=$Run
$env:TEMP=(Resolve-Path .runtime).Path
$env:TMP=$env:TEMP
if(Test-Path ".runtime/v3-lab-$Run"){throw "Choose a new run id"}
$dest=New-Item -ItemType Directory -Path ".runtime/v3-packages-$Run"
node tools/bundle.mjs
if($LASTEXITCODE){throw 'Bundle failed'}
$ErrorActionPreference="Stop";Add-Type -AssemblyName System.IO.Compression.FileSystem;
$dir=New-Item -ItemType Directory -Path ".runtime/v3-rc-zips-$Run";
foreach($s in @('ads','mall','news','reels')){ $source=(Resolve-Path ".runtime/v4-source-$Run/$s").Path;
$path=Join-Path $dir.FullName "$s-v4.0-p0.zip";
$bad=Get-ChildItem -Path $source -File -Recurse |Where-Object {$_.Name -match 'runtime.properties|\.p12$|\.pem$|\.key$|^config.json$|private.json|\.log$|答辩|\.env$'};if($bad){throw 'private files detected'};
$war=[IO.Compression.ZipFile]::OpenRead((Join-Path $source "$s.war"));try{if($war.Entries.FullName -contains 'WEB-INF/runtime.properties' -or $war.Entries.FullName -notcontains 'status.html'){throw "WAR check failed $s"}}finally{$war.Dispose()};
Push-Location -LiteralPath $source;try{node role.mjs verify;
if($LASTEXITCODE -ne 0){throw "bad package $s"}}finally{Pop-Location};
[IO.Compression.ZipFile]::CreateFromDirectory($source,$path,[IO.Compression.CompressionLevel]::Fastest,$true);
$archive=[IO.Compression.ZipFile]::OpenRead($path);try{Write-Output "$s $($archive.Entries.Count) items";if(($archive.Entries.FullName -replace '\\','/') -notcontains "$s/Commerce.md"){throw 'commerce guide missing'};if($s -eq 'ads' -and ($archive.Entries.FullName -replace '\\','/') -notcontains "$s/examples/v3-commerce.mjs"){throw 'commerce client missing'};if(($archive.Entries.FullName -replace '\\','/') -notcontains "$s/P2.md"){throw 'missing manual'};if(($archive.Entries.FullName -replace '\\','/') -notcontains "$s/role.mjs"){throw 'missing role'}}finally{$archive.Dispose()};[IO.Compression.ZipFile]::ExtractToDirectory($path,$dest.FullName) }
Write-Output "Clean install $Run"
node tools/v3-lab.mjs --install-lab
if($LASTEXITCODE){throw 'Installation failed'}
node tools/v3-test.mjs
if($LASTEXITCODE){throw 'HTTPS tests failed'}
if($env:ECO_ACCEPTANCE -eq 'ux'){node tools/v3-restore-drill.mjs --ux}else{node tools/v3-restore-drill.mjs --rc}
if($LASTEXITCODE){throw 'Restore drill failed'}
