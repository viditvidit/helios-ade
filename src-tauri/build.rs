fn main() {
    println!("cargo:rerun-if-changed=icons");

    let commands = &[
        "browser_control",
        "open_codex_thread",
        "open_external_url",
        "dev_hub_token",
        "managed_hub_token",
        "project_files",
        "project_file",
        "chat_image",
        "project_search",
        "project_changes",
        "project_diff",
        "project_branches",
        "project_branch_prs",
        "project_git_action",
        "terminal_attach",
        "terminal_control",
        "terminal_discard",
    ];
    let manifest = tauri_build::AppManifest::new().commands(commands);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to prepare Helios");
}
