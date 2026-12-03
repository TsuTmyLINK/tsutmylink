#!/usr/bin/env python3
"""Test bộ sinh manifest winget/Scoop (P8 M7). Chạy: python3 -I -m unittest discover -s packaging/tools -p 'test_*.py'"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import pathlib
import re
import sys
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("sinh_manifest", HERE / "sinh_manifest.py")
sm = importlib.util.module_from_spec(spec)
sys.modules["sinh_manifest"] = sm
spec.loader.exec_module(sm)

V = "26.12.0401"
PKG = json.loads((HERE.parent / "package.json").read_text(encoding="utf-8"))


def top_keys(yaml_text: str) -> dict[str, str]:
    """Đọc khoá cấp 1 của YAML do bộ sinh viết (không phụ thuộc PyYAML)."""
    out = {}
    for line in yaml_text.splitlines():
        m = re.match(r"^([A-Za-z]+):\s*(.*)$", line)
        if m:
            v = m.group(2)
            out[m.group(1)] = json.loads(v) if v.startswith('"') else v
    return out


class SinhManifest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dist = pathlib.Path(self.tmp.name) / "dist"
        self.out = pathlib.Path(self.tmp.name) / "out"
        self.dist.mkdir()
        self.setup = self.dist / f"tsutmylink_{V}_windows-x64-setup.exe"
        self.zip = self.dist / f"tsutmylink_{V}_windows-x64-portable.zip"
        self.setup.write_bytes(b"setup-not-real")
        self.zip.write_bytes(b"zip-not-real")

    def tearDown(self):
        self.tmp.cleanup()

    def run_ok(self, *extra):
        rc = sm.main(["--version", V, "--dist", str(self.dist), "--out", str(self.out), "--date", "2026-12-04", *extra])
        self.assertEqual(rc, 0)

    def test_winget_bon_tep_dung_thu_muc_va_hash_that(self):
        self.run_ok()
        ident = PKG["winget"]
        d = self.out / "winget" / "manifests" / ident[0].lower() / ident.split(".")[0] / ident.split(".")[1] / V
        names = sorted(p.name for p in d.iterdir())
        self.assertEqual(names, sorted([f"{ident}.yaml", f"{ident}.installer.yaml", f"{ident}.locale.vi-VN.yaml",
                                        f"{ident}.locale.en-US.yaml"]))
        inst = (d / f"{ident}.installer.yaml").read_text(encoding="utf-8")
        self.assertIn(hashlib.sha256(b"setup-not-real").hexdigest().upper(), inst)
        k = top_keys(inst)
        self.assertEqual(k["InstallerType"], "nullsoft")
        self.assertEqual(k["Scope"], "user")
        self.assertEqual(k["PackageIdentifier"], ident)
        self.assertEqual(k["PackageVersion"], V)
        self.assertEqual(k["ProductCode"], "TsuTmyLINK")
        self.assertIn(f"https://github.com/TsuTmyLINK/tsutmylink/releases/download/v{V}/tsutmylink_{V}_windows-x64-setup.exe", inst)
        for p in d.iterdir():
            t = p.read_text(encoding="utf-8")
            # Dòng đầu khai schema đúng ManifestType của tệp (winget validate cảnh báo nếu thiếu), rồi dòng "Sinh tự động".
            kind = top_keys(t)["ManifestType"]
            first, second = t.splitlines()[:2]
            self.assertEqual(
                first,
                f"# yaml-language-server: $schema={sm.WINGET_SCHEMA_URL[kind]}",
                p.name,
            )
            self.assertTrue(second.startswith("# Sinh tự động"), p.name)
            # Bảng URL viết nguyên văn phải khớp loại tệp + WINGET_SCHEMA.
            self.assertEqual(sm.WINGET_SCHEMA_URL[kind].split("/")[-1], f"winget-manifest.{kind}.{sm.WINGET_SCHEMA}.schema.json")
            self.assertIn(f"ManifestVersion: {sm.WINGET_SCHEMA}", t)
            self.assertNotIn("{version}", t)
        loc = top_keys((d / f"{ident}.locale.vi-VN.yaml").read_text(encoding="utf-8"))
        self.assertEqual(loc["ManifestType"], "defaultLocale")
        self.assertEqual(loc["ShortDescription"], PKG["description"]["vi"])
        self.assertEqual(loc["License"], "Proprietary")  # LicenseRef-TsuMIND-Proprietary (độc quyền, chốt 04/12/2026)
        self.assertLessEqual(len(loc["ShortDescription"]), 256)  # giới hạn lược đồ winget

    def test_yaml_hop_le_khi_co_pyyaml(self):
        try:
            import yaml  # noqa: PLC0415
        except ImportError:
            self.skipTest("không có PyYAML")
        self.run_ok()
        for p in (self.out / "winget").rglob("*.yaml"):
            doc = yaml.safe_load(p.read_text(encoding="utf-8"))
            self.assertEqual(doc["PackageVersion"], V, p.name)  # chuỗi, không bị đọc thành số

    def test_scoop_hash_va_autoupdate(self):
        self.run_ok()
        s = json.loads((self.out / "scoop" / "tsutmylink.json").read_text(encoding="utf-8"))
        self.assertEqual(s["version"], V)
        self.assertEqual(s["architecture"]["64bit"]["hash"], hashlib.sha256(b"zip-not-real").hexdigest())
        self.assertEqual(s["bin"], "tmylink.exe")
        self.assertEqual(s["autoupdate"]["architecture"]["64bit"]["hash"]["url"],
                         "https://github.com/TsuTmyLINK/tsutmylink/releases/download/v$version/SHA256SUMS.txt")
        # checkver phải bắt được tên tệp thật trong JSON của API GitHub
        api = f'"name": "tsutmylink_{V}_windows-x64-portable.zip"'
        rx = s["checkver"]["regex"].replace("(?<version>", "(?P<version>")
        self.assertEqual(re.search(rx, api).group("version"), V)

    def test_ban_thu_va_thieu_tep_bi_tu_choi(self):
        self.assertEqual(sm.main(["--version", V + "-beta.1", "--dist", str(self.dist), "--out", str(self.out)]), 2)
        self.zip.unlink()
        self.assertEqual(sm.main(["--version", V, "--dist", str(self.dist), "--out", str(self.out)]), 1)

    def test_ma_winget_sai_khuon(self):
        with self.assertRaises(SystemExit):
            sm.winget_dir("khong-co-cham")


if __name__ == "__main__":
    unittest.main()
