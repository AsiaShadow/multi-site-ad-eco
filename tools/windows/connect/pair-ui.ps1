#requires -Version 5.1
# 由同目录的双机部署入口启动。证书、站点密钥与输出目录均由 pair-build.ps1 管理。
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$window = [Windows.Forms.Form]::new()
$window.Text = '聚量智投  ·  Windows Server 双机部署'
$window.StartPosition = 'CenterScreen'
$window.AutoScaleMode = 'None'
$window.FormBorderStyle = 'FixedSingle'
$window.MaximizeBox = $false
$window.BackColor = [Drawing.ColorTranslator]::FromHtml('#F2F5FA')
$window.AutoScroll = $true

# 按当前桌面的实际字体高度布局，小屏幕保留滚动条。
$normal = [Drawing.Font]::new('Microsoft YaHei UI', 10)
$bold = [Drawing.Font]::new('Microsoft YaHei UI', 10, [Drawing.FontStyle]::Bold)
$heading = [Drawing.Font]::new('Microsoft YaHei UI', 17, [Drawing.FontStyle]::Bold)
$numbers = [Drawing.Font]::new('Segoe UI', 11)
$window.Font = $normal
$scale = [Math]::Max(1, $normal.Height / 19.0)
$width = 716
$height = 604
$area = [Windows.Forms.Screen]::FromPoint([Windows.Forms.Cursor]::Position).WorkingArea
$window.ClientSize = [Drawing.Size]::new(
    [Math]::Min([int]($width*$scale), $area.Width-32),
    [Math]::Min([int]($height*$scale), $area.Height-72))
$canvas = [Windows.Forms.Panel]::new()
$canvas.Size = [Drawing.Size]::new([int]($width*$scale), [int]($height*$scale))
$canvas.BackColor = $window.BackColor
$window.Controls.Add($canvas)

$navy = '#132F56'
$areas = @(
    @{ x=0;  y=0;   w=$width; h=94;  fill=$navy }
    @{ x=22; y=108; w=672;    h=120; fill='#FFFFFF' }
    @{ x=22; y=240; w=672;    h=120; fill='#FFFFFF' }
)
foreach($region in $areas) {
    $panel = [Windows.Forms.Panel]::new()
    $panel.SetBounds([int]($region.x*$scale),[int]($region.y*$scale),[int]($region.w*$scale),[int]($region.h*$scale))
    $panel.BackColor = [Drawing.ColorTranslator]::FromHtml($region.fill)
    $panel.TabIndex = $canvas.Controls.Count
    $canvas.Controls.Add($panel)
    $region.panel = $panel
}
function Add-PairControl($control,$x,$y,$w,$h,$text,$color,$fill,$font) {
    $parent = $canvas
    foreach($region in $areas) {
        if($y -ge $region.y -and $y -lt $region.y+$region.h) {
            $parent = $region.panel
            $x -= $region.x
            $y -= $region.y
            break
        }
    }
    $control.Font = $font
    $control.SetBounds([int]($x*$scale), [int]($y*$scale), [int]($w*$scale), [int]($h*$scale))
    $control.ForeColor = [Drawing.ColorTranslator]::FromHtml($color)
    $control.BackColor = [Drawing.ColorTranslator]::FromHtml($fill)
    $control.Text = $text
    $parent.Controls.Add($control)
    return $control
}
function Add-PairLabel($x,$y,$w,$h,$text,$color='#142945',$fill='#FFFFFF',$font=$normal) {
    $item = [Windows.Forms.Label]::new()
    $item.UseMnemonic = $false
    $item.TextAlign = 'MiddleLeft'
    Add-PairControl $item $x $y $w $h $text $color $fill $font
}
function Add-PairInput($x,$y,$w,$title,$name,$tab,$value='') {
    $null = Add-PairLabel $x $y $w 23 $title '#465E7C'
    $box = [Windows.Forms.TextBox]::new()
    $box.AccessibleName = $name
    $box.TabIndex = $tab
    $box.BorderStyle = 'FixedSingle'
    $box.Add_Enter({ $this.SelectAll() })
    Add-PairControl $box $x ($y+27) $w 30 $value '#102D53' '#F9FBFF' $numbers
}
function Add-PairButton($x,$y,$w,$text,$tab,$color,$fill) {
    $button = [Windows.Forms.Button]::new()
    $button.TabIndex = $tab
    $button.FlatStyle = 'Flat'
    $button.FlatAppearance.BorderSize = 0
    $button.Cursor = [Windows.Forms.Cursors]::Hand
    Add-PairControl $button $x $y $w 40 $text $color $fill $bold
}

$canvas.SuspendLayout()
$null = Add-PairLabel 24 11 370 42 '生成双机部署包' '#FFFFFF' $navy $heading
$edition = Add-PairLabel 410 16 280 34 'V4.0 CONNECT   /   Windows Server' '#B5DAFF' $navy $bold
$edition.TextAlign = 'MiddleRight'
$null = Add-PairLabel 24 54 670 26 '输入双方可达的 IPv4 和端口。两份包会自动配好站间证书，浏览器仍需单独信任自签证书。' '#D9EBFF' $navy

foreach($item in @(@(108,'A','聚量智投'),@(240,'B','商城、资讯与视频'))) {
    $top = $item[0]
    $tag = Add-PairLabel 40 ($top+12) 29 27 $item[1] '#175AC7' '#E5EFFF' $bold
    $tag.TextAlign = 'MiddleCenter'
    $null = Add-PairLabel 78 ($top+12) 560 27 $item[2] '#132F56' '#FFFFFF' $bold
}
$inputs = @(
    Add-PairInput 40 156 238 'A 机 IPv4 地址' 'A 机 IPv4 地址' 0
    Add-PairInput 296 156 114 '聚量智投端口' '聚量智投端口' 1 '18443'
    Add-PairInput 40 288 238 'B 机 IPv4 地址' 'B 机 IPv4 地址' 2
    Add-PairInput 296 288 114 '星选商城端口' '星选商城端口' 3 '18444'
    Add-PairInput 428 288 114 '潮汐资讯端口' '潮汐资讯端口' 4 '18445'
    Add-PairInput 560 288 114 '光年视界端口' '光年视界端口' 5 '18446'
)
$null = Add-PairLabel 428 156 248 58 '同机部署时，端口不能重复。' '#637698'
$null = Add-PairLabel 22 372 672 42 '   预置固定密码，仅限受控演示。请先在云防火墙和 Windows 防火墙中限制访问来源。' '#804500' '#FFF0CF'
$create = Add-PairButton 22 428 178 '生成 A、B 两份包' 6 '#FFFFFF' '#195CCD'
$open = Add-PairButton 211 428 142 '打开生成目录' 7 '#154DA6' '#DEE9FB'
$open.Enabled = $false
$message = Add-PairLabel 366 418 328 60 '生成后可直接打开文件夹。' '#49617D' '#F2F5FA'
$pathBox = [Windows.Forms.TextBox]::new()
$pathBox.AccessibleName = '生成目录'
$pathBox.ReadOnly = $true
$pathBox.TabIndex = 8
$pathBox.Visible = $false
$null = Add-PairControl $pathBox 22 480 672 28 '' '#23456D' '#FFFFFF' $normal
$null = Add-PairLabel 22 515 672 25 '1   把 A.zip 复制到 A 机，B.zip 复制到 B 机。各自解压到新目录，切勿混用不同批次的包。' '#334E73' '#F2F5FA'
$null = Add-PairLabel 22 545 672 25 '2   先在 A 机双击 00_一键部署.cmd，等部署成功后，在 B 机双击同名文件。' '#334E73' '#F2F5FA'
$null = Add-PairLabel 22 572 672 22 '     两份包内含专用凭证，请勿分享或上传到代码仓库。' '#637698' '#F2F5FA'
$canvas.ResumeLayout()
$window.AcceptButton = $create
$window.ActiveControl = $inputs[0]

function Show-PairMessage($text,$color='#49617D') {
    $message.ForeColor = [Drawing.ColorTranslator]::FromHtml($color)
    $message.Text = $text
    $message.AccessibleName = $text
}
function Get-PairParameters {
    $values = @{}
    $names = 'AdsIP','AdsPort','BusinessIP','MallPort','NewsPort','ReelsPort'
    $addresses = @{}
    for($i=0; $i -lt $inputs.Count; $i++) {
        $box = $inputs[$i]
        $value = $box.Text.Trim()
        if($i -in 0,2) {
            if($value -notmatch '^(?:[1-9][0-9]{0,2}\.)(?:(?:0|[1-9][0-9]{0,2})\.){2}(?:0|[1-9][0-9]{0,2})$' -or
               ![Net.IPAddress]::TryParse($value,[ref]$null) -or [int]$value.Split('.')[0] -ge 224) {
                $window.ActiveControl = $box
                throw "请填写有效的$($box.AccessibleName)，不含协议和端口。"
            }
            $address = $value
        } else {
            if($value -notmatch '^[1-9][0-9]{0,4}$' -or [int]$value -gt 65535) {
                $window.ActiveControl = $box
                throw "$($box.AccessibleName)须为 1 至 65535 的整数。"
            }
            $key = "$address/$value"
            if($addresses.ContainsKey($key)) {
                $window.ActiveControl = $box
                throw "$($box.AccessibleName)与$($addresses[$key])重复，请改用其他端口。"
            }
            $addresses[$key] = $box.AccessibleName
            $value = [int]$value
        }
        $values[$names[$i]] = $value
    }
    return $values
}

# 在单独的 PowerShell 运行空间调用构建器，让窗口在生成密钥和压缩期间仍可响应。
$state = @{ worker=$null; handle=$null; result=$null }
$timer = [Windows.Forms.Timer]::new()
$timer.Interval = 180
function Reset-PairBuild {
    $timer.Stop()
    if($state.worker){ $state.worker.Dispose() }
    $state.worker = $null
    $state.handle = $null
    foreach($box in $inputs){ $box.Enabled = $true }
    $window.UseWaitCursor = $false
    $create.Text = '生成 A、B 两份包'
    $create.Enabled = $true
}
function Show-PairFailure($problem) {
    $reason = $problem.Exception.GetBaseException().Message
    if($reason.Length -gt 54) {
        Show-PairMessage '生成失败，请按详细提示检查。' '#A5262D'
        [void][Windows.Forms.MessageBox]::Show($window,$reason,'生成失败','OK','Error')
    } else {
        Show-PairMessage $reason '#A5262D'
    }
}
$startBuild = {
    if($state.worker){ return }
    try {
        $params = Get-PairParameters
        $scriptPath = Join-Path $PSScriptRoot 'pair-build.ps1'
        if(!(Test-Path -LiteralPath $scriptPath -PathType Leaf)){ throw '缺少 pair-build.ps1，请重新完整解压部署工具。' }
        $create.Enabled = $false
        $open.Enabled = $false
        $pathBox.Visible = $false
        $state.result = $null
        $create.Text = '正在生成…'
        foreach($box in $inputs){ $box.Enabled = $false }
        $window.UseWaitCursor = $true
        Show-PairMessage '正在核对文件、生成证书并打包，请稍候。'
        $state.worker = [PowerShell]::Create()
        $null = $state.worker.AddCommand($scriptPath).AddParameters($params)
        $state.handle = $state.worker.BeginInvoke()
        $timer.Start()
    } catch {
        Reset-PairBuild
        Show-PairFailure $_
    }
}
$pollBuild = {
    if(!$state.handle -or !$state.handle.IsCompleted){ return }
    try {
        $items = $state.worker.EndInvoke($state.handle)
        if($state.worker.HadErrors){ throw $state.worker.Streams.Error[0] }
        $directory = [string]$items[-1]
        foreach($filename in 'A.zip','B.zip'){
            if(!$directory -or !(Test-Path -LiteralPath (Join-Path $directory $filename) -PathType Leaf)){
                throw '未找到完整的 A.zip 和 B.zip，请检查输出目录。'
            }
        }
        $state.result = $directory
        $pathBox.Text = $directory
        $pathBox.Visible = $true
        $open.Enabled = $true
        Show-PairMessage '生成成功，请使用同一目录中的 A.zip 和 B.zip。' '#006953'
        $window.AcceptButton = $open
        $window.ActiveControl = $open
    } catch {
        Show-PairFailure $_
    } finally {
        Reset-PairBuild
    }
}
$timer.Add_Tick($pollBuild)
$create.Add_Click($startBuild)
$open.Add_Click({
    if(!$state.result){ return }
    try { Invoke-Item -LiteralPath $state.result -ErrorAction Stop }
    catch { Show-PairMessage '无法打开目录，请复制下方路径到文件资源管理器。' '#A5262D' }
})
foreach($box in $inputs){
    $box.Add_TextChanged({
        if($state.worker){ return }
        $window.AcceptButton = $create
        $open.Enabled = $false
        $state.result = $null
        $pathBox.Visible = $false
        Show-PairMessage '请核对两台服务器的地址与端口。'
    })
}
$window.Add_FormClosing({
    if($state.worker){
        $_.Cancel = $true
        Show-PairMessage '正在生成配套文件，请等待完成后再关闭。'
    }
})
if($MyInvocation.InvocationName -ne '.'){
    try { [void]$window.ShowDialog() }
    finally {
        $timer.Dispose()
        $window.Dispose()
        foreach($font in $normal,$bold,$heading,$numbers){ $font.Dispose() }
    }
}
