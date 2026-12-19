use tauri_plugin_sql::{Migration, MigrationKind};

/// SQLite migrasyon listesi
pub fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "initial_schema",
            sql: include_str!("../migrations/001_initial_schema.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "milestone4_shortcuts_and_floating_aot",
            sql: include_str!("../migrations/002_milestone4.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "v011_card_level_floating_widgets",
            sql: include_str!("../migrations/003_v011_fixes.sql"),
            kind: MigrationKind::Up,
        },
    ]
}
