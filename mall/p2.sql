CREATE TABLE IF NOT EXISTS demo_orders (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, receipt CHAR(16) NOT NULL UNIQUE, uid BIGINT NOT NULL,
 cents BIGINT NOT NULL, products INT NOT NULL, shared TINYINT NOT NULL DEFAULT 0,
 created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX(uid,id)
);
CREATE TABLE IF NOT EXISTS order_visits (request_id BIGINT PRIMARY KEY, receipt CHAR(16) NOT NULL);

-- Immutable product snapshots stay in the merchant database.
CREATE TABLE IF NOT EXISTS demo_order_lines (
 receipt CHAR(16) NOT NULL, line_no INT NOT NULL, product_id BIGINT NOT NULL,
 title TEXT NOT NULL, spec_label TEXT NOT NULL, quantity INT NOT NULL, price_cents BIGINT NOT NULL,
 PRIMARY KEY(receipt,line_no)
);
