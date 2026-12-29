//! macOS: the Accessibility (AXUIElement) check and sideways move of another app's window.

use super::Verdict;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> u8;
}

/// `granted` when this process has the Accessibility permission, `denied` otherwise.
pub(crate) fn permission() -> &'static str {
    if unsafe { AXIsProcessTrusted() } != 0 {
        "granted"
    } else {
        "denied"
    }
}

pub(crate) fn check(_pid: i32, _window_number: u32) -> Verdict {
    Verdict::Fixed
}

pub(crate) fn move_window(_pid: i32, _window_number: u32, _x: f64) -> Result<bool, String> {
    Err("not implemented".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::foreign_window::{check_target, move_target};
    use crate::os_event_watcher::macos::window_bounds;
    use std::io::{BufRead, BufReader};
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    /// A normal-level window near the bottom right, never activated by the helper.
    const HELPER_SOURCE: &str = r#"
#import <Cocoa/Cocoa.h>

int main(void) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [app finishLaunching];
        NSRect screen = [[NSScreen mainScreen] visibleFrame];
        NSRect content = NSMakeRect(screen.origin.x + screen.size.width - 320.0 - 40.0,
                                    screen.origin.y + 40.0, 320.0, 220.0);
        NSWindow *window = [[NSWindow alloc] initWithContentRect:content
            styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable)
            backing:NSBackingStoreBuffered defer:NO];
        [window orderBack:nil];
        printf("%ld\n", (long)[window windowNumber]);
        fflush(stdout);
        [app run];
    }
    return 0;
}
"#;

    struct Helper(Option<Child>);

    impl Helper {
        fn kill_and_wait(&mut self) {
            if let Some(mut child) = self.0.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }

    impl Drop for Helper {
        fn drop(&mut self) {
            self.kill_and_wait();
        }
    }

    #[test]
    #[ignore = "moves a window; needs the Accessibility permission"]
    fn moves_a_helper_window_and_measures_the_cost() {
        if permission() != "granted" {
            eprintln!("accessibility permission not granted; not running");
            return;
        }

        let dir = tempfile::tempdir().expect("temp dir");
        let source = dir.path().join("helper.m");
        let binary = dir.path().join("helper");
        std::fs::write(&source, HELPER_SOURCE).expect("write helper source");
        let built = Command::new("clang")
            .args(["-fobjc-arc", "-framework", "Cocoa", "-o"])
            .arg(&binary)
            .arg(&source)
            .status()
            .expect("clang runs");
        assert!(built.success(), "helper compiles");

        let mut helper = Helper(Some(
            Command::new(&binary)
                .stdout(Stdio::piped())
                .spawn()
                .expect("helper starts"),
        ));
        let child = helper.0.as_mut().expect("helper child");
        let pid = child.id() as i32;
        let stdout = child.stdout.take().expect("helper stdout");
        let mut line = String::new();
        BufReader::new(stdout)
            .read_line(&mut line)
            .expect("read window number");
        let window_number: u32 = line.trim().parse().expect("window number");
        assert_ne!(window_number, 0, "helper window has a number");

        let deadline = Instant::now() + Duration::from_secs(5);
        let start = loop {
            if let Some(bounds) = window_bounds(window_number) {
                break bounds;
            }
            assert!(
                Instant::now() < deadline,
                "helper window appears in window_bounds"
            );
            std::thread::sleep(Duration::from_millis(20));
        };
        eprintln!(
            "helper window {window_number} starts at x={:.1} y={:.1}",
            start.x, start.y
        );

        let check_start = Instant::now();
        let verdict = check_target(pid, window_number);
        let check_cost = check_start.elapsed();
        eprintln!("check verdict={verdict:?} cost={check_cost:?}");
        assert_eq!(verdict, Verdict::Movable);

        const STEPS: usize = 20;
        const DISTANCE: f64 = 100.0;
        let step = DISTANCE / STEPS as f64;
        let mut writes = Vec::with_capacity(STEPS);
        let mut lags = Vec::with_capacity(STEPS);
        let mut last_target = start.x;
        for i in 1..=STEPS {
            last_target = start.x + step * i as f64;
            let write_start = Instant::now();
            let written = move_target(pid, window_number, last_target).expect("step written");
            writes.push(write_start.elapsed());
            assert!(written, "step {i} accepted");
            let bounds = window_bounds(window_number).expect("bounds after step");
            let lag = ((last_target - bounds.x) / step).round() as i64;
            lags.push(lag.max(0));
        }
        writes.sort();
        let median = writes[writes.len() / 2];
        let p90_index = ((writes.len() as f64 * 0.9).ceil() as usize).saturating_sub(1);
        eprintln!(
            "write cost median={median:?} p90={:?} max={:?}",
            writes[p90_index],
            writes[writes.len() - 1]
        );
        eprintln!("window_bounds lag in steps after each write: {lags:?}");

        let settle_start = Instant::now();
        let mut settle_polls = 0u32;
        let rest = loop {
            let bounds = window_bounds(window_number).expect("bounds while settling");
            if (bounds.x - last_target).abs() <= 0.5
                || settle_start.elapsed() > Duration::from_secs(2)
            {
                break bounds;
            }
            settle_polls += 1;
            std::thread::sleep(Duration::from_millis(2));
        };
        eprintln!(
            "settle polls={settle_polls} rest x={:.2} target x={:.2} y={:.2} start y={:.2}",
            rest.x, last_target, rest.y, start.y
        );
        assert!(
            (rest.x - last_target).abs() <= 1.0,
            "window rests at the last x"
        );
        assert!((rest.y - start.y).abs() <= 1.0, "y is unchanged");

        helper.kill_and_wait();
        let gone_deadline = Instant::now() + Duration::from_secs(2);
        let mut gone = false;
        while Instant::now() < gone_deadline {
            if window_bounds(window_number).is_none() {
                gone = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        eprintln!("helper pid={pid} reaped; window {window_number} gone={gone}");
        assert!(gone, "helper window is gone");
    }
}
