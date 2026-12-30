-- Existing built-in entries are configuration. Other sites use their verified origin.
UPDATE members SET product_path='/mall/#/product/' WHERE site='mall' AND product_path IS NULL;
CREATE TABLE IF NOT EXISTS signal_cutoffs (
 grant_id BIGINT NOT NULL, item BIGINT NOT NULL, through_ms BIGINT NOT NULL,
 PRIMARY KEY(grant_id,item), FOREIGN KEY(grant_id) REFERENCES pair_grants(id)
);
CREATE TABLE IF NOT EXISTS catalog_items (
 site VARCHAR(12) NOT NULL, product_id BIGINT NOT NULL, revision BIGINT NOT NULL,
 category VARCHAR(16) NOT NULL, title VARCHAR(90) NOT NULL, landing VARCHAR(500) NOT NULL,
 available TINYINT NOT NULL, updated DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY(site,product_id), FOREIGN KEY(site) REFERENCES members(site)
);
CREATE TABLE IF NOT EXISTS category_mapping (
 site VARCHAR(12) NOT NULL, external_code VARCHAR(64) NOT NULL, canonical VARCHAR(16) NOT NULL,
 revision BIGINT NOT NULL, PRIMARY KEY(site,external_code), FOREIGN KEY(site) REFERENCES members(site)
);
CREATE TABLE IF NOT EXISTS business_links (
 publisher VARCHAR(12) NOT NULL PRIMARY KEY, advertiser VARCHAR(12) UNIQUE NOT NULL,
 FOREIGN KEY(publisher) REFERENCES members(site), FOREIGN KEY(advertiser) REFERENCES members(site)
);
