#import <Foundation/Foundation.h>
#include <stdbool.h>

bool helios_set_keep_awake(bool enabled) {
    static id activity;
    NSProcessInfo *process = NSProcessInfo.processInfo;
    @synchronized (process) {
        if (enabled && !activity) {
            activity = [process beginActivityWithOptions:NSActivityIdleSystemSleepDisabled
                                                 reason:@"Keep Mac awake while Helios is running"];
        } else if (!enabled && activity) {
            [process endActivity:activity];
            activity = nil;
        }
        return (activity != nil) == enabled;
    }
}
