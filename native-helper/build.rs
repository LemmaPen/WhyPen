use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut items: Vec<_> = entries.filter_map(|e| e.ok()).collect();
    items.sort_by_key(|e| e.file_name());
    for ent in items {
        let p = ent.path();
        if p.is_dir() {
            collect_files(root, &p, out);
        } else if p.is_file() {
            if let Ok(rel) = p.strip_prefix(root) {
                let web_path = format!("/{}", rel.to_string_lossy().replace('\\', "/"));
                out.push((web_path, p));
            }
        }
    }
}

fn mime_for(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".js") || path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".txt") {
        "text/plain; charset=utf-8"
    } else if path.ends_with(".xml") {
        "application/xml; charset=utf-8"
    } else {
        "application/octet-stream"
    }
}

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let web_dir = manifest_dir.join("..").join("web");
    println!("cargo:rerun-if-changed={}", web_dir.display());

    let mut files = Vec::new();
    collect_files(&web_dir, &web_dir, &mut files);
    for (_, abs) in &files {
        println!("cargo:rerun-if-changed={}", abs.display());
    }

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let dest = out_dir.join("embedded_web.rs");

    let mut code = String::new();
    code.push_str("pub fn get_embedded_asset(path: &str) -> Option<(&'static str, &'static [u8])> {\n");
    code.push_str("    let key = if path == \"/\" || path.is_empty() { \"/index.html\" } else { path };\n");
    code.push_str("    match key {\n");
    for (web_path, abs) in &files {
        let abs_str = abs.canonicalize().unwrap_or_else(|_| abs.clone());
        let abs_escaped = abs_str.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
        let mime = mime_for(web_path);
        code.push_str(&format!(
            "        \"{}\" => Some((\"{}\", include_bytes!(\"{}\"))),\n",
            web_path, mime, abs_escaped
        ));
    }
    code.push_str("        _ => None,\n");
    code.push_str("    }\n");
    code.push_str("}\n");

    fs::write(dest, code).expect("failed to write embedded_web.rs");
}
