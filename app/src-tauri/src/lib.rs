use rusqlite::{params_from_iter, types::Value as SqlValue, types::ValueRef, Connection};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::State;

const MIGRATIONS: &[(i64, &str)] = &[(1, include_str!("../migrations/0001_init.sql"))];

struct AppState {
    root: Mutex<Option<PathBuf>>,
    db: Mutex<Option<Connection>>,
}

fn err<E: ToString>(e: E) -> String { e.to_string() }

fn to_sql(v: &Value) -> SqlValue {
    match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(*b as i64),
        Value::Number(n) => n.as_i64().map(SqlValue::Integer).unwrap_or_else(|| SqlValue::Real(n.as_f64().unwrap_or(0.0))),
        Value::String(s) => SqlValue::Text(s.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

fn run_migrations(conn: &mut Connection) -> Result<(), String> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(err)?;
    for (ver, sql) in MIGRATIONS {
        if *ver > current {
            let tx = conn.transaction().map_err(err)?;
            tx.execute_batch(sql).map_err(err)?;
            tx.execute_batch(&format!("PRAGMA user_version = {ver}")).map_err(err)?;
            tx.commit().map_err(err)?;
        }
    }
    Ok(())
}

/// Reject absolute paths and parent traversal so the UI can only touch the data root.
fn safe_join(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    if p.is_absolute() || p.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("invalid path".into());
    }
    Ok(root.join(p))
}

fn root_of(state: &State<AppState>) -> Result<PathBuf, String> {
    state.root.lock().unwrap().clone().ok_or("not initialised".to_string())
}

#[tauri::command]
fn init_app(state: State<AppState>, root: String) -> Result<String, String> {
    let root = PathBuf::from(root);
    for d in ["Clients", "Candidates", "Templates", "Exports", "Backups"] {
        std::fs::create_dir_all(root.join(d)).map_err(err)?;
    }
    let mut conn = Connection::open(root.join("recruit.db")).map_err(err)?;
    conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;").map_err(err)?;
    run_migrations(&mut conn)?;
    *state.root.lock().unwrap() = Some(root.clone());
    *state.db.lock().unwrap() = Some(conn);
    Ok(root.to_string_lossy().to_string())
}

#[tauri::command]
fn default_root(app: tauri::AppHandle) -> Result<String, String> {
    use tauri::Manager;
    let base = app.path().document_dir().map_err(err)?;
    Ok(base.join("RecruitmentData").to_string_lossy().to_string())
}

#[tauri::command]
fn db_select(state: State<AppState>, sql: String, params: Vec<Value>) -> Result<Vec<Map<String, Value>>, String> {
    let guard = state.db.lock().unwrap();
    let conn = guard.as_ref().ok_or("db not open")?;
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut rows = stmt.query(params_from_iter(params.iter().map(to_sql))).map_err(err)?;
    let mut out = vec![];
    while let Some(row) = rows.next().map_err(err)? {
        let mut m = Map::new();
        for (i, n) in names.iter().enumerate() {
            let v = match row.get_ref(i).map_err(err)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(x) => json!(x),
                ValueRef::Real(x) => json!(x),
                ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
                ValueRef::Blob(_) => Value::Null,
            };
            m.insert(n.clone(), v);
        }
        out.push(m);
    }
    Ok(out)
}

#[derive(Deserialize)]
struct Stmt { sql: String, params: Vec<Value> }

/// Runs all statements in one transaction. Returns last_insert_rowid of the final statement.
#[tauri::command]
fn db_tx(state: State<AppState>, statements: Vec<Stmt>) -> Result<i64, String> {
    let mut guard = state.db.lock().unwrap();
    let conn = guard.as_mut().ok_or("db not open")?;
    let tx = conn.transaction().map_err(err)?;
    let mut last = 0;
    for s in &statements {
        tx.execute(&s.sql, params_from_iter(s.params.iter().map(to_sql))).map_err(err)?;
        last = tx.last_insert_rowid();
    }
    tx.commit().map_err(err)?;
    Ok(last)
}

#[tauri::command]
fn fs_ensure_dir(state: State<AppState>, rel: String) -> Result<(), String> {
    std::fs::create_dir_all(safe_join(&root_of(&state)?, &rel)?).map_err(err)
}

#[tauri::command]
fn fs_save_bytes(state: State<AppState>, rel: String, bytes: Vec<u8>) -> Result<Value, String> {
    let p = safe_join(&root_of(&state)?, &rel)?;
    if let Some(parent) = p.parent() { std::fs::create_dir_all(parent).map_err(err)?; }
    std::fs::write(&p, &bytes).map_err(err)?;
    Ok(json!({ "sha256": hex::encode(Sha256::digest(&bytes)), "size": bytes.len() }))
}

/// Copies a dropped file into rel_dir, never overwriting (adds " (2)" etc).
#[tauri::command]
fn fs_copy_into(state: State<AppState>, src: String, rel_dir: String) -> Result<Value, String> {
    let root = root_of(&state)?;
    let dir = safe_join(&root, &rel_dir)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    let src = PathBuf::from(src);
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("file").to_string();
    let ext = src.extension().and_then(|s| s.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    let mut name = format!("{stem}{ext}");
    let mut n = 2;
    while dir.join(&name).exists() { name = format!("{stem} ({n}){ext}"); n += 1; }
    let dest = dir.join(&name);
    std::fs::copy(&src, &dest).map_err(err)?;
    let bytes = std::fs::read(&dest).map_err(err)?;
    Ok(json!({
        "file_name": name,
        "rel_path": format!("{}/{}", rel_dir.trim_end_matches('/'), name),
        "sha256": hex::encode(Sha256::digest(&bytes)),
        "size": bytes.len()
    }))
}

#[tauri::command]
fn fs_open(app: tauri::AppHandle, state: State<AppState>, rel: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let p = safe_join(&root_of(&state)?, &rel)?;
    if !p.exists() { std::fs::create_dir_all(&p).map_err(err)?; }
    app.opener().open_path(p.to_string_lossy().to_string(), None::<&str>).map_err(err)
}

#[tauri::command]
fn fs_backup(state: State<AppState>) -> Result<String, String> {
    let root = root_of(&state)?;
    let guard = state.db.lock().unwrap();
    let conn = guard.as_ref().ok_or("db not open")?;
    let name = format!("recruit-{}.db", conn.query_row("SELECT strftime('%Y%m%d-%H%M%S','now')", [], |r| r.get::<_, String>(0)).map_err(err)?);
    let dest = root.join("Backups").join(&name);
    conn.execute("VACUUM INTO ?1", [dest.to_string_lossy().to_string()]).map_err(err)?;
    Ok(format!("Backups/{name}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState { root: Mutex::new(None), db: Mutex::new(None) })
        .invoke_handler(tauri::generate_handler![
            init_app, default_root, db_select, db_tx, fs_ensure_dir, fs_save_bytes, fs_copy_into, fs_open, fs_backup
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
