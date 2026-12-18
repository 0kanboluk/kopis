-- ============================================================
-- Kopis — Milestone 4 Ek Şema Migrasyonu
-- 1) Pano sekmesi doğrudan açma global kısayolu (Alt+Shift+V)
-- 2) Yüzen (floating) pencereler için always_on_top kalıcılık sütunu
-- ============================================================

INSERT OR IGNORE INTO settings (key, value) VALUES
    ('shortcut_clipboard', 'Alt+Shift+V');

ALTER TABLE floating_windows
    ADD COLUMN always_on_top INTEGER NOT NULL DEFAULT 1 CHECK (always_on_top IN (0, 1));
