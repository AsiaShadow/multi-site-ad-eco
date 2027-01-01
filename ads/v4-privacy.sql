-- Records contain no account, e-mail, event payload, visitor or site credential.
CREATE TABLE IF NOT EXISTS privacy_journal (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 receipt_hash CHAR(64) NOT NULL UNIQUE, site VARCHAR(12) NOT NULL, recipient VARCHAR(12) NOT NULL,
 purpose VARCHAR(20) NOT NULL, object_id BIGINT NOT NULL, action VARCHAR(16) NOT NULL,
 notice VARCHAR(16) NOT NULL DEFAULT 'V4.0-01', through_ms BIGINT,
 created DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), expires DATETIME(3),
 INDEX(created), INDEX(purpose,object_id,action)
);
CREATE TABLE IF NOT EXISTS effect_permissions (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, site VARCHAR(12) NOT NULL,
 scope_hash CHAR(64) NOT NULL, challenge CHAR(64) UNIQUE,
 receipt CHAR(64) UNIQUE, phase VARCHAR(12) NOT NULL,
 since DATETIME(3) NOT NULL, expires DATETIME(3) NOT NULL,
 UNIQUE(site,scope_hash), INDEX(expires)
);
CREATE TABLE IF NOT EXISTS effect_requests (
 request_id BIGINT PRIMARY KEY, permission_id BIGINT NOT NULL, receipt_hash CHAR(64), INDEX(permission_id)
);
CREATE TABLE IF NOT EXISTS privacy_cutover (
 id TINYINT PRIMARY KEY, started DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT IGNORE INTO privacy_cutover(id) VALUES(1);
CREATE TABLE IF NOT EXISTS privacy_cleanup (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, completed DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 purged INT NOT NULL, INDEX(completed)
);
