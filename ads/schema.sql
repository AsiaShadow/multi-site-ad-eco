CREATE TABLE members (
 site VARCHAR(12) PRIMARY KEY, name VARCHAR(60) NOT NULL, owner_id BIGINT UNIQUE, status VARCHAR(16) DEFAULT 'ACTIVE',
 balance BIGINT NOT NULL DEFAULT 0, share INT DEFAULT 80, CHECK (balance>=0)
);
INSERT INTO members(site,name,owner_id,balance) VALUES ('mall','星选商城',2,5000000000),('news','潮汐资讯',3,0),('reels','光年视界',4,0);
CREATE TABLE slots (
 code VARCHAR(32) PRIMARY KEY, site VARCHAR(12) NOT NULL, label VARCHAR(60) NOT NULL, enabled INT DEFAULT 1,
 FOREIGN KEY(site) REFERENCES members(site)
);
INSERT INTO slots(code,site,label) VALUES ('NEWS_FEED','news','资讯信息流'),('NEWS_BOTTOM','news','文章尾部'),('REELS_CARD','reels','短视频推广卡');
CREATE TABLE grants_pending (
 code CHAR(64) PRIMARY KEY, uid BIGINT NOT NULL, site VARCHAR(12), expires DATETIME NOT NULL
);
CREATE TABLE identities (
 subject CHAR(64) PRIMARY KEY, uid BIGINT NOT NULL, site VARCHAR(12) NOT NULL, UNIQUE(uid,site)
);
CREATE TABLE behaviors (
 event_id VARCHAR(80) PRIMARY KEY, uid BIGINT NOT NULL, product_id BIGINT NOT NULL, category VARCHAR(16) NOT NULL,
 kind VARCHAR(16) NOT NULL, weight INT NOT NULL, created DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3), INDEX(uid,created)
);
CREATE TABLE campaigns (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, requestId VARCHAR(80) UNIQUE, productId BIGINT NOT NULL, category VARCHAR(16),
 title VARCHAR(96) NOT NULL, image MEDIUMTEXT NOT NULL, reelsImage MEDIUMTEXT, mode VARCHAR(8) NOT NULL, price BIGINT NOT NULL, budget BIGINT NOT NULL,
 daily BIGINT NOT NULL, spent BIGINT DEFAULT 0, status VARCHAR(12) DEFAULT 'PENDING', reason VARCHAR(240) DEFAULT '',
 media VARCHAR(12) DEFAULT 'all', startDate DATE, endDate DATE, created DATETIME DEFAULT CURRENT_TIMESTAMP,
 CHECK (spent<=budget AND spent>=0), INDEX(status)
);
CREATE TABLE requests (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, token_hash CHAR(64) UNIQUE, uid BIGINT, site VARCHAR(12), slot VARCHAR(32),
 campaign BIGINT, reason VARCHAR(100), created DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
 INDEX(uid,site,campaign,created), INDEX(created)
);
CREATE TABLE events (
 request_id BIGINT NOT NULL, kind VARCHAR(12) NOT NULL, created DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(request_id,kind), FOREIGN KEY(request_id) REFERENCES requests(id), INDEX(created)
);
CREATE TABLE ledger (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, request_id BIGINT UNIQUE, campaign BIGINT, site VARCHAR(12),
 kind VARCHAR(16), amount BIGINT NOT NULL, income BIGINT NOT NULL, fee BIGINT NOT NULL,
 created DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(campaign,created), CHECK(amount=income+fee)
);
CREATE TABLE audit_log (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, operator_id BIGINT NOT NULL, action VARCHAR(60), detail VARCHAR(160), created DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO campaigns(requestId,productId,category,title,image,mode,price,budget,daily,status) VALUES
('shoe',1,'sports','疾风 Pro 4 · 为下一次破速而生','/mall/images/prod-1-shoe.jpg','CPC',500000,1500000000,200000000,'APPROVED'),
('audio',2,'audio','声域 QuietMax · 留一段安静给自己','/mall/images/prod-2-headphone.jpg','CPC',500000,1500000000,200000000,'APPROVED'),
('camera',3,'camera','带上相机，捕捉城市的光影','/mall/images/prod-3-camera.jpg','VCPM',10000000,1200000000,180000000,'APPROVED'),
('outdoor',4,'outdoor','山野露营季 · 今晚住进星空里','/mall/images/prod-4-tent.jpg','VCPM',10000000,900000000,150000000,'APPROVED'),
('pending1',1,'sports','跑步装备上新 · 一起出发','/mall/images/prod-1-shoe.jpg','CPC',650000,800000000,120000000,'PENDING');
CREATE TABLE IF NOT EXISTS applications (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, uid BIGINT NOT NULL, site VARCHAR(12) NOT NULL,
 note VARCHAR(180) NOT NULL, status VARCHAR(12) DEFAULT 'PENDING', reason VARCHAR(180) DEFAULT '',
 created DATETIME DEFAULT CURRENT_TIMESTAMP, reviewed DATETIME,
 FOREIGN KEY(site) REFERENCES members(site), INDEX(uid,status)
);
