//! `tmylink-cli` - công cụ cho văn thư/lãnh đạo đơn vị: tạo khoá ký, ký, kiểm, xem gói cấu hình `.tmypack`
//! (ADR-0005, `docs/GOI_CAU_HINH.md`). Mã thoát: 0 đạt, 1 gói bị từ chối, 2 lỗi dùng lệnh/tệp.
#![forbid(unsafe_code)]

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{SystemTime, UNIX_EPOCH};

use clap::{Parser, Subcommand};
use serde_json::json;
use tmylink_core::pack::{self, PackError, Payload, SigningKey, VerifiedPack, Zeroizing};

#[derive(Parser)]
#[command(name = "tmylink-cli", version, about = "Công cụ dòng lệnh Tsu Tmy LINK")]
struct Cli {
    #[command(subcommand)]
    cmd: Top,
}

#[derive(Subcommand)]
enum Top {
    /// Gói cấu hình đơn vị (.tmypack).
    #[command(subcommand)]
    Pack(PackCmd),
}

#[derive(Subcommand)]
enum PackCmd {
    /// Tạo khoá ký Ed25519 mới (PEM PKCS#8, quyền 600). Không ghi đè tệp đã có.
    Keygen {
        /// Tệp khoá bí mật sẽ tạo - đặt NGOÀI mọi thư mục mã nguồn.
        #[arg(long)]
        out: PathBuf,
    },
    /// In khoá công khai (giá trị cho `signers`) và vân tay của một khoá ký.
    Pubkey {
        /// Tệp khoá bí mật, hoặc `-` để đọc từ stdin (vd. `age -d khoa.age | ...`).
        #[arg(long)]
        key: String,
    },
    /// Ký nội dung gói (JSON theo `docs/GOI_CAU_HINH.md`) thành tệp `.tmypack`.
    Sign {
        /// Tệp khoá bí mật, hoặc `-` (stdin).
        #[arg(long)]
        key: String,
        /// Tệp JSON nội dung gói.
        #[arg(long = "in")]
        input: PathBuf,
        /// Tệp `.tmypack` sẽ ghi.
        #[arg(long)]
        out: PathBuf,
        /// Đặt `issued_ms` = bây giờ và `expires_ms` = bây giờ + số ngày (1-400).
        #[arg(long)]
        valid_days: Option<u16>,
    },
    /// Kiểm chữ ký, ràng buộc nội dung và hạn hiệu lực. Mã thoát 0 nếu đạt.
    Verify {
        /// Tệp `.tmypack`.
        file: PathBuf,
        /// Vân tay khoá mong đợi (đối chiếu với văn bản của đơn vị).
        #[arg(long)]
        fingerprint: Option<String>,
    },
    /// Xem tóm tắt gói (sau khi kiểm chữ ký) dạng JSON.
    Inspect {
        /// Tệp `.tmypack`.
        file: PathBuf,
        /// In cả nội dung đầy đủ.
        #[arg(long)]
        payload: bool,
    },
}

enum Fail {
    Usage(String),
    Pack(PackError),
}

impl From<PackError> for Fail {
    fn from(e: PackError) -> Self {
        Self::Pack(e)
    }
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    let Top::Pack(cmd) = cli.cmd;
    match run(cmd, &mut std::io::stdout().lock()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(Fail::Pack(e)) => {
            eprintln!("Gói bị từ chối: {e} [{}]", e.code());
            ExitCode::from(1)
        }
        Err(Fail::Usage(msg)) => {
            eprintln!("Lỗi: {msg}");
            ExitCode::from(2)
        }
    }
}

fn run(cmd: PackCmd, out: &mut dyn Write) -> Result<(), Fail> {
    match cmd {
        PackCmd::Keygen { out: path } => {
            let key = pack::generate_key().map_err(|e| Fail::Usage(e.to_string()))?;
            let pem = pack::key_to_pem(&key)?;
            write_secret(&path, pem.as_bytes())?;
            let pubkey = pack::public_key_b64(&key);
            print(
                out,
                &json!({
                    "key_file": path.display().to_string(),
                    "public_key": pubkey,
                    "fingerprint": pack::fingerprint_of(&pubkey)?.to_string(),
                }),
            )
        }
        PackCmd::Pubkey { key } => {
            let key = load_key(&key)?;
            let pubkey = pack::public_key_b64(&key);
            print(
                out,
                &json!({
                    "public_key": pubkey,
                    "fingerprint": pack::fingerprint_of(&pubkey)?.to_string(),
                }),
            )
        }
        PackCmd::Sign {
            key,
            input,
            out: path,
            valid_days,
        } => {
            let key = load_key(&key)?;
            let text = fs::read(&input).map_err(|e| io_err(&input, &e))?;
            let mut payload: Payload = serde_json::from_slice(&text)
                .map_err(|e| Fail::Usage(format!("{}: {e}", input.display())))?;
            if let Some(days) = valid_days {
                if !(1..=400).contains(&days) {
                    return Err(Fail::Usage("--valid-days phải từ 1 tới 400".into()));
                }
                let now = now_ms();
                payload.issued_ms = now;
                payload.expires_ms = now + i64::from(days) * 24 * 3600 * 1000;
            }
            let file = pack::sign(&payload, &key)?;
            let checked = pack::read(&file)?;
            fs::write(&path, &file).map_err(|e| io_err(&path, &e))?;
            print(out, &summary(&checked))
        }
        PackCmd::Verify { file, fingerprint } => {
            let p = read_pack(&file)?;
            let now = now_ms();
            if p.payload().issued_ms > now + 24 * 3600 * 1000 {
                return Err(PackError::NotYetValid.into());
            }
            if p.payload().expires_ms <= now {
                return Err(PackError::Expired.into());
            }
            if let Some(f) = fingerprint
                && !p.fingerprint().matches(&f)
            {
                return Err(PackError::FingerprintMismatch.into());
            }
            print(out, &summary(&p))
        }
        PackCmd::Inspect { file, payload } => {
            let p = read_pack(&file)?;
            let mut v = summary(&p);
            if payload {
                v["payload"] = serde_json::to_value(p.payload()).map_err(|e| Fail::Usage(e.to_string()))?;
            }
            print(out, &v)
        }
    }
}

fn summary(p: &VerifiedPack) -> serde_json::Value {
    let x = p.payload();
    let signers: Vec<serde_json::Value> = x
        .signers
        .iter()
        .map(|s| {
            json!({
                "public_key": s,
                "fingerprint": pack::fingerprint_of(s).map(|f| f.to_string()).unwrap_or_default(),
            })
        })
        .collect();
    json!({
        "pack_id": x.pack_id,
        "serial": x.serial,
        "publisher": x.publisher,
        "unit": x.unit.name,
        "issued_ms": x.issued_ms,
        "expires_ms": x.expires_ms,
        "signed_by": { "public_key": p.signer(), "fingerprint": p.fingerprint().to_string() },
        "signers": signers,
        "digest": p.digest(),
        "groups": x.groups.len(),
        "systems": x.systems.len(),
    })
}

fn print(out: &mut dyn Write, v: &serde_json::Value) -> Result<(), Fail> {
    let s = serde_json::to_string_pretty(v).map_err(|e| Fail::Usage(e.to_string()))?;
    writeln!(out, "{s}").map_err(|e| Fail::Usage(e.to_string()))
}

fn read_pack(path: &Path) -> Result<VerifiedPack, Fail> {
    let meta = fs::metadata(path).map_err(|e| io_err(path, &e))?;
    if meta.len() > pack::MAX_FILE_BYTES as u64 {
        return Err(PackError::TooLarge.into());
    }
    let bytes = fs::read(path).map_err(|e| io_err(path, &e))?;
    Ok(pack::read(&bytes)?)
}

fn load_key(src: &str) -> Result<SigningKey, Fail> {
    let mut pem = Zeroizing::new(String::new());
    if src == "-" {
        std::io::stdin()
            .read_to_string(&mut pem)
            .map_err(|e| Fail::Usage(format!("stdin: {e}")))?;
    } else {
        let p = Path::new(src);
        let text = Zeroizing::new(fs::read_to_string(p).map_err(|e| io_err(p, &e))?);
        pem.push_str(&text);
    }
    Ok(pack::key_from_pem(&pem)?)
}

fn write_secret(path: &Path, data: &[u8]) -> Result<(), Fail> {
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(path).map_err(|e| io_err(path, &e))?;
    f.write_all(data).map_err(|e| io_err(path, &e))?;
    f.sync_all().map_err(|e| io_err(path, &e))
}

fn io_err(path: &Path, e: &std::io::Error) -> Fail {
    Fail::Usage(format!("{}: {e}", path.display()))
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

#[cfg(test)]
mod tests;
