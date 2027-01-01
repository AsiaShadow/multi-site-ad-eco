-- 潮汐资讯 (TideNews) V3.0 稿件生产与审核表结构（不含 users 表，无 USE 语句）

CREATE TABLE IF NOT EXISTS news_submissions (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    author_id BIGINT NOT NULL,
    author_name VARCHAR(64) NOT NULL,
    source_name VARCHAR(64) NOT NULL DEFAULT '读者来稿',
    channel VARCHAR(32) NOT NULL DEFAULT 'sports',
    title VARCHAR(180) NOT NULL DEFAULT '',
    summary VARCHAR(360) NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    cover_image VARCHAR(255) NOT NULL DEFAULT '/news/images/news-sports.jpg',
    tags VARCHAR(255) NOT NULL DEFAULT '',
    read_minutes INT NOT NULL DEFAULT 3,
    status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
    version INT NOT NULL DEFAULT 1,
    review_note VARCHAR(300) NOT NULL DEFAULT '',
    reviewer_id BIGINT NOT NULL DEFAULT 0,
    reviewer_name VARCHAR(64) NOT NULL DEFAULT '',
    article_id BIGINT NULL,
    submitted_at DATETIME NULL,
    reviewed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_news_sub_article (article_id),
    INDEX idx_news_sub_author (author_id, updated_at),
    INDEX idx_news_sub_status (status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS news_editorial_logs (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    submission_id BIGINT NOT NULL,
    article_id BIGINT NULL,
    actor_id BIGINT NOT NULL,
    actor_role VARCHAR(32) NOT NULL,
    action VARCHAR(24) NOT NULL,
    version INT NOT NULL,
    note VARCHAR(300) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_news_edlog_sub (submission_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
