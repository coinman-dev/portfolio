mod approvals;
mod dash_core;
mod dash_tor;
mod diag_log;
mod exchange_history;
mod child_view;
mod cow_view;
mod jumper;
mod jumper_storage;
mod privacy;
mod tor_builtin;
mod settings;
mod storage;
mod wallet_store;
mod webview_profile;

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

// ─── Default window dimensions (logical pixels) ─────────────────────────────
const DEFAULT_WINDOW_WIDTH: f64 = 1200.0;
const DEFAULT_WINDOW_HEIGHT: f64 = 700.0;

#[derive(Default)]
struct StorageLock(Mutex<()>);

/// Stores the current session password in memory (never written to disk).
#[derive(Default)]
struct SessionPassword(Mutex<Option<String>>);

/// Tracks the decoration size offset on Linux where inner_size() includes
/// window decorations, causing the window to grow on each launch cycle.
struct WindowSizeCalibration {
    intended: Mutex<(f64, f64)>,
    offset: Mutex<(f64, f64)>,
    calibrated: AtomicBool,
    /// Mismatch ratio between content scale (Xft.dpi) and window scale factor.
    /// Used on X11 to compensate for the window being sized in physical pixels
    /// while WebKitGTK scales content independently via DPI.
    dpi_mismatch: Mutex<f64>,
}

impl Default for WindowSizeCalibration {
    fn default() -> Self {
        Self {
            intended: Mutex::new((0.0, 0.0)),
            offset: Mutex::new((0.0, 0.0)),
            calibrated: AtomicBool::new(false),
            dpi_mismatch: Mutex::new(1.0),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadResponse {
    ok: bool,
    user: String,
    data: storage::DbData,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WriteResponse {
    ok: bool,
    user: String,
    saved_at: u64,
}

// ─── Tauri commands ─────────────────────────────────────────────────────────

#[tauri::command]
fn bootstrap_app(app: tauri::AppHandle) -> Result<storage::BootstrapConfig, String> {
    storage::load_bootstrap(&app, diag_log::is_enabled())
}

/// Load portfolios from disk.
/// - If `password` is provided → use it and store in session on success.
/// - If not provided → try session password, then try without password.
/// - If file is encrypted and no password available → returns Err("DB_ENCRYPTED").
/// - If password is wrong → returns Err("WRONG_PASSWORD").
/// - If file is plain and loaded without a password → clears session password.
#[tauri::command]
fn load_portfolios(
    app: tauri::AppHandle,
    lock: tauri::State<'_, StorageLock>,
    session: tauri::State<'_, SessionPassword>,
    user: Option<String>,
    password: Option<String>,
) -> Result<LoadResponse, String> {
    let _guard = lock
        .0
        .lock()
        .map_err(|_| "Storage lock is poisoned".to_string())?;
    let user = storage::sanitize_user(user);

    // Resolve effective password: explicit > session
    let session_pw = session.0.lock().ok().and_then(|g| g.clone());
    let effective_pw = password.clone().or(session_pw);

    let data = storage::load_db(&app, &user, effective_pw.as_deref())?;

    // Update session password
    if let Ok(mut sess) = session.0.lock() {
        if let Some(ref pw) = password {
            // Explicit password used and load succeeded → store in session
            *sess = Some(pw.clone());
        } else if effective_pw.is_none() {
            // Loaded plain file without any password → clear session
            *sess = None;
        }
        // else: used existing session password → keep it
    }

    Ok(LoadResponse {
        ok: true,
        user,
        data,
    })
}

#[tauri::command]
fn save_portfolios(
    app: tauri::AppHandle,
    lock: tauri::State<'_, StorageLock>,
    session: tauri::State<'_, SessionPassword>,
    user: Option<String>,
    data: storage::DbData,
) -> Result<WriteResponse, String> {
    let _guard = lock
        .0
        .lock()
        .map_err(|_| "Storage lock is poisoned".to_string())?;
    let user = storage::sanitize_user(user);
    let pw = session.0.lock().ok().and_then(|g| g.clone());
    storage::save_db(&app, &user, data, pw.as_deref())?;
    Ok(WriteResponse {
        ok: true,
        user,
        saved_at: now_unix_ms(),
    })
}

#[tauri::command]
fn clear_portfolios(
    app: tauri::AppHandle,
    lock: tauri::State<'_, StorageLock>,
    session: tauri::State<'_, SessionPassword>,
    user: Option<String>,
) -> Result<WriteResponse, String> {
    let _guard = lock
        .0
        .lock()
        .map_err(|_| "Storage lock is poisoned".to_string())?;
    let user = storage::sanitize_user(user);
    let pw = session.0.lock().ok().and_then(|g| g.clone());
    storage::clear_db(&app, &user, pw.as_deref())?;
    Ok(WriteResponse {
        ok: true,
        user,
        saved_at: now_unix_ms(),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ListDatabasesResponse {
    files: Vec<storage::DbFileInfo>,
    db_dir: String,
}

#[tauri::command]
fn list_databases(app: tauri::AppHandle) -> Result<ListDatabasesResponse, String> {
    let files = storage::list_db_files(&app)?;
    let db_dir = storage::get_db_dir_str(&app);
    Ok(ListDatabasesResponse { files, db_dir })
}

/// Check whether the given user's DB file is encrypted.
#[tauri::command]
fn check_db_encrypted(app: tauri::AppHandle, user: Option<String>) -> Result<bool, String> {
    let user = storage::sanitize_user(user);
    storage::check_db_encrypted(&app, &user)
}

/// Encrypt an existing plain-text DB file with the given password.
/// Stores the password in the session on success.
#[tauri::command]
fn encrypt_database(
    app: tauri::AppHandle,
    lock: tauri::State<'_, StorageLock>,
    session: tauri::State<'_, SessionPassword>,
    user: Option<String>,
    password: String,
) -> Result<(), String> {
    let _guard = lock
        .0
        .lock()
        .map_err(|_| "Storage lock is poisoned".to_string())?;
    let user = storage::sanitize_user(user);
    storage::encrypt_db_file(&app, &user, &password)?;
    if let Ok(mut sess) = session.0.lock() {
        *sess = Some(password);
    }
    Ok(())
}

/// Decrypt an encrypted DB file back to plain JSON. Clears session password.
#[tauri::command]
fn decrypt_database(
    app: tauri::AppHandle,
    lock: tauri::State<'_, StorageLock>,
    session: tauri::State<'_, SessionPassword>,
    user: Option<String>,
    password: String,
) -> Result<(), String> {
    let _guard = lock
        .0
        .lock()
        .map_err(|_| "Storage lock is poisoned".to_string())?;
    let user = storage::sanitize_user(user);
    storage::decrypt_db_file(&app, &user, &password)?;
    if let Ok(mut sess) = session.0.lock() {
        *sess = None;
    }
    Ok(())
}

/// Re-encrypt a DB file with a new password. Updates session password.
#[tauri::command]
fn change_database_password(
    app: tauri::AppHandle,
    lock: tauri::State<'_, StorageLock>,
    session: tauri::State<'_, SessionPassword>,
    user: Option<String>,
    current_password: String,
    new_password: String,
) -> Result<(), String> {
    let _guard = lock
        .0
        .lock()
        .map_err(|_| "Storage lock is poisoned".to_string())?;
    let user = storage::sanitize_user(user);
    storage::change_db_password(&app, &user, &current_password, &new_password)?;
    if let Ok(mut sess) = session.0.lock() {
        *sess = Some(new_password);
    }
    Ok(())
}

#[tauri::command]
fn load_app_settings(app: tauri::AppHandle, user: Option<String>) -> settings::AppSettingsForUser {
    let user = storage::sanitize_user(user);
    settings::load_for_user(&app, &user)
}

#[tauri::command]
fn save_market_cache(
    app: tauri::AppHandle,
    user: Option<String>,
    cache: serde_json::Value,
    saved_at: u64,
) {
    let user = storage::sanitize_user(user);
    settings::update_market_cache(&app, &user, cache, saved_at);
}

#[tauri::command]
fn save_active_portfolio(app: tauri::AppHandle, user: Option<String>, id: serde_json::Value) {
    let user = storage::sanitize_user(user);
    settings::update_active_portfolio_id(&app, &user, id);
}

#[tauri::command]
fn save_column_widths(app: tauri::AppHandle, widths: serde_json::Value) {
    settings::update_column_widths(&app, widths);
}

#[tauri::command]
fn save_show_cur_price(app: tauri::AppHandle, show: bool) {
    settings::update_show_cur_price(&app, show);
}

#[tauri::command]
fn save_auto_align_columns(app: tauri::AppHandle, align: bool) {
    settings::update_auto_align_columns(&app, align);
}

#[tauri::command]
fn save_show_table_footer(app: tauri::AppHandle, show: bool) {
    settings::update_show_table_footer(&app, show);
}

#[tauri::command]
fn save_is_collapsed(app: tauri::AppHandle, collapsed: bool) {
    settings::update_is_collapsed(&app, collapsed);
}

#[tauri::command]
fn save_portfolio_order(
    app: tauri::AppHandle,
    user: Option<String>,
    order: Vec<serde_json::Value>,
) {
    let user = storage::sanitize_user(user);
    settings::update_portfolio_order(&app, &user, order);
}

#[tauri::command]
fn save_cmc_api_key(app: tauri::AppHandle, key: String) {
    settings::update_cmc_api_key(&app, key);
}

#[tauri::command]
fn save_use_cmc(app: tauri::AppHandle, use_cmc: bool) {
    settings::update_use_cmc(&app, use_cmc);
}

#[tauri::command]
fn save_last_update_check(app: tauri::AppHandle, timestamp: u64) {
    settings::update_last_update_check(&app, timestamp);
}

#[tauri::command]
fn load_exchange_settings(app: tauri::AppHandle) -> serde_json::Value {
    settings::load_exchange_settings(&app)
}

#[tauri::command]
fn save_exchange_settings(app: tauri::AppHandle, settings: serde_json::Value) {
    settings::update_exchange_settings(&app, settings);
}

#[tauri::command]
fn load_wallet_store(app: tauri::AppHandle) -> serde_json::Map<String, serde_json::Value> {
    wallet_store::load(&app)
}

#[tauri::command]
fn save_wallet_store(
    app: tauri::AppHandle,
    items: serde_json::Map<String, serde_json::Value>,
) -> Result<(), String> {
    wallet_store::save_items(&app, items)
}

#[tauri::command]
fn load_exchange_history(app: tauri::AppHandle) -> Vec<serde_json::Value> {
    exchange_history::load(&app, exchange_history::SWAPS)
}

#[tauri::command]
fn save_exchange_record(app: tauri::AppHandle, record: serde_json::Value) -> Result<(), String> {
    exchange_history::save_record(&app, exchange_history::SWAPS, record)
}

#[tauri::command]
fn load_revoke_history(app: tauri::AppHandle) -> Vec<serde_json::Value> {
    exchange_history::load(&app, exchange_history::REVOKES)
}

#[tauri::command]
fn save_revoke_record(app: tauri::AppHandle, record: serde_json::Value) -> Result<(), String> {
    exchange_history::save_record(&app, exchange_history::REVOKES, record)
}

#[tauri::command]
fn load_earn_settings(app: tauri::AppHandle) -> serde_json::Value {
    settings::load_earn_settings(&app)
}

#[tauri::command]
fn save_earn_settings(app: tauri::AppHandle, settings: serde_json::Value) {
    settings::update_earn_settings(&app, settings);
}

#[tauri::command]
async fn cmc_fetch_quotes(
    api_key: String,
    ids: String,
    convert: String,
) -> Result<serde_json::Value, String> {
    let url = format!(
        "https://pro-api.coinmarketcap.com/v2/cryptocurrency/quotes/latest?id={}&convert={}",
        ids, convert
    );
    let client = privacy::client_builder()
        .build()
        .map_err(|e| format!("Request failed: {}", e))?;
    let resp = client
        .get(&url)
        .header("X-CMC_PRO_API_KEY", &api_key)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Request failed: {}", e))?;

    let status = resp.status().as_u16();
    if status == 401 || status == 403 {
        return Err("CMC_AUTH_FAILED".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("CMC API error: HTTP {}", status));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Parse error: {}", e))
}

/// Frontend side of the diagnostic log; a no-op while debug mode is off.
#[tauri::command]
fn debug_log(level: Option<String>, message: String) {
    let level = match level.as_deref() {
        Some("error") => log::Level::Error,
        Some("warn") => log::Level::Warn,
        Some("debug") => log::Level::Debug,
        _ => log::Level::Info,
    };
    log::log!(target: diag_log::UI_TARGET, level, "{message}");
}

/// Settings → Debug mode. Takes effect at once and is remembered for the next start.
#[tauri::command]
fn set_debug_mode(app: tauri::AppHandle, enabled: bool) {
    settings::update_debug_mode(&app, enabled);
    if enabled && !diag_log::is_enabled() {
        diag_log::set_enabled(true);
        diag_log::write_session_header(&app, "turned on in Settings");
    } else if !enabled && diag_log::is_enabled() {
        log::info!("===== debug log off (turned off in Settings) =====");
        diag_log::set_enabled(false);
    }
}

#[tauri::command]
fn open_logs_folder(app: tauri::AppHandle) -> Result<(), String> {
    let dir = settings::logs_dir(&app);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create `{}`: {e}", dir.display()))?;
    open_url(dir.to_string_lossy().into_owned());
    Ok(())
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn open_url(url: String) {
    log::info!("[open_url] Request to open URL or protocol: {}", url);
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        extern "system" {
            fn ShellExecuteW(
                hwnd: *mut std::ffi::c_void,
                operation: *const u16,
                file: *const u16,
                params: *const u16,
                dir: *const u16,
                show: i32,
            ) -> *mut std::ffi::c_void;
        }
        let open: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let wide: Vec<u16> = OsStr::new(&url).encode_wide().chain(Some(0)).collect();
        let res = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                open.as_ptr(),
                wide.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1, // SW_SHOWNORMAL
            )
        };
        let code = res as usize;
        if code <= 32 {
            log::error!(
                "[open_url] ShellExecuteW failed for '{}' with code: {}",
                url,
                code
            );
        } else {
            log::info!(
                "[open_url] ShellExecuteW successfully launched for '{}'",
                url
            );
        }
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        let opener = if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        if let Err(e) = std::process::Command::new(opener).arg(&url).spawn() {
            log::error!("[open_url] {opener} failed for '{url}': {e}");
        }
    }
}

#[tauri::command]
fn copy_database(
    app: tauri::AppHandle,
    lock: tauri::State<'_, StorageLock>,
    source_user: Option<String>,
    target_user: String,
) -> Result<(), String> {
    let _guard = lock
        .0
        .lock()
        .map_err(|_| "Storage lock is poisoned".to_string())?;
    let src_user = storage::sanitize_user(source_user);
    let dst_user = storage::sanitize_user(Some(target_user.clone()));
    // If sanitize changed the name the input was invalid (path traversal, bad chars, etc.)
    if dst_user != target_user.trim() {
        return Err("INVALID_NAME".to_string());
    }
    storage::copy_db_file(&app, &src_user, &dst_user)
}

#[tauri::command]
async fn open_file_dialog(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = mpsc::channel();

    let mut builder = app.dialog().file().add_filter("JSON", &["json"]);
    if let Some(db_dir) = storage::get_db_dir_path(&app) {
        builder = builder.set_directory(db_dir);
    }

    builder.pick_file(move |file| {
        let _ = tx.send(file);
    });

    let file = rx.recv().map_err(|e| e.to_string())?;
    Ok(file.map(|f| f.to_string()))
}

/// Asks where to save a table made in the window (`name`: what it is called at first,
/// .xlsx or .csv; `data`: its bytes in base64) and writes it there. `None`: cancelled.
#[tauri::command]
async fn export_table(app: tauri::AppHandle, name: String, data: String) -> Result<Option<String>, String> {
    use base64::Engine;
    use tauri_plugin_dialog::DialogExt;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| e.to_string())?;
    let (kind, extension) = match name.rsplit('.').next() {
        Some("xlsx") => ("Excel", "xlsx"),
        Some("csv") => ("CSV", "csv"),
        _ => return Err("only .xlsx and .csv can be saved".to_string()),
    };
    let (tx, rx) = mpsc::channel();
    let mut builder = app.dialog().file().set_file_name(&name).add_filter(kind, &[extension]);
    if let Ok(documents) = app.path().document_dir() {
        builder = builder.set_directory(documents);
    }
    if let Some(window) = app.get_window("main") {
        builder = builder.set_parent(&window);
    }
    builder.save_file(move |file| {
        let _ = tx.send(file);
    });
    let file = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    let Some(file) = file else { return Ok(None) };
    let mut path = file.into_path().map_err(|e| e.to_string())?;
    // Typed in without an ending (Linux does not add it): the file would not open by a click.
    if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case(extension)) {
        let mut whole = path.into_os_string();
        whole.push(format!(".{extension}"));
        path = whole.into();
        // The dialog asked about another name.
        if path.exists() {
            return Err(format!("{} already exists", path.display()));
        }
    }
    std::fs::write(&path, bytes).map_err(|e| {
        log::error!("Cannot write the exported table: {e}");
        // 32, 33: open in another program, which is nearly always Excel.
        if cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33)) {
            "FILE_IN_USE".to_string()
        } else {
            e.to_string()
        }
    })?;
    Ok(Some(path.display().to_string()))
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/// `--debug` turns the diagnostic log on for one session and opens DevTools.
fn cli_debug_flag() -> bool {
    std::env::args().any(|a| a == "--debug" || a == "-debug" || a == "/debug")
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

// ─── App setup ──────────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(cow_view::plugin())
        .plugin(jumper::plugin())
        .manage(StorageLock::default())
        .manage(SessionPassword::default())
        .manage(WindowSizeCalibration::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            bootstrap_app,
            load_portfolios,
            save_portfolios,
            clear_portfolios,
            list_databases,
            check_db_encrypted,
            encrypt_database,
            decrypt_database,
            change_database_password,
            load_app_settings,
            save_market_cache,
            save_active_portfolio,
            save_column_widths,
            save_show_cur_price,
            save_auto_align_columns,
            save_show_table_footer,
            save_is_collapsed,
            debug_log,
            set_debug_mode,
            open_logs_folder,
            exit_app,
            open_url,
            open_file_dialog,
            copy_database,
            save_portfolio_order,
            save_last_update_check,
            save_cmc_api_key,
            save_use_cmc,
            cmc_fetch_quotes,
            load_exchange_settings,
            save_exchange_settings,
            load_earn_settings,
            save_earn_settings,
            load_wallet_store,
            save_wallet_store,
            load_exchange_history,
            save_exchange_record,
            export_table,
            load_revoke_history,
            save_revoke_record,
            approvals::approvals_hypersync,
            dash_core::dash_core_inspect,
            dash_core::dash_core_pick_folder,
            dash_core::dash_core_save,
            dash_core::dash_core_saved,
            dash_core::dash_core_rpc,
            jumper::jumper_show,
            jumper::jumper_hide,
            jumper::jumper_wallet_response,
            jumper::jumper_wallet_state,
            cow_view::cow_show,
            cow_view::cow_hide,
            cow_view::cow_wallet_response,
            cow_view::cow_wallet_state,
            privacy::privacy_status,
            privacy::privacy_check,
            privacy::privacy_save,
            privacy::privacy_restart,
            tor_builtin::tor_builtin_latest,
            tor_builtin::tor_builtin_install,
            tor_builtin::tor_builtin_remove
        ])
        .register_asynchronous_uri_scheme_protocol(jumper::PROTOCOL, jumper::handle)
        .setup(|app| {
            let cli_debug = cli_debug_flag();
            diag_log::init(settings::logs_dir(app.handle()));
            let saved_debug = settings::load_global(app.handle())
                .debug_mode
                .unwrap_or(false);
            if cli_debug || saved_debug {
                diag_log::set_enabled(true);
                diag_log::write_session_header(
                    app.handle(),
                    if cli_debug {
                        "--debug flag"
                    } else {
                        "Settings"
                    },
                );
            }
            privacy::init(app.handle());
            if let Err(e) = create_main_window(app, cli_debug) {
                log::error!("Cannot create the main window: {e}");
                return Err(e.into());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    let env = app.env();
    let handle = app.handle().clone();
    let exit_code = app.run_return(|_, _| {});
    log::info!("Exit, code {exit_code}");
    // Dash Core's dash.conf goes back to the user's own lines.
    dash_tor::sync(&handle, None);
    tor_builtin::stop();
    webview_profile::remove();
    if privacy::restart_requested() {
        // Privacy → Tor: webview proxies are fixed when the views are created.
        tauri::process::restart(&env);
    }
    if exit_code != 0 {
        std::process::exit(exit_code);
    }
}

/// On X11, detect the effective DPI scale that WebKitGTK uses for content.
/// WebKitGTK reads Xft.dpi from X resources (set by KDE, GNOME, etc.) and
/// scales the page accordingly, even when the window system reports sf = 1.0.
/// Returns the scale factor (e.g. 1.25 for 120 dpi, 1.5 for 144 dpi).
#[cfg(target_os = "linux")]
fn detect_x11_dpi_scale() -> f64 {
    // 1. Xft.dpi from X resources (most common on KDE/GNOME + X11)
    if let Ok(output) = std::process::Command::new("xrdb").args(["-query"]).output() {
        let stdout = String::from_utf8_lossy(&output.stdout);
        for line in stdout.lines() {
            if let Some(rest) = line.strip_prefix("Xft.dpi:") {
                if let Ok(dpi) = rest.trim().parse::<f64>() {
                    if dpi > 96.0 {
                        return dpi / 96.0;
                    }
                }
            }
        }
    }
    // 2. GDK_DPI_SCALE (fractional, set by some desktop environments)
    if let Ok(val) = std::env::var("GDK_DPI_SCALE") {
        if let Ok(s) = val.parse::<f64>() {
            if s > 1.0 {
                return s;
            }
        }
    }
    // 3. GDK_SCALE (integer, older method)
    if let Ok(val) = std::env::var("GDK_SCALE") {
        if let Ok(s) = val.parse::<f64>() {
            if s > 1.0 {
                return s;
            }
        }
    }
    1.0
}

fn create_main_window<R: tauri::Runtime>(
    app: &mut tauri::App<R>,
    debug_mode: bool,
) -> tauri::Result<()> {
    if app.get_webview_window("main").is_some() {
        return Ok(());
    }

    let mut width = DEFAULT_WINDOW_WIDTH;
    let mut height = DEFAULT_WINDOW_HEIGHT;
    let mut position = None;

    // Prefer data/settings.json for window state (works even when DB is encrypted).
    // Fall back to DB window_state for backward compatibility with older installs.
    let app_settings = settings::load_global(app.handle());
    if let Some(ws) = app_settings.window_state {
        if ws.width >= 500.0 && ws.height >= 400.0 {
            width = ws.width;
            height = ws.height;
            position = Some((ws.x, ws.y));
        }
    } else if let Ok(db) = storage::load_db(app.handle(), "default", None) {
        if let Some(ws) = db.window_state {
            if ws.width >= 500.0 && ws.height >= 400.0 {
                width = ws.width;
                height = ws.height;
                position = Some((ws.x, ws.y));
            }
        }
    }

    let cowswap_dark_init_script = r##"
(function() {
    var observerStarted = false;

    // CoW decides whether the orders/history panel is a side column or a modal
    // with matchMedia("(max-width: 1280px)"). The app window is at least 1200px
    // wide, so the iframe lands just under that and always got the modal.
    // Serve that one query from a lower threshold; every other query, and the
    // live `change` events, keep coming from the real MediaQueryList.
    (function() {
        var PANEL_QUERY = "(max-width: 1280px)";
        var PANEL_QUERY_OVERRIDE = "(max-width: 900px)";
        try {
            if (!window.matchMedia) return;
            var native = window.matchMedia.bind(window);
            window.matchMedia = function(query) {
                return native(
                    String(query).replace(/\s+/g, " ").trim() === PANEL_QUERY
                        ? PANEL_QUERY_OVERRIDE
                        : query
                );
            };
        } catch (e) {}
    })();

    function applyDarkAndTabs() {
        try {
            if (!document.location || !document.location.href.includes("cow.fi")) return;

            // 1. Inject Styles
            var styleId = "coinman-cow-custom-styles";
            if (!document.getElementById(styleId)) {
                var style = document.createElement("style");
                style.id = styleId;
                style.textContent = `
                    :root {
                        color-scheme: dark !important;
                        --cow-color-background: #121212 !important;
                    }
                    html, body, #root, #bodyWrapper {
                        background-color: #121212 !important;
                        background: #121212 !important;
                        min-height: 100% !important;
                        height: 100% !important;
                        color-scheme: dark !important;
                    }
                    /* Trade card width, to match the LI.FI widget.
                       #card has no width of its own — it is capped by two
                       ancestors that both carry max-width: 470px, so those are
                       what has to be widened. The token picker, network list
                       and history render position:fixed outside #card, so they
                       keep using the full iframe. */
                    [class*="TradePageLayout__PrimaryWrapper"],
                    div:has(> #card) {
                        width: 100% !important;
                        max-width: 580px !important;
                    }
                    /* Companion to the matchMedia override above: that makes
                       CoW render the orders panel, this lays it out beside the
                       card. CoW's own two-column rule sits behind a CSS media
                       query, which JS cannot reach.
                       A second grid child means the panel is there; Swap mode
                       has none and keeps CoW's own single-column layout. */
                    @media (min-width: 901px) {
                        /* The card gets a fixed 500px column; the orders panel
                           takes the rest of the iframe, past CoW's own 1500px
                           page cap. */
                        [class*="TradePageLayout__PageWrapper"]:has(> :nth-child(2)) {
                            grid-template-areas: "primary secondary" !important;
                            grid-template-columns: minmax(0, 500px) minmax(0, 1fr) !important;
                            max-width: none !important;
                        }
                        /* Alone in the row, the card is centred rather than pinned left. */
                        [class*="TradePageLayout__PageWrapper"]:not(:has(> :nth-child(2)))
                            [class*="TradePageLayout__PrimaryWrapper"] {
                            margin-inline: auto !important;
                        }
                    }
                    /* Hide dropdown trigger button and full-card select menu */
                    div[class*="styled__DropdownButton"],
                    div[class*="sc-f5oezr-1"],
                    div[class*="sc-f5oezr-3"] {
                        display: none !important;
                    }
                    div[class*="styled__SelectMenu"],
                    div[class*="sc-f5oezr-4"] {
                        display: none !important;
                    }
                    /* Horizontal Tabs Bar */
                    .coinman-cow-tabs {
                        display: inline-flex !important;
                        align-items: center !important;
                        gap: 3px !important;
                        background: rgba(0, 0, 0, 0.3) !important;
                        padding: 3px !important;
                        border-radius: 12px !important;
                        border: 1px solid rgba(255, 255, 255, 0.08) !important;
                        margin: 0 !important;
                    }
                    .coinman-cow-tab {
                        font-family: inherit !important;
                        font-size: 13.5px !important;
                        font-weight: 600 !important;
                        padding: 5px 14px !important;
                        border-radius: 9px !important;
                        cursor: pointer !important;
                        color: #8e96a8 !important;
                        background: transparent !important;
                        transition: all 0.15s ease !important;
                        user-select: none !important;
                        border: none !important;
                        outline: none !important;
                        line-height: 1.2 !important;
                        box-shadow: none !important;
                    }
                    .coinman-cow-tab:hover {
                        color: #ffffff !important;
                        background: rgba(255, 255, 255, 0.08) !important;
                    }
                    .coinman-cow-tab.active {
                        color: #ffffff !important;
                        background: #232d42 !important;
                        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35) !important;
                    }
                `;
                var target = document.head || document.documentElement;
                if (target) {
                    target.appendChild(style);
                }
            }

            // 2. Render Tabs
            updateTabs();
            ensureObserver();
        } catch (e) {}
    }

    function getActiveMode() {
        var h = window.location.hash || "";
        if (h.indexOf("/advanced") !== -1) return "advanced";
        if (h.indexOf("/limit") !== -1) return "limit";
        return "swap";
    }

    function navigateToMode(mode) {
        try {
            var hash = window.location.hash || "";
            var match = hash.match(/^#\/([^\/]+)\/widget\/(swap|limit|advanced)(.*)$/);
            var newHash;
            if (match) {
                newHash = "#/" + match[1] + "/widget/" + mode + match[3];
            } else {
                var chainMatch = hash.match(/^#\/([^\/]+)/);
                var chain = (chainMatch && chainMatch[1]) ? chainMatch[1] : "1";
                newHash = "#/" + chain + "/widget/" + mode;
            }
            if (window.location.hash !== newHash) {
                window.location.hash = newHash;
                try { window.dispatchEvent(new Event("hashchange")); } catch (_) {}
            }
            updateTabs();
        } catch (err) {
            console.warn("[CoinMan CoW] navigateToMode error:", err);
        }
    }

    function updateTabs() {
        try {
            if (!document.location || !document.location.href.includes("cow.fi")) return;

            var card = document.querySelector("#card");
            if (!card) return;
            var header = card.firstElementChild;
            if (!header) return;

            var activeMode = getActiveMode();
            var tabsContainer = header.querySelector(".coinman-cow-tabs");

            if (!tabsContainer) {
                tabsContainer = document.createElement("div");
                tabsContainer.className = "coinman-cow-tabs";

                var tabs = [
                    { id: "swap", label: "Swap" },
                    { id: "limit", label: "Limit" },
                    { id: "advanced", label: "TWAP" }
                ];

                tabs.forEach(function(tab) {
                    var btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "coinman-cow-tab" + (activeMode === tab.id ? " active" : "");
                    btn.setAttribute("data-mode", tab.id);
                    btn.textContent = tab.label;
                    btn.onclick = function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        navigateToMode(tab.id);
                    };
                    tabsContainer.appendChild(btn);
                });

                header.insertBefore(tabsContainer, header.firstElementChild);
            } else {
                var buttons = tabsContainer.querySelectorAll(".coinman-cow-tab");
                buttons.forEach(function(btn) {
                    var mode = btn.getAttribute("data-mode");
                    if (mode === activeMode) {
                        btn.classList.add("active");
                    } else {
                        btn.classList.remove("active");
                    }
                });
            }
        } catch (e) {}
    }

    function ensureObserver() {
        if (observerStarted) return;
        var target = document.body || document.documentElement;
        if (target) {
            // CoW re-renders constantly (live prices), so a subtree observer
            // fires in bursts. Coalesce them into one update per frame.
            var scheduled = false;
            var observer = new MutationObserver(function() {
                if (scheduled) return;
                scheduled = true;
                requestAnimationFrame(function() {
                    scheduled = false;
                    updateTabs();
                });
            });
            observer.observe(target, { childList: true, subtree: true });
            observerStarted = true;
        }
    }

    applyDarkAndTabs();

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", applyDarkAndTabs);
    }

    window.addEventListener("hashchange", function() {
        setTimeout(updateTabs, 10);
    });

    // Safety net for routes the observer misses. This script is injected into
    // every frame, so in the app's own window it would otherwise poll forever
    // for a CoW card that will never exist — give up there after a few seconds.
    var idleTicks = 0;
    var timer = setInterval(function() {
        if (!document.location || document.location.href.indexOf("cow.fi") === -1) {
            if (++idleTicks > 20) clearInterval(timer);
            return;
        }
        idleTicks = 0;
        updateTabs();
        ensureObserver();
    }, 250);
})();
"##;

    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("CoinMan Portfolio Tracker")
        .inner_size(width, height)
        .min_inner_size(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT)
        .resizable(true)
        .fullscreen(false)
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::utils::config::Color(18, 18, 18, 255))
        .initialization_script(cowswap_dark_init_script)
        .use_https_scheme(true)
        .incognito(true);
    let profile = webview_profile::prepare().inspect_err(|e| {
        log::error!("Cannot prepare the webview profile folder: {e}");
    })?;
    if let Some(dir) = profile {
        log::debug!("Webview profile: {}", dir.display());
        builder = builder.data_directory(dir);
    }
    if let Some(args) = crate::privacy::webview2_args() {
        builder = builder.additional_browser_args(&args);
    }
    if let Some(url) = crate::privacy::webview_proxy_url() {
        builder = builder.proxy_url(url);
    }

    if let Some((x, y)) = position {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }

    // Store the intended size so we can compute the decoration offset later.
    {
        let cal = app.state::<WindowSizeCalibration>();
        *cal.intended.lock().unwrap() = (width, height);
    }

    let builder = builder.on_new_window(|url, _features| {
        let url_str = url.as_str();
        log::info!(
            "[on_new_window] Intercepted new window request: {}",
            url_str
        );
        if !url_str.is_empty()
            && url_str != "about:blank"
            && !url_str.starts_with("javascript:")
            && !url_str.starts_with("data:")
        {
            open_url(url_str.to_string());
        }
        tauri::webview::NewWindowResponse::Deny
    });

    let builder = builder.on_page_load(|_, payload| {
        log::debug!("[page] {:?} {}", payload.event(), payload.url());
    });

    let window = builder.build()?;
    log::info!(
        "Main window {}x{} at {:?}, scale {}",
        width,
        height,
        position,
        window.scale_factor().unwrap_or(1.0)
    );

    if debug_mode {
        window.open_devtools();
    }

    // On Linux X11, the window manager may report scale_factor = 1.0 while
    // WebKitGTK independently reads Xft.dpi and scales content (e.g. 120 dpi
    // → 1.25x).  This mismatch makes the window too small for the scaled
    // content.  Detect the real DPI scale and enlarge the window to compensate.
    // Wayland handles scaling at the compositor level and doesn't need this.
    #[cfg(target_os = "linux")]
    {
        let is_wayland = std::env::var("WAYLAND_DISPLAY").is_ok();
        if !is_wayland {
            let dpi_scale = detect_x11_dpi_scale();
            let win_sf = window.scale_factor().unwrap_or(1.0);
            let mismatch = dpi_scale / win_sf;
            if mismatch > 1.01 {
                // Store mismatch for the save path (CloseRequested).
                {
                    let cal = app.state::<WindowSizeCalibration>();
                    *cal.dpi_mismatch.lock().unwrap() = mismatch;
                }
                let scaled_w = width * mismatch;
                let scaled_h = height * mismatch;
                let _ = window.set_size(tauri::Size::Logical(tauri::LogicalSize {
                    width: scaled_w,
                    height: scaled_h,
                }));
                let _ = window.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize {
                    width: DEFAULT_WINDOW_WIDTH * mismatch,
                    height: DEFAULT_WINDOW_HEIGHT * mismatch,
                })));
                // Update intended to match the scaled size for correct
                // decoration-offset calibration on the first Resized event.
                let cal = app.state::<WindowSizeCalibration>();
                *cal.intended.lock().unwrap() = (scaled_w, scaled_h);
            }
        }
    }

    let w = window.clone();
    window.on_window_event(move |event| {
        match event {
            tauri::WindowEvent::Resized(phys_size) => {
                let app_handle = w.app_handle();
                let cal = app_handle.state::<WindowSizeCalibration>();
                // On the first Resized event (initial window show), compute the
                // decoration offset = reported_logical - intended.  On Linux some
                // WMs include decorations in inner_size(), which inflates the
                // value.  We subtract this offset when saving on close.
                if !cal.calibrated.swap(true, Ordering::Relaxed) {
                    if let Ok(sf) = w.scale_factor() {
                        let logical = phys_size.to_logical::<f64>(sf);
                        let intended = *cal.intended.lock().unwrap();
                        let ow = (logical.width - intended.0).max(0.0);
                        let oh = (logical.height - intended.1).max(0.0);
                        *cal.offset.lock().unwrap() = (ow, oh);
                    }
                }

                // If window is in normal state (not minimized and not maximized), persist size
                if !w.is_minimized().unwrap_or(false) && !w.is_maximized().unwrap_or(false) {
                    if let Ok(sf) = w.scale_factor() {
                        let logical = phys_size.to_logical::<f64>(sf);
                        let (ow, oh) = *cal.offset.lock().unwrap();
                        let dpi_mm = *cal.dpi_mismatch.lock().unwrap();
                        let calc_w = ((logical.width - ow) / dpi_mm).round();
                        let calc_h = ((logical.height - oh) / dpi_mm).round();
                        if calc_w >= 500.0 && calc_h >= 400.0 {
                            let s = settings::load_global(&app_handle);
                            let cur_pos =
                                s.window_state.map(|ws| (ws.x, ws.y)).unwrap_or((0.0, 0.0));
                            let updated = settings::WinState {
                                width: calc_w,
                                height: calc_h,
                                x: cur_pos.0,
                                y: cur_pos.1,
                            };
                            settings::update_window_state(app_handle, updated);
                        }
                    }
                }
            }
            tauri::WindowEvent::Moved(phys_pos) => {
                // If window is in normal state (not minimized and not maximized), persist position
                if !w.is_minimized().unwrap_or(false) && !w.is_maximized().unwrap_or(false) {
                    if let Ok(sf) = w.scale_factor() {
                        let logical = phys_pos.to_logical::<f64>(sf);
                        if logical.x > -2000.0 && logical.y > -2000.0 {
                            let app_handle = w.app_handle();
                            let mut s = settings::load_global(&app_handle);
                            if let Some(ws) = &mut s.window_state {
                                ws.x = logical.x;
                                ws.y = logical.y;
                                settings::update_window_state(app_handle, ws.clone());
                            }
                        }
                    }
                }
            }
            tauri::WindowEvent::CloseRequested { .. } => {
                log::info!("Main window close requested");
                let app_handle = w.app_handle();
                let cal = app_handle.state::<WindowSizeCalibration>();
                let (ow, oh) = *cal.offset.lock().unwrap();

                // Never overwrite with defaults if minimized or maximized!
                if !w.is_minimized().unwrap_or(false) && !w.is_maximized().unwrap_or(false) {
                    let prev_state = settings::load_global(&app_handle).window_state;
                    let (prev_w, prev_h, prev_x, prev_y) = prev_state
                        .map(|ws| (ws.width, ws.height, ws.x, ws.y))
                        .unwrap_or((DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT, 0.0, 0.0));

                    let mut new_w = prev_w;
                    let mut new_h = prev_h;
                    let mut new_x = prev_x;
                    let mut new_y = prev_y;

                    let dpi_mm = *cal.dpi_mismatch.lock().unwrap();
                    if let Ok(size) = w.inner_size() {
                        if let Ok(scale_factor) = w.scale_factor() {
                            let logical_size = size.to_logical::<f64>(scale_factor);
                            let calc_w = ((logical_size.width - ow) / dpi_mm).round();
                            let calc_h = ((logical_size.height - oh) / dpi_mm).round();
                            if calc_w >= 500.0 && calc_h >= 400.0 {
                                new_w = calc_w;
                                new_h = calc_h;
                            }
                        }
                    }
                    if let Ok(pos) = w.outer_position() {
                        if let Ok(scale_factor) = w.scale_factor() {
                            let logical_pos = pos.to_logical::<f64>(scale_factor);
                            if logical_pos.x > -2000.0 && logical_pos.y > -2000.0 {
                                new_x = logical_pos.x;
                                new_y = logical_pos.y;
                            }
                        }
                    }

                    settings::update_window_state(
                        app_handle,
                        settings::WinState {
                            width: new_w,
                            height: new_h,
                            x: new_x,
                            y: new_y,
                        },
                    );
                }
            }
            _ => {}
        }
    });

    Ok(())
}
