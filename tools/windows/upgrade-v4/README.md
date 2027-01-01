# AdEco Windows Server 原地升级 · V3.0 → V4.0 P0

仅用于已通过原 Windows Server 一键部署包安装完成的独立站点，包括已更新登录页、目录查询或演示账号的实例。离线复用原有环境、数据库、账号、端口、信任链与签名密钥。已部署目录不要覆盖解压全新安装包，也不要重新运行安装、账号补丁、旧登录补丁或替换连接文件。

## 操作顺序

1. 安排维护窗口，限制外部访问，关闭正在编辑的文件并暂停业务写入。先为两台服务器制作快照或可信的离线备份。在每台机器使用原安装账户操作，确保本站独占锁可用，且本盘有足够空间备份完整数据库、媒体及程序。每次再次升级保留独立备份。
2. 核对 SHA256SUMS.txt。将同一份 upgrade-v4.zip 解压到每台机器的原站点上一级。例子为 C:\AdEco\upgrade-v4\upgrade.ps1，与 C:\AdEco\ads\ 或 B 机的 mall、news、reels 目录同级。检查不要套两层 upgrade-v4。
3. 在 A 机双击 A_upgrade_ads.cmd。工具自动检查 ads，停止本站，冷备份，执行增量脚本，更换程序并启动。等待显示 V4.0、HTTPS 与数据库正常、升级成功。不要提前关闭窗口。B 机无需手动停止，维护期间须暂停业务写入，A 重启时分站的广告、授权、跨站数据提交和连通检查会短暂不可用。
4. A 机成功后，在 B 机双击 B_upgrade_sites.cmd。工具先检查 mall、news、reels 三站，全部通过后再依次逐站升级。三站都应显示 V4.0 且聚量连接 ok。任一站失败即停止后续操作，已成功站点保留 V4，未开始站点维持原样。解决问题后可重复运行，已升级的站点只核验、按需启动，跳过数据库迁移和文件更新。A 机升级后默认兼容 V3 分站原来的接口。请尽快完成 B 机升级，过渡期勿切换站点策略。
5. 只部署了 A 机就仅运行 A 脚本。B 机不含全部三站、站点分散在不同机器、或只想升级单个站时，双击 00_check.cmd 预检，01_apply.cmd 升级，按提示输入一个已有站点英文名。预检可在运行中执行，只写控制日志。未通过检查前请勿继续。
6. 继续使用每个站点原来的启动、状态和停止按钮。用浏览器访问各站原地址下的 health，如 https://服务器IP:端口/ads/health。应显示版本 4.0、database 为 ok，分站 platform 也为 ok。强制刷新后，检查原账号、订单、广告计划、素材、新闻与视频，再恢复访问。演示环境请继续限制来源 IP。

## 已升级的 A 机缺少商品或广告图片

先用本包重新解压出完整的 upgrade-v4 目录，保留之前的工具目录和 private 下全部备份。再次运行 A_upgrade_ads.cmd。程序从 ads\images 校验并补齐 ads\private\run\webapps\ads\mall\images 下的 92 张预置图片，已运行的站点无需停机，不会重复迁移数据库。刷新页面并检查原地址下的 /ads/mall/images/news-audio.jpg 和 /ads/mall/images/prod-1-shoe.jpg。本包仍可从之前的旧版升级备份回滚。

## 命令行

在各站上级目录的 PowerShell 中逐条执行。将 ads 换成具体站名。完整退出码为 0 才代表本次操作成功。

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\upgrade-v4\upgrade.ps1 -Action check -Site ads
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\upgrade-v4\upgrade.ps1 -Action apply -Site ads

## 失败与回滚

- 错误见对应站点的 private\setup.log 和 private\tomcat.log。遇到失败先保持维护窗口，勿复制新安装包、清理数据库或重复安装。若升级中断或提示未恢复，排除占用、空间、网络或证书故障后，运行 02_rollback.cmd 并输入该站名。升级已自动恢复且 V3 正常运行时，无须再回滚。多站回滚时先 reels、news、mall，最后 ads，停写直至全部恢复。
- 脚本对每次更新在 private\upgrade-v4\ 下创建独立备份。current.json 指向最近一次操作。before 保存旧程序、原配置、证书、数据库冷备份与已有创作者媒体，backup.json 记录 SHA-256。不要对外传输该目录、日志或私密配置。手动回滚的命令为

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\upgrade-v4\upgrade.ps1 -Action rollback -Site ads

- 回滚恢复原先的程序与根目录清单，再启动原站，继续使用当前数据库。新增的兼容表和业务记录会保留，V3 不展示 V4 专属数据。为避免覆盖升级后的数据，工具不会自动用冷备份覆盖整个数据库。确需恢复某个历史时点时请先停写、保留当前数据，再由管理员用一致的整机快照或冷备份恢复。回滚会恢复旧版本的授权逻辑，恢复访问前应复核授权设置。
- 原 role.json、state.json、数据库前缀 eco_v3_、站点控制脚本与连接文件均维持原安装格式。实际应用版本以 health 为准。升级工具不调整云防火墙、不安装软件、不替换证书、不初始化账号或演示数据。
