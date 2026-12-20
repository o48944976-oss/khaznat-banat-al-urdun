-- Additive, idempotent migration. Existing IDs, images, messages, accounts and sessions are retained.
CREATE TABLE IF NOT EXISTS listing_details (
 item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
 brand TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', neighborhood TEXT NOT NULL DEFAULT '',
 delivery INTEGER NOT NULL DEFAULT 0 CHECK(delivery IN (0,1)), negotiable INTEGER NOT NULL DEFAULT 0 CHECK(negotiable IN (0,1)),
 reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved IN (0,1)),
 review TEXT NOT NULL DEFAULT 'approved' CHECK(review IN ('approved','pending','rejected')),
 review_note TEXT NOT NULL DEFAULT '', promoted_until INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO listing_details(item_id) SELECT id FROM items;
CREATE INDEX IF NOT EXISTS details_review ON listing_details(review,promoted_until);
CREATE TABLE IF NOT EXISTS market_categories (name TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), position INTEGER NOT NULL DEFAULT 100);
INSERT OR IGNORE INTO market_categories(name,position) VALUES ('فساتين',1),('بلوزات وقمصان',2),('بناطيل وتنانير',3),('جاكيتات ومعاطف',4),('أحذية',5),('حقائب وإكسسوارات',6),('ملابس أطفال',7),('عطور',8),('عبايات وجلابيب',9),('أخرى',10);
CREATE TABLE IF NOT EXISTS market_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO market_settings VALUES ('review_required','1');
CREATE TABLE IF NOT EXISTS market_profiles (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 bio TEXT NOT NULL DEFAULT '', verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),
 phone_verified INTEGER NOT NULL DEFAULT 0 CHECK(phone_verified IN (0,1)),
 last_seen INTEGER NOT NULL DEFAULT 0, moderator INTEGER NOT NULL DEFAULT 0 CHECK(moderator IN (0,1))
);
CREATE TABLE IF NOT EXISTS market_follows (
 user_id INTEGER NOT NULL REFERENCES users(id), seller_id INTEGER NOT NULL REFERENCES users(id),
 PRIMARY KEY(user_id,seller_id), CHECK(user_id<>seller_id)
);
CREATE INDEX IF NOT EXISTS follows_seller ON market_follows(seller_id);
CREATE TABLE IF NOT EXISTS market_blocks (
 user_id INTEGER NOT NULL REFERENCES users(id), blocked_id INTEGER NOT NULL REFERENCES users(id),
 PRIMARY KEY(user_id,blocked_id), CHECK(user_id<>blocked_id)
);
CREATE INDEX IF NOT EXISTS blocks_other ON market_blocks(blocked_id,user_id);
CREATE TABLE IF NOT EXISTS market_reviews (
 reviewer_id INTEGER NOT NULL REFERENCES users(id), seller_id INTEGER NOT NULL REFERENCES users(id),
 rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), body TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(reviewer_id,seller_id), CHECK(reviewer_id<>seller_id)
);
CREATE INDEX IF NOT EXISTS reviews_seller ON market_reviews(seller_id);
CREATE TABLE IF NOT EXISTS market_notifications (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', item_id INTEGER REFERENCES items(id),
 thread_id INTEGER REFERENCES conversations(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, read_at TEXT
);
CREATE INDEX IF NOT EXISTS notifications_user ON market_notifications(user_id,id DESC);
CREATE TABLE IF NOT EXISTS market_saved_searches (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), label TEXT NOT NULL,
 q TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '',
 size TEXT NOT NULL DEFAULT '', condition TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', neighborhood TEXT NOT NULL DEFAULT '', min_price INTEGER NOT NULL DEFAULT 0, max_price INTEGER NOT NULL DEFAULT 100000000, delivery INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS saved_searches_owner ON market_saved_searches(user_id);
CREATE TABLE IF NOT EXISTS market_price_alerts (
 user_id INTEGER NOT NULL REFERENCES users(id), item_id INTEGER NOT NULL REFERENCES items(id),
 last_price INTEGER NOT NULL, PRIMARY KEY(user_id,item_id)
);
CREATE INDEX IF NOT EXISTS price_alerts_item ON market_price_alerts(item_id);
-- Canonical pair is an overlay. Legacy conversation rows and every original message stay unchanged.
CREATE TABLE IF NOT EXISTS market_pairs (
 id INTEGER PRIMARY KEY REFERENCES conversations(id), low_id INTEGER NOT NULL REFERENCES users(id),
 high_id INTEGER NOT NULL REFERENCES users(id), UNIQUE(low_id,high_id), CHECK(low_id<high_id)
);
INSERT OR IGNORE INTO market_pairs(id,low_id,high_id)
 SELECT MIN(id),MIN(buyer_id,seller_id),MAX(buyer_id,seller_id) FROM conversations
 GROUP BY MIN(buyer_id,seller_id),MAX(buyer_id,seller_id);
CREATE TABLE IF NOT EXISTS market_pair_items (
 pair_id INTEGER NOT NULL REFERENCES market_pairs(id), item_id INTEGER NOT NULL REFERENCES items(id),
 added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(pair_id,item_id)
);
INSERT OR IGNORE INTO market_pair_items(pair_id,item_id)
 SELECT p.id,c.item_id FROM conversations c JOIN market_pairs p ON p.low_id=MIN(c.buyer_id,c.seller_id) AND p.high_id=MAX(c.buyer_id,c.seller_id);
CREATE TABLE IF NOT EXISTS market_message_context (
 message_id INTEGER PRIMARY KEY REFERENCES messages(id), item_id INTEGER REFERENCES items(id)
);
INSERT OR IGNORE INTO market_message_context(message_id,item_id)
 SELECT m.id,c.item_id FROM messages m JOIN conversations c ON c.id=m.conversation_id;
CREATE TABLE IF NOT EXISTS market_message_images (
 message_id INTEGER PRIMARY KEY REFERENCES messages(id), mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')), content TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_typing (
 pair_id INTEGER NOT NULL REFERENCES market_pairs(id), user_id INTEGER NOT NULL REFERENCES users(id),
 until INTEGER NOT NULL, PRIMARY KEY(pair_id,user_id)
);
CREATE TABLE IF NOT EXISTS market_views (
 item_id INTEGER NOT NULL REFERENCES items(id), day TEXT NOT NULL, viewer TEXT NOT NULL,
 PRIMARY KEY(item_id,day,viewer)
);
CREATE TABLE IF NOT EXISTS market_visits (
 day TEXT NOT NULL, viewer TEXT NOT NULL, PRIMARY KEY(day,viewer)
);
CREATE TABLE IF NOT EXISTS market_promotions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL REFERENCES items(id), user_id INTEGER NOT NULL REFERENCES users(id),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 days INTEGER NOT NULL DEFAULT 7 CHECK(days BETWEEN 1 AND 30), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS promotions_state ON market_promotions(status,id);
CREATE TABLE IF NOT EXISTS market_report_context (
 report_id INTEGER PRIMARY KEY REFERENCES reports(id), reported_user INTEGER REFERENCES users(id), pair_id INTEGER REFERENCES market_pairs(id)
);
CREATE TABLE IF NOT EXISTS market_identities (
 provider TEXT NOT NULL, subject TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(provider,subject)
);
CREATE INDEX IF NOT EXISTS identities_user ON market_identities(user_id);
CREATE TABLE IF NOT EXISTS market_oauth_states (
 hash TEXT PRIMARY KEY, provider TEXT NOT NULL, verifier TEXT NOT NULL, nonce TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS market_push (
 endpoint TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id), p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS push_user ON market_push(user_id);
INSERT OR IGNORE INTO migrations(name) VALUES ('003_marketplace');
CREATE INDEX IF NOT EXISTS conversations_pair ON conversations(MIN(buyer_id,seller_id),MAX(buyer_id,seller_id));
