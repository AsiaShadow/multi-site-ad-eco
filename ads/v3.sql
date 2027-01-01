CREATE TABLE IF NOT EXISTS merchants (
 site VARCHAR(12) PRIMARY KEY, kind VARCHAR(16) NOT NULL, contact VARCHAR(100) NOT NULL,
 FOREIGN KEY(site) REFERENCES members(site)
);
CREATE TABLE IF NOT EXISTS offers (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, advertiser VARCHAR(12) NOT NULL, store VARCHAR(60) NOT NULL,
 marketplace VARCHAR(24) NOT NULL, externalId VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 landing VARCHAR(500) NOT NULL, declared DATETIME DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(advertiser,store,marketplace,externalId,landing), FOREIGN KEY(advertiser) REFERENCES merchants(site)
);
CREATE TABLE IF NOT EXISTS partner_checks (
 site VARCHAR(12) NOT NULL, slot VARCHAR(32) NOT NULL, checked_at DATETIME(3) NOT NULL,
 PRIMARY KEY(site,slot)
);
CREATE TABLE IF NOT EXISTS v3_requests (
 site VARCHAR(12) NOT NULL, ref CHAR(64) NOT NULL, fingerprint CHAR(64) NOT NULL,
 response MEDIUMTEXT, expires DATETIME NOT NULL, PRIMARY KEY(site,ref), INDEX(expires)
);
CREATE TABLE IF NOT EXISTS ad_consents (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, site VARCHAR(12) NOT NULL, ref CHAR(64) NOT NULL,
 since DATETIME(3) NOT NULL, expires DATETIME(3) NOT NULL, closed BOOLEAN DEFAULT FALSE,
 UNIQUE(site,ref), INDEX(expires)
);
CREATE TABLE IF NOT EXISTS consent_scope (
 consent BIGINT NOT NULL, target VARCHAR(12) NOT NULL, origin VARCHAR(240) NOT NULL,
 PRIMARY KEY(consent,target), FOREIGN KEY(consent) REFERENCES ad_consents(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS browser_tickets (
 challenge CHAR(64) PRIMARY KEY, consent BIGINT NOT NULL, purpose VARCHAR(12) NOT NULL,
 origin VARCHAR(240) NOT NULL, probe CHAR(64), proof CHAR(64) UNIQUE, browser CHAR(64),
 expires DATETIME(3) NOT NULL, INDEX(expires), FOREIGN KEY(consent) REFERENCES ad_consents(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS source_events (
 site VARCHAR(12) NOT NULL, event_id CHAR(64) NOT NULL, consent BIGINT NOT NULL,
 browser CHAR(64) NOT NULL, product_id BIGINT NOT NULL, category VARCHAR(16) NOT NULL,
 weight INT NOT NULL, created DATETIME(3) NOT NULL,
 PRIMARY KEY(site,event_id), INDEX(browser,created), INDEX(created),
 FOREIGN KEY(consent) REFERENCES ad_consents(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS match_diagnostics (
 request_id BIGINT PRIMARY KEY, evidence VARCHAR(16) NOT NULL, signal_count INT NOT NULL,
 fallback VARCHAR(40) NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_receipts (
 receipt CHAR(64) PRIMARY KEY, site VARCHAR(12) NOT NULL, slot VARCHAR(32) NOT NULL,
 displayed BOOLEAN DEFAULT FALSE, viewed BOOLEAN DEFAULT FALSE, clicked BOOLEAN DEFAULT FALSE,
 created DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3), INDEX(created)
);

CREATE TABLE IF NOT EXISTS sandbox_keys(site VARCHAR(12) PRIMARY KEY, key_hash CHAR(64) NOT NULL);
CREATE TABLE IF NOT EXISTS partner_privacy(site VARCHAR(12) PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT 0);

-- Only validated dimensions and a server-generated trace. No headers or user identifiers.
CREATE TABLE IF NOT EXISTS integration_checks (
 site VARCHAR(12) NOT NULL,slot VARCHAR(32) NOT NULL,
 checked_at DATETIME(3) NOT NULL, PRIMARY KEY(site,slot)
);
CREATE TABLE IF NOT EXISTS integration_log (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, trace CHAR(16) NOT NULL, site VARCHAR(12) NOT NULL,
 slot VARCHAR(32) NOT NULL, channel VARCHAR(12) NOT NULL, operation VARCHAR(16) NOT NULL,
 status_code SMALLINT NOT NULL, latency_ms INT NOT NULL, created DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
 INDEX(site,created), INDEX(created)
);
CREATE TABLE IF NOT EXISTS campaign_submissions(
 request_hash CHAR(64) PRIMARY KEY, form_hash CHAR(64) NOT NULL
);
