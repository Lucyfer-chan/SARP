// SARP — programa de desktop (Windows e Linux).
// A interface é o mesmo app web (pasta app/src); aqui só ligamos a janela
// e os plugins para salvar e abrir arquivos, falar com o servidor da mesa e
// se atualizar sozinho (updater baixa e instala, process reabre o programa).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .plugin(tauri_plugin_notification::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("erro ao iniciar o SARP");
}
