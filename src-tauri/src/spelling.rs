use objc2_app_kit::NSSpellChecker;
use objc2_foundation::{NSRange, NSString, NSTextCheckingType};

#[tauri::command]
pub async fn composer_spelling(app: tauri::AppHandle, text: String) -> Result<Vec<[usize; 2]>, String> {
    if text.len() > 64 * 1024 {
        return Err("Spelling input is too large.".into());
    }
    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    app.run_on_main_thread(move || {
        let text = NSString::from_str(&text);
        let checker = NSSpellChecker::sharedSpellChecker();
        let results = unsafe {
            checker.checkString_range_types_options_inSpellDocumentWithTag_orthography_wordCount(
                &text, NSRange::new(0, text.length()), NSTextCheckingType::Spelling.bits(),
                None, 0, None, std::ptr::null_mut(),
            )
        };
        let mut ranges: Vec<_> = results.iter().map(|result| {
            let range = result.range();
            [range.location, range.location + range.length]
        }).collect();
        ranges.sort_unstable();
        let _ = sender.try_send(ranges);
    }).map_err(|error| error.to_string())?;
    receiver.recv().await.ok_or_else(|| "Spelling check unavailable.".into())
}
