//! QR-archive as a desktop app: the web app in the web view of the system. Only what the web view cannot
//! do is native, that is saving files and, on Linux, access to the camera.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;

/// Asks where to save the file and writes it. Returns false when the dialog was cancelled.
/// The content arrives as raw bytes, the name percent-encoded in a header. See src/desktop.ts.
#[tauri::command]
async fn save_file(window: tauri::Window, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("no file content".into());
    };
    let name = request.headers().get("x-name").ok_or("no file name")?;
    let name = percent_decode_str(name.to_str().map_err(|e| e.to_string())?)
        .decode_utf8()
        .map_err(|e| e.to_string())?;
    let dialog = window.dialog().file().set_parent(&window).set_file_name(name);
    let Some(target) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let path = target.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, data).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(true)
}

/// WebKitGTK needs elements from gst-plugins-good. Without them, opening the camera freezes the page.
#[tauri::command]
async fn camera_plugins_missing() -> bool {
    #[cfg(target_os = "linux")]
    {
        use std::ffi::{c_char, c_int, c_void};
        use std::ptr::{null, null_mut};
        // WebKitGTK depends on this library, so it is always there.
        #[link(name = "gstreamer-1.0")]
        extern "C" {
            fn gst_init_check(argc: *const c_int, argv: *const c_void, error: *mut c_void) -> c_int;
            fn gst_element_factory_find(name: *const c_char) -> *mut c_void;
            fn gst_object_unref(object: *mut c_void);
        }
        // SAFETY: gst_init_check accepts null for all arguments and may be called repeatedly. The name is
        // a C string, and the reference returned for it is released again.
        unsafe {
            if gst_init_check(null(), null(), null_mut()) == 0 {
                return true;
            }
            let factory = gst_element_factory_find(c"autoaudiosink".as_ptr());
            if factory.is_null() {
                return true;
            }
            gst_object_unref(factory);
        }
    }
    false
}

/// WebKitGTK has the camera switched off and silently denies every request. The app only asks for it
/// after a click on "Start camera"; everything else stays denied.
#[cfg(target_os = "linux")]
fn allow_camera(webview: tauri::webview::PlatformWebview) {
    use webkit2gtk::glib::prelude::*;
    use webkit2gtk::{
        PermissionRequestExt, SettingsExt, UserMediaPermissionRequest,
        UserMediaPermissionRequestExt, WebViewExt,
    };
    let webview = webview.inner();
    if let Some(settings) = WebViewExt::settings(&webview) {
        settings.set_enable_media_stream(true);
    }
    webview.connect_permission_request(|_, request| {
        match request.downcast_ref::<UserMediaPermissionRequest>() {
            Some(media) if media.is_for_video_device() && !media.is_for_audio_device() => {
                request.allow()
            }
            _ => request.deny(),
        }
        true
    });
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_file, camera_plugins_missing])
        .setup(|_app| {
            #[cfg(target_os = "linux")]
            {
                use tauri::Manager;
                for window in _app.webview_windows().values() {
                    window.with_webview(allow_camera)?;
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("QR-archive could not start");
}
