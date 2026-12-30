CREATE TABLE IF NOT EXISTS pair_grants (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, source_ref CHAR(64) NOT NULL, target VARCHAR(12) NOT NULL,
 target_ref CHAR(64), code_hash CHAR(64) UNIQUE, phase VARCHAR(12) NOT NULL, expires DATETIME(3) NOT NULL,
 INDEX(source_ref,phase), INDEX(target,target_ref,phase)
) AUTO_INCREMENT=1000000;
CREATE TABLE IF NOT EXISTS partners (
 site VARCHAR(12) PRIMARY KEY, kind VARCHAR(16) NOT NULL, origin VARCHAR(240) NOT NULL, key_hash CHAR(64) NOT NULL
);
-- Backfill the existing built-in and external accounts once. The member
-- controls the role, the label describes its medium, the format selects assets.
UPDATE members m LEFT JOIN partners p ON p.site=m.site
SET m.kind=COALESCE(p.kind,IF(m.site='mall','ADVERTISER','PUBLISHER')),
    m.media_type=CASE WHEN m.site='news' THEN '新闻资讯' WHEN m.site='reels' THEN '短视频'
                      WHEN p.kind='PUBLISHER' THEN '其他' ELSE NULL END,
    m.creative_format=IF(m.site='reels','VERTICAL','STANDARD')
WHERE m.kind IS NULL;
UPDATE users u JOIN applications a ON a.uid=u.id AND a.status='APPROVED'
 JOIN members m ON m.site=a.site SET u.role=m.kind WHERE u.role='USER';
CREATE TABLE IF NOT EXISTS site_intakes (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, uid BIGINT NOT NULL, publisher VARCHAR(12),
 site VARCHAR(12) NOT NULL, name VARCHAR(60) NOT NULL, origin VARCHAR(240) NOT NULL,
 media_type VARCHAR(32) NOT NULL, creative_format VARCHAR(12) NOT NULL, note VARCHAR(180) NOT NULL,
 challenge VARCHAR(64) NOT NULL, receipt_hash CHAR(64) UNIQUE,
 status VARCHAR(16) NOT NULL DEFAULT 'PENDING', reason VARCHAR(180) NOT NULL DEFAULT '',
 created DATETIME DEFAULT CURRENT_TIMESTAMP, reviewed DATETIME, reviewer BIGINT,
 INDEX(publisher,status),INDEX(uid,status),INDEX(site,status),
 FOREIGN KEY(uid) REFERENCES users(id), FOREIGN KEY(publisher) REFERENCES members(site)
);
CREATE TABLE IF NOT EXISTS claimed_origins (
 origin VARCHAR(240) PRIMARY KEY,site VARCHAR(12) NOT NULL UNIQUE
);
INSERT IGNORE INTO claimed_origins(origin,site) SELECT origin,site FROM partners;
