fn main() {
    println!("cargo:rerun-if-changed=icons");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/display_refresh.m");
        println!("cargo:rerun-if-changed=src/keep_awake.m");
        println!("cargo:rerun-if-changed=src/navigation_swipe.m");
        println!("cargo:rerun-if-changed=src/preview_webkit.m");
        println!("cargo:rerun-if-changed=src/preview_tools.m");
        println!("cargo:rerun-if-changed=src/workspace_clipboard.m");
        println!("cargo:rerun-if-changed=src/workspace_menu.m");
        cc::Build::new()
            .file("src/display_refresh.m")
            .file("src/keep_awake.m")
            .file("src/navigation_swipe.m")
            .file("src/preview_webkit.m")
            .file("src/preview_tools.m")
            .file("src/workspace_clipboard.m")
            .file("src/workspace_menu.m")
            .flag("-fobjc-arc")
            .compile("helios_preview_webkit");
        println!("cargo:rustc-link-lib=framework=WebKit");
        println!("cargo:rustc-link-lib=framework=UniformTypeIdentifiers");
        println!("cargo:rustc-link-lib=framework=QuartzCore");
    }

    let commands = &[
        "set_high_refresh_rate",
        "set_keep_awake",
        "set_workspace_shortcuts",
        "composer_spelling",
        "browser_control",
        "open_chat_window",
        "chat_window_handoff",
        "chat_windows",
        "focus_chat_window",
        "return_chat_window",
        "browser_pick",
        "open_external_url",
        "browser_external_preference",
        "browser_reveal_download",
        "browser_theme",
        "browser_permission_decide",
        "browser_permissions",
        "browser_permission_forget",
        "browser_profiles_supported",
        "browser_profile_clear",
        "browser_profile_delete",
        "browser_search_suggestions",
        "dev_hub_token",
        "managed_hub_token",
        "project_files",
        "project_listeners",
        "project_file",
        "project_pdf",
        "project_office",
        "project_model",
        "chat_image",
        "save_chat_media",
        "project_search",
        "project_changes",
        "project_diff",
        "project_history",
        "project_branches",
        "project_branch_prs",
        "project_git_action",
        "editor_apps",
        "open_in_editor",
        "open_editor_url",
        "terminal_attach",
        "terminal_control",
        "terminal_status",
        "terminal_discard",
    ];
    let manifest = tauri_build::AppManifest::new().commands(commands);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to prepare Helios");
}
