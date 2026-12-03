#!/usr/bin/env python3
"""Sinh lại `nhap.xlsx` - tệp XLSX mẫu theo cấu trúc Excel (KHÔNG dùng rust_xlsxwriter của app) cho bộ so sánh
trước/sau nhập/xuất (TESTING_QUALITY.md mục 10). Dữ liệu GIẢ. Chạy: `python3 tao-nhap-xlsx.py` trong thư mục này.

Khác tệp app tự xuất ở các điểm người dùng hay gặp: chuỗi chung (sharedStrings), ngày là số sê-ri kiểu Excel với
numFmtId 14, STT là số, ô thưa (bỏ hẳn ô rỗng), một ô chuỗi nội tuyến (inlineStr), một ô số thực không định dạng ngày ở cột ngày (phải báo lỗi dòng), trang tên tiếng Việt.
Đầu ra tất định: thời điểm trong zip cố định.
"""
import datetime
import pathlib
import zipfile
from xml.sax.saxutils import escape

EPOCH = datetime.date(1899, 12, 30)


def serial(y, m, d):
    return (datetime.date(y, m, d) - EPOCH).days


HEADERS = ["STT", "Hướng", "Số, ký hiệu", "Ngày văn bản", "Ngày nhận", "Cơ quan ban hành",
           "Trích yếu", "Người thực hiện", "Bộ phận", "Hạn giải quyết", "Trạng thái", "Độ khẩn", "Ngày xong"]

# Mỗi ô: None (bỏ ô), ("s", chuỗi chung), ("d", (y, m, d)), ("n", số), ("i", chuỗi nội tuyến).
ROWS = [
    [("n", 1), ("s", "Đến"), ("s", "21/KH-MAU"), ("d", (2026, 11, 10)), ("d", (2026, 11, 11)),
     ("s", "Ban Chỉ đạo Thử nghiệm"), ("s", "Kế hoạch kiểm tra định kỳ năm 2027 & phân công"),
     ("s", "Lê Văn Mẫu"), ("s", "Văn phòng"), ("d", (2026, 12, 1)), ("s", "Đang xử lý"), ("s", "Khẩn"), None],
    [("n", 2), ("s", "Đi"), ("s", "305/UBND-KT"), ("d", (2026, 11, 12)), None,
     ("s", "Các phòng, ban <nội bộ>"), ("i", "Ô chuỗi nội tuyến: tiếng Việt có dấu ẮẰẲẴẶ ửữự"),
     None, ("s", "Kinh tế"), None, ("s", "Đã xong"), ("s", "Thường"), ("d", (2026, 11, 13))],
    [("n", 3), ("s", "Đến"), ("n", 4512), ("d", (2026, 11, 14)), ("d", (2026, 11, 14)),
     ("s", "Đơn vị Ví dụ"), ("s", "Số hiệu là số trong Excel - phải giữ nguyên chữ số"),
     None, None, ("d", (2026, 11, 30)), ("s", "Mới"), None, None],
    [("n", 4), ("s", "Đến"), ("s", "8/CV-MAU"), ("d", (2026, 11, 15)), None,
     ("s", "Đơn vị Ví dụ"), ("s", "Hạn là số thực không định dạng ngày - phải báo lỗi dòng"),
     None, None, ("n", 46000.5), ("s", "Mới"), None, None],
]


def col(i):
    return chr(ord("A") + i)


def build(out):
    strings, index = [], {}

    def sid(s):
        if s not in index:
            index[s] = len(strings)
            strings.append(s)
        return index[s]

    rows_xml = []
    all_rows = [[("s", h) for h in HEADERS]] + ROWS
    for r, row in enumerate(all_rows, start=1):
        cells = []
        for c, cell in enumerate(row):
            if cell is None:
                continue
            ref = f"{col(c)}{r}"
            kind, val = cell
            if kind == "s":
                cells.append(f'<c r="{ref}" t="s"><v>{sid(val)}</v></c>')
            elif kind == "d":
                cells.append(f'<c r="{ref}" s="1"><v>{serial(*val)}</v></c>')
            elif kind == "n":
                cells.append(f'<c r="{ref}"><v>{val}</v></c>')
            elif kind == "i":
                cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{escape(val)}</t></is></c>')
        rows_xml.append(f'<row r="{r}">{"".join(cells)}</row>')

    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    files = {
        "[Content_Types].xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            "</Types>"),
        "_rels/.rels": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f'<Relationship Id="rId1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
        "xl/workbook.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook {ns} xmlns:r="{rel}">'
            '<sheets><sheet name="Sổ đến đi 2026" sheetId="1" r:id="rId1"/></sheets></workbook>'),
        "xl/_rels/workbook.xml.rels": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f'<Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/>'
            f'<Relationship Id="rId2" Type="{rel}/sharedStrings" Target="sharedStrings.xml"/>'
            f'<Relationship Id="rId3" Type="{rel}/styles" Target="styles.xml"/></Relationships>'),
        "xl/styles.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet {ns}>'
            '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
            '<fills count="1"><fill><patternFill patternType="none"/></fill></fills>'
            '<borders count="1"><border/></borders>'
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
            "</styleSheet>"),
        "xl/worksheets/sheet1.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet {ns}>'
            f'<sheetData>{"".join(rows_xml)}</sheetData></worksheet>'),
    }
    files["xl/sharedStrings.xml"] = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst {ns} count="{len(strings)}" '
        f'uniqueCount="{len(strings)}">' + "".join(f"<si><t>{escape(s)}</t></si>" for s in strings) + "</sst>")

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name in ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels",
                     "xl/styles.xml", "xl/sharedStrings.xml", "xl/worksheets/sheet1.xml"]:
            info = zipfile.ZipInfo(name, date_time=(2026, 11, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, files[name].encode("utf-8"))


if __name__ == "__main__":
    build(pathlib.Path(__file__).with_name("nhap.xlsx"))
