-- ============================================================
-- Kopis v0.1.1-fix:
-- Yüzen pencereler artık sekme bazlı değil bireysel kart bazlıdır
-- ('mascot', 'media', 'system'). Eski tam-sekme kayıtlarını temizle.
-- ============================================================

DELETE FROM floating_windows
WHERE module_id NOT IN ('mascot', 'media', 'system');
