#!/usr/bin/env python3
"""Cổng tên sản phẩm (ADR-0027): tên hiển thị là "Tmy LINK". Tên cũ "Tsu Tmy LINK" chỉ được còn ở nơi giữ có lý do.

    python3 scripts/kiem-ten-san-pham.py          # mã thoát 1 nếu tên cũ xuất hiện ngoài danh sách giữ

Không đọc được chữ trong ảnh (ảnh chuẩn, ảnh website): đổi tên thì phải sinh lại ảnh.
"""

import re
import subprocess
import sys

TEN_CU = "Tsu Tmy LINK"

# Cả tệp hoặc thư mục giữ nguyên, kèm lý do.
GIU = {
    ".standards/": "bản sao chỉ đọc của bộ quy ước",
    "logs/": "nhật ký, phiếu: lịch sử",
    "docs/adr/": "quyết định đã chốt giữ nguyên văn; ADR-0027 nói về chính tên cũ",
    "docs/PLAN.md": "lịch sử các Phase",
    "docs/HUONG_DAN_": "hướng dẫn một lần đã làm xong",
    "crates/tmylink-core/migrations/": "migration đã phát hành không sửa",
    "packs/an-giang-nui-cam": "nguồn của gói mẫu đã ký, sửa là lệch chữ ký",
    "scripts/tao-keystore-android.sh": "tên trong chứng thư ký APK đã phát hành",
    "scripts/kiem-ten-san-pham.py": "chính cổng này",
}

# Dòng được giữ: đường dẫn trên máy người dùng, ProductName (quyết định thư mục dữ liệu), dòng có dấu `ten-cu`.
# ProductName chỉ được giữ ở nơi khai và nơi mô tả nó; bộ cài phải mang tên mới.
TEP_PRODUCT_NAME = ("apps/tmylink/windows/runner/Runner.rc", "docs/")
DONG_GIU = re.compile(
    r"TsuMIND[\\/]+Tsu Tmy LINK|Programs[\\/]+Tsu Tmy LINK|AppData\\Local\\Tsu Tmy LINK|'TsuMIND', 'Tsu Tmy LINK'|ten-cu"
)


def duoc_giu(tep: str, dong: str) -> bool:
    if "ProductName" in dong and tep.startswith(TEP_PRODUCT_NAME):
        return True
    return any(tep.startswith(g) for g in GIU) or DONG_GIU.search(dong) is not None


def main() -> int:
    r = subprocess.run(["git", "grep", "-n", "-I", "-z", TEN_CU], capture_output=True, text=True, check=False)
    if r.returncode > 1:
        print(r.stderr, file=sys.stderr)
        return 2
    sai = []
    for d in r.stdout.splitlines():
        tep, so, dong = d.split("\0", 2)
        if not duoc_giu(tep, dong):
            sai.append(f"{tep}:{so}: {dong.strip()[:160]}")
    if sai:
        print(f'Tên cũ "{TEN_CU}" còn ở {len(sai)} dòng (tên hiển thị là "Tmy LINK", ADR-0027):')
        print("\n".join(sai))
        return 1
    print("Tên sản phẩm: đạt.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
