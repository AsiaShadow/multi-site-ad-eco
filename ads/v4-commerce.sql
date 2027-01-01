-- V4 growth tables are separate from publisher applications so historical rows keep their meaning.
CREATE TABLE IF NOT EXISTS commerce_intakes (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 uid BIGINT NOT NULL UNIQUE,
 receipt_hash CHAR(64) NOT NULL UNIQUE,
 site VARCHAR(12) NOT NULL DEFAULT '',
 name VARCHAR(60) NOT NULL DEFAULT '',
 contact VARCHAR(120) NOT NULL DEFAULT '',
 origin VARCHAR(240) NOT NULL DEFAULT '',
 sample VARCHAR(240) NOT NULL DEFAULT '',
 privacy VARCHAR(240) NOT NULL DEFAULT '',
 is_claim INT NOT NULL DEFAULT 0,
 status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
 reason VARCHAR(180) NOT NULL DEFAULT '',
 focus VARCHAR(20) NOT NULL DEFAULT '',
 revision INT NOT NULL DEFAULT 1,
 challenge CHAR(64),
 expires DATETIME(3),
 proven DATETIME(3),
 probe_by BIGINT,
 reviewer BIGINT,
 authority_ref VARCHAR(80),
 created DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
 updated DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 INDEX(status,updated), INDEX(site,status),
 FOREIGN KEY(uid) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS commerce_sites (
 site VARCHAR(12) PRIMARY KEY,
 intake BIGINT NOT NULL UNIQUE,
 origin VARCHAR(240) NOT NULL UNIQUE,
 approved DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 sandbox_at DATETIME(3) NULL,
 FOREIGN KEY(intake) REFERENCES commerce_intakes(id),
 FOREIGN KEY(site) REFERENCES members(site)
);
-- Only hashes of the one-time code and contact binding are retained.
CREATE TABLE IF NOT EXISTS commerce_contact_passes (
 secret_hash CHAR(64) PRIMARY KEY,
 binding CHAR(64) NOT NULL,
 issuer BIGINT NOT NULL,
 ticket VARCHAR(80) NOT NULL,
 expires DATETIME(3) NOT NULL,
 used_intake BIGINT NULL,
 used_at DATETIME(3) NULL,
 INDEX(binding,used_intake), INDEX(expires),
 FOREIGN KEY(issuer) REFERENCES users(id),
 FOREIGN KEY(used_intake) REFERENCES commerce_intakes(id)
);
-- Identity only. Never consulted by WorkspaceDao, credential grants or settlement.
CREATE TABLE IF NOT EXISTS commerce_affiliations (
 advertiser VARCHAR(12) PRIMARY KEY,
 publisher VARCHAR(12) NOT NULL,
 intake BIGINT NOT NULL UNIQUE,
 verifier BIGINT NOT NULL,
 ticket VARCHAR(80) NOT NULL,
 verified_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX(publisher),
 CHECK(advertiser<>publisher),
 FOREIGN KEY(advertiser) REFERENCES members(site),
 FOREIGN KEY(publisher) REFERENCES members(site),
 FOREIGN KEY(intake) REFERENCES commerce_intakes(id),
 FOREIGN KEY(verifier) REFERENCES users(id)
);
