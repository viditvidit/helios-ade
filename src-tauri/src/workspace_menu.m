#import <AppKit/AppKit.h>

void helios_set_workspace_back_tab(void) {
    NSMenu *workspace = [NSApp.mainMenu itemWithTitle:@"Workspace"].submenu;
    NSMenuItem *zoom = [workspace itemWithTitle:@"Zoom In on Page"];
    if (zoom && ![workspace itemWithTitle:@"Zoom In on Page (+)"]) {
        // Accept both Command-= and Command-+ on keyboards where + requires Shift.
        NSMenuItem *plus = [[NSMenuItem alloc] initWithTitle:@"Zoom In on Page (+)" action:zoom.action keyEquivalent:@"+"];
        plus.target = zoom.target;
        plus.keyEquivalentModifierMask = NSEventModifierFlagCommand;
        plus.hidden = YES;
        plus.allowsKeyEquivalentWhenHidden = YES;
        [workspace insertItem:plus atIndex:[workspace indexOfItem:zoom] + 1];
    }
    NSMenuItem *previous = [workspace itemWithTitle:@"Previous Tab"];
    // AppKit sends the back-tab character for Shift+Tab. Tauri's Tab accelerator maps to '\t'.
    previous.keyEquivalent = [NSString stringWithFormat:@"%C", (unichar)NSBackTabCharacter];
    previous.keyEquivalentModifierMask = NSEventModifierFlagControl | NSEventModifierFlagShift;
}
