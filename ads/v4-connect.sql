-- A manual listing is tied to one reviewed shop and one exact catalog revision.
-- No credentials, API readiness or consent are granted by a catalog upload.
CREATE TABLE IF NOT EXISTS web_catalog (
 site VARCHAR(12) NOT NULL, product_id BIGINT NOT NULL, revision BIGINT NOT NULL,
 operator_id BIGINT NOT NULL, updated DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(site,product_id), FOREIGN KEY(site,product_id) REFERENCES catalog_items(site,product_id)
);

-- Store the first qualified arrival, never a raw URL, visit token, order or user identifier.
CREATE TABLE IF NOT EXISTS arrival_holds (
 request_id BIGINT PRIMARY KEY, permission_id BIGINT NOT NULL, proof CHAR(64) NOT NULL,
 received DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 phase ENUM('WAITING','ACCEPTED','DROPPED') NOT NULL DEFAULT 'WAITING',
 resolved DATETIME(3), INDEX(received)
);
CREATE TABLE IF NOT EXISTS traffic_history (
 request_id BIGINT NOT NULL, revision BIGINT NOT NULL, actor BIGINT NOT NULL,
 side ENUM('PUBLISHER','ADVERTISER','ADMIN') NOT NULL,
 action VARCHAR(16) NOT NULL, note VARCHAR(300) NOT NULL,
 created DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY(request_id,revision),
 INDEX(created)
);

CREATE TABLE IF NOT EXISTS traffic_seen (
 request_id BIGINT NOT NULL, uid BIGINT NOT NULL, side VARCHAR(12) NOT NULL, revision BIGINT NOT NULL,
 PRIMARY KEY(request_id,uid,side)
);

-- Slot-specific thresholds are versioned. An observation has no effect on settlement.
CREATE TABLE IF NOT EXISTS billing_rules (
 site VARCHAR(12) NOT NULL, slot VARCHAR(32) NOT NULL, revision BIGINT NOT NULL,
 click_limit INT NOT NULL, view_limit INT NOT NULL,
 phase ENUM('OBSERVING','ACTIVE','ARCHIVED') NOT NULL,
 created_by BIGINT NOT NULL, decided_by BIGINT, created DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 activated DATETIME(3), origin_revision BIGINT, reason VARCHAR(180) NOT NULL DEFAULT '',
 PRIMARY KEY(site,slot,revision), INDEX(site,slot,phase)
);
CREATE TABLE IF NOT EXISTS billing_samples (
 request_id BIGINT PRIMARY KEY, site VARCHAR(12) NOT NULL, slot VARCHAR(32) NOT NULL, media_type VARCHAR(32) NOT NULL,
 event_kind VARCHAR(12) NOT NULL, recent_events INT NOT NULL, threshold_used INT NOT NULL, rule_revision BIGINT NOT NULL,
 stopped TINYINT NOT NULL, created DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX(site,slot,created), INDEX(created)
);

-- Per-application public leaf only. Only active when joined to the approved shop and exact HTTPS origin.
CREATE TABLE IF NOT EXISTS commerce_test_cert (
 intake BIGINT NOT NULL PRIMARY KEY, origin VARCHAR(240) NOT NULL,
 leaf_der TEXT CHARACTER SET ascii NOT NULL, fingerprint CHAR(64) CHARACTER SET ascii NOT NULL,
 verified_by BIGINT NOT NULL, verified_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3)
);

-- Web placement passes and event grants are different capabilities. Never persist the raw values,
-- page URLs, addresses or user agents. These rows do not grant access to partner APIs or profiles.
CREATE TABLE IF NOT EXISTS web_sessions (
 pass_hash CHAR(64) CHARACTER SET ascii PRIMARY KEY, event_hash CHAR(64) CHARACTER SET ascii UNIQUE,
 site VARCHAR(12) NOT NULL, slot VARCHAR(32) NOT NULL, source_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 origin_hash CHAR(64) CHARACTER SET ascii NOT NULL, topic VARCHAR(16) NOT NULL,
 request_id BIGINT UNIQUE, campaign BIGINT, used_at DATETIME(3),
 created DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), expires DATETIME(3) NOT NULL,
 INDEX(source_hash,created), INDEX(site,created), INDEX(expires)
);
CREATE TABLE IF NOT EXISTS web_sources (
 source_hash CHAR(64) CHARACTER SET ascii PRIMARY KEY,
 touched DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX(touched)
);
CREATE TABLE IF NOT EXISTS web_choices (
 owner_hash CHAR(64) CHARACTER SET ascii NOT NULL, site VARCHAR(12) NOT NULL,
 origin_hash CHAR(64) CHARACTER SET ascii NOT NULL, shop_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 product_id BIGINT NOT NULL, category VARCHAR(80) NOT NULL,
 code_hash CHAR(64) CHARACTER SET ascii UNIQUE, challenge_hash CHAR(64) CHARACTER SET ascii,
 key_hash CHAR(64) CHARACTER SET ascii UNIQUE, created DATETIME(3) NOT NULL, expires DATETIME(3) NOT NULL,
 PRIMARY KEY(owner_hash,site), INDEX(site), INDEX(expires)
);

-- Explicit per-publisher consent. Only the latest eligible product is retained.
-- A grant is never sent to the publisher. Rotating or deleting it drops pending tickets too.
CREATE TABLE IF NOT EXISTS web_auto (
 owner_hash CHAR(64) CHARACTER SET ascii NOT NULL, site VARCHAR(12) NOT NULL,
 origin_hash CHAR(64) CHARACTER SET ascii NOT NULL, shop_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 grant_hash CHAR(64) CHARACTER SET ascii NOT NULL UNIQUE, cookie_hash CHAR(64) CHARACTER SET ascii UNIQUE,
 code_hash CHAR(64) CHARACTER SET ascii UNIQUE, challenge_hash CHAR(64) CHARACTER SET ascii,
 product_id BIGINT, category VARCHAR(80), views INT UNSIGNED NOT NULL DEFAULT 0,
 created DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL, expires DATETIME(3) NOT NULL,
 PRIMARY KEY(owner_hash,site), INDEX(site), INDEX(expires)
);
CREATE TABLE IF NOT EXISTS web_auto_tickets (
 pass_hash CHAR(64) CHARACTER SET ascii PRIMARY KEY, grant_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 site VARCHAR(12) NOT NULL, slot VARCHAR(32) NOT NULL, channel ENUM('FRAME','NATIVE') NOT NULL,
 expires DATETIME(3) NOT NULL, INDEX(expires),
 FOREIGN KEY(grant_hash) REFERENCES web_auto(grant_hash) ON DELETE CASCADE
);

-- Synthetic audiences are isolated from identities, real grants, delivery, and billing.
CREATE TABLE IF NOT EXISTS demo_profiles (
 id INT PRIMARY KEY, label VARCHAR(40) NOT NULL, site VARCHAR(12) NOT NULL,
 scenario VARCHAR(16) NOT NULL, state VARCHAR(12) NOT NULL, seed_state VARCHAR(12) NOT NULL,
 hidden TINYINT NOT NULL DEFAULT 0, revision BIGINT NOT NULL DEFAULT 0,
 created DATETIME(3) NOT NULL, updated DATETIME(3) NULL,
 INDEX(hidden,state,scenario), INDEX(updated,id)
);
CREATE TABLE IF NOT EXISTS demo_profile_events (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, profile_id INT NOT NULL,
 product_id BIGINT NOT NULL, category VARCHAR(80) NOT NULL, kind VARCHAR(12) NOT NULL,
 created DATETIME(3) NOT NULL, seed_age INT NULL,
 FOREIGN KEY(profile_id) REFERENCES demo_profiles(id),
 INDEX(profile_id,category,product_id), INDEX(profile_id,created), INDEX(seed_age)
);
CREATE TABLE IF NOT EXISTS demo_profile_matches (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, profile_id INT NOT NULL, site VARCHAR(12) NOT NULL,
 product_id BIGINT NOT NULL, reason VARCHAR(32) NOT NULL, clicked TINYINT NOT NULL, seed_age INT NOT NULL,
 FOREIGN KEY(profile_id) REFERENCES demo_profiles(id), INDEX(profile_id,seed_age), INDEX(site,profile_id)
);
