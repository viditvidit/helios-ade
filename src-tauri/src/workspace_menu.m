#import <AppKit/AppKit.h>

void helios_set_workspace_back_tab(void) {
    NSMenu *workspace = [NSApp.mainMenu itemWithTitle:@"Workspace"].submenu;
    NSMenuItem *previous = [workspace itemWithTitle:@"Previous Tab"];
    // AppKit sends the back-tab character for Shift+Tab. Tauri's Tab accelerator maps to '\t'.
    previous.keyEquivalent = [NSString stringWithFormat:@"%C", (unichar)NSBackTabCharacter];
    previous.keyEquivalentModifierMask = NSEventModifierFlagControl | NSEventModifierFlagShift;
}
