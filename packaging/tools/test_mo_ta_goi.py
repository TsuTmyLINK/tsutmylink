#!/usr/bin/env python3
"""Test mô tả gói cập nhật (DP-0003 M5). Khoá sinh tại chỗ trong bộ nhớ cho từng lượt test, không dùng lại ở đâu."""
from __future__ import annotations

import base64
import contextlib
import hashlib
import importlib.util
import io
import json
import os
import pathlib
import subprocess
import tempfile
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("mo_ta_goi", HERE / "mo_ta_goi.py")
mt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mt)

V = "26.12.1001"


def khoa(alg: str = "ED25519") -> bytes:
    return subprocess.run(["openssl", "genpkey", "-algorithm", alg], stdout=subprocess.PIPE, check=True).stdout


def jwks(key: bytes) -> dict:
    return {"keys": [{"kty": "OKP", "crv": "Ed25519", "x": mt.b64u(mt.cong_khai(key)), "kid": "thu"}]}


class MoTaGoi(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.d = pathlib.Path(t.name)
        self.goi = self.d / f"tsutmylink_{V}_windows-x64-setup.exe"
        self.goi.write_bytes(b"goi thu" * 1000)

    def chay(self, key: bytes, ghim: dict, *them: str) -> tuple[int, str]:
        (self.d / "jwks.json").write_text(json.dumps(ghim))
        err = io.StringIO()
        with mock.patch.object(mt, "JWKS", self.d / "jwks.json"), mock.patch.dict(os.environ, {mt.ENV_KEY: key.decode()}), \
                contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            rc = mt.main(["--version", V, "--dist", str(self.d), "--out", str(self.d / "ra"), *them])
        return rc, err.getvalue()

    def test_sinh_va_ky(self):
        k = khoa()
        rc, err = self.chay(k, jwks(k))
        self.assertEqual((rc, err), (0, ""))
        body = (self.d / "ra" / f"tsutmylink_{V}_update-windows-x64.json").read_bytes()
        d = json.loads(body)
        self.assertEqual(d["sha256"], hashlib.sha256(self.goi.read_bytes()).hexdigest())
        self.assertEqual((d["version"], d["asset"], d["size"]), (V, self.goi.name, 7000))
        h, giua, s = (self.d / "ra" / f"tsutmylink_{V}_update-windows-x64.json.sig").read_text().strip().split(".")
        self.assertEqual(giua, "")
        self.assertEqual(json.loads(base64.urlsafe_b64decode(h + "==")), {"alg": "EdDSA", "kid": "thu"})
        self.assertEqual(len(base64.urlsafe_b64decode(s + "==")), 64)

    def test_android_hai_dich(self):
        k = khoa()
        for arch in ("arm64", "universal"):
            (self.d / f"tsutmylink_{V}_android-{arch}.apk").write_bytes(arch.encode() * 100)
        rc, err = self.chay(k, jwks(k), "--dich", "windows-x64,android-arm64,android-universal")
        self.assertEqual((rc, err), (0, ""))
        for arch in ("arm64", "universal"):
            d = json.loads((self.d / "ra" / f"tsutmylink_{V}_update-android-{arch}.json").read_bytes())
            self.assertEqual((d["platform"], d["arch"], d["asset"]), ("android", arch, f"tsutmylink_{V}_android-{arch}.apk"))
            self.assertTrue((self.d / "ra" / f"tsutmylink_{V}_update-android-{arch}.json.sig").is_file())

    def test_thieu_goi_mot_dich_hoac_dich_la_thi_dung_khong_ghi_gi(self):
        k = khoa()
        for dich in ("windows-x64,android-arm64", "linux-x64", "windows-x64,windows-x64", ""):
            rc, _ = self.chay(k, jwks(k), "--dich", dich)
            self.assertEqual(rc, 1, dich)
            self.assertFalse((self.d / "ra").exists(), dich)

    def test_khoa_khong_ghim_thi_dung(self):
        for ghim in ({"keys": []}, jwks(khoa())):
            rc, err = self.chay(khoa(), ghim)
            self.assertEqual(rc, 1)
            self.assertIn("jwks.json", err)
            self.assertFalse((self.d / "ra").exists())

    def test_thieu_hoac_sai_khoa_thi_dung_khong_lo_khoa(self):
        for k in (b"", b"khong-phai-khoa", khoa("X25519")):
            rc, err = self.chay(k, {"keys": []})
            self.assertEqual(rc, 1)
            if k:
                self.assertNotIn(k.decode().strip(), err)

    def test_phien_ban_sai_hoac_thieu_goi(self):
        for v in ("v" + V, "../x", "26.12.1002"):
            with self.assertRaises(mt.Loi):
                mt.mo_ta(v, self.d)


if __name__ == "__main__":
    unittest.main()
