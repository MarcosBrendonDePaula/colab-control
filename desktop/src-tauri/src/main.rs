// Colab Control (desktop): janela do painel. O servidor (API + UI) é stateless e independente:
// se já estiver no ar (subido pela skill ou outra instância), só abre a janela; senão, sobe o sidecar.
// Fechar a janela NÃO derruba o servidor — os agentes continuam usando a API.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{net::TcpStream, path::PathBuf, process::Command, thread, time::Duration};
use tauri::{WebviewUrl, WebviewWindowBuilder};

fn port() -> u16 { std::env::var("COLAB_MONITOR_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8098) }
fn up(port: u16) -> bool { TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(300)).is_ok() }

fn server_bin() -> Option<PathBuf> {
    let name = if cfg!(windows) { "colab-control-server.exe" } else { "colab-control-server" };
    let beside = std::env::current_exe().ok()?.parent()?.join(name); // sidecar instalado junto do app
    if beside.exists() { return Some(beside); }
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
    let p = PathBuf::from(home).join(".colab-control").join("bin").join(name);
    p.exists().then_some(p)
}

fn ensure_server(port: u16) -> Result<(), String> {
    if up(port) { return Ok(()); }
    let bin = server_bin().ok_or("colab-control-server não encontrado (reinstale o Colab Control)")?;
    let mut cmd = Command::new(bin);
    cmd.arg(port.to_string());
    #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000 | 0x0000_0008); } // sem console, desacoplado
    cmd.spawn().map_err(|e| format!("não consegui iniciar o servidor: {e}"))?;
    for _ in 0..40 { if up(port) { return Ok(()); } thread::sleep(Duration::from_millis(250)); }
    Err("o servidor não respondeu na porta".into())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let port = port();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Colab Control").inner_size(1440.0, 900.0).min_inner_size(900.0, 600.0).build()?;
            thread::spawn(move || match ensure_server(port) {
                Ok(()) => { let _ = win.navigate(format!("http://127.0.0.1:{port}/").parse().unwrap()); }
                Err(e) => { let _ = win.eval(&format!("document.body.innerHTML='<p style=\"color:#f87171;padding:24px\">{}</p>'", e.replace('\'', ""))); }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Colab Control");
}
