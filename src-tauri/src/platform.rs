//! What differs between macOS and Windows: opening things, picture resizing,
//! stopping a process and everything it started, and hiding console windows.

use std::path::Path;
use std::process::Command;

/// Child processes of a GUI app would each flash a console window on Windows.
pub fn no_window(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

/// Open a file, folder or URL with whatever the system uses for it.
pub fn open(target: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        let mut cmd = if target.contains("://") || target.starts_with("mailto:") {
            let mut c = Command::new("rundll32.exe");
            c.args(["url.dll,FileProtocolHandler", target]);
            c
        } else {
            let mut c = Command::new("explorer.exe");
            c.arg(target.replace('/', "\\"));
            c
        };
        // explorer.exe exits 1 even when it worked, so only a failed spawn counts.
        no_window(&mut cmd).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        Command::new("open").arg(target).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
}

/// Show a file selected in Finder / File Explorer.
pub fn reveal(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let p = path.to_string_lossy().replace('/', "\\");
        Command::new("explorer.exe").arg(format!("/select,{p}")).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        Command::new("/usr/bin/open").arg("-R").arg(path).status().map(|_| ()).map_err(|e| e.to_string())
    }
}

/// Scale a picture so its longest side is at most `size`, saved as PNG or JPEG.
pub fn resize_image(from: &Path, to: &Path, size: u32, jpeg: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        let img = image::open(from).map_err(|e| e.to_string())?;
        let img = if img.width().max(img.height()) > size { img.resize(size, size, image::imageops::FilterType::Lanczos3) } else { img };
        if jpeg {
            let file = std::fs::File::create(to).map_err(|e| e.to_string())?;
            let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(std::io::BufWriter::new(file), 84);
            enc.encode_image(&img.to_rgb8()).map_err(|e| e.to_string())
        } else {
            img.save_with_format(to, image::ImageFormat::Png).map_err(|e| e.to_string())
        }
    }
    #[cfg(not(windows))]
    {
        let mut cmd = Command::new("sips");
        cmd.args(["-s", "format", if jpeg { "jpeg" } else { "png" }]);
        if jpeg { cmd.args(["-s", "formatOptions", "84"]); }
        let out = cmd.args(["-Z", &size.to_string()]).arg(from).arg("--out").arg(to).output().map_err(|e| e.to_string())?;
        if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).into_owned()) }
    }
}

/// Windows: stop a process and every process it started.
#[cfg(windows)]
pub fn kill_tree(pid: u32) {
    let _ = no_window(Command::new("taskkill").args(["/T", "/F", "/PID", &pid.to_string()]))
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
}
