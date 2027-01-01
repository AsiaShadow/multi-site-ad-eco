# Windows 原地升级回归

只在项目 `.runtime` 下新建 V3 演示副本。四站使用 127.0.0.1 的 27443–27446 端口，演示账户与随机生成的站点证书均在副本内。脚本不接受服务器 IP、远端目录或既有站点路径。需要 Windows x64、可用的本机 Node、VC 运行时、完整的原版 V3 四个部署压缩包及 AdEco-cache 离线包。升级阶段使用 `releases/AdEco-Windows-Upgrade-V4.0-P0/upgrade-v4.zip`，创建和升级前均会核对 SHA-256。

请在项目根目录下的 64 位 PowerShell 运行，保持同一账户。至少预留 7 GB 可用空间。需要追加第二轮演练时应另留足够的冷备份空间。日志和对照摘要位于试验目录，站点的 private 包含本次模拟账号、数据库和备份，勿提交。

```powershell
$name = 'ws-upgrade-v4-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
function Invoke-AdEcoLab {
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tools\windows\upgrade-qa-v4\lab.ps1 -Name $name @args
  if ($LASTEXITCODE) { throw "本次验收失败，请查看 .runtime\$name 日志" }
}
try {
  Invoke-AdEcoLab -Action create
  Invoke-AdEcoLab -Action status
  Invoke-AdEcoLab -Action verify -Phase baseline
  Invoke-AdEcoLab -Action stage
  Invoke-AdEcoLab -Action check
  Invoke-AdEcoLab -Action freeze
  Invoke-AdEcoLab -Action apply
  Invoke-AdEcoLab -Action verify -Phase upgraded
  Invoke-AdEcoLab -Action repeat -Site ads
  Invoke-AdEcoLab -Action restart -Site news
  Invoke-AdEcoLab -Action rollback
  Invoke-AdEcoLab -Action verify -Phase restored
  Invoke-AdEcoLab -Action A
  Invoke-AdEcoLab -Action verify -Phase mixed
  Invoke-AdEcoLab -Action B
  Invoke-AdEcoLab -Action verify -Phase upgraded
  Invoke-AdEcoLab -Action smoke
} finally {
  Invoke-AdEcoLab -Action stop
}
```

- 第一次检查创建 3 个独立账户、用广告主演示余额模拟充值，并在创作媒体目录中放置一个文本标记。后续检查登录和会话、原始数据库标识、业务表摘要、地址和连接配置、登录文件、运行属性、证书信任、目录查询以及创作媒体文件。
- 升级后应保持数据库前缀 eco_v3_，服务报告 4.0，管理后台显示站点授权策略，OpenAPI 报告 4.0.0。重复升级检查备份记录不变。回滚复原原来的 WAR 和运行类，数据库保留新增表。混合版本阶段验证 V4 聚量和 V3 业务站仍可通信。
- 浏览器检查调用现有的 windows-smoke.mjs，额外依赖 Edge 和项目工具依赖，输出 smoke-result.json 和 catalog-demo.png。升级脚本本身不依赖浏览器自动化。
- `stage` 可在升级包更新后重新运行，先将旧的升级目录在同一隔离目录中改名归档。回滚始终按视频、新闻、商城、聚量顺序执行。