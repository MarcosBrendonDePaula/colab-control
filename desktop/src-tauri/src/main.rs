// Colab Control (desktop): ícone na bandeja + janela do painel.
// O servidor (API + UI) é stateless e independente: se já estiver no ar, só abre a janela; senão, sobe o sidecar.
// Fechar a janela esconde na bandeja; "Sair" fecha o app, mas o servidor continua (a skill e os agentes seguem usando).
// --tray: inicia só na bandeja (usado na inicialização com o sistema).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::sync::atomic::{AtomicBool, Ordering};
use std::{io::{Read, Write}, net::TcpStream, path::PathBuf, process::Command, thread, time::Duration};
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

fn port() -> u16 { std::env::var("COLAB_MONITOR_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8098) }
fn up(port: u16) -> bool { TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(300)).is_ok() }

fn server_bin() -> Option<PathBuf> {
    let name = if cfg!(windows) { "colab-control-server.exe" } else { "colab-control-server" };
    let beside = std::env::current_exe().ok()?.parent()?.join(name);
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
    #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); } // console oculto herdado pelos filhos
    cmd.spawn().map_err(|e| format!("não consegui iniciar o servidor: {e}"))?;
    for _ in 0..40 { if up(port) { return Ok(()); } thread::sleep(Duration::from_millis(250)); }
    Err("o servidor não respondeu na porta".into())
}

// GET /api/state sem dependências: devolve (máquinas, CU/h, saldo)
fn summary(port: u16) -> Option<(usize, f64, String)> {
    let mut s = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(2)).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(10))).ok()?;
    write!(s, "GET /api/state HTTP/1.1\r\nHost: 127.0.0.1\r\nx-colab-control: 1\r\nConnection: close\r\n\r\n").ok()?;
    let mut buf = Vec::new(); s.read_to_end(&mut buf).ok()?;
    let txt = String::from_utf8_lossy(&buf);
    let body = txt.split("\r\n\r\n").skip(1).collect::<Vec<_>>().join("\r\n\r\n");
    let start = body.find('{')?;
    let v: serde_json::Value = serde_json::from_str(&body[start..body.rfind('}')? + 1]).ok()?;
    let n = v["machines"].as_array().map(|a| a.len()).unwrap_or(0);
    let rate = v["rate"].as_str().and_then(|r| r.parse().ok()).unwrap_or(0.0);
    Some((n, rate, v["balance"].as_str().unwrap_or("—").to_string()))
}

// o usuário pediu para ver a janela (clique na bandeja, menu ou abrir o app de novo)
static SHOWN: AtomicBool = AtomicBool::new(false);

fn show(app: &AppHandle) {
    SHOWN.store(true, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.show(); let _ = w.set_focus(); }
}

fn open_browser(port: u16) {
    let url = format!("http://127.0.0.1:{port}/");
    #[cfg(windows)] { use std::os::windows::process::CommandExt; let _ = Command::new("cmd").args(["/c", "start", "", &url]).creation_flags(0x0800_0000).spawn(); }
    #[cfg(target_os = "macos")] { let _ = Command::new("open").arg(&url).spawn(); }
    #[cfg(all(unix, not(target_os = "macos")))] { let _ = Command::new("xdg-open").arg(&url).spawn(); }
}

fn main() {
    let tray_only = std::env::args().any(|a| a == "--tray");
    if !tray_only { SHOWN.store(true, Ordering::SeqCst); }
    tauri::Builder::default()
        // abrir o app de novo só mostra a janela que já existe
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show(app)))
        .setup(move |app| {
            let port = port();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Colab Control").inner_size(1440.0, 900.0).min_inner_size(900.0, 600.0)
                .visible(!tray_only).build()?;
            // fechar = esconder na bandeja
            let w2 = win.clone();
            win.on_window_event(move |e| if let WindowEvent::CloseRequested { api, .. } = e { api.prevent_close(); let _ = w2.hide(); });

            let open = MenuItem::with_id(app, "open", "Abrir Colab Control", true, None::<&str>)?;
            let browser = MenuItem::with_id(app, "browser", "Abrir no navegador", true, None::<&str>)?;
            let status = MenuItem::with_id(app, "status", "Verificando…", false, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Sair (o servidor continua)", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&status, &PredefinedMenuItem::separator(app)?, &open, &browser, &PredefinedMenuItem::separator(app)?, &quit])?;
            let icon = app.default_window_icon().cloned().unwrap_or_else(|| Image::new_owned(vec![0; 4], 1, 1));
            let tray = TrayIconBuilder::with_id("main").icon(icon).tooltip("Colab Control").menu(&menu).show_menu_on_left_click(false)
                .on_menu_event(move |app, e| match e.id().as_ref() {
                    "open" => show(app),
                    "browser" => open_browser(port),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|t, e| if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { show(t.app_handle()) })
                .build(app)?;

            thread::spawn(move || {
                match ensure_server(port) {
                    Ok(()) => {
                        let _ = win.navigate(format!("http://127.0.0.1:{port}/").parse().unwrap());
                        // a navegação torna a janela visível: no modo bandeja, esconde de novo (se o usuário não pediu para abrir)
                        for _ in 0..12 { thread::sleep(Duration::from_millis(250)); if !SHOWN.load(Ordering::SeqCst) { let _ = win.hide(); } }
                    }
                    Err(e) => { let _ = win.eval(&format!("document.body.innerHTML='<p style=\"color:#f87171;padding:24px\">{}</p>'", e.replace('\'', ""))); }
                }
                // vigia: se o servidor sair do ar (atualização, travamento), sobe de novo; resumo na bandeja a cada 15 s
                let mut down = 0u32; let mut tick = 0u32;
                loop {
                    if up(port) { down = 0; } else { down += 1; if down >= 2 { let _ = ensure_server(port); down = 0; } }
                    tick += 1; if tick % 3 != 1 { thread::sleep(Duration::from_secs(5)); continue; }
                    let (tip, line) = match summary(port) {
                        Some((n, r, b)) => (format!("Colab Control\n{n} máquina(s) · {r:.2} CU/h · saldo {b}"),
                                            if n == 0 { format!("Nenhuma máquina ligada · saldo {b}") } else { format!("{n} ligada(s) · {r:.2} CU/h") }),
                        None => ("Colab Control\nservidor fora do ar".into(), "Servidor fora do ar".into()),
                    };
                    let _ = tray.set_tooltip(Some(&tip)); let _ = status.set_text(&line);
                    thread::sleep(Duration::from_secs(5));
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Colab Control");
}
