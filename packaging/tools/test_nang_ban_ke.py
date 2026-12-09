#!/usr/bin/env python3
"""Test công cụ nâng bản kê (VK-0001). Chạy: python3 -I -m unittest discover -s packaging/tools -p 'test_*.py'"""
from __future__ import annotations

import importlib.util
import json
import pathlib
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("nang_ban_ke", HERE / "nang_ban_ke.py")
nb = importlib.util.module_from_spec(spec)
sys.modules["nang_ban_ke"] = nb
spec.loader.exec_module(nb)

TOKEN = "test-token-not-real-0123456789abcdef"
V = "26.12.0803"


class Fake:
    """Máy chủ giả: trả lần lượt các (status, body)."""

    def __init__(self, *answers: tuple[int, object]):
        self.answers = list(answers)
        self.calls: list[tuple[str, dict[str, str], dict]] = []

    def __call__(self, url, headers, body):
        self.calls.append((url, headers, json.loads(body)))
        st, b = self.answers.pop(0)
        return st, b if isinstance(b, str) else json.dumps(b)


def run(fake, **kw):
    return nb.raise_latest(
        name="tsutmylink", repo="TsuTmyLINK/tsutmylink", version=kw.pop("version", V), token=kw.pop("token", TOKEN),
        post=fake, sleep=lambda _s: None, **kw,
    )


class NangBanKe(unittest.TestCase):
    def test_package_that(self):
        self.assertEqual(nb.load_package(), ("tsutmylink", "TsuTmyLINK/tsutmylink"))

    def test_nang_dung_hop_dong(self):
        fake = Fake((200, {"data": {}}))
        self.assertEqual(run(fake)[0], "raised")
        url, headers, body = fake.calls[0]
        self.assertEqual(url, "https://tsumind.com/api/versions/raise/tsutmylink/github")
        self.assertEqual(headers["x-versions-token"], TOKEN)
        self.assertEqual(body, {"latest": V, "url": f"https://github.com/TsuTmyLINK/tsutmylink/releases/tag/v{V}"})

    def test_da_nang_tu_truoc_la_xong(self):
        st, detail = run(Fake((409, {"error": "version_not_newer", "current": "26.12.0901"})))
        self.assertEqual(st, "already")
        self.assertIn("26.12.0901", detail)

    def test_chua_tai_duoc_thi_thu_lai_roi_do(self):
        fake = Fake(*[(409, {"error": "download_unverified", "reason": "404"})] * 3)
        with self.assertRaises(nb.Loi):
            run(fake, retries=2)
        self.assertEqual(len(fake.calls), 3)

    def test_thu_lai_roi_thanh_cong(self):
        fake = Fake((409, {"error": "download_unverified"}), (200, "{}"))
        self.assertEqual(run(fake)[0], "raised")

    def test_loi_khac_khong_lo_token(self):
        with self.assertRaises(nb.Loi) as cm:
            run(Fake((401, f"echo {TOKEN} invalid_versions_token")))
        self.assertNotIn(TOKEN, str(cm.exception))
        self.assertIn("***", str(cm.exception))

    def test_than_khong_phai_json(self):
        with self.assertRaises(nb.Loi):
            run(Fake((502, "<html>bad gateway</html>")))

    def test_tu_choi_ban_thu_va_thieu_token(self):
        for v in ("26.12.0803-beta.1", "26.12.803", "v26.12.0803", ""):
            with self.assertRaises(nb.Loi, msg=v):
                run(Fake(), version=v)
        with self.assertRaises(nb.Loi):
            run(Fake(), token="")

    def test_chuyen_huong_la_loi(self):
        with self.assertRaises(nb.Loi):
            run(Fake((302, "")))

    def test_opener_khong_theo_chuyen_huong(self):
        h = nb._KhongChuyenHuong()
        self.assertIsNone(h.redirect_request(None, None, 302, "Found", {}, "http://la.example/"))

    def test_doc_ban_ke(self):
        body = json.dumps({"products": {"tsutmylink": {"channels": {"github": {"latest": "26.12.0803"}}}}})
        self.assertEqual(nb.manifest_latest("tsutmylink", lambda _u: (200, body)), "26.12.0803")
        self.assertIsNone(nb.manifest_latest("tsudisk", lambda _u: (200, body)))
        self.assertIsNone(nb.manifest_latest("tsutmylink", lambda _u: (503, body)))
        self.assertIsNone(nb.manifest_latest("tsutmylink", lambda _u: (200, "khong-json")))

        def hong(_u):
            raise OSError("mất mạng")

        self.assertIsNone(nb.manifest_latest("tsutmylink", hong))

    def test_da_cap_nhat(self):
        self.assertTrue(nb.already_current("26.12.0803", "26.12.0803"))
        self.assertTrue(nb.already_current("26.12.0901", "26.12.0803"))
        self.assertFalse(nb.already_current("26.12.0802", "26.12.0803"))
        self.assertFalse(nb.already_current("26.9.0101", "26.12.0803"))
        self.assertFalse(nb.already_current(None, "26.12.0803"))

    def test_main_dry_run_khong_goi_mang(self):
        self.assertEqual(nb.main(["--version", V, "--dry-run"]), 0)
        self.assertEqual(nb.main(["--version", "26.12.0803-rc.1", "--dry-run"]), 1)


if __name__ == "__main__":
    unittest.main()
