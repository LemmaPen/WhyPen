#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

include!(concat!(env!("OUT_DIR"), "/embedded_web.rs"));

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone)]
struct AppConfig {
    port: u16,
    notebooks_dir: PathBuf,
    open_browser: bool,
    session_token: String,
    allow_origins: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
struct DetectedCli {
    id: String,
    label: String,
    command: String,
    #[serde(skip_serializing)]
    resolved_path: PathBuf,
}

#[derive(Deserialize)]
struct CompleteReq {
    #[serde(rename = "cliId", default)]
    cli_id: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    effort: String,
    #[serde(rename = "systemPrompt", default)]
    system_prompt: String,
    #[serde(rename = "userPrompt", default)]
    user_prompt: String,
}

#[derive(Deserialize)]
struct HandbooksSaveReq {
    #[serde(default)]
    handbooks: Vec<Value>,
    #[serde(rename = "markdownFiles", default)]
    markdown_files: Vec<MarkdownFileItem>,
}

#[derive(Deserialize)]
struct MarkdownFileItem {
    filename: String,
    content: String,
}

fn generate_session_token() -> String {
    let mut bytes = [0u8; 18];
    if getrandom::fill(&mut bytes).is_err() {
        let nanos = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        for (i, b) in bytes.iter_mut().enumerate() {
            *b = ((nanos >> ((i % 16) * 4)) & 0xff) as u8 ^ (i as u8).wrapping_mul(37);
        }
    }
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

fn user_home_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(p) = env::var("USERPROFILE") {
            if !p.trim().is_empty() {
                return PathBuf::from(p);
            }
        }
    }
    if let Ok(p) = env::var("HOME") {
        if !p.trim().is_empty() {
            return PathBuf::from(p);
        }
    }
    env::temp_dir()
}

fn parse_args() -> AppConfig {
    let args: Vec<String> = env::args().collect();
    let mut port: u16 = 3876;
    let mut notebooks_dir = user_home_dir().join("WhyPen-Notebooks");
    let mut open_browser = true;
    let mut allow_origins = Vec::new();

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--port" | "-p" if i + 1 < args.len() => {
                i += 1;
                if let Ok(p) = args[i].parse::<u16>() {
                    port = p;
                }
            }
            "--dir" | "-d" if i + 1 < args.len() => {
                i += 1;
                notebooks_dir = PathBuf::from(&args[i]);
            }
            "--no-open" => {
                open_browser = false;
            }
            "--allow-origin" if i + 1 < args.len() => {
                i += 1;
                allow_origins.push(args[i].trim().to_string());
            }
            _ => {}
        }
        i += 1;
    }

    AppConfig {
        port,
        notebooks_dir,
        open_browser,
        session_token: generate_session_token(),
        allow_origins,
    }
}

fn open_in_browser(url: &str) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let _ = Command::new("cmd.exe")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("open").arg(url).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = Command::new("xdg-open").arg(url).spawn();
    }
}

fn is_origin_allowed(origin: &str, extra: &[String]) -> bool {
    if origin.is_empty() {
        return true;
    }
    if extra.iter().any(|x| x == origin) {
        return true;
    }
    let lower = origin.to_ascii_lowercase();
    if lower.starts_with("http://127.0.0.1")
        || lower.starts_with("https://127.0.0.1")
        || lower.starts_with("http://localhost")
        || lower.starts_with("https://localhost")
    {
        let rest = lower
            .trim_start_matches("http://")
            .trim_start_matches("https://");
        let host = rest.split('/').next().unwrap_or("");
        let host_no_port = host.split(':').next().unwrap_or("");
        return host_no_port == "127.0.0.1" || host_no_port == "localhost";
    }
    if let Some(rest) = lower.strip_prefix("https://") {
        let host = rest.split('/').next().unwrap_or("");
        let host_no_port = host.split(':').next().unwrap_or("");
        return host_no_port == "lemmapen.com" || host_no_port.ends_with(".lemmapen.com");
    }
    false
}

fn header_val<'a>(req: &'a Request, name: &str) -> &'a str {
    for h in req.headers() {
        if h.field.as_str().as_str().eq_ignore_ascii_case(name) {
            return h.value.as_str();
        }
    }
    ""
}

fn add_cors_headers(mut resp: Response<std::io::Cursor<Vec<u8>>>, origin: &str, allowed: bool) -> Response<std::io::Cursor<Vec<u8>>> {
    if !origin.is_empty() && allowed {
        if let Ok(h) = Header::from_bytes("Access-Control-Allow-Origin", origin) {
            resp.add_header(h);
        }
        if let Ok(h) = Header::from_bytes("Vary", "Origin") {
            resp.add_header(h);
        }
        if let Ok(h) = Header::from_bytes("Access-Control-Allow-Methods", "GET, POST, OPTIONS") {
            resp.add_header(h);
        }
        if let Ok(h) = Header::from_bytes("Access-Control-Allow-Headers", "Content-Type, X-WhyPen-Token") {
            resp.add_header(h);
        }
        if let Ok(h) = Header::from_bytes("Access-Control-Allow-Private-Network", "true") {
            resp.add_header(h);
        }
    }
    resp
}

fn json_response(status: u16, body: Value, origin: &str, allowed: bool) -> Response<std::io::Cursor<Vec<u8>>> {
    let bytes = serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec());
    let mut resp = Response::from_data(bytes).with_status_code(StatusCode(status));
    if let Ok(h) = Header::from_bytes("Content-Type", "application/json; charset=utf-8") {
        resp.add_header(h);
    }
    if let Ok(h) = Header::from_bytes("Cache-Control", "no-store") {
        resp.add_header(h);
    }
    add_cors_headers(resp, origin, allowed)
}

fn is_executable_file(p: &Path) -> bool {
    let Ok(meta) = fs::metadata(p) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        return (meta.permissions().mode() & 0o111) != 0;
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn find_newest_in_subdirs(parent: &Path, rel_file: &str) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(parent) else {
        return Vec::new();
    };
    let mut hits: Vec<(PathBuf, SystemTime)> = Vec::new();
    for ent in entries.filter_map(|e| e.ok()) {
        let p = ent.path();
        if !p.is_dir() {
            continue;
        }
        let cand = p.join(rel_file);
        if is_executable_file(&cand) {
            let mtime = fs::metadata(&cand)
                .and_then(|m| m.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            hits.push((cand, mtime));
        }
    }
    hits.sort_by(|a, b| b.1.cmp(&a.1));
    hits.into_iter().map(|(p, _)| p).collect()
}

fn find_extra_binary_paths(cmd: &str) -> Vec<PathBuf> {
    let home = user_home_dir();
    let mut list = Vec::new();

    #[cfg(windows)]
    {
        let la = env::var("LOCALAPPDATA").unwrap_or_default();
        let app = env::var("APPDATA").unwrap_or_default();
        let mut dirs: Vec<PathBuf> = vec![
            home.join(".local").join("bin"),
            home.join(".bun").join("bin"),
            home.join(".cargo").join("bin"),
            PathBuf::from(r"C:\Program Files\nodejs"),
        ];
        if !app.is_empty() {
            dirs.push(PathBuf::from(&app).join("npm"));
        }
        if !la.is_empty() {
            dirs.push(PathBuf::from(&la).join("pnpm"));
        }
        if cmd == "agy" {
            if !la.is_empty() {
                list.push(PathBuf::from(&la).join("agy").join("bin").join("agy.exe"));
                list.push(PathBuf::from(&la).join("antigravity").join("bin").join("agy.exe"));
            }
            list.push(home.join(".antigravity").join("bin").join("agy.exe"));
        } else if cmd == "claude" {
            list.push(home.join(".local").join("bin").join("claude.exe"));
            list.push(home.join(".claude").join("bin").join("claude.exe"));
            list.push(home.join(".claude").join("local").join("claude.exe"));
            if !la.is_empty() {
                list.extend(find_newest_in_subdirs(&PathBuf::from(&la).join("AnthropicClaude"), "claude.exe"));
            }
        } else if cmd == "codex" {
            if !la.is_empty() {
                list.extend(find_newest_in_subdirs(&PathBuf::from(&la).join("OpenAI").join("Codex").join("bin"), "codex.exe"));
            }
            list.push(home.join(".codex").join(".sandbox-bin").join("codex.exe"));
        }
        for d in dirs {
            list.push(d.join(format!("{cmd}.exe")));
            list.push(d.join(format!("{cmd}.cmd")));
        }
    }

    #[cfg(not(windows))]
    {
        let dirs = vec![
            home.join(".local").join("bin"),
            home.join(".claude").join("local"),
            home.join(".antigravity").join("bin"),
            home.join(".npm-global").join("bin"),
            home.join(".volta").join("bin"),
            home.join(".bun").join("bin"),
            home.join("Library").join("pnpm"),
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
        ];
        for d in dirs {
            list.push(d.join(cmd));
        }
        let nvm_root = home.join(".nvm").join("versions").join("node");
        list.extend(find_newest_in_subdirs(&nvm_root, &format!("bin/{cmd}")));
    }

    list
}

fn command_exists(cmd: &str) -> Option<PathBuf> {
    let path_env = env::var_os("PATH").unwrap_or_default();
    #[cfg(windows)]
    let exts = [".exe", ".cmd", ".bat", ""];
    #[cfg(not(windows))]
    let exts = [""];

    for dir in env::split_paths(&path_env) {
        for ext in exts {
            let cand = dir.join(format!("{cmd}{ext}"));
            if is_executable_file(&cand) {
                return Some(cand);
            }
        }
    }
    for cand in find_extra_binary_paths(cmd) {
        if is_executable_file(&cand) {
            return Some(cand);
        }
    }
    None
}

fn detect_local_clis() -> Vec<DetectedCli> {
    let defs = [
        ("claude", "Claude Code CLI", "claude"),
        ("codex", "OpenAI Codex CLI", "codex"),
        ("gemini", "Gemini CLI", "gemini"),
        ("agy", "Antigravity CLI", "agy"),
    ];
    let mut found = Vec::new();
    for (id, label, cmd) in defs {
        if let Some(resolved_path) = command_exists(cmd) {
            found.push(DetectedCli {
                id: id.to_string(),
                label: label.to_string(),
                command: cmd.to_string(),
                resolved_path,
            });
        }
    }
    found
}

fn sanitize_model_name(raw: &str) -> Result<String, String> {
    let clean = raw.trim();
    if clean.is_empty() {
        return Ok(String::new());
    }
    if clean.len() > 100
        || !clean.chars().next().map(|c| c.is_ascii_alphanumeric()).unwrap_or(false)
        || !clean.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '/' | '-'))
    {
        return Err("Invalid model name format.".to_string());
    }
    Ok(clean.to_string())
}

fn sanitize_filename(raw: &str) -> String {
    let name = Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("handbook.md");
    let mut cleaned: String = name
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || (c as u32) < 0x20 {
                '-'
            } else {
                c
            }
        })
        .collect();
    while cleaned.starts_with('.') {
        cleaned.remove(0);
    }
    if cleaned.is_empty() {
        cleaned = "handbook.md".to_string();
    }
    if !cleaned.to_ascii_lowercase().ends_with(".md") {
        cleaned.push_str(".md");
    }
    cleaned
}

#[cfg(windows)]
fn resolve_windows_cmd_shim(cmd_path: &Path) -> Option<(PathBuf, Vec<String>)> {
    let content = fs::read_to_string(cmd_path).ok()?;
    let cmd_dir = cmd_path.parent()?;
    // Match npm-generated shim targeting a .js/.mjs/.cjs entry under %dp0%
    for line in content.lines() {
        let lower = line.to_ascii_lowercase();
        if !lower.contains("%dp0%") {
            continue;
        }
        if let Some(pos) = lower.find("%dp0%") {
            let after = &line[pos + 5..];
            let trimmed = after.trim_start_matches(['\\', '/']);
            let end = trimmed.find('"').or_else(|| trimmed.find(' ')).unwrap_or(trimmed.len());
            let rel = &trimmed[..end];
            if rel.ends_with(".js") || rel.ends_with(".mjs") || rel.ends_with(".cjs") {
                let script = cmd_dir.join(rel.replace('/', "\\"));
                if script.is_file() {
                    let node = command_exists("node")?;
                    return Some((node, vec![script.to_string_lossy().to_string()]));
                }
            }
        }
    }
    None
}

fn parse_agy_stream_output(raw: &str) -> (String, String) {
    let mut final_resp: Option<String> = None;
    let mut chunks: Vec<String> = Vec::new();
    let mut err_msg = String::new();

    for line in raw.lines() {
        let t = line.trim();
        if !t.starts_with('{') {
            continue;
        }
        let Ok(obj) = serde_json::from_str::<Value>(t) else {
            continue;
        };
        let ev = obj.get("event").and_then(|v| v.as_str()).unwrap_or("");
        if ev == "step_update" {
            if let Some(su) = obj.get("step_update") {
                if let Some(txt) = su.get("response").and_then(|v| v.as_str()) {
                    if !txt.trim().is_empty() {
                        chunks.push(txt.to_string());
                    }
                } else if let Some(txt) = su.get("text").and_then(|v| v.as_str()) {
                    if !txt.trim().is_empty() {
                        chunks.push(txt.to_string());
                    }
                }
            }
        } else if ev == "result" {
            if let Some(res) = obj.get("result") {
                if let Some(txt) = res.get("response").and_then(|v| v.as_str()) {
                    if !txt.trim().is_empty() {
                        final_resp = Some(txt.to_string());
                    }
                }
                if let Some(e) = res.get("error").and_then(|v| v.as_str()) {
                    err_msg = e.to_string();
                }
            }
        } else if let Some(e) = obj.get("error").and_then(|v| v.as_str()) {
            err_msg = e.to_string();
        }
    }

    let text = final_resp
        .unwrap_or_else(|| chunks.join(""))
        .trim()
        .to_string();
    (text, err_msg)
}

fn run_cli_completion(req: &CompleteReq, clis: &[DetectedCli]) -> Result<String, String> {
    let chosen = if !req.cli_id.is_empty() && req.cli_id != "auto" {
        clis.iter().find(|c| c.id == req.cli_id)
    } else {
        clis.first()
    }
    .ok_or_else(|| "No supported local AI CLI detected (claude / codex / gemini / agy).".to_string())?;

    let clean_model = sanitize_model_name(&req.model)?;
    let clean_effort = match req.effort.to_ascii_lowercase().as_str() {
        "low" => "low",
        "high" => "high",
        _ => "medium",
    };

    let combined_prompt = format!("{}\n\n---\n\n{}", req.system_prompt, req.user_prompt);

    #[allow(unused_mut)]
    let mut spawn_bin = chosen.resolved_path.clone();
    #[allow(unused_mut)]
    let mut prefix_args: Vec<String> = Vec::new();

    #[cfg(windows)]
    {
        let ext = spawn_bin
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext == "cmd" || ext == "bat" {
            if let Some((node_exe, p_args)) = resolve_windows_cmd_shim(&spawn_bin) {
                spawn_bin = node_exe;
                prefix_args = p_args;
            } else {
                return Err(format!(
                    "Windows batch shim {} requires Node.js to invoke safely without a shell.",
                    spawn_bin.file_name().and_then(|s| s.to_str()).unwrap_or("cli")
                ));
            }
        }
    }

    let mut args: Vec<String> = Vec::new();
    let mut use_stdin = false;

    match chosen.id.as_str() {
        "claude" => {
            args.extend(["-p", "--output-format", "text", "--tools", ""].map(String::from));
            if !clean_model.is_empty() {
                args.push("--model".into());
                args.push(clean_model);
            }
            use_stdin = true;
        }
        "codex" => {
            args.push("exec".into());
            if !clean_model.is_empty() {
                args.push("-m".into());
                args.push(clean_model);
            }
            args.extend([
                "--skip-git-repo-check".into(),
                "--sandbox".into(),
                "read-only".into(),
                "-c".into(),
                format!("model_reasoning_effort={clean_effort}"),
                "-".into(),
            ]);
            use_stdin = true;
        }
        "gemini" => {
            if !clean_model.is_empty() {
                args.push("-m".into());
                args.push(clean_model);
            }
            use_stdin = true;
        }
        "agy" => {
            args.extend([
                "--sandbox".into(),
                "--mode".into(),
                "plan".into(),
                "--output-format".into(),
                "stream-json".into(),
                "--effort".into(),
                clean_effort.into(),
            ]);
            if !clean_model.is_empty() {
                args.push("--model".into());
                args.push(clean_model);
            }
            args.push("-p".into());
            args.push(combined_prompt.clone());
        }
        _ => return Err(format!("Unsupported CLI: {}", chosen.id)),
    }

    let isolated_cwd = env::temp_dir().join("whypen-cli-sandbox");
    let _ = fs::create_dir_all(&isolated_cwd);

    let mut cmd = Command::new(&spawn_bin);
    cmd.args(&prefix_args)
        .args(&args)
        .current_dir(&isolated_cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch {}: {e}", chosen.label))?;

    if use_stdin {
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(combined_prompt.as_bytes());
        }
    } else {
        drop(child.stdin.take());
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("{} failed: {e}", chosen.label))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let code = output.status.code().unwrap_or(-1);

    if chosen.id == "agy" {
        let (text, err_msg) = parse_agy_stream_output(&stdout);
        if !text.is_empty() {
            return Ok(text);
        }
        let detail = if !err_msg.is_empty() {
            err_msg
        } else if !stderr.trim().is_empty() {
            stderr.trim().to_string()
        } else {
            stdout.trim().to_string()
        };
        return Err(format!(
            "{} returned no text (exit {}): {}",
            chosen.label,
            code,
            detail.chars().take(260).collect::<String>()
        ));
    }

    if !output.status.success() && stdout.trim().is_empty() {
        return Err(format!(
            "{} exited with error ({}): {}",
            chosen.label,
            code,
            stderr.trim().chars().take(260).collect::<String>()
        ));
    }
    Ok(stdout.trim().to_string())
}

fn query_local_ollama_tags(base_param: &str) -> Value {
    let raw = if base_param.is_empty() {
        "http://127.0.0.1:11434"
    } else {
        base_param
    };
    let Some(rest) = raw.strip_prefix("http://") else {
        return json!({ "ok": false, "error": "Only local http:// Ollama hosts are allowed" });
    };
    let host_port = rest.split('/').next().unwrap_or("");
    let (host, port) = match host_port.split_once(':') {
        Some((h, p)) => (h, p.parse::<u16>().unwrap_or(11434)),
        None => (host_port, 11434),
    };
    if host != "127.0.0.1" && host != "localhost" {
        return json!({ "ok": false, "error": "Only local Ollama hosts are allowed" });
    }
    let addr: SocketAddr = format!("127.0.0.1:{port}").parse().unwrap();
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(1200)) else {
        return json!({ "ok": true, "reachable": false, "models": [] });
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(2000)));
    let req_str = format!("GET /api/tags HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(req_str.as_bytes()).is_err() {
        return json!({ "ok": true, "reachable": false, "models": [] });
    }
    let mut buf = Vec::new();
    let _ = stream.read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf);
    let body = text.split("\r\n\r\n").nth(1).unwrap_or("");
    let Ok(parsed) = serde_json::from_str::<Value>(body) else {
        return json!({ "ok": true, "reachable": true, "models": [] });
    };
    let models: Vec<Value> = parsed
        .get("models")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| {
                    let name = m.get("name").or_else(|| m.get("model")).and_then(|v| v.as_str())?;
                    if name.is_empty() {
                        return None;
                    }
                    let size = m.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
                    Some(json!({ "name": name, "size": size }))
                })
                .collect()
        })
        .unwrap_or_default();
    json!({ "ok": true, "reachable": true, "models": models })
}

fn handle_request(mut req: Request, cfg: Arc<AppConfig>) {
    let origin = header_val(&req, "Origin").to_string();
    let allowed = is_origin_allowed(&origin, &cfg.allow_origins);
    let full_url = req.url().to_string();
    let (pathname, query) = full_url.split_once('?').unwrap_or((&full_url, ""));

    if !origin.is_empty() && !allowed {
        let _ = req.respond(json_response(403, json!({ "ok": false, "error": "Origin not allowed" }), "", false));
        return;
    }

    if *req.method() == Method::Options {
        let resp = Response::from_data(Vec::new()).with_status_code(StatusCode(204));
        let _ = req.respond(add_cors_headers(resp, &origin, allowed));
        return;
    }

    if pathname == "/api/health" && *req.method() == Method::Get {
        let clis = detect_local_clis();
        let body = json!({
            "ok": true,
            "available": true,
            "app": "whypen-bridge",
            "mode": "native",
            "version": APP_VERSION,
            "port": cfg.port,
            "token": cfg.session_token,
            "notebooksDir": cfg.notebooks_dir.to_string_lossy(),
            "clis": clis,
        });
        let _ = req.respond(json_response(200, body, &origin, allowed));
        return;
    }

    if pathname == "/api/check-update" && *req.method() == Method::Get {
        let body = json!({
            "ok": true,
            "currentVersion": APP_VERSION,
            "latestVersion": APP_VERSION,
            "hasUpdate": false,
            "releaseUrl": "https://github.com/LemmaPen/WhyPen/releases/latest",
        });
        let _ = req.respond(json_response(200, body, &origin, allowed));
        return;
    }

    if pathname == "/api/trending" && *req.method() == Method::Get {
        let _ = req.respond(json_response(200, json!({ "ok": true, "items": [] }), &origin, allowed));
        return;
    }

    if pathname == "/api/ollama/tags" && *req.method() == Method::Get {
        let mut base = String::new();
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k == "base" {
                    base = v.replace("%3A", ":").replace("%2F", "/");
                }
            }
        }
        let body = query_local_ollama_tags(&base);
        let _ = req.respond(json_response(200, body, &origin, allowed));
        return;
    }

    if pathname.starts_with("/api/") {
        let tok = header_val(&req, "X-WhyPen-Token");
        if tok != cfg.session_token {
            let _ = req.respond(json_response(403, json!({ "ok": false, "error": "Invalid session token" }), &origin, allowed));
            return;
        }
    }

    if pathname == "/api/shutdown" && *req.method() == Method::Post {
        let _ = req.respond(json_response(200, json!({ "ok": true }), &origin, allowed));
        thread::spawn(|| {
            thread::sleep(Duration::from_millis(120));
            std::process::exit(0);
        });
        return;
    }

    let state_dir = cfg.notebooks_dir.join(".whypen");
    let state_file = state_dir.join("state.json");

    if pathname == "/api/handbooks" && *req.method() == Method::Get {
        let handbooks: Value = fs::read_to_string(&state_file)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!([]));
        let _ = req.respond(json_response(200, json!({ "ok": true, "handbooks": handbooks }), &origin, allowed));
        return;
    }

    if pathname == "/api/handbooks" && *req.method() == Method::Post {
        let mut raw = String::new();
        if req.as_reader().take(4 * 1024 * 1024).read_to_string(&mut raw).is_err() {
            let _ = req.respond(json_response(400, json!({ "ok": false, "error": "Failed to read body" }), &origin, allowed));
            return;
        }
        let Ok(payload) = serde_json::from_str::<HandbooksSaveReq>(&raw) else {
            let _ = req.respond(json_response(400, json!({ "ok": false, "error": "Invalid JSON" }), &origin, allowed));
            return;
        };
        if let Err(e) = fs::create_dir_all(&state_dir) {
            let _ = req.respond(json_response(500, json!({ "ok": false, "error": e.to_string() }), &origin, allowed));
            return;
        }
        let _ = fs::write(&state_file, serde_json::to_string_pretty(&payload.handbooks).unwrap_or_default());
        for mf in &payload.markdown_files {
            let safe = sanitize_filename(&mf.filename);
            let _ = fs::write(cfg.notebooks_dir.join(safe), &mf.content);
        }
        let _ = req.respond(json_response(200, json!({ "ok": true, "saved": payload.markdown_files.len() }), &origin, allowed));
        return;
    }

    if pathname == "/api/complete" && *req.method() == Method::Post {
        let mut raw = String::new();
        if req.as_reader().take(4 * 1024 * 1024).read_to_string(&mut raw).is_err() {
            let _ = req.respond(json_response(400, json!({ "ok": false, "error": "Failed to read body" }), &origin, allowed));
            return;
        }
        let Ok(payload) = serde_json::from_str::<CompleteReq>(&raw) else {
            let _ = req.respond(json_response(400, json!({ "ok": false, "error": "Invalid JSON" }), &origin, allowed));
            return;
        };
        let clis = detect_local_clis();
        match run_cli_completion(&payload, &clis) {
            Ok(text) => {
                let _ = req.respond(json_response(200, json!({ "ok": true, "text": text }), &origin, allowed));
            }
            Err(err) => {
                let _ = req.respond(json_response(500, json!({ "ok": false, "error": err }), &origin, allowed));
            }
        }
        return;
    }

    if *req.method() == Method::Get {
        if let Some((mime, data)) = get_embedded_asset(pathname) {
            let mut resp = Response::from_data(data.to_vec()).with_status_code(StatusCode(200));
            if let Ok(h) = Header::from_bytes("Content-Type", mime) {
                resp.add_header(h);
            }
            if let Ok(h) = Header::from_bytes("Cache-Control", "no-cache") {
                resp.add_header(h);
            }
            let _ = req.respond(resp);
            return;
        }
    }

    let _ = req.respond(Response::from_string("Not Found").with_status_code(StatusCode(404)));
}

fn main() {
    let cfg = Arc::new(parse_args());
    let _ = fs::create_dir_all(&cfg.notebooks_dir);
    let url = format!("http://127.0.0.1:{}/", cfg.port);

    // Single-instance check: if already running on this port, just open the browser and exit cleanly.
    let addr: SocketAddr = format!("127.0.0.1:{}", cfg.port).parse().unwrap();
    if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
        if cfg.open_browser {
            open_in_browser(&url);
        }
        return;
    }

    let server = match Server::http(format!("127.0.0.1:{}", cfg.port)) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("Failed to bind 127.0.0.1:{}: {e}", cfg.port);
            std::process::exit(1);
        }
    };

    if cfg.open_browser {
        let u = url.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(250));
            open_in_browser(&u);
        });
    }

    for request in server.incoming_requests() {
        let c = Arc::clone(&cfg);
        thread::spawn(move || handle_request(request, c));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_allowlist_works() {
        assert!(is_origin_allowed("", &[]));
        assert!(is_origin_allowed("http://127.0.0.1:3876", &[]));
        assert!(is_origin_allowed("http://localhost:3876", &[]));
        assert!(is_origin_allowed("https://whypen.lemmapen.com", &[]));
        assert!(is_origin_allowed("https://lemmapen.com", &[]));
        assert!(!is_origin_allowed("https://evil.com", &[]));
        assert!(!is_origin_allowed("https://lemmapen.com.evil.com", &[]));
        assert!(!is_origin_allowed("http://whypen.lemmapen.com", &[]));
    }

    #[test]
    fn model_and_filename_sanitizers_block_injection() {
        assert!(sanitize_model_name("").is_ok());
        assert!(sanitize_model_name("gemini-3-flash-preview").is_ok());
        assert!(sanitize_model_name("claude-sonnet-4-5").is_ok());
        assert!(sanitize_model_name("-bad-flag").is_err());
        assert!(sanitize_model_name("foo; rm -rf /").is_err());

        assert_eq!(sanitize_filename("../secret.txt"), "secret.txt.md");
        assert_eq!(sanitize_filename("..hidden"), "hidden.md");
        assert_eq!(sanitize_filename("cooking.md"), "cooking.md");
    }

    #[test]
    fn embedded_web_assets_present() {
        let idx = get_embedded_asset("/").expect("index.html embedded");
        assert!(idx.0.contains("text/html"));
        assert!(String::from_utf8_lossy(idx.1).contains("WhyPen"));
        assert!(get_embedded_asset("/js/app.js").is_some());
        assert!(get_embedded_asset("/styles.css").is_some());
    }
}
