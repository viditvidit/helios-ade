#import <AppKit/AppKit.h>
#import <stdbool.h>
#import <string.h>

void helios_forward_edit_action(bool paste) {
    [NSApp sendAction:(paste ? @selector(paste:) : @selector(copy:)) to:nil from:nil];
}

void helios_write_board_clipboard(const char *value) {
    NSString *text = [NSString stringWithUTF8String:value];
    if (!text) return;
    NSPasteboard *clipboard = NSPasteboard.generalPasteboard;
    [clipboard clearContents];
    [clipboard setString:text forType:NSPasteboardTypeString];
}

char *helios_read_board_clipboard(void) {
    NSPasteboard *clipboard = NSPasteboard.generalPasteboard;
    const NSUInteger imageLimit = 32 * 1024 * 1024;
    NSData *image = [clipboard dataForType:NSPasteboardTypePNG];
    if (!image) {
        NSData *tiff = [clipboard dataForType:NSPasteboardTypeTIFF];
        if (tiff.length && tiff.length <= imageLimit) {
            NSBitmapImageRep *bitmap = [NSBitmapImageRep imageRepWithData:tiff];
            image = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        }
    }
    NSDictionary *payload;
    if (image.length && image.length <= imageLimit) {
        payload = @{@"image": [image base64EncodedStringWithOptions:0]};
    } else {
        if ([clipboard.types containsObject:NSPasteboardTypeFileURL]) return NULL;
        NSString *text = [clipboard stringForType:NSPasteboardTypeString];
        if (!text.length) return NULL;
        payload = @{@"text": text};
    }
    NSData *json = [NSJSONSerialization dataWithJSONObject:payload options:0 error:NULL];
    if (!json) return NULL;
    NSString *value = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
    const char *utf8 = value.UTF8String;
    return utf8 ? strdup(utf8) : NULL;
}
