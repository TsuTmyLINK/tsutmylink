#!/usr/bin/env python3
r"""check-ma-goi.py - dò mã gói/định danh `tsudev` ở nơi người dùng thấy khi cài (NAMING_CONVENTION.md mục 21.4, phiếu HD-0217 -
chủ dự án 15/12/2026: mọi mã gói `tsudev` đổi thành `tsumind`, định danh hiện có đổi ở bản phát hành kế của repo).

Cách dùng:
    python3 -I check-ma-goi.py [--root THƯ_MỤC] [--bo-qua GLOB]... [--han YYYYMMDD]

Quét tệp git theo dõi (không có git ⇒ duyệt thư mục). Mỗi dòng khớp là một VI PHẠM:
  A. Manifest winget (*.yaml/*.yml có `PackageIdentifier:`): mọi dòng chứa `tsudev`.
  B. Manifest Scoop (*.json trong thư mục `bucket/`, `scoop/` hoặc có cả "version" lẫn "url"/"architecture" ở gốc): mọi dòng chứa `tsudev`.
  C. Gói APT/RPM: tệp `control` (Debian) và `*.spec` (RPM): dòng chứa `tsudev`, TRỪ dòng `Provides:`, `Replaces:`, `Conflicts:`,
     `Breaks:`, `Obsoletes:` (gói chuyển tiếp hợp lệ - mục 21.4 bảng cách đổi).
  D. `app-integrity.json`, `network-egress.json`: mọi dòng chứa `tsudev`.
  E. Lệnh cài trong README/tài liệu/website (*.md, *.mdx, *.html, *.astro, *.ts, *.tsx, *.js, *.jsx, *.mjs, *.vue, *.svelte, *.ps1, *.sh):
     dòng có lệnh cài (`winget install|upgrade`, `scoop install|bucket add`, `apt(-get) install`, `dnf|yum|zypper install`,
     `brew install|tap`, `choco install`, `irm|iwr|Invoke-RestMethod|Invoke-WebRequest ... | iex`, `curl|wget ... | sh|bash`) mà chứa
     `tsudev`. Xét từng dòng: lệnh nối dòng (`\`, backtick PowerShell) có mã gói ở dòng sau thì không bắt (chấp nhận bỏ sót).
Nhận dạng Scoop rộng có chủ ý: mọi *.json dưới thư mục tên `bucket/` hoặc `scoop/` ở bất kỳ cấp nào. Thư mục bỏ qua (logs/...) cũng
khớp ở mọi cấp (vd. `src/logs/`).
Không tính: đường `/.well-known/tsudev/` (hợp đồng vĩnh viễn, APP_INTEGRITY.md 2.1, XD-0062); dòng có `TMNC-EXCEPTION` (kèm lý do);
CHANGELOG*, thư mục logs/, docs/adr/, .standards/, migrations/, node_modules/, .git/ (lịch sử giữ nguyên văn); luật E bỏ tệp test
(thư mục test/, tests/, __tests__/, tệp *.test.*, *.spec.<đuôi mã> - dữ liệu thử, không phải lệnh người dùng thấy).
Miễn trừ theo tệp (cho JSON, `control`, nơi không đặt được chú thích cùng dòng): tệp `.standards-ma-goi-bo-qua` ở gốc repo, mỗi dòng
`<glob>  # <lý do>` (BẮT BUỘC có lý do; thiếu lý do hoặc glob chỉ gồm ký tự đại diện như `*`, `**/*` = VI PHẠM), dòng trống/chỉ chú thích bỏ qua. `--bo-qua GLOB` cộng thêm (dùng tay).
Glob so với đường dẫn tương đối (vd. `bucket/tsucwico.json`); cổng in LƯU Ý số tệp được miễn và từng glob.

--han YYYYMMDD: trước ngày này có vi phạm ⇒ mã 3 (LƯU Ý); từ ngày này ⇒ mã 1 (TRƯỢT). Ngày hôm nay chỉ ghi đè được bằng
STANDARDS_TODAY khi STANDARDS_TEST=1 (kiểm thử), không dùng để né hạn.

Mã thoát: 0 đạt, 1 có vi phạm (TRƯỢT), 2 lỗi dùng, 3 có vi phạm nhưng chưa tới --han (LƯU Ý).
"""
from __future__ import annotations

import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys
from datetime import date
from pathlib import Path, PurePosixPath

TSUDEV = re.compile(r"tsudev", re.I)
WELL_KNOWN = re.compile(r"/\.well-known/tsudev/", re.I)
CHUYEN_TIEP = re.compile(r"^\s*(Provides|Replaces|Conflicts|Breaks|Obsoletes)\s*:", re.I)
LENH_CAI = re.compile(
    r"\bwinget\s+(install|upgrade)\b|\bscoop\s+(install|bucket\s+add)\b|\bapt(-get)?\s+install\b|\b(dnf|yum|zypper)\s+install\b"
    r"|\bbrew\s+(install|tap)\b|\bchoco\s+install\b|\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b.*\|\s*iex\b|\b(curl|wget)\b.*\|\s*(sudo\s+)?(ba)?sh\b",
    re.I,
)
DUOI_E = {".md", ".mdx", ".html", ".htm", ".astro", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte", ".ps1", ".sh"}
BO_THU_MUC = ("logs/", "docs/adr/", ".standards/", "migrations/", "node_modules/", ".git/")
TOI_DA = 2_000_000
TEP_BO_QUA = ".standards-ma-goi-bo-qua"
TEST_RE = re.compile(r"(^|/)(tests?|__tests__)/|\.(test|spec)\.[A-Za-z0-9]+$")


def ds_tep(root: Path) -> list[str]:
    try:
        r = subprocess.run(["git", "-C", str(root), "ls-files", "-z"], capture_output=True, check=True)
        return [p for p in r.stdout.decode("utf-8", "replace").split("\0") if p]
    except (OSError, subprocess.CalledProcessError):
        out = []
        for d, dirs, files in os.walk(root):
            dirs[:] = [x for x in dirs if x not in {".git", "node_modules"}]
            for f in files:
                out.append(str(PurePosixPath(Path(d, f).relative_to(root).as_posix())))
        return out


def bi_bo(rel: str) -> bool:
    ten = PurePosixPath(rel).name
    if ten.upper().startswith("CHANGELOG"):
        return True
    p = "/" + rel
    return any(p.startswith("/" + t) or ("/" + t) in p for t in BO_THU_MUC)


def la_scoop(rel: str, text: str) -> bool:
    parts = PurePosixPath(rel).parts
    if any(x in ("bucket", "scoop") for x in parts[:-1]):
        return True
    try:
        d = json.loads(text)
    except ValueError:
        return False
    return isinstance(d, dict) and "version" in d and ("url" in d or "architecture" in d) and ("bin" in d or "homepage" in d)


def loai(rel: str, text: str) -> str | None:
    ten = PurePosixPath(rel).name
    duoi = PurePosixPath(rel).suffix.lower()
    if ten in ("app-integrity.json", "network-egress.json"):
        return "D"
    if duoi in (".yaml", ".yml") and re.search(r"^\s*PackageIdentifier\s*:", text, re.M):
        return "A"
    if duoi == ".json" and la_scoop(rel, text):
        return "B"
    if ten == "control" or duoi == ".spec":
        return "C"
    if duoi in DUOI_E and not TEST_RE.search(rel):
        return "E"
    return None


MO_TA = {
    "A": "manifest winget có `tsudev` - nộp ID mới `tsumind.<SanPham>`",
    "B": "manifest Scoop có `tsudev` - đổi tên/URL sang tsumind",
    "C": "gói APT/RPM có `tsudev` - gói mới `tsumind-<ten>` (Provides/Replaces/Conflicts/Obsoletes gói cũ được phép)",
    "D": "tệp khai có `tsudev`",
    "E": "lệnh cài có `tsudev` - đổi sang mã gói/tên miền tsumind",
}


def doc_bo_qua(root: Path) -> tuple[list[str], list[str]]:
    """Đọc TEP_BO_QUA: trả (danh sách glob, vi phạm do dòng thiếu lý do)."""
    f = root / TEP_BO_QUA
    if not f.is_file() or f.is_symlink():
        return [], []
    globs, loi = [], []
    try:
        noi_dung = f.read_text(encoding="utf-8", errors="replace")
    except OSError as e:
        return [], [f"{TEP_BO_QUA}: không đọc được ({e.strerror})"]
    for i, dong in enumerate(noi_dung.splitlines(), 1):
        g, _, ly_do = dong.partition("#")
        g = g.strip()
        if not g:
            continue
        if not ly_do.strip():
            loi.append(f"{TEP_BO_QUA}:{i}: miễn trừ thiếu lý do (viết `<glob>  # <lý do>`): {dong.strip()[:160]}")
            continue
        if not g.strip("*?/.[]"):
            loi.append(f"{TEP_BO_QUA}:{i}: glob quá rộng (tắt cả cổng) - ghi thư mục/tệp cụ thể: {g[:80]}")
            continue
        globs.append(g)
    return globs, loi


def quet(root: Path, bo_qua: list[str], tep: tuple[list[str], list[str]] | None = None) -> tuple[list[str], int]:
    tep_globs, vi_pham = tep if tep is not None else doc_bo_qua(root)
    vi_pham = list(vi_pham)
    bo_qua = list(bo_qua) + tep_globs
    so_bo = 0
    for rel in sorted(ds_tep(root)):
        if bi_bo(rel):
            continue
        if any(fnmatch.fnmatch(rel, g) for g in bo_qua):
            so_bo += 1
            continue
        f = root / rel
        try:
            if not f.is_file() or f.is_symlink() or f.stat().st_size > TOI_DA:
                continue
            text = f.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        if not TSUDEV.search(text):
            continue
        k = loai(rel, text)
        if k is None:
            continue
        for i, dong in enumerate(text.splitlines(), 1):
            if "TMNC-EXCEPTION" in dong:
                continue
            con = WELL_KNOWN.sub("", dong)
            if not TSUDEV.search(con):
                continue
            if k == "C" and CHUYEN_TIEP.match(dong):
                continue
            if k == "E" and not LENH_CAI.search(con):
                continue
            vi_pham.append(f"{rel}:{i}: {MO_TA[k]}: {dong.strip()[:160]}")
    return vi_pham, so_bo


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Dò mã gói tsudev (HD-0217)")
    ap.add_argument("--root", default=".")
    ap.add_argument("--bo-qua", action="append", default=[])
    ap.add_argument("--han", default="")
    try:
        a = ap.parse_args(argv)
    except SystemExit:
        return 2
    root = Path(a.root)
    if not root.is_dir():
        print(f"LỖI: --root {a.root} không phải thư mục", file=sys.stderr)
        return 2
    if a.han and not re.fullmatch(r"[0-9]{8}", a.han):
        print(f"LỖI: --han {a.han} phải dạng YYYYMMDD", file=sys.stderr)
        return 2
    hom_nay = date.today().strftime("%Y%m%d")
    st = os.environ.get("STANDARDS_TODAY", "")
    if os.environ.get("STANDARDS_TEST") == "1" and re.fullmatch(r"[0-9]{8}", st):
        hom_nay = st
    tep = doc_bo_qua(root)
    vp, so_bo = quet(root, a.bo_qua, tep)
    if so_bo:
        globs = tep[0] + a.bo_qua
        print(f"LƯU Ý {so_bo} tệp được miễn ({TEP_BO_QUA}/--bo-qua): {', '.join(globs)[:300]}")
    for v in vp:
        print(f"VI PHẠM {v}")
    if vp:
        print(f"{len(vp)} dòng còn mã gói/định danh tsudev (NAMING_CONVENTION.md mục 21.4, HD-0217)")
        return 3 if a.han and hom_nay < a.han else 1
    print("ĐẠT không còn mã gói tsudev ở manifest, tệp khai, lệnh cài")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
