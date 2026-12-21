fn resolve_mando_app_version() -> String {
    if let Ok(raw) = std::env::var("KUROCAT_MANDO_VERSION") {
        let clean = raw.trim().trim_start_matches(['v', 'V']);
        if !clean.is_empty() {
            return clean.to_string();
        }
    }
    if let Ok(out) = std::process::Command::new("git")
        .args(["describe", "--tags", "--exact-match"])
        .output()
    {
        if out.status.success() {
            let raw = String::from_utf8_lossy(&out.stdout);
            let clean = raw.trim().trim_start_matches(['v', 'V']);
            if clean.starts_with(|c: char| c.is_ascii_digit()) {
                return clean.to_string();
            }
        }
    }
    std::env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.0.0".to_string())
}

fn main() {
    println!("cargo:rerun-if-env-changed=KUROCAT_MANDO_VERSION");
    println!("cargo:rustc-env=KUROCAT_MANDO_APP_VERSION={}", resolve_mando_app_version());
    println!("cargo:rerun-if-env-changed=KUROCAT_YY_THUNKS_OBJ");
    println!("cargo:rerun-if-env-changed=KUROCAT_VC_LTL_LIB");
    println!("cargo:rerun-if-env-changed=KUROCAT_WIN7_OLE32_SHIM_OBJ");
    #[cfg(feature = "win7")]
    {
        if let Ok(vc_ltl) = std::env::var("KUROCAT_VC_LTL_LIB") {
            let trimmed = vc_ltl.trim();
            if !trimmed.is_empty() {
                println!("cargo:rustc-link-search=native={}", trimmed);
            }
        }
        if let Ok(shim) = std::env::var("KUROCAT_WIN7_OLE32_SHIM_OBJ") {
            for part in shim.split(';') {
                let trimmed = part.trim();
                if !trimmed.is_empty() {
                    println!("cargo:rustc-link-arg-bin=KuroCat={}", trimmed);
                }
            }
        }
        if let Ok(obj) = std::env::var("KUROCAT_YY_THUNKS_OBJ") {
            let trimmed = obj.trim();
            if !trimmed.is_empty() {
                println!("cargo:rustc-link-arg-bin=KuroCat={}", trimmed);
                println!("cargo:rustc-link-arg-bin=KuroCat=/SUBSYSTEM:WINDOWS,6.01");
            }
        }
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=native/trackpad.c");
        println!("cargo:rerun-if-changed=native/modifier_mapping.c");
        cc::Build::new()
            .file("native/modifier_mapping.c")
            .file("native/trackpad.c")
            .compile("kurocat_trackpad");
        println!("cargo:rustc-link-lib=framework=CoreFoundation");
    }
    tauri_build::build()
}
