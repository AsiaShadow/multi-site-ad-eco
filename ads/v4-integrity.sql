-- V4 additive migration. No raw credential, browser identifier, event ID or user identity is stored here.
CREATE TABLE IF NOT EXISTS signal_catalog (
 site VARCHAR(12) NOT NULL, product_id BIGINT NOT NULL, category VARCHAR(16) NOT NULL,
 revision BIGINT NOT NULL, available TINYINT NOT NULL,
 PRIMARY KEY(site,product_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS signal_evidence (
 site VARCHAR(12) NOT NULL, event_ref CHAR(64) NOT NULL, fingerprint CHAR(64) NOT NULL,
 proof_hash CHAR(64), receipt_hash CHAR(64), phase VARCHAR(16) NOT NULL, reason VARCHAR(32) NOT NULL,
 version VARCHAR(16) NOT NULL, created DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 expires DATETIME(3) NOT NULL, checked_at DATETIME(3),
 PRIMARY KEY(site,event_ref), UNIQUE KEY unique_receipt(site,receipt_hash), INDEX(site,phase,created), INDEX(expires)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS integrity_limits (
 site VARCHAR(12) NOT NULL, capability VARCHAR(16) NOT NULL, strikes INT NOT NULL DEFAULT 0,
 started DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), stopped DATETIME(3), resumed DATETIME(3),
 reviewer BIGINT, revision BIGINT NOT NULL DEFAULT 0,
 PRIMARY KEY(site,capability)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS event_receipts (
 site VARCHAR(12) NOT NULL, channel VARCHAR(12) NOT NULL, event_ref CHAR(64) NOT NULL,
 fingerprint CHAR(64) NOT NULL,
 version VARCHAR(16) NOT NULL, created DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(site,channel,event_ref), INDEX(site,channel,fingerprint), INDEX(created)
) ENGINE=InnoDB;
