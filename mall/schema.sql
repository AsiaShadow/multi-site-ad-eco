-- 星选商城 (StarMall) 业务表与种子数据（不含 users 表，无 USE 语句）

CREATE TABLE IF NOT EXISTS products (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    merchant_id BIGINT NOT NULL DEFAULT 1,
    title VARCHAR(120) NOT NULL,
    subtitle VARCHAR(200) NOT NULL DEFAULT '',
    category VARCHAR(32) NOT NULL,
    tags VARCHAR(255) NOT NULL DEFAULT '',
    price_cents BIGINT NOT NULL,
    original_price_cents BIGINT NOT NULL DEFAULT 0,
    stock INT NOT NULL DEFAULT 100,
    sales_count INT NOT NULL DEFAULT 0,
    rating DECIMAL(2,1) NOT NULL DEFAULT 4.9,
    status VARCHAR(16) NOT NULL DEFAULT 'ON_SALE',
    off_shelf_reason VARCHAR(200) NOT NULL DEFAULT '',
    cover_image VARCHAR(255) NOT NULL,
    gallery_json TEXT NOT NULL,
    specs_json TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_products_category_status (category, status),
    INDEX idx_products_merchant (merchant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS favorites (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_fav_user_product (user_id, product_id),
    INDEX idx_fav_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cart_items (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    spec_label VARCHAR(120) NOT NULL DEFAULT '',
    quantity INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_cart_user_prod_spec (user_id, product_id, spec_label),
    INDEX idx_cart_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_ad_links (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    product_id BIGINT NOT NULL,
    merchant_id BIGINT NOT NULL DEFAULT 1,
    request_no VARCHAR(64) NOT NULL,
    platform_campaign_id BIGINT NULL,
    campaign_name VARCHAR(120) NOT NULL,
    billing_mode VARCHAR(16) NOT NULL DEFAULT 'CPC',
    bid_cents BIGINT NOT NULL DEFAULT 50,
    daily_budget_cents BIGINT NOT NULL DEFAULT 5000,
    total_budget_cents BIGINT NOT NULL DEFAULT 20000,
    banner_image VARCHAR(255) NOT NULL,
    vertical_image VARCHAR(255) NOT NULL,
    promo_copy VARCHAR(200) NOT NULL DEFAULT '',
    landing_url VARCHAR(255) NOT NULL,
    review_status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    delivery_status VARCHAR(24) NOT NULL DEFAULT 'PAUSED',
    reject_reason VARCHAR(255) NOT NULL DEFAULT '',
    start_date VARCHAR(32) NOT NULL DEFAULT '',
    end_date VARCHAR(32) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_ad_link_req (request_no),
    INDEX idx_ad_link_product (product_id),
    INDEX idx_ad_link_merchant (merchant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ad_click_visits (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    product_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL DEFAULT 0,
    source_site VARCHAR(32) NOT NULL DEFAULT '',
    click_ref VARCHAR(128) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_click_visits_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 固定核心种子商品：1 跑鞋 (sports)、2 耳机 (audio)、3 相机 (camera)、4 帐篷 (outdoor) + 16 款精品共 20 款
INSERT IGNORE INTO products
(id, merchant_id, title, subtitle, category, tags, price_cents, original_price_cents, stock, sales_count, rating, status, off_shelf_reason, cover_image, gallery_json, specs_json, description)
VALUES
(1, 1, '疾风 Pro 4 全掌碳板竞速跑鞋', '超临界氮气回弹中底 · 198g 破三马拉松战靴', 'sports', '跑鞋,碳板,马拉松,竞速,轻量化', 129900, 159900, 186, 4280, 4.9, 'ON_SALE', '',
 '/mall/images/prod-1-shoe.jpg',
 '["/mall/images/prod-1-shoe.jpg","/mall/images/news-sports.jpg"]',
 '[{"name":"尺码","values":["40","41","42","43","44"]},{"name":"配色","values":["赤焰白","极夜黑","荧光柠"]}]',
 '专为全马竞速与高强度间歇训练打造的第四代全掌铲形碳板跑鞋。采用双密度超临界发泡中底，能量回馈高达 87%，搭配单层提花工程网面与防滑湿地大底，助力跑者稳定配速、突破个人 PB。'),

(2, 1, '声域 QuietMax 旗舰自适应降噪头戴耳机', '48dB 宽频深海降噪 · 40mm 碳纤维振膜 · 60h 续航', 'audio', '耳机,降噪,头戴式,蓝牙,HiFi', 219900, 259900, 142, 3690, 4.9, 'ON_SALE', '',
 '/mall/images/prod-2-headphone.jpg',
 '["/mall/images/prod-2-headphone.jpg","/mall/images/news-audio.jpg"]',
 '[{"name":"配色","values":["曜石钛灰","星月银白","深海蓝"]},{"name":"版本","values":["标准版","典藏硬壳礼盒版"]}]',
 '搭载双核声学降噪芯片与八麦克风阵列，毫秒级监测环境噪声并智能匹配降噪深度。支持 LDAC 无损无线传输与空间头部追踪，蛋白质记忆耳罩贴合减压，通勤、差旅与工作室监听一机全能。'),

(3, 1, '光影 Alpha-7R 全画幅微单相机套机', '6100万像素背照式传感器 · 8级防抖 · AI实时眼控对焦', 'camera', '相机,全画幅,微单,摄影,4K视频', 1499900, 1649900, 48, 1280, 5.0, 'ON_SALE', '',
 '/mall/images/prod-3-camera.jpg',
 '["/mall/images/prod-3-camera.jpg","/mall/images/prod-7-lens.jpg","/mall/images/news-camera.jpg"]',
 '[{"name":"套装","values":["单机身","24-70mm F2.8 大师套机","35mm F1.4 人文套机"]},{"name":"颜色","values":["经典黑"]}]',
 '面向专业风光、商业人像与视频创作者的全画幅高像素旗舰。全新 AI 深度识别对焦芯片可精准锁定人眼、鸟类及高速移动物体，支持 4K 60p 10-bit 4:2:2 内录与双 CFexpress A 卡槽。'),

(4, 1, '山脊 AirDome 2 轻量化双人高山露营帐篷', '整重仅 1.38kg · 20D双面硅胶尼龙 · 抗8级山风', 'outdoor', '帐篷,露营,轻量化,徒步,防水', 189900, 229900, 95, 2150, 4.9, 'ON_SALE', '',
 '/mall/images/prod-4-tent.jpg',
 '["/mall/images/prod-4-tent.jpg","/mall/images/news-outdoor.jpg"]',
 '[{"name":"颜色","values":["苔藓绿","沙丘金","云雾灰"]},{"name":"套餐","values":["双人标准版","含原厂防潮地布版"]}]',
 '为长线重装徒步与高海拔营地设计的自立式双门双前厅超轻帐篷。选用航空级 7001 铝合金鱼骨交叉杆，单人 3 分钟快速搭建，外帐耐水压 3000mm，兼顾极轻负重与宽敞内部起居空间。'),

(5, 1, '极跃 Titan-X 钛金属双频GPS运动腕表', '蓝宝石镜面 · 21天超长续航 · 离线等高线地图', 'sports', '运动手表,GPS,跑步,铁三,户外监测', 269900, 299900, 110, 1940, 4.8, 'ON_SALE', '',
 '/mall/images/prod-5-watch.jpg',
 '["/mall/images/prod-5-watch.jpg","/mall/images/news-sports.jpg"]',
 '[{"name":"表带","values":["回环编织运动带","氟橡胶亲肤带"]},{"name":"表盘","values":["47mm 钛金属原色","47mm 碳黑"]}]',
 '支持五星双频精准定位与全天候心率变异性 HRV 分析，提供跑步功率、步频触地时间及完赛成绩预测，10ATM 专业防水覆盖跑步、泳池、越野与登山全场景。'),

(6, 1, '声域 AirBuds Pro 3 真无线旗舰降噪耳机', '自适应通透模式 · 空间音频 · IP55 防尘抗汗', 'audio', '耳机,真无线,降噪,运动蓝牙,通话清晰', 119900, 139900, 260, 5820, 4.9, 'ON_SALE', '',
 '/mall/images/prod-6-earbuds.jpg',
 '["/mall/images/prod-6-earbuds.jpg","/mall/images/news-audio.jpg"]',
 '[{"name":"配色","values":["珍珠钛白","幻影黑","冰川银"]}]',
 '定制同轴双动圈声学架构，低频澎湃下潜深、人声通透自然。单耳仅 4.6g 贴耳零压感，配合无线充电盒提供 36 小时总续航，支持双设备无缝切换。'),

(7, 1, '光影 Master 35mm F1.4 大光圈定焦镜头', '人文扫街黄金焦段 · 极致锐度 · 柔美奶油焦外', 'camera', '镜头,定焦,大光圈,人像,人文摄影', 689900, 749900, 64, 980, 5.0, 'ON_SALE', '',
 '/mall/images/prod-7-lens.jpg',
 '["/mall/images/prod-7-lens.jpg","/mall/images/prod-3-camera.jpg"]',
 '[{"name":"卡口","values":["E卡口","RF卡口","Z卡口"]}]',
 '内置两枚非球面镜片与三枚超低色散 ED 镜片，全开 F1.4 光圈即可呈现中心到边缘的惊人解析力。双线性静音马达对焦迅速安静，轻量金属镜身配有无级光圈环。'),

(8, 1, '山脊 PeakPack 45L 防水高海拔登山背包', '可调航空铝架背负 · CORDURA 耐磨面料 · 防雨罩', 'outdoor', '登山包,徒步,背包,防水,露营装备', 109900, 129900, 130, 1760, 4.8, 'ON_SALE', '',
 '/mall/images/prod-8-backpack.jpg',
 '["/mall/images/prod-8-backpack.jpg","/mall/images/news-outdoor.jpg"]',
 '[{"name":"颜色","values":["橄榄岩灰","曜石黑","峡谷橙"]},{"name":"背长","values":["S/M","L/XL"]}]',
 '针对 2-4 日高海拔穿越设计的空悬浮透气背负系统，重量均匀转移至髋部。主仓支持前开快速取物，配备独立水袋仓、登山杖快挂及高强度防泼水拉链。'),

(9, 1, '疾风 TrailGrip 越野跑防滑山地跑鞋', 'Vibram Megagrip 湿地抓地大底 · 凯夫拉防撕裂鞋面', 'sports', '跑鞋,越野跑,防滑,山地,徒步', 99900, 119900, 155, 2410, 4.8, 'ON_SALE', '',
 '/mall/images/prod-1-shoe.jpg',
 '["/mall/images/prod-1-shoe.jpg","/mall/images/news-sports.jpg"]',
 '[{"name":"尺码","values":["39","40","41","42","43","44"]},{"name":"配色","values":["赤焰白","山岩灰"]}]',
 '专为复杂碎石与湿滑泥泞山径研发，5mm 多向鲨齿鞋钉提供强悍制动抓地力，前掌内置防刺穿护板与加厚防撞鞋头，兼顾长距离山地越野保护与灵活回弹。'),

(10, 1, '疾风 AeroFit 专业压缩肌能跑步套装', '四维高弹排汗速干 · 梯度肌肉支撑 · 夜间反光条', 'sports', '跑步服,速干,压缩衣,运动装备,马拉松', 45900, 56900, 320, 3150, 4.8, 'ON_SALE', '',
 '/mall/images/prod-5-watch.jpg',
 '["/mall/images/prod-5-watch.jpg","/mall/images/news-sports.jpg"]',
 '[{"name":"尺码","values":["S","M","L","XL","XXL"]},{"name":"颜色","values":["曜石黑","深海蓝"]}]',
 '采用意大利微孔蜂窝导湿面料，高强度排汗不粘身。科学梯度压缩剪裁有效降低长跑过程中的肌肉微震与乳酸堆积，平缝工艺零摩擦。'),

(11, 1, '疾风 CarbonAce 碳纤维竞技羽毛球拍', '4U 轻量进攻型 · 高刚性纳米碳素 · 30磅高磅支持', 'sports', '羽毛球拍,碳纤维,球类运动,竞技', 69900, 84900, 120, 1620, 4.9, 'ON_SALE', '',
 '/mall/images/news-sports.jpg',
 '["/mall/images/news-sports.jpg","/mall/images/prod-1-shoe.jpg"]',
 '[{"name":"规格","values":["4U G5（已穿26磅线）","3U G5（空拍）"]}]',
 '破风流体框型结合高回弹中杆，挥速迅猛且下压感扎实。出厂附赠防滑手胶与隔热双支装球拍包，适合进阶球友单双打全能切换。'),

(12, 1, '声域 StudioOne 桌面 Hi-Fi 有源监听音箱', '4.5英寸芳纶编织低音 · 丝膜球顶高音 · 蓝牙5.3', 'audio', '音箱,监听音箱,HiFi,桌面音频,蓝牙', 159900, 189900, 88, 1420, 4.9, 'ON_SALE', '',
 '/mall/images/news-audio.jpg',
 '["/mall/images/news-audio.jpg","/mall/images/prod-2-headphone.jpg"]',
 '[{"name":"配色","values":["胡桃木纹","哑光黑","极简白"]}]',
 '双功放独立驱动架构带来宽广声场与精准结像，配备 TRS 平衡输入、光纤与 USB-C 直连声卡功能，满足桌面剪辑、音乐欣赏与游戏沉浸体验。'),

(13, 1, '声域 BoneRun 开放式骨传导游泳运动耳机', 'IP68 深度防水 · 32GB 内置内存 · 仅28g钛丝机身', 'audio', '耳机,骨传导,运动耳机,防水,跑步', 79900, 95900, 210, 2890, 4.8, 'ON_SALE', '',
 '/mall/images/prod-6-earbuds.jpg',
 '["/mall/images/prod-6-earbuds.jpg","/mall/images/prod-2-headphone.jpg"]',
 '[{"name":"配色","values":["深空黑","活力橙","冰雾灰"]}]',
 '不入耳开放式聆听设计，户外夜跑与骑行时时刻感知环境车流更安全。自带 32GB 离线曲库存储，泳池水下脱离手机同样畅听高燃歌单。'),

(14, 1, '声域 PocketAmp 便携平衡解码耳放小尾巴', '双旗舰 DAC 芯片 · 4.4mm平衡口 · 驱动高阻大耳', 'audio', '耳放,解码器,HiFi,无损音乐,音频配件', 59900, 69900, 175, 1180, 4.9, 'ON_SALE', '',
 '/mall/images/prod-2-headphone.jpg',
 '["/mall/images/prod-2-headphone.jpg","/mall/images/prod-6-earbuds.jpg"]',
 '[{"name":"接口","values":["Type-C 双口版","含 Lightning 转接线套装"]}]',
 'CNC 航空铝一体成型机身配 OLED 采样率小屏，最高支持 PCM 768kHz/32bit 与 DSD512 硬解，让手机与笔记本瞬间释放专业级随身 Hi-Fi 推力。'),

(15, 1, '光影 GimbalPro 三轴微单防抖手持稳定器', '3.5kg 强劲载重 · 碳纤维轴臂 · 竖拍免工具快切', 'camera', '稳定器,云台,视频拍摄,微单配件,Vlog', 249900, 289900, 72, 1340, 4.9, 'ON_SALE', '',
 '/mall/images/news-camera.jpg',
 '["/mall/images/news-camera.jpg","/mall/images/prod-3-camera.jpg"]',
 '[{"name":"版本","values":["标准版","图传跟焦大师套装"]}]',
 '搭载第四代高精度增稳算法，奔跑低角度跟拍依旧如滑轨般丝滑。支持原生竖屏快装、蓝牙快门直控与 14 小时快充续航，短视频与商业片场利器。'),

(16, 1, '光影 CarbonPod 碳纤维轻量化旅行三脚架', '收纳仅 41cm · 1.15kg 超轻自重 · 15kg 稳固承重', 'camera', '三脚架,碳纤维,风光摄影,旅行装备', 119900, 149900, 96, 1520, 4.9, 'ON_SALE', '',
 '/mall/images/prod-3-camera.jpg',
 '["/mall/images/prod-3-camera.jpg","/mall/images/prod-7-lens.jpg"]',
 '[{"name":"型号","values":["标准全景云台版","专业液压视频云台版"]}]',
 '8 层交叉编织高密度碳纤维管脚有效吸收风震，扳扣快锁 5 秒展开，中轴可倒置微距拍摄，轻松塞入摄影包侧袋随行万里。'),

(17, 1, '光影 Retro-X 便携大底复古人文卡片机', 'APS-C 大底传感器 · 28mm 定焦 · 12种胶片色彩模拟', 'camera', '相机,复古相机,卡片机,街拍,胶片感', 569900, 619900, 44, 2670, 5.0, 'ON_SALE', '',
 '/mall/images/prod-7-lens.jpg',
 '["/mall/images/prod-7-lens.jpg","/mall/images/news-camera.jpg"]',
 '[{"name":"配色","values":["银黑复古","全黑限量"]}]',
 '口袋大小的随身街拍神器，0.8 秒极速开机抓拍转瞬即逝的街头光影。内置 12 款电影与负片胶片直出配方，Wi-Fi 一键传图即刻分享社交平台。'),

(18, 1, '山脊 GlowBrass 复古黄铜充电露营氛围灯', '无极暖光调光 · IPX4 防泼溅 · 100小时长效照明', 'outdoor', '露营灯,氛围灯,户外照明,精致露营', 32900, 39900, 240, 3420, 4.9, 'ON_SALE', '',
 '/mall/images/news-outdoor.jpg',
 '["/mall/images/news-outdoor.jpg","/mall/images/prod-4-tent.jpg"]',
 '[{"name":"配色","values":["复古黄铜黑","大地军绿","象牙白"]}]',
 '手工拉丝黄铜灯罩搭配仿真钨丝柔光 LED，2200K 暖烛光至 4500K 营地白光旋钮无极调节，内置 5200mAh 锂电还可反向为手机应急充电。'),

(19, 1, '山脊 CloudDown 800蓬超轻鹅绒三季睡袋', '95% 拒水白鹅绒 · 压缩体积仅水壶大小 · 舒适温标 0℃', 'outdoor', '睡袋,羽绒,露营,高海拔,轻量化', 139900, 169900, 78, 1190, 4.9, 'ON_SALE', '',
 '/mall/images/prod-4-tent.jpg',
 '["/mall/images/prod-4-tent.jpg","/mall/images/prod-8-backpack.jpg"]',
 '[{"name":"尺码","values":["常规款(180cm内)","加长款(195cm内)"]},{"name":"配色","values":["松林绿","岩砂灰"]}]',
 '立体盒式充绒仓设计消除冷点，采用 10D 超轻防钻绒面料与 YKK 防夹双向拉链，兼顾高海拔夜间保暖与极致收纳体积。'),

(20, 1, '山脊 TiCook 纯钛超轻户外炉具套锅组', '99.8% 食品级纯钛 · 全套仅 285g · 3500W 聚能防风炉头', 'outdoor', '户外厨具,纯钛,露营炉头,徒步野炊', 49900, 59900, 165, 2280, 4.9, 'ON_SALE', '',
 '/mall/images/prod-8-backpack.jpg',
 '["/mall/images/prod-8-backpack.jpg","/mall/images/news-outdoor.jpg"]',
 '[{"name":"组合","values":["单人极简套锅","双人烧水煎烤套装"]}]',
 '轻如羽毛且永不生锈的纯钛汤锅、煎盘与可折叠迷你猛火炉头嵌套收纳，3 分钟沸腾 1 升山泉，为每一次高海拔日出冲煮醇香手冲咖啡。');

-- 初始广告关联快照示例（方便商家进入工作台立刻看到 1/2 号核心商品的投放管理效果，实际送审可联动平台）
INSERT IGNORE INTO product_ad_links
(id, product_id, merchant_id, request_no, platform_campaign_id, campaign_name, billing_mode, bid_cents, daily_budget_cents, total_budget_cents, banner_image, vertical_image, promo_copy, landing_url, review_status, delivery_status, reject_reason, start_date, end_date)
VALUES
(1, 1, 1, 'REQ-MALL-P1-SEED', NULL, '疾风 Pro 4 春季马拉松破三专享推广', 'CPC', 50, 5000, 20000, '/mall/images/prod-1-shoe.jpg', '/mall/images/prod-1-shoe.jpg', '全掌铲形碳板 · 198g 轻弹破三，限时立减300元', '/mall/#/product/1', 'DRAFT', 'PAUSED', '', '2026-12-01', '2027-03-31'),
(2, 2, 1, 'REQ-MALL-P2-SEED', NULL, '声域 QuietMax 沉浸降噪旗舰推广', 'VCPM', 1000, 5000, 20000, '/mall/images/prod-2-headphone.jpg', '/mall/images/prod-2-headphone.jpg', '48dB 深海自适应降噪 · 60小时续航，戴上即静界', '/mall/#/product/2', 'DRAFT', 'PAUSED', '', '2026-12-01', '2027-03-31');
