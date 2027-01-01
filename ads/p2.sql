-- P2 is additive. No copying old account data or backfilling unverified visits.
CREATE TABLE IF NOT EXISTS identity_requests (
 ticket CHAR(64) PRIMARY KEY, target VARCHAR(12) NOT NULL, target_ref CHAR(64) NOT NULL,
 expires DATETIME(3) NOT NULL, UNIQUE(target,target_ref), INDEX(expires)
);
CREATE TABLE IF NOT EXISTS verified_visits (
 request_id BIGINT PRIMARY KEY, arrived DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
 checkout_ref CHAR(64) UNIQUE, converted DATETIME(3), cents BIGINT, INDEX(arrived)
);
CREATE TABLE IF NOT EXISTS report_access (
 campaign BIGINT PRIMARY KEY, advertiser VARCHAR(12) NOT NULL, provider VARCHAR(32) NOT NULL,
 reference_no VARCHAR(72) NOT NULL, phase VARCHAR(12) NOT NULL, secret_hash CHAR(64) UNIQUE,
 requested DATETIME DEFAULT CURRENT_TIMESTAMP, reviewed DATETIME, expires DATETIME, reviewer BIGINT
);
CREATE TABLE IF NOT EXISTS provider_daily (
 campaign BIGINT NOT NULL, day_date DATE NOT NULL, orders_count INT NOT NULL, received DATETIME DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(campaign,day_date)
);

-- Only child balances left by pre-consolidation releases are moved.
CREATE TABLE IF NOT EXISTS wallet_transfers (
 child VARCHAR(12) PRIMARY KEY, payee VARCHAR(12) NOT NULL, amount BIGINT NOT NULL,
 transferred DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3), applied TINYINT DEFAULT 0
);
START TRANSACTION;
INSERT INTO wallet_transfers(child,payee,amount)
 SELECT m.site,m.publisher_site,m.balance FROM members m JOIN members p ON p.site=m.publisher_site
 LEFT JOIN wallet_transfers t ON t.child=m.site
 WHERE m.kind='PUBLISHER' AND m.balance>0 AND t.child IS NULL FOR UPDATE;
UPDATE members p JOIN (SELECT payee,SUM(amount) total FROM wallet_transfers WHERE applied=0 GROUP BY payee) x
 ON p.site=x.payee SET p.balance=p.balance+x.total;
UPDATE members m JOIN wallet_transfers t ON t.child=m.site SET m.balance=m.balance-t.amount,t.applied=1 WHERE t.applied=0;
COMMIT;
