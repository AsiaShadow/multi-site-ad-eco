-- 光年视界 (ReelsHub) 业务表与种子数据（不含 users 表，无 USE 语句）

CREATE TABLE IF NOT EXISTS short_videos (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    category VARCHAR(32) NOT NULL,
    title VARCHAR(160) NOT NULL,
    description VARCHAR(400) NOT NULL,
    creator_name VARCHAR(64) NOT NULL,
    creator_handle VARCHAR(64) NOT NULL,
    creator_avatar VARCHAR(255) NOT NULL,
    video_url VARCHAR(255) NOT NULL,
    poster_url VARCHAR(255) NOT NULL,
    duration_sec INT NOT NULL DEFAULT 10,
    tags VARCHAR(255) NOT NULL DEFAULT '',
    music_title VARCHAR(120) NOT NULL DEFAULT '',
    view_count INT NOT NULL DEFAULT 0,
    like_count INT NOT NULL DEFAULT 0,
    bookmark_count INT NOT NULL DEFAULT 0,
    share_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_videos_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS video_likes (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    video_id BIGINT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_vlike_user_vid (user_id, video_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS video_bookmarks (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    video_id BIGINT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_vbm_user_vid (user_id, video_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS video_progress (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    video_id BIGINT NOT NULL,
    position_sec INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_vprog_user_vid (user_id, video_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS video_comments (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    video_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    author_name VARCHAR(64) NOT NULL,
    content VARCHAR(400) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_vcomments_vid (video_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 12 条可本地流畅播放的竖屏演示短视频（四类交错排布，每 3 条穿插 1 次原生竖版广告卡机会）
INSERT IGNORE INTO short_videos
(id, category, title, description, creator_name, creator_handle, creator_avatar, video_url, poster_url, duration_sec, tags, music_title, view_count, like_count, bookmark_count, share_count)
VALUES
(1, 'sports', '晨光破晓 4分10秒配速拉练！全掌碳板回弹实测',
 '清晨 6 点跨江大桥 10 公里节奏跑，听听超临界中底在柏油路上的清脆推进声！#马拉松 #破三训练 #碳板跑鞋',
 '林越跑者', '@linyue_run', '/reels/media/poster-sports.jpg', '/reels/media/reel-01-sports.mp4', '/reels/media/poster-sports.jpg', 10,
 '跑鞋,马拉松,晨跑,碳板', '原声 - 晨风与心跳 BPM 180', 128400, 9420, 1840, 760),

(2, 'audio', '地铁早高峰一键进入“真空世界”！48dB降噪到底多安静？',
 '实测早高峰 1 号线佩戴降噪头戴前后对比，这沉浸感简直像给大脑按下了静音键。#降噪耳机 #桌面好物 #HiFi',
 '声浪研究所', '@soundlab_hq', '/reels/media/poster-audio.jpg', '/reels/media/reel-02-audio.mp4', '/reels/media/poster-audio.jpg', 10,
 '耳机,降噪,通勤好物,声学', 'Lo-Fi Midnight Rain · Studio Mix', 96300, 7850, 2190, 620),

(3, 'camera', '雨夜霓虹街拍 POV：35mm F1.4 大光圈直出电影感',
 '下班后揣着微单在湿漉漉的街头走了两公里，每一帧都是不用修图的赛博光影。#街拍 #全画幅微单 #摄影美学',
 '光影捕手K', '@k_shutter', '/reels/media/poster-camera.jpg', '/reels/media/reel-03-camera.mp4', '/reels/media/poster-camera.jpg', 10,
 '相机,街拍,微单,夜景摄影', 'Neon Drift · Synthwave Ambient', 154200, 12600, 3420, 1180),

(4, 'outdoor', '海拔 3200 米的清晨！在云海边搭帐篷煮手冲是什么体验？',
 '1.38kg 超轻双人帐 3 分钟搞定搭建，拉开帐门就是整片金色日出与翻涌云海。#露营 #轻量化徒步 #山野治愈',
 '山脊行者阿北', '@ridge_abei', '/reels/media/poster-outdoor.jpg', '/reels/media/reel-04-outdoor.mp4', '/reels/media/poster-outdoor.jpg', 10,
 '帐篷,露营,日出云海,轻量化', 'Alpine Sunrise · Acoustic Guitar', 189500, 16300, 4910, 1650),

(5, 'sports', '双频 GPS 腕表穿楼实测：高楼区跑步轨迹零漂移',
 '在摩天大楼之间刷圈 15 公里，五星双频定位配速曲线稳成一条直线，还有实时 HRV 恢复评估！#运动手表 #科学跑步',
 '极速体能馆', '@apex_cardio', '/reels/media/poster-sports-2.jpg', '/reels/media/reel-05-sports.mp4', '/reels/media/poster-sports-2.jpg', 10,
 '运动手表,GPS,跑步装备,科技', 'Pulse Runner · Electronic Beat', 74200, 5120, 1230, 410),

(6, 'audio', '书房声学改造：换上胡桃木桌面监听音箱，歌单全听哭了',
 '只需做好等边三角形摆位与避震垫，12平米小书房也能拥有私人黑胶听音室氛围。#桌面搭建 #音箱 #音乐控',
 '暖木声场', '@warm_acoustics', '/reels/media/poster-audio-2.jpg', '/reels/media/reel-06-audio.mp4', '/reels/media/poster-audio-2.jpg', 10,
 '音箱,桌面美学,HiFi,听音室', 'Velvet Jazz Quartet · Live', 88600, 6940, 2410, 530),

(7, 'camera', '6100万像素细节有多狂？100%放大还能数清远山松针！',
 '带上高像素全画幅微单和 35mm 定焦去追蓝调时刻，原图直出裁切依然纤毫毕现。#风光摄影 #相机测评',
 '像素视界', '@pixel_horizon', '/reels/media/poster-camera-2.jpg', '/reels/media/reel-07-camera.mp4', '/reels/media/poster-camera-2.jpg', 10,
 '相机,镜头,高像素,风光大片', 'Cinematic Horizon · Strings', 112000, 8920, 2870, 740),

(8, 'outdoor', '45L 登山包 3 分钟神级打包法：负重减半的秘密全在重心！',
 '同样背 10 公斤上山，把最重贴背、腰带卡髋骨，走完 20 公里肩膀居然完全不酸。#徒步攻略 #登山包 #户外干货',
 '野径指南', '@trail_compass', '/reels/media/poster-outdoor-2.jpg', '/reels/media/reel-08-outdoor.mp4', '/reels/media/poster-outdoor-2.jpg', 10,
 '登山包,徒步,打包攻略,户外', 'Wild Trail · Folk Rhythm', 103400, 8340, 3980, 920),

(9, 'sports', '周末雨后越野跑：湿滑碎石坡抓地力挑战',
 '刚下过阵雨的青苔山径才最考验大底！Vibram 湿地抓地配轻量护甲，下坡稳得像吸在地面上。#越野跑 #跑鞋',
 '林越跑者', '@linyue_run', '/reels/media/poster-sports.jpg', '/reels/media/reel-09-sports.mp4', '/reels/media/poster-sports.jpg', 10,
 '越野跑,跑鞋,山地挑战,运动', 'Mountain Pace · Drum & Bass', 69800, 4890, 980, 320),

(10, 'audio', '通勤包里的 Hi-Fi 秘密：真无线降噪 + 平衡解码组合',
 '轻装出门不带大耳，也能在高铁上享受母带级通透人声与零延迟空间音频。#真无线耳机 #随身音频',
 '声浪研究所', '@soundlab_hq', '/reels/media/poster-audio.jpg', '/reels/media/reel-10-audio.mp4', '/reels/media/poster-audio.jpg', 10,
 '真无线,耳机,HiFi,差旅神器', 'Crystal Clear · Chillhop', 81500, 6230, 1720, 490),

(11, 'camera', '单兵拍大片：三轴云台原生竖拍丝滑运镜 3 招教学',
 '贴地推进、环绕拉升、前景遮挡转场，一个人也能把探店与产品拍出电影质感！#稳定器 #运镜教程 #Vlog',
 '光影捕手K', '@k_shutter', '/reels/media/poster-camera.jpg', '/reels/media/reel-11-camera.mp4', '/reels/media/poster-camera.jpg', 10,
 '稳定器,运镜,短视频教程,摄影', 'Smooth Motion · Future Funk', 135600, 11400, 4620, 1320),

(12, 'outdoor', '夜幕降临点亮复古黄铜营灯，银河就在帐篷顶上旋转',
 '远离城市光污染的 2200K 暖光营地，煮一壶热可可看流星划过天际，太治愈了。#星空露营 #氛围灯 #慢生活',
 '山脊行者阿北', '@ridge_abei', '/reels/media/poster-outdoor.jpg', '/reels/media/reel-12-outdoor.mp4', '/reels/media/poster-outdoor.jpg', 10,
 '露营,星空,氛围灯,治愈风景', 'Starlight Campfire · Piano', 164900, 14800, 5240, 1490);

INSERT IGNORE INTO video_comments (id, video_id, user_id, author_name, content) VALUES
(1, 1, 2, '追风少年', '这双全掌碳板配色太帅了，配速 410 跑起来看着好轻盈！'),
(2, 2, 2, '通勤打工人', '早高峰地铁戴降噪头戴真的救命，世界瞬间安静。'),
(3, 3, 2, '胶片日记', '雨夜霓虹散景绝了，35mm F1.4 果然是街拍神头！'),
(4, 4, 2, '周末逃离计划', '看到云海日出那一刻真的想立刻背起帐篷进山！');
