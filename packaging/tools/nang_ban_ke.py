#!/usr/bin/env python3
"""Nâng `latest` kênh `github` của Tsu Tmy LINK trên bản kê phiên bản chung tsumind.com (VK-0001, phiếu WEB-0012 mục 6).

    TSU_VERSIONS_TOKEN=... python3 -I packaging/tools/nang_ban_ke.py --version 26.12.0803 [--retries 3] [--retry-delay 120] [--dry-run]

Chuẩn: APP_INTEGRITY.md 2.1 + 8.1, PACKAGING.md 9, ADR-0012 mục 12 của bộ quy ước. Mẫu: `tsudisk` packaging/tools/raise-latest.mjs.

- Chỉ kênh `github`: mọi bản Windows (bộ cài, portable - cả khi cài qua Scoop/winget) và APK đều dựng với `TMY_CHANNEL=github`
  (release.yml); `msstore`/`play` do cửa hàng tự cập nhật. Bản kê không có `platforms` ⇒ `latest` cấp kênh áp cho cả `windows` lẫn
  `android` (integrity.rs `decide`) - đúng vì hai nền tảng phát hành CÙNG MỘT Release.
- Chốt chặn ở máy chủ: máy chủ tự GET trang Release `v<bản>` - Release còn NHÁP (404) ⇒ 409 `download_unverified`, KHÔNG nâng. Vì vậy
  chỉ gọi SAU khi chủ dự án công bố Release (workflow kenh-phat-hanh.yml, sự kiện `release: published`).
- Kết quả: 2xx = đã nâng; 409 `version_not_newer` = đã nâng từ trước (xong, chạy lại an toàn); 409 `download_unverified` = thử lại;
  còn lại ⇒ mã thoát 1 (job đỏ).
- KHÔNG BAO GIỜ in token: mọi dòng in ra đều qua `redact`. Chỉ dùng thư viện chuẩn.
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request
from typing import Callable

ROOT = pathlib.Path(__file__).resolve().parents[2]
ENDPOINT = "https://tsumind.com/api/versions/raise"
CHANNEL = "github"
VERSION_RE = re.compile(r"^[0-9]{2}\.[1-9][0-9]?\.[0-3][0-9][0-9]{2}$")  # bản ổn định YY.M.DDNN - bản thử không lên bản kê
# Trường đọc từ packaging/package.json được kiểm khuôn TRƯỚC khi ghép URL gọi mạng (tệp trong repo nhưng vẫn kiểm).
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,39}$")
REPO_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$")
USER_AGENT = "tsutmylink-nang-ban-ke"
TIMEOUT_S = 60


class Loi(Exception):
    """Lỗi đã qua `redact` - in được."""


def redactor(secret: str) -> Callable[[object], str]:
    return lambda s: str(s).replace(secret, "***") if secret and len(secret) >= 8 else str(s)


def load_package(path: pathlib.Path = ROOT / "packaging" / "package.json") -> tuple[str, str]:
    """(tên sản phẩm trên bản kê, repo Release) - đã kiểm khuôn."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    name = raw.get("name")
    repo = (raw.get("release") or {}).get("repo")
    if not isinstance(name, str) or not NAME_RE.match(name):
        raise Loi("package.json: name sai khuôn")
    if not isinstance(repo, str) or not REPO_RE.match(repo):
        raise Loi("package.json: release.repo sai khuôn")
    return name, repo


def release_url(repo: str, version: str) -> str:
    return f"https://github.com/{repo}/releases/tag/v{version}"


def endpoint(name: str) -> str:
    return f"{ENDPOINT}/{name}/{CHANNEL}"


Post = Callable[[str, dict[str, str], bytes], "tuple[int, str]"]


def http_post(url: str, headers: dict[str, str], body: bytes) -> tuple[int, str]:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:  # noqa: S310 - URL hằng số https
            return r.status, r.read(4096).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(4096).decode("utf-8", "replace")


def raise_latest(
    *,
    name: str,
    repo: str,
    version: str,
    token: str,
    post: Post = http_post,
    retries: int = 3,
    retry_delay_s: float = 120,
    sleep: Callable[[float], None] = time.sleep,
    log: Callable[[str], None] = lambda _m: None,
) -> tuple[str, str]:
    """POST nâng `latest`. Trả ('raised'|'already', chi tiết); lỗi ⇒ `Loi` (sau khi hết lượt thử lại)."""
    if not VERSION_RE.match(version):
        raise Loi(f"phiên bản sai khuôn YY.M.DDNN (chỉ bản ổn định): {version}")
    if not token:
        raise Loi("thiếu TSU_VERSIONS_TOKEN")
    redact = redactor(token)
    url = endpoint(name)
    body = json.dumps({"latest": version, "url": release_url(repo, version)}).encode()
    headers = {"x-versions-token": token, "content-type": "application/json", "user-agent": USER_AGENT}
    attempt = 0
    while True:
        status, text = post(url, headers, body)
        try:
            data = json.loads(text) if text else {}
        except ValueError:
            data = {}
        if not isinstance(data, dict):
            data = {}
        if 200 <= status < 300:
            return "raised", redact(f"{CHANNEL} -> {version}")
        if status == 409 and data.get("error") == "version_not_newer":
            return "already", redact(f"{CHANNEL} đang ở {data.get('current', '?')} (>= {version})")
        msg = redact(f"POST {url} -> {status} {text[:300]}")
        if status == 409 and data.get("error") == "download_unverified" and attempt < retries:
            attempt += 1
            log(f"{msg} - thử lại sau {round(retry_delay_s)} giây ({attempt}/{retries})")
            sleep(retry_delay_s)
            continue
        raise Loi(msg)


def main(argv: list[str] | None = None) -> int:
    token = os.environ.get("TSU_VERSIONS_TOKEN", "")
    redact = redactor(token)

    def say(m: str) -> None:
        print(f"[nang-ban-ke] {redact(m)}", flush=True)

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--version", required=True)
    ap.add_argument("--retries", type=int, default=3)
    ap.add_argument("--retry-delay", type=float, default=120)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    try:
        if not VERSION_RE.match(a.version):
            raise Loi(f"--version phải theo khuôn YY.M.DDNN (bản ổn định): {a.version}")
        name, repo = load_package()
        say(f"{name}/{CHANNEL} {a.version} url={release_url(repo, a.version)}")
        if a.dry_run:
            say("dry-run - không gọi máy chủ")
            return 0
        status, detail = raise_latest(
            name=name, repo=repo, version=a.version, token=token,
            retries=a.retries, retry_delay_s=a.retry_delay, log=say,
        )
        say(f"{'đã nâng' if status == 'raised' else 'đã nâng từ trước'}: {detail}")
        return 0
    except (Loi, OSError, ValueError) as e:
        print(f"[nang-ban-ke] lỗi: {redact(e)}", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    sys.exit(main())
