#!/usr/bin/env python3
"""Mở tệp XLSX do lõi xuất bằng openpyxl và kiểm nội dung ô (PLAN GV2, tiêu chí nghiệm thu).

Tệp mẫu do test Rust `ghi_tep_mau_cho_openpyxl` ghi khi đặt `TMY_XLSX_MAU_DIR`:

    TMY_XLSX_MAU_DIR=<thư mục> cargo test -p tmylink-core --locked ghi_tep_mau_cho_openpyxl
    python3 -I scripts/kiem-xlsx-openpyxl.py <thư mục>

Mục đích: một trình đọc độc lập (không phải calamine của lõi) mở được tệp, thấy đúng mẫu, và KHÔNG ô nào là công
thức (THREAT_MODEL T21). Dữ liệu GIẢ của test, không có dữ liệu thật.
"""

from __future__ import annotations

import datetime as dt
import sys
from pathlib import Path

import openpyxl

HEADERS = [
    "STT",
    "Số, ký hiệu & Ngày tháng văn bản",
    "Trích yếu nội dung nhiệm vụ giao",
    "Lãnh đạo chỉ đạo",
    "Phòng chuyên môn chủ trì",
    "Chuyên viên trực tiếp xử lý",
    "Phòng / Đơn vị phối hợp",
    "Thời hạn hoàn thành",
    "Sản phẩm / Văn bản kết quả",
    "Tình trạng tiến độ",
    "Ghi chú",
]
FORMULA_LIKE = '=HYPERLINK("http://x.invalid")'
FILL_OVERDUE = "F8D7DA"
FILL_DUE_SOON = "FFF3CD"

loi: list[str] = []


def kiem(dk: bool, thong_bao: str) -> None:
    if not dk:
        loi.append(thong_bao)


def khong_cong_thuc(wb: openpyxl.Workbook, ten_tep: str) -> None:
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for c in row:
                kiem(c.data_type != "f", f"{ten_tep}/{ws.title}!{c.coordinate} là công thức")


def tim_dong(ws, cot: int, gia_tri: str) -> int | None:
    for r in range(1, ws.max_row + 1):
        if ws.cell(r, cot).value == gia_tri:
            return r
    return None


def mau_nen(c) -> str:
    rgb = c.fill.fgColor.rgb if c.fill is not None and c.fill.fgColor is not None else None
    return rgb[-6:].upper() if isinstance(rgb, str) else ""


def kiem_bang_theo_doi(p: Path) -> None:
    ten = p.name
    wb = openpyxl.load_workbook(p)
    khong_cong_thuc(wb, ten)
    kiem(wb.sheetnames == ["An C", "Trần B", "Chưa giao"], f"{ten}: trang tính {wb.sheetnames}")
    for ws in wb.worksheets:
        t = f"{ten}/{ws.title}"
        kiem(ws["A1"].value == "UBND XÃ MẪU", f"{t}: A1 {ws['A1'].value!r}")
        kiem(ws["A2"].value == "VĂN PHÒNG HĐND VÀ UBND", f"{t}: A2 {ws['A2'].value!r}")
        kiem(ws["F1"].value == "CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM", f"{t}: F1 quốc hiệu")
        kiem(ws["F2"].value == "Độc lập - Tự do - Hạnh phúc", f"{t}: F2 tiêu ngữ")
        kiem(ws["A4"].value == "BẢNG THEO DÕI, ĐÔN ĐỐC THỰC HIỆN VĂN BẢN GIAO VIỆC", f"{t}: A4 tên bảng")
        kiem("12" in str(ws["A5"].value) and "2026" in str(ws["A5"].value), f"{t}: A5 kỳ {ws['A5'].value!r}")
        kiem([ws.cell(7, c).value for c in range(1, 12)] == HEADERS, f"{t}: dòng tiêu đề 7")
        kiem(ws.freeze_panes == "A8", f"{t}: cố định tiêu đề {ws.freeze_panes!r}")
        kiem(ws.page_setup.orientation == "landscape", f"{t}: khổ ngang")
        kiem(str(ws.page_setup.paperSize) == "9", f"{t}: khổ A4 {ws.page_setup.paperSize!r}")
        kiem("7" in str(ws.print_title_rows), f"{t}: lặp dòng tiêu đề khi in {ws.print_title_rows!r}")
        kiem(tim_dong(ws, 2, "NGƯỜI LẬP BIỂU") is not None, f"{t}: thiếu NGƯỜI LẬP BIỂU")
        kiem(tim_dong(ws, 8, "LÃNH ĐẠO VĂN PHÒNG") is not None, f"{t}: thiếu chức danh người duyệt")
        kiem(tim_dong(ws, 8, "Xã Mẫu, ngày 16 tháng 12 năm 2026") is not None, f"{t}: thiếu dòng ngày ký")

    if "Trần B" not in wb.sheetnames or "Chưa giao" not in wb.sheetnames:
        return
    ws = wb["Trần B"]
    r = tim_dong(ws, 3, "Rà soát kinh phí năm 2026")
    kiem(r is not None, "Trần B: thiếu văn bản quá hạn")
    if r is not None:
        kiem(ws.cell(r, 2).value == "13725/STC-NSX ngày 04/12/2026", f"Trần B: ô B {ws.cell(r, 2).value!r}")
        kiem(ws.cell(r, 4).value == "Phó Chủ tịch Lê D", "Trần B: lãnh đạo chỉ đạo")
        kiem(ws.cell(r, 8).value == dt.datetime(2026, 12, 10), f"Trần B: hạn {ws.cell(r, 8).value!r}")
        kiem(ws.cell(r, 8).is_date, "Trần B: hạn phải là ô ngày")
        kiem(ws.cell(r, 10).value == "Quá hạn", f"Trần B: tiến độ {ws.cell(r, 10).value!r}")
        kiem(mau_nen(ws.cell(r, 3)) == FILL_OVERDUE, f"Trần B: nền quá hạn {mau_nen(ws.cell(r, 3))!r}")
    r = tim_dong(ws, 3, FORMULA_LIKE)
    kiem(r is not None, "Trần B: chuỗi giống công thức phải giữ nguyên là chuỗi")
    if r is not None:
        kiem(ws.cell(r, 3).data_type == "s", "Trần B: ô giống công thức phải là chuỗi")
        kiem(mau_nen(ws.cell(r, 3)) == FILL_DUE_SOON, f"Trần B: nền sắp hạn {mau_nen(ws.cell(r, 3))!r}")

    ws = wb["Chưa giao"]
    kiem(ws["B6"].value == "Văn bản chưa giao chuyên viên", f"Chưa giao: B6 {ws['B6'].value!r}")
    kiem(tim_dong(ws, 3, "Chưa giao ai") is not None, "Chưa giao: thiếu văn bản")


def kiem_so_van_ban(p: Path) -> None:
    ten = p.name
    wb = openpyxl.load_workbook(p)
    khong_cong_thuc(wb, ten)
    kiem(wb.sheetnames == ["Sổ văn bản"], f"{ten}: trang tính {wb.sheetnames}")
    if "Sổ văn bản" not in wb.sheetnames:
        return
    ws = wb["Sổ văn bản"]
    kiem(ws.freeze_panes == "A2", f"{ten}: cố định tiêu đề {ws.freeze_panes!r}")
    kiem(ws.max_row == 6, f"{ten}: 5 văn bản + tiêu đề, có {ws.max_row} dòng")
    o = [c for row in ws.iter_rows() for c in row if c.value == FORMULA_LIKE]
    kiem(len(o) == 1 and o[0].data_type == "s", f"{ten}: chuỗi giống công thức phải là chuỗi")


def main() -> int:
    if len(sys.argv) != 2:
        print("Cách dùng: kiem-xlsx-openpyxl.py <thư mục tệp mẫu>", file=sys.stderr)
        return 2
    d = Path(sys.argv[1])
    for ten, ham in (("bang-theo-doi.xlsx", kiem_bang_theo_doi), ("so-van-ban.xlsx", kiem_so_van_ban)):
        p = d / ten
        if not p.is_file():
            loi.append(f"thiếu {p}")
            continue
        ham(p)
    if loi:
        print("XLSX xuất KHÔNG đạt khi mở bằng openpyxl:", file=sys.stderr)
        for x in loi:
            print(f"  - {x}", file=sys.stderr)
        return 1
    print(f"XLSX xuất đạt (openpyxl {openpyxl.__version__}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
