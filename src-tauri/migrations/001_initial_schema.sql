-- ============================================================
-- Kopis — Masaüstü Verimlilik Merkezi (MVP Faz 1)
-- SQLite Başlangıç Şeması (001_initial_schema.sql)
-- ============================================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- 1. Uygulama Ayarları (Tek satır / key-value)
CREATE TABLE IF NOT EXISTS settings (
    key         TEXT PRIMARY KEY NOT NULL,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Varsayılan ayarlar
INSERT OR IGNORE INTO settings (key, value) VALUES
    ('edge_position', 'right'),                -- 'top' | 'right' | 'left'
    ('theme', 'light'),                        -- 'light' | 'dark'
    ('fullscreen_guard', 'true'),              -- 'true' | 'false' (varsayılan: açık)
    ('clipboard_retention', '24h'),            -- '1h' | '3h' | '8h' | '12h' | '24h' | 'on_shutdown'
    ('clipboard_max_items', '50'),             -- Maks. geçici metin/link/görsel sayısı
    ('screenshot_max_temp', '20'),             -- Maks. geçici ekran görüntüsü sayısı
    ('autostart', 'false'),                    -- Başlangıçta çalıştır
    ('language', 'tr'),                        -- 'tr' | 'en'
    ('shortcut_toggle_drawer', 'Alt+Space'),   -- Placeholder global kısayol
    ('shortcut_screenshot', 'Alt+Shift+S'),    -- Placeholder global kısayol
    ('mascot_visible', 'true');                -- Masaüstü dostu görünürlüğü

-- 2. Pano Geçmişi (Metin, Link ve Görsel)
-- Kalıcı (is_pinned = 1) olmayan öğeler retention politikasına göre temizlenir.
CREATE TABLE IF NOT EXISTS clipboard_items (
    id              TEXT PRIMARY KEY NOT NULL,
    item_type       TEXT NOT NULL CHECK (item_type IN ('text', 'link', 'image')),
    content         TEXT,                                  -- Metin / URL veya küçük önizleme metni
    file_path       TEXT,                                  -- Görsel öğeler için yerel dosya yolu
    content_hash    TEXT,                                  -- Tekrar eden kopyaları engellemek için hash
    byte_size       INTEGER NOT NULL DEFAULT 0,
    is_pinned       INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    retention_mode  TEXT NOT NULL DEFAULT '24h'
                    CHECK (retention_mode IN ('1h', '3h', '8h', '12h', '24h', 'on_shutdown')),
    expires_at      TEXT,                                  -- NULL: is_pinned=1 veya 'on_shutdown'
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    last_copied_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clipboard_pinned_created
    ON clipboard_items (is_pinned, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_clipboard_expires_at
    ON clipboard_items (expires_at)
    WHERE is_pinned = 0 AND expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_clipboard_hash
    ON clipboard_items (content_hash);

-- 3. Ekran Görüntüleri (Temporary Bucket + Kalıcı Kayıt)
-- is_pinned = 0 -> geçici kovada tutulur (maks. 20 öğe ve süre dolunca silinir)
-- is_pinned = 1 -> kalıcı olarak kaydedilmiştir, otomatik temizlemeden muaftır
CREATE TABLE IF NOT EXISTS screenshots (
    id              TEXT PRIMARY KEY NOT NULL,
    file_path       TEXT NOT NULL,
    thumbnail_path  TEXT,
    width           INTEGER,
    height          INTEGER,
    byte_size       INTEGER NOT NULL DEFAULT 0,
    is_pinned       INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    retention_mode  TEXT NOT NULL DEFAULT '24h'
                    CHECK (retention_mode IN ('1h', '3h', '8h', '12h', '24h', 'on_shutdown')),
    expires_at      TEXT,                                  -- NULL: is_pinned=1 veya 'on_shutdown'
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_screenshots_pinned_created
    ON screenshots (is_pinned, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_screenshots_expires_at
    ON screenshots (expires_at)
    WHERE is_pinned = 0 AND expires_at IS NOT NULL;

-- 4. Hızlı Notlar
CREATE TABLE IF NOT EXISTS notes (
    id          TEXT PRIMARY KEY NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    content     TEXT NOT NULL DEFAULT '',
    color_tag   TEXT,                                      -- Opsiyonel pastel etiket rengi
    is_pinned   INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notes_pinned_updated
    ON notes (is_pinned DESC, updated_at DESC);

-- 5. Mini Takvim ve Yazılı Hatırlatıcılar
CREATE TABLE IF NOT EXISTS calendar_events (
    id              TEXT PRIMARY KEY NOT NULL,
    title           TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    event_date      TEXT NOT NULL,                         -- ISO-8601: YYYY-MM-DD
    event_time      TEXT,                                  -- Opsiyonel: HH:MM
    remind_at       TEXT,                                  -- ISO-8601 tam zaman damgası
    is_notified     INTEGER NOT NULL DEFAULT 0 CHECK (is_notified IN (0, 1)),
    is_completed    INTEGER NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_calendar_date
    ON calendar_events (event_date, event_time);

CREATE INDEX IF NOT EXISTS idx_calendar_pending_reminders
    ON calendar_events (remind_at)
    WHERE is_notified = 0 AND is_completed = 0 AND remind_at IS NOT NULL;

-- 6. Floating / Tear-off Pencere Durumları (Konum & Boyut Hatırlama)
CREATE TABLE IF NOT EXISTS floating_windows (
    module_id   TEXT PRIMARY KEY NOT NULL,                 -- 'home' | 'clipboard' | 'notes' | 'tools' | 'settings'
    pos_x       REAL,
    pos_y       REAL,
    width       REAL,
    height      REAL,
    is_open     INTEGER NOT NULL DEFAULT 0 CHECK (is_open IN (0, 1)),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- Faz 2 için ayrılmış alan (Şu an aktif kullanılmayacak)
-- - pip_bookmarks (Ölü bölge tespitli Akıllı PiP)
-- - ai_conversations (Yerel LLM geçmişi)
-- - voice_reminders (Whisper sesli hatırlatıcı kayıtları)
-- ============================================================
