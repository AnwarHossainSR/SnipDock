use crate::os::WindowPreferences;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{
    AppHandle, Emitter, Listener, Manager, Runtime, WebviewWindow, WebviewWindowBuilder, Window,
    WindowEvent,
};

pub(super) const MAIN_WINDOW: &str = "main";
pub(crate) const QUICK_PASTE_WINDOW: &str = "quick-paste";

#[derive(Default)]
pub(super) struct WindowCreation {
    opening: Mutex<()>,
    quick_paste_regex: AtomicBool,
}

pub(super) fn remember_quick_paste_mode(app: &tauri::App) {
    let handle = app.handle().clone();
    app.listen("quick-paste://search-mode", move |event| {
        if let Ok(regex) = serde_json::from_str::<bool>(event.payload()) {
            handle
                .state::<WindowCreation>()
                .quick_paste_regex
                .store(regex, Ordering::Relaxed);
        }
    });
}

fn open_window<R: Runtime>(
    app: &AppHandle<R>,
    label: &'static str,
    show: impl FnOnce(WebviewWindow<R>, bool) -> tauri::Result<()> + Send + 'static,
) {
    let app = app.clone();
    // WebView2 creation waits on the UI thread. Run it off that thread, and
    // serialize requests so repeated shortcuts cannot create a duplicate label.
    tauri::async_runtime::spawn_blocking(move || {
        let creation = app.state::<WindowCreation>();
        let _guard = creation
            .opening
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let result = match app.get_webview_window(label) {
            Some(window) => show(window, false),
            None => app
                .config()
                .app
                .windows
                .iter()
                .find(|config| config.label == label)
                .ok_or(tauri::Error::WindowNotFound)
                .and_then(|config| {
                    let mut builder = WebviewWindowBuilder::from_config(&app, config)?;
                    if label == QUICK_PASTE_WINDOW
                        && creation.quick_paste_regex.load(Ordering::Relaxed)
                    {
                        builder = builder
                            .initialization_script("window.__SNIPDOCK_QUICK_PASTE_REGEX__ = true");
                    }
                    builder.build()
                })
                .and_then(|window| show(window, true)),
        };
        if let Err(error) = result {
            eprintln!("Could not show SnipDock window {label}: {error}");
        }
    });
}

pub(super) fn show_main_window(app: &AppHandle) {
    open_window(app, MAIN_WINDOW, |window, _| {
        window.unminimize()?;
        window.show()?;
        set_main_memory_level(&window, false);
        window.set_focus()?;
        window.emit("app://shown", ())
    });
}

pub(super) fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        if window.hide().is_ok() {
            set_main_memory_level(&window, true);
        }
    }
}

pub(super) fn on_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != MAIN_WINDOW {
        return;
    }
    let app = window.app_handle();
    let preferences = app.state::<WindowPreferences>();
    match event {
        WindowEvent::CloseRequested { api, .. } if preferences.close_to_tray() => {
            api.prevent_close();
            hide_main_window(app);
        }
        WindowEvent::Resized(_)
            if preferences.minimize_to_tray() && window.is_minimized().unwrap_or(false) =>
        {
            hide_main_window(app);
        }
        _ => {}
    }
}

#[cfg(desktop)]
pub(crate) fn show_quick_paste<R: Runtime>(app: &AppHandle<R>) {
    use crate::os::{current_foreground_window, ForegroundWindowTracker};

    // Capture the target while it still has focus, before starting WebView2.
    let target = current_foreground_window();
    open_window(app, QUICK_PASTE_WINDOW, move |window, created| {
        if !created && !window.is_visible()? {
            // Direct paste hides the window while transferring focus.
            return Ok(());
        }
        if created || !window.is_focused()? {
            window.state::<ForegroundWindowTracker>().record(target);
        }
        window.show()?;
        window.set_focus()?;
        if !created {
            window.emit("shortcut://open", ())?;
        }
        Ok(())
    });
}

#[cfg(windows)]
fn set_main_memory_level(window: &WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    // A hidden main window keeps its navigation and drafts. Give WebView2
    // permission to reclaim memory without suspending clipboard event handling.
    let _ = window.with_webview(move |webview| unsafe {
        let controller = webview.controller();
        if let Ok(core) = controller
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_19>())
        {
            let level = if low {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            let _ = core.SetMemoryUsageTargetLevel(level);
        }
    });
}

#[cfg(not(windows))]
fn set_main_memory_level(_window: &WebviewWindow, _low: bool) {}
