-- Registration is separate from credentials. Never re-enable a withdrawn right on restart.
CREATE TABLE IF NOT EXISTS site_policy (
  site VARCHAR(12) PRIMARY KEY,
  registration VARCHAR(12) NOT NULL,
  catalog TINYINT NOT NULL DEFAULT 0, advertising TINYINT NOT NULL DEFAULT 0,
  serving TINYINT NOT NULL DEFAULT 0, local_interest TINYINT NOT NULL DEFAULT 0,
  attribution TINYINT NOT NULL DEFAULT 0,
  channel ENUM('DUAL','V3_ONLY','COMPAT','PAUSED') NOT NULL DEFAULT 'DUAL',
  revision BIGINT NOT NULL DEFAULT 1, updated DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY(site) REFERENCES members(site)
);
-- Only these three pre-existing installations have a trusted configuration file.
-- New sites, including names that resemble a built-in, get no implicit grant.
INSERT IGNORE INTO site_policy(site,registration,catalog,advertising,serving,local_interest,attribution)
 SELECT m.site,IF(p.site IS NULL,'CONFIG','PARTNER'),m.kind='ADVERTISER',m.kind='ADVERTISER',
 m.kind='PUBLISHER',p.site IS NULL AND m.kind='PUBLISHER',m.kind='ADVERTISER'
 FROM members m LEFT JOIN partners p ON p.site=m.site
 WHERE (p.site IS NOT NULL AND p.kind=m.kind) OR (p.site IS NULL AND
 ((m.site='mall' AND m.kind='ADVERTISER') OR (m.site IN ('news','reels') AND m.kind='PUBLISHER')));
CREATE TABLE IF NOT EXISTS policy_migrations (version_no INT PRIMARY KEY, applied DATETIME DEFAULT CURRENT_TIMESTAMP);
START TRANSACTION;
INSERT IGNORE INTO partner_privacy(site,enabled)
 SELECT sp.site,1 FROM site_policy sp JOIN members m USING(site)
 WHERE registration='CONFIG' AND m.status='ACTIVE'
 AND NOT EXISTS(SELECT 1 FROM policy_migrations WHERE version_no=400);
INSERT IGNORE INTO partner_checks(site,slot,checked_at)
 SELECT s.site,s.code,NOW(3) FROM slots s JOIN site_policy sp USING(site)
 WHERE registration='CONFIG' AND s.enabled=1
 AND NOT EXISTS(SELECT 1 FROM policy_migrations WHERE version_no=400);
INSERT IGNORE INTO policy_migrations(version_no) VALUES(400);
COMMIT;
CREATE TABLE IF NOT EXISTS policy_history (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, site VARCHAR(12) NOT NULL,
 revision BIGINT NOT NULL, channel VARCHAR(12) NOT NULL, operator_id BIGINT NOT NULL,
 changed DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3), UNIQUE(site,revision)
);
