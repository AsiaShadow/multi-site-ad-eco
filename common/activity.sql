CREATE TABLE IF NOT EXISTS local_preferences (
 uid BIGINT PRIMARY KEY, paused INT DEFAULT 0, personalized INT DEFAULT 1, ad_interest INT DEFAULT 0,
 ref_id CHAR(64) UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS local_history (
 uid BIGINT NOT NULL, item BIGINT NOT NULL, day_seen DATE NOT NULL, position_sec INT NOT NULL,
 visited DATETIME(3) NOT NULL, PRIMARY KEY(uid,item,day_seen), INDEX(uid,visited)
);
