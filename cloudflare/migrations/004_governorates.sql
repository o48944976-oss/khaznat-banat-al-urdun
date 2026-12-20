CREATE TABLE IF NOT EXISTS market_governorates (
 code TEXT PRIMARY KEY,
 name TEXT NOT NULL UNIQUE,
 active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
 position INTEGER NOT NULL
);

INSERT OR IGNORE INTO market_governorates (code, name, position) VALUES
 ('amman', 'عمّان', 1), ('balqa', 'البلقاء', 2), ('zarqa', 'الزرقاء', 3),
 ('madaba', 'مادبا', 4), ('irbid', 'إربد', 5), ('mafraq', 'المفرق', 6),
 ('jerash', 'جرش', 7), ('ajloun', 'عجلون', 8), ('karak', 'الكرك', 9),
 ('tafilah', 'الطفيلة', 10), ('maan', 'معان', 11), ('aqaba', 'العقبة', 12);

CREATE TABLE IF NOT EXISTS market_item_governorates (
 item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
 code TEXT NOT NULL REFERENCES market_governorates(code)
);
CREATE INDEX IF NOT EXISTS market_items_by_governorate ON market_item_governorates(code, item_id);

CREATE TABLE IF NOT EXISTS market_search_governorates (
 search_id INTEGER PRIMARY KEY REFERENCES market_saved_searches(id) ON DELETE CASCADE,
 code TEXT NOT NULL REFERENCES market_governorates(code)
);

-- Backfill exact names only. Preserve the original location text on all listings.
WITH aliases(name, code) AS (VALUES
 ('عمان', 'amman'), ('عمّان', 'amman'), ('amman', 'amman'),
 ('السلط', 'balqa'), ('البلقاء', 'balqa'), ('الزرقاء', 'zarqa'), ('مادبا', 'madaba'),
 ('اربد', 'irbid'), ('إربد', 'irbid'), ('المفرق', 'mafraq'), ('جرش', 'jerash'),
 ('عجلون', 'ajloun'), ('الكرك', 'karak'), ('الطفيلة', 'tafilah'),
 ('معان', 'maan'), ('العقبة', 'aqaba')
)
INSERT OR IGNORE INTO market_item_governorates (item_id, code)
 SELECT i.id, a.code FROM items i JOIN aliases a ON a.name = lower(trim(i.location))
 WHERE NOT EXISTS (SELECT 1 FROM migrations WHERE name = '004_governorates');

CREATE TABLE IF NOT EXISTS market_cities (
 code TEXT NOT NULL REFERENCES market_governorates(code),
 name TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
 PRIMARY KEY (code, name)
);
INSERT OR IGNORE INTO market_cities (code, name) SELECT code, name FROM market_governorates;
INSERT OR IGNORE INTO market_cities (code, name) VALUES
 ('balqa', 'السلط'), ('irbid', 'الرمثا'), ('zarqa', 'الرصيفة'), ('amman', 'سحاب'),
 ('maan', 'وادي موسى'), ('aqaba', 'القويرة');

CREATE TABLE IF NOT EXISTS market_category_parents (
 name TEXT PRIMARY KEY REFERENCES market_categories(name),
 parent_name TEXT NOT NULL REFERENCES market_categories(name),
 CHECK (name <> parent_name)
);
INSERT OR IGNORE INTO market_categories (name, position) VALUES
 ('الملابس النسائية', 10), ('الملابس الرسمية', 12), ('الملابس اليومية', 13),
 ('الحجابات', 14), ('الحقائب', 21), ('الإكسسوارات', 22), ('المجوهرات', 23),
 ('منتجات التجميل والعناية', 30), ('العناية بالبشرة', 31), ('العناية بالشعر', 32);
INSERT OR IGNORE INTO market_category_parents (name,parent_name) VALUES
 ('فساتين','الملابس النسائية'), ('الملابس الرسمية','الملابس النسائية'),
 ('الملابس اليومية','الملابس النسائية'), ('الحجابات','الملابس النسائية'),
 ('بلوزات وقمصان','الملابس النسائية'), ('بناطيل وتنانير','الملابس النسائية'),
 ('جاكيتات ومعاطف','الملابس النسائية'), ('عبايات وجلابيب','الملابس النسائية'),
 ('العناية بالبشرة','منتجات التجميل والعناية'), ('العناية بالشعر','منتجات التجميل والعناية');

CREATE TABLE IF NOT EXISTS market_hidden_threads (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 pair_id INTEGER NOT NULL REFERENCES market_pairs(id) ON DELETE CASCADE,
 through_message INTEGER NOT NULL,
 PRIMARY KEY (user_id, pair_id)
);
CREATE TABLE IF NOT EXISTS market_avatars (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 version TEXT NOT NULL,
 mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
 content TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_privacy_requests (
 user_id INTEGER PRIMARY KEY REFERENCES users(id),
 report_id INTEGER NOT NULL REFERENCES reports(id)
);
CREATE TABLE IF NOT EXISTS market_item_image_order (
 image_id INTEGER PRIMARY KEY REFERENCES item_images(id) ON DELETE CASCADE,
 position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 3)
);

CREATE TABLE IF NOT EXISTS market_storage_budget (
 id INTEGER PRIMARY KEY CHECK (id=1),
 media_bytes INTEGER NOT NULL CHECK (media_bytes>=0)
);
INSERT OR IGNORE INTO market_storage_budget VALUES (1,
 (SELECT COALESCE(SUM(length(content)),0) FROM item_images)
 +(SELECT COALESCE(SUM(length(content)),0) FROM market_message_images)
 +(SELECT COALESCE(SUM(length(content)),0) FROM market_avatars));

CREATE TRIGGER IF NOT EXISTS market_item_media_insert AFTER INSERT ON item_images BEGIN
 UPDATE market_storage_budget SET media_bytes=media_bytes+length(NEW.content) WHERE id=1;
 SELECT CASE WHEN media_bytes>314572800 THEN RAISE(ABORT, 'media_budget') END FROM market_storage_budget WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS market_item_media_delete AFTER DELETE ON item_images BEGIN
 UPDATE market_storage_budget SET media_bytes=media_bytes-length(OLD.content) WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS market_message_media_insert AFTER INSERT ON market_message_images BEGIN
 UPDATE market_storage_budget SET media_bytes=media_bytes+length(NEW.content) WHERE id=1;
 SELECT CASE WHEN media_bytes>314572800 THEN RAISE(ABORT, 'media_budget') END FROM market_storage_budget WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS market_avatar_media_insert AFTER INSERT ON market_avatars BEGIN
 UPDATE market_storage_budget SET media_bytes=media_bytes+length(NEW.content) WHERE id=1;
 SELECT CASE WHEN media_bytes>314572800 THEN RAISE(ABORT, 'media_budget') END FROM market_storage_budget WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS market_avatar_media_update AFTER UPDATE OF content ON market_avatars BEGIN
 UPDATE market_storage_budget SET media_bytes=media_bytes+length(NEW.content)-length(OLD.content) WHERE id=1;
 SELECT CASE WHEN media_bytes>314572800 AND length(NEW.content)>length(OLD.content) THEN RAISE(ABORT, 'media_budget') END FROM market_storage_budget WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS market_avatar_media_delete AFTER DELETE ON market_avatars BEGIN
 UPDATE market_storage_budget SET media_bytes=media_bytes-length(OLD.content) WHERE id=1;
END;

CREATE INDEX IF NOT EXISTS market_items_category ON items(category,status,id DESC);
CREATE INDEX IF NOT EXISTS market_items_duplicate ON items(user_id,lower(title),lower(location),price_fils,category) WHERE status='active';
INSERT OR IGNORE INTO migrations (name) VALUES ('004_governorates');
