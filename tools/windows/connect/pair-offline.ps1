# Build offline archives from an existing restricted V4.0 Connect pair.
# Verification and packaging run on the packaging PC only.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PairDirectory,
    [Parameter(Mandatory)][string]$CacheDirectory
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$utf8=[Text.UTF8Encoding]::new($false)
$source=(Resolve-Path -LiteralPath $PairDirectory).Path
$cache=(Resolve-Path -LiteralPath $CacheDirectory).Path
function Assert-Plain($path){
    if((Get-Item -Force -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "不支持链接路径 $path"}
}
function Get-Sha($file){
    Assert-Plain $file
    return (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Read-Text($archive,$name){
    $e=$archive.GetEntry($name)
    if(!$e){throw "缺少 $name"}
    $reader=[IO.StreamReader]::new($e.Open(),$utf8)
    try{return $reader.ReadToEnd()}finally{$reader.Dispose()}
}
function Write-Text($archive,$name,$text){
    $s=$archive.CreateEntry($name).Open()
    try{$bytes=$utf8.GetBytes($text);$s.Write($bytes,0,$bytes.Length)}finally{$s.Dispose()}
}
function Copy-Stream($archive,$name,$inputStream,$level){
    try{
        $s=$archive.CreateEntry($name,$level).Open()
        try{$inputStream.CopyTo($s)}finally{$s.Dispose()}
    }finally{$inputStream.Dispose()}
}
Assert-Plain $source
Assert-Plain $cache
$acl=Get-Acl -LiteralPath $source
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if(!$acl.AreAccessRulesProtected){throw '应使用生成器创建的专用部署包目录，以保护私钥。'}
foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $sid,'S-1-5-18'){throw '专用目录的权限不匹配'}
}
$checks=Get-Content -LiteralPath "$source\SHA256SUMS.txt" -Encoding UTF8
$apps=@{A=@('ads');B=@('mall','news','reels')}
$actions=[ordered]@{'00_一键部署.cmd'='deploy';'01_启动网站.cmd'='start';'02_检查状态.cmd'='status';'03_停止网站.cmd'='stop'}
$batch=$null
$withAcme=$null
$spec=$null
foreach($side in 'A','B'){
    $src="$source\$side.zip"
    if(((Get-Sha $src)+"  $side.zip") -cnotin $checks){throw "$side.zip 校验失败"}
    $z=[IO.Compression.ZipFile]::OpenRead($src)
    try{
        $public=$null -ne $z.GetEntry('04_检查续签.cmd')
        if($null -ne $withAcme -and $withAcme -ne $public){throw '两包证书模式不一致'}
        $withAcme=$public
        if($public){$actions['04_检查续签.cmd']='renew'}
        $note=Read-Text $z '请先阅读.txt'
        $id=[regex]::Match($note,'配对编号\s+([a-f0-9]{32})').Groups[1].Value
        if(!$id -or ($batch -and $batch -cne $id)){throw '不是同一对部署包'}
        $batch=$id
        foreach($app in $apps[$side]){
            if($public -and (!$z.GetEntry("$app/windows/acme.mjs") -or ($app -in 'ads','mall' -and !$z.GetEntry("$app/windows/lego.exe")))){throw '缺少内置证书客户端'}
            $deps=Read-Text $z "$app/windows/dependencies.json"
            if($spec -and $spec -cne $deps){throw '各站运行库版本不一致'}
            $spec=$deps
            $role=(Read-Text $z "$app/role.json")|ConvertFrom-Json
            if($role.site -cne $app -or $role.release -cne '4.0-Connect' -or !$z.GetEntry("$app/paired-install.json")){throw "站点 $app 不是 V4.0 Connect 专用包"}
        }
    }finally{$z.Dispose()}
}
$deps=$spec|ConvertFrom-Json
$files=[ordered]@{}
foreach($tool in 'node','jdk','tomcat','mysql'){
    $expected=$deps.$tool.sha256
    if($expected -cnotmatch '^[a-f0-9]{64}$'){throw "缺少 $tool 校验值"}
    $name=$tool+'-'+$expected.Substring(0,12)+'.zip'
    if((Get-Sha "$cache\$name") -cne $expected){throw "$name 依赖校验失败"}
    $files[$name]=$expected
}
$vc='vc_redist.x64.exe'
$files[$vc]=Get-Sha "$cache\$vc"
$sig=Get-AuthenticodeSignature -LiteralPath "$cache\$vc"
if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)'){throw '微软 VC++ 运行库签名校验失败'}
$dest=Join-Path $source '离线版'
if(Test-Path -LiteralPath $dest){throw "离线版已存在，未覆盖 $dest"}
$stage=Join-Path $source ('offline-'+[guid]::NewGuid().ToString('N')+'.partial')
[void][IO.Directory]::CreateDirectory($stage)
$hashes=@()
foreach($side in 'A','B'){
    $target="$stage\$side-offline.zip"
    $z=[IO.Compression.ZipFile]::OpenRead("$source\$side.zip")
    try{
        # .NET Framework only flags UTF-8 filenames correctly with the standard encoding.
        # Keep the separate BOM-free encoder for the contents of .cmd files.
        $out=[IO.Compression.ZipFile]::Open($target,[IO.Compression.ZipArchiveMode]::Create,[Text.Encoding]::UTF8)
        try{
            foreach($e in $z.Entries){
                $n=$e.FullName
                if($n -cin $actions.Keys -or $n -ceq '请先阅读.txt'){continue}
                if($n.Split('/')[0] -cnotin $apps[$side] -or $n -match '(\.\.|:|\\|//|/private/|\.join\.json$|site\.pfx$)'){throw '原包目录结构异常'}
                Copy-Stream $out $n $e.Open() ([IO.Compression.CompressionLevel]::Fastest)
            }
            foreach($n in $actions.Keys){
                $cmd=Read-Text $z $n
                $token="-Action "+$actions[$n]+" -PairBatch $batch -Portable"
                if([regex]::Matches($cmd,[regex]::Escape($token)+'(?=\r?\n)').Count -ne $apps[$side].Count){throw "启动脚本参数异常 $n"}
                $cmd=$cmd.Replace($token,$token+' -Offline')
                if($actions[$n] -eq 'deploy'){
                    $cmd=$cmd.Replace('set "RESULT=0"',('set "RESULT=0"'+[Environment]::NewLine+'echo [AdEco] Offline deployment using bundled AdEco-cache.'))
                }
                Write-Text $out $n $cmd
            }
            $note=@('V4.0 Connect  ·  Windows Server x64  ·  离线依赖已内置',
               '解压整个 ZIP 到本机空目录，例如 C:\AdEco。保留 AdEco-cache 原样，无需手工解压其中的压缩包。',
               '限制防火墙来源后运行最外层 00_一键部署.cmd。先等 A 显示 AdEco deploy OK.，再在 B 运行一次。',
               '本包从本地安装依赖。缺少微软 VC++ 运行库时可能提示管理员确认或重启。两台服务器仍需能互访。',
               '安装后两端各运行一次 02_检查状态.cmd。如提示依赖损坏，请检查传输完整性并从本包还原 AdEco-cache。',
               '勿覆盖已安装数据库。请仅在原部署账户下操作。','',(Read-Text $z '请先阅读.txt'))
            Write-Text $out '请先阅读.txt' ([string][char]0xfeff+($note -join [Environment]::NewLine))
            foreach($name in $files.Keys){
                Copy-Stream $out "AdEco-cache/$name" ([IO.File]::OpenRead("$cache\$name")) ([IO.Compression.CompressionLevel]::NoCompression)
            }
        }finally{$out.Dispose()}
    }finally{$z.Dispose()}
    $check=[IO.File]::OpenRead($target)
    try{
        # Decode unflagged names as OEM, as older ZIP readers do.
        $verify=[IO.Compression.ZipArchive]::new($check,[IO.Compression.ZipArchiveMode]::Read,$true,[Text.Encoding]::GetEncoding(437))
        try{
            foreach($n in @($actions.Keys)+'请先阅读.txt'){
                if(!$verify.GetEntry($n)){throw "ZIP 文件名未按 UTF-8 标记 $n"}
            }
        }finally{$verify.Dispose()}
    }finally{$check.Dispose()}
    $verify=[IO.Compression.ZipFile]::OpenRead($target)
    $digest=[Security.Cryptography.SHA256]::Create()
    try{
        foreach($name in $files.Keys){
            $s=$verify.GetEntry("AdEco-cache/$name").Open()
            try{$hex=[BitConverter]::ToString($digest.ComputeHash($s)).Replace('-','').ToLowerInvariant()}finally{$s.Dispose()}
            if($hex -cne $files[$name]){throw "离线包内依赖校验失败 $name"}
        }
    }finally{$digest.Dispose();$verify.Dispose()}
    $hashes+=(Get-Sha $target)+"  $side-offline.zip"
    Write-Host "PASS $side-offline.zip  $((Get-Item -LiteralPath $target).Length) bytes"
}
[IO.File]::WriteAllText("$stage\SHA256SUMS.txt",($hashes -join [Environment]::NewLine),$utf8)
if((Split-Path -Parent $stage) -cne $source -or $dest -cne (Join-Path $source '离线版') -or (Split-Path -Leaf $stage) -cnotmatch '^offline-[a-f0-9]{32}\.partial$'){throw '输出目录核对失败'}
Assert-Plain $stage
[IO.Directory]::Move($stage,$dest)
Write-Output $dest
