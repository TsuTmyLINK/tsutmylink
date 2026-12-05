#!/usr/bin/env python3
"""Sinh manifest winget + Scoop của Tsu Tmy LINK từ `packaging/package.json` và tệp phát hành THẬT (P8 M7).

    python3 -I packaging/tools/sinh_manifest.py --version 26.12.0401 --dist dist --out dist/kenh

Chuẩn: PACKAGING.md mục 3 (một nguồn khai báo; tệp sinh ghi dòng đầu "sinh tự động"), mục 4 điểm 2 (manifest ghim SHA-256 tính
từ chính tệp, không chép tay), mục 2.2 (mã winget đã duyệt KHÔNG BAO GIỜ đổi - lấy từ khoá `winget`, không viết cứng ở đây).

Vì sao không commit sẵn manifest: manifest phải chứa SHA-256 của tệp đã đóng gói - biết được SAU khi dựng. Manifest commit sẵn
luôn mang hash cũ/giả, nhìn như sẵn sàng nộp nhưng bị từ chối ở khâu kiểm (bài học tsuswico, docs/WINGET.md của repo đó).

Kết quả trong `--out`:
  winget/manifests/<c>/<Publisher>/<Package>/<V>/<id>{,.installer,.locale.vi-VN,.locale.en-US}.yaml  (ManifestVersion 1.10.0)
  scoop/<name>.json                                                                                  (kèm checkver/autoupdate)
Chỉ dùng thư viện chuẩn (chạy được trên runner ubuntu không cài thêm gói).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
WINGET_SCHEMA = "1.10.0"
VERSION_RE = re.compile(r"^[0-9]{2}\.[1-9][0-9]?\.[0-3][0-9][0-9]{2}$")  # VERSIONING.md 2: YY.M.DDNN (bản ổn định)
# PACKAGING.md v1.6.0 mục 4 điểm 2: dữ liệu Release là dữ liệu không tin cậy - lọc theo danh sách cho phép TRƯỚC khi ghi.
# Khuôn chung của bộ quy ước; VERSION_RE ở trên chặt hơn (tập con) nên phiên bản phải khớp cả hai.
ALLOW_VERSION_RE = re.compile(r"[0-9][0-9A-Za-z.-]{0,63}")
ALLOW_SHA256_RE = re.compile(r"[0-9a-f]{64}")
ALLOW_DATE_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
# URL khai schema đầu manifest winget, viết NGUYÊN VĂN từng loại: cổng egress (5f, bộ quy ước >= 13.23.1) chỉ miễn đúng khuôn
# `https://aka.ms/winget-manifest.<loại>.<số>.schema.json` dạng chữ cố định, không nhận URL ghép bằng f-string. Đổi WINGET_SCHEMA
# thì sửa cả bảng này (test kiểm khớp).
WINGET_SCHEMA_URL = {
    "version": "https://aka.ms/winget-manifest.version.1.10.0.schema.json",
    "installer": "https://aka.ms/winget-manifest.installer.1.10.0.schema.json",
    "defaultLocale": "https://aka.ms/winget-manifest.defaultLocale.1.10.0.schema.json",
    "locale": "https://aka.ms/winget-manifest.locale.1.10.0.schema.json",
}
HEADER = "# Sinh tự động từ packaging/package.json bởi packaging/tools/sinh_manifest.py - KHÔNG sửa tay.\n"


def sha256(p: pathlib.Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def yq(s: str) -> str:
    """Chuỗi YAML một dòng, luôn đặt trong nháy kép (an toàn với ':', '#', chữ có dấu)."""
    return json.dumps(s, ensure_ascii=False)


def license_text(spdx: str) -> str:
    # winget `License` là chữ tự do; mã SPDX `LicenseRef-*` (chưa có giấy phép OSI) ⇒ "Proprietary" cho người dùng hiểu.
    return "Proprietary" if spdx.startswith("LicenseRef-") else spdx


def winget_dir(identifier: str) -> pathlib.Path:
    """`tsumind.TmyLINK` ⇒ `t/tsumind/TmyLINK` (quy tắc thư mục của microsoft/winget-pkgs)."""
    parts = identifier.split(".")
    if len(parts) < 2 or not all(re.fullmatch(r"[A-Za-z0-9-]+", x) for x in parts):
        raise SystemExit(f"LỖI: mã winget sai khuôn: {identifier!r}")
    return pathlib.Path(parts[0][0].lower(), *parts)


def asset_name(pkg: dict, key: str, version: str) -> str:
    return pkg["assets"][key]["file"].replace("{version}", version)


def download_url(pkg: dict, version: str, file: str) -> str:
    return f"https://github.com/{pkg['release']['repo']}/releases/download/v{version}/{file}"


def winget_files(pkg: dict, version: str, setup_sha: str, date: str) -> dict[str, str]:
    ident = pkg["winget"]
    inst = pkg["assets"]["windows-x64-installer"]
    repo = pkg["release"]["repo"]
    gh = f"https://github.com/{repo}"
    head = f"PackageIdentifier: {ident}\nPackageVersion: {version}\n"
    tail = lambda kind: f"ManifestType: {kind}\nManifestVersion: {WINGET_SCHEMA}\n"  # noqa: E731
    # Dòng khai schema đứng ĐẦU tệp - thiếu thì `winget validate` cảnh báo "Schema header not found" (kiểm 04/12/2026, winget 1.30).
    schema = lambda kind: f"# yaml-language-server: $schema={WINGET_SCHEMA_URL[kind]}\n"  # noqa: E731

    version_yaml = schema("version") + HEADER + head + "DefaultLocale: vi-VN\n" + tail("version")
    installer_yaml = (
        schema("installer") + HEADER + head
        + f"MinimumOSVersion: {pkg['msix']['minVersion']}\n"
        + "InstallerType: nullsoft\n"
        + f"Scope: {inst['scope']}\n"
        + "InstallModes:\n  - interactive\n  - silent\n  - silentWithProgress\n"
        + "UpgradeBehavior: install\n"
        + f"ProductCode: {yq(inst['productCode'])}\n"
        + f"ReleaseDate: {date}\n"
        + "AppsAndFeaturesEntries:\n"
        + f"  - DisplayName: {yq(pkg['msix']['displayName'])}\n"
        + f"    Publisher: {yq(pkg['publisher'])}\n"
        + f"    ProductCode: {yq(inst['productCode'])}\n"
        + "Installers:\n"
        + "  - Architecture: x64\n"
        + f"    InstallerUrl: {download_url(pkg, version, asset_name(pkg, 'windows-x64-installer', version))}\n"
        + f"    InstallerSha256: {setup_sha.upper()}\n"
        + tail("installer")
    )

    def locale(tag: str, kind: str, lang: str) -> str:
        en = lang == "en"
        return (
            schema(kind) + HEADER + head
            + f"PackageLocale: {tag}\n"
            + f"Publisher: {yq(pkg['publisher'])}\n"
            + "PublisherUrl: https://tsumind.com\n"
            + f"PublisherSupportUrl: {gh}/issues\n"
            + f"PrivacyUrl: {pkg['homepage']}/{'en/privacy/' if en else 'privacy/'}\n"
            + f"PackageName: {yq(pkg['msix']['displayName'])}\n"
            + f"PackageUrl: {pkg['homepage']}{'/en/' if en else '/'}\n"
            + f"License: {yq(license_text(pkg['license']))}\n"
            + f"Copyright: {yq('Copyright (c) 2026 ' + pkg['publisher'])}\n"
            + f"ShortDescription: {yq(pkg['description'][lang])}\n"
            # Moniker chỉ có trong lược đồ defaultLocale (locale khác ⇒ winget validate "Unknown field").
            + ("Moniker: tmylink\n" if kind == "defaultLocale" else "")
            + "Tags:\n  - contacts\n  - directory\n  - documents\n  - offline\n  - reminders\n"
            + f"ReleaseNotesUrl: {gh}/releases/tag/v{version}\n"
            + tail(kind)
        )

    return {
        f"{ident}.yaml": version_yaml,
        f"{ident}.installer.yaml": installer_yaml,
        f"{ident}.locale.vi-VN.yaml": locale("vi-VN", "defaultLocale", "vi"),
        f"{ident}.locale.en-US.yaml": locale("en-US", "locale", "en"),
    }


def scoop_manifest(pkg: dict, version: str, zip_sha: str) -> dict:
    repo = pkg["release"]["repo"]
    portable = pkg["assets"]["windows-x64"]
    pattern = re.escape(portable["file"]).replace(re.escape("{version}"), "(?<version>[\\d.]+)")
    url_auto = f"https://github.com/{repo}/releases/download/v$version/" + portable["file"].replace("{version}", "$version")
    return {
        "##": "Sinh tự động từ packaging/package.json bởi packaging/tools/sinh_manifest.py - KHÔNG sửa tay.",
        "version": version,
        "description": f"{pkg['msix']['displayName']} - {pkg['description']['vi']}",
        "homepage": pkg["homepage"],
        "license": license_text(pkg["license"]),
        "architecture": {
            "64bit": {"url": download_url(pkg, version, asset_name(pkg, "windows-x64", version)), "hash": zip_sha}
        },
        "bin": portable["bin"],
        "shortcuts": [[portable["bin"], portable["shortcut"]]],
        "checkver": {
            "url": f"https://api.github.com/repos/{repo}/releases/latest",
            "regex": f"\"name\":\\s*\"{pattern}\"",
        },
        "autoupdate": {
            "architecture": {
                "64bit": {
                    "url": url_auto,
                    "hash": {
                        "url": f"https://github.com/{repo}/releases/download/v$version/{pkg['release']['sums']}",
                        "regex": "$sha256\\s+$basename",
                    },
                }
            }
        },
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--version", required=True, help="YY.M.DDNN (bản ổn định; bản thử -beta/-rc không lên kênh)")
    ap.add_argument("--dist", required=True, type=pathlib.Path, help="thư mục chứa tệp phát hành đã đóng gói")
    ap.add_argument("--out", required=True, type=pathlib.Path)
    ap.add_argument("--package", type=pathlib.Path, default=ROOT / "packaging" / "package.json")
    ap.add_argument("--date", default=None, help="YYYY-MM-DD, mặc định hôm nay (UTC)")
    a = ap.parse_args(argv)

    if not (ALLOW_VERSION_RE.fullmatch(a.version) and VERSION_RE.fullmatch(a.version)):
        print(f"LỖI: phiên bản {a.version!r} sai khuôn YY.M.DDNN - bản thử không sinh manifest kênh", file=sys.stderr)
        return 2
    pkg = json.loads(a.package.read_text(encoding="utf-8"))
    date = a.date or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    if not ALLOW_DATE_RE.fullmatch(date):
        print(f"LỖI: ngày {date!r} sai khuôn YYYY-MM-DD", file=sys.stderr)
        return 2

    files = {k: a.dist / asset_name(pkg, k, a.version) for k in ("windows-x64-installer", "windows-x64")}
    missing = [str(p) for p in files.values() if not p.is_file()]
    if missing:
        print("LỖI: thiếu tệp phát hành: " + ", ".join(missing), file=sys.stderr)
        return 1
    setup_sha, zip_sha = sha256(files["windows-x64-installer"]), sha256(files["windows-x64"])
    if not all(ALLOW_SHA256_RE.fullmatch(h) for h in (setup_sha, zip_sha)):
        print("LỖI: mã băm SHA-256 sai khuôn - không ghi manifest", file=sys.stderr)
        return 2

    wdir = a.out / "winget" / "manifests" / winget_dir(pkg["winget"]) / a.version
    wdir.mkdir(parents=True, exist_ok=True)
    for name, text in winget_files(pkg, a.version, setup_sha, date).items():
        (wdir / name).write_text(text, encoding="utf-8", newline="\n")
        print(wdir / name)
    sdir = a.out / "scoop"
    sdir.mkdir(parents=True, exist_ok=True)
    spath = sdir / f"{pkg['name']}.json"
    spath.write_text(json.dumps(scoop_manifest(pkg, a.version, zip_sha), ensure_ascii=False, indent=4) + "\n",
                     encoding="utf-8", newline="\n")
    print(spath)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
