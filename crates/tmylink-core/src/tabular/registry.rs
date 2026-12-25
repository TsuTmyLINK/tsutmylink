//! Xuất sổ đăng ký văn bản đến, đi theo Phụ lục IV Nghị định 30/2020/NĐ-CP (ADR-0025, Phase VB3).
//!
//! Hai trang tính: "Bìa" (bìa và trang đầu) và "Nội dung đăng ký" (10 cột đúng tên, đúng thứ tự của mẫu). Cột app không giữ dữ liệu
//! (số đến, người ký, ký nhận...) để TRỐNG cho người ghi tay, không tự điền.
//!
//! An toàn (T21): mọi ô văn bản ghi dạng chuỗi, không bao giờ là công thức.

use rust_xlsxwriter::{ExcelDateTime, Format, FormatAlign, FormatBorder, Workbook, Worksheet, XlsxError};

use super::tracking::clean_heading;
use super::{MAX_ROWS, TableError};
use crate::error::{Error, Invalid, Result};
use crate::model::{CivilDate, Direction};
use crate::text::fold;

/// Một văn bản trong sổ.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RegistryEntry {
    /// Số, ký hiệu.
    pub number: String,
    /// Ngày tháng văn bản.
    pub issued_on: Option<CivilDate>,
    /// Ngày đến (chỉ sổ đến).
    pub received_on: Option<CivilDate>,
    /// Sổ đến: tác giả (cơ quan ban hành). Sổ đi: nơi nhận.
    pub party: String,
    /// Tên loại và trích yếu nội dung.
    pub summary: String,
    /// Đơn vị hoặc người nhận (chỉ sổ đến).
    pub receiver: String,
    /// Ghi chú.
    pub remark: String,
}

/// Thông tin bìa.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegistryOptions {
    /// Sổ đến hay sổ đi.
    pub direction: Direction,
    /// Tên cơ quan chủ quản trực tiếp; rỗng ⇒ dòng chấm để ghi tay.
    pub parent_unit: String,
    /// Tên cơ quan/đơn vị; rỗng ⇒ dòng chấm.
    pub unit_name: String,
    /// Ngày đầu khoảng; `None` ⇒ ngày sớm nhất trong sổ.
    pub from: Option<CivilDate>,
    /// Ngày cuối khoảng; `None` ⇒ ngày muộn nhất trong sổ.
    pub to: Option<CivilDate>,
}

/// Tên trang bìa.
pub const COVER_SHEET: &str = "Bìa";
/// Tên trang nội dung.
pub const CONTENT_SHEET: &str = "Nội dung đăng ký";

/// 10 cột sổ đến (Phụ lục IV mục VI).
pub const INCOMING_HEADERS: [&str; 10] = [
    "Ngày đến",
    "Số đến",
    "Tác giả",
    "Số, ký hiệu văn bản",
    "Ngày tháng văn bản",
    "Tên loại và trích yếu nội dung văn bản",
    "Đơn vị hoặc người nhận",
    "Ngày chuyển",
    "Ký nhận",
    "Ghi chú",
];
/// 10 cột sổ đi (Phụ lục IV mục I).
pub const OUTGOING_HEADERS: [&str; 10] = [
    "Số, ký hiệu văn bản",
    "Ngày tháng văn bản",
    "Tên loại và trích yếu nội dung văn bản",
    "Người ký",
    "Nơi nhận văn bản",
    "Đơn vị, người nhận bản lưu",
    "Số lượng bản",
    "Ngày chuyển",
    "Ký nhận",
    "Ghi chú",
];
pub(super) const INCOMING_WIDTHS: [f64; 10] = [11.0, 7.0, 22.0, 17.0, 11.0, 48.0, 22.0, 11.0, 12.0, 18.0];
pub(super) const OUTGOING_WIDTHS: [f64; 10] = [17.0, 11.0, 48.0, 16.0, 26.0, 18.0, 8.0, 11.0, 12.0, 18.0];

/// Ngày dùng để xếp và lọc: sổ đến theo ngày đến, sổ đi theo ngày văn bản.
#[must_use]
pub const fn registry_date(e: &RegistryEntry, direction: Direction) -> Option<CivilDate> {
    match direction {
        Direction::Incoming => e.received_on,
        Direction::Outgoing => e.issued_on,
    }
}

/// Giá trị một ô.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RegistryCell<'a> {
    /// Chữ (rỗng ⇒ để trống).
    Text(&'a str),
    /// Ngày.
    Date(Option<CivilDate>),
    /// Để trống cho người ghi tay.
    Blank,
}

/// 10 ô của một văn bản, theo thứ tự cột của mẫu.
#[must_use]
pub fn registry_cells(e: &RegistryEntry, direction: Direction) -> [RegistryCell<'_>; 10] {
    use RegistryCell::{Blank, Date, Text};
    match direction {
        Direction::Incoming => [
            Date(e.received_on),
            Blank,
            Text(&e.party),
            Text(&e.number),
            Date(e.issued_on),
            Text(&e.summary),
            Text(&e.receiver),
            Blank,
            Blank,
            Text(&e.remark),
        ],
        Direction::Outgoing => [
            Text(&e.number),
            Date(e.issued_on),
            Text(&e.summary),
            Blank,
            Text(&e.party),
            Blank,
            Blank,
            Blank,
            Blank,
            Text(&e.remark),
        ],
    }
}

/// Số đứng đầu số ký hiệu (`99/BC` ⇒ 99); không có ⇒ xếp sau mọi số.
fn leading_number(s: &str) -> u64 {
    let digits: String = s.trim_start().chars().take_while(char::is_ascii_digit).collect();
    digits.parse().unwrap_or(u64::MAX)
}

/// Sắp theo ngày tăng dần (thiếu ngày ở cuối), cùng ngày theo số rồi tới chữ của số ký hiệu.
pub(super) fn sorted(entries: &[RegistryEntry], direction: Direction) -> Vec<&RegistryEntry> {
    let mut v: Vec<&RegistryEntry> = entries.iter().collect();
    v.sort_by_cached_key(|e| {
        let d = registry_date(e, direction);
        (
            d.is_none(),
            d,
            leading_number(&e.number),
            fold(&e.number),
            e.number.clone(),
        )
    });
    v
}

const DOTS: &str = "................";

/// Xuất sổ đăng ký `.xlsx`. Không có văn bản nào ⇒ vẫn có một dòng trống kẻ ô để ghi tay.
pub fn export_registry_xlsx(entries: &[RegistryEntry], opts: &RegistryOptions) -> Result<Vec<u8>> {
    if entries.len() > MAX_ROWS {
        return Err(Error::invalid("entries", Invalid::OutOfRange));
    }
    let x = |_: XlsxError| Error::from(TableError::Export);
    let rows = sorted(entries, opts.direction);
    let mut wb = Workbook::new();
    write_cover(wb.add_worksheet(), &rows, opts).map_err(x)?;
    write_content(wb.add_worksheet(), &rows, opts).map_err(x)?;
    wb.save_to_buffer().map_err(x)
}

fn font(size: u32) -> Format {
    Format::new().set_font_name("Times New Roman").set_font_size(size)
}

/// Các dòng của bìa: chữ, cỡ, đậm, nghiêng.
pub(super) fn cover_lines(
    rows: &[&RegistryEntry],
    opts: &RegistryOptions,
) -> Vec<(u32, String, u32, bool, bool)> {
    let dates = || rows.iter().filter_map(|e| registry_date(e, opts.direction));
    let from = opts.from.or_else(|| dates().min());
    let to = opts.to.or_else(|| dates().max());
    let day = |d: Option<CivilDate>| d.map_or_else(|| DOTS.to_owned(), |d| super::date_vn(Some(d)));
    // Sổ đóng theo năm; khoảng qua hai năm thì để người ghi.
    let year = match (from, to) {
        (Some(a), Some(b)) if a.ymd().0 == b.ymd().0 => a.ymd().0.to_string(),
        _ => DOTS.to_owned(),
    };
    let name = |s: &str| {
        let s = clean_heading(s).to_uppercase();
        if s.is_empty() { DOTS.repeat(3) } else { s }
    };
    let title = match opts.direction {
        Direction::Incoming => "SỔ ĐĂNG KÝ VĂN BẢN ĐẾN",
        Direction::Outgoing => "SỔ ĐĂNG KÝ VĂN BẢN ĐI",
    };
    vec![
        (1, name(&opts.parent_unit), 13, false, false),
        (2, name(&opts.unit_name), 13, true, false),
        (8, title.to_owned(), 22, true, false),
        (11, format!("Năm: {year}"), 14, false, true),
        (
            13,
            format!("Từ ngày {} đến ngày {}", day(from), day(to)),
            14,
            false,
            true,
        ),
        (14, format!("Từ số {DOTS} đến số {DOTS}"), 14, false, true),
        (22, "Quyển số: ........".to_owned(), 13, true, false),
    ]
}

fn write_cover(
    ws: &mut Worksheet,
    rows: &[&RegistryEntry],
    opts: &RegistryOptions,
) -> std::result::Result<(), XlsxError> {
    ws.set_name(COVER_SHEET)?;
    ws.set_column_width(0, 110.0)?;
    for (r, text, size, bold, italic) in cover_lines(rows, opts) {
        let mut f = font(size)
            .set_align(FormatAlign::Center)
            .set_align(FormatAlign::VerticalCenter)
            .set_text_wrap();
        if bold {
            f = f.set_bold();
        }
        if italic {
            f = f.set_italic();
        }
        ws.write_string_with_format(r, 0, text, &f)?;
    }
    page_setup(ws);
    ws.set_print_center_horizontally(true);
    ws.set_print_center_vertically(true);
    Ok(())
}

fn page_setup(ws: &mut Worksheet) {
    ws.set_landscape();
    ws.set_paper_size(9); // A4
    ws.set_print_fit_to_pages(1, 0);
}

fn write_content(
    ws: &mut Worksheet,
    rows: &[&RegistryEntry],
    opts: &RegistryOptions,
) -> std::result::Result<(), XlsxError> {
    let (headers, widths) = match opts.direction {
        Direction::Incoming => (INCOMING_HEADERS, INCOMING_WIDTHS),
        Direction::Outgoing => (OUTGOING_HEADERS, OUTGOING_WIDTHS),
    };
    let boxed = || {
        font(12)
            .set_border(FormatBorder::Thin)
            .set_text_wrap()
            .set_align(FormatAlign::Top)
    };
    let head = font(12)
        .set_border(FormatBorder::Thin)
        .set_text_wrap()
        .set_bold()
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter);
    let index = boxed().set_align(FormatAlign::Center);
    let cell = boxed();
    let date = boxed()
        .set_align(FormatAlign::Center)
        .set_num_format("dd/mm/yyyy");
    ws.set_name(CONTENT_SHEET)?;
    for (c, (h, w)) in (0_u16..).zip(headers.iter().zip(widths)) {
        ws.set_column_width(c, w)?;
        ws.write_string_with_format(0, c, *h, &head)?;
        ws.write_string_with_format(1, c, format!("({})", c + 1), &index)?;
    }
    if rows.is_empty() {
        for c in 0..10 {
            ws.write_blank(2, c, &cell)?;
        }
    }
    for (r, e) in (2_u32..).zip(rows) {
        for (c, v) in (0_u16..).zip(registry_cells(e, opts.direction)) {
            match v {
                RegistryCell::Date(Some(d)) => {
                    let (y, m, day) = d.ymd();
                    let d = ExcelDateTime::from_ymd(y, m, day)?;
                    ws.write_datetime_with_format(r, c, &d, &date)?;
                }
                RegistryCell::Text(t) if !t.is_empty() => {
                    ws.write_string_with_format(r, c, t, &cell)?;
                }
                _ => {
                    ws.write_blank(r, c, &cell)?;
                }
            }
        }
    }
    page_setup(ws);
    ws.set_repeat_rows(0, 1)?;
    ws.set_freeze_panes(2, 0)?;
    ws.set_footer("&CTrang &P/&N");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use calamine::{Data, Reader, Xlsx, open_workbook_from_rs};
    use std::io::Cursor;

    fn day(y: u16, m: u8, d: u8) -> CivilDate {
        CivilDate::new(y, m, d).unwrap()
    }

    fn entry(number: &str, received: Option<CivilDate>) -> RegistryEntry {
        RegistryEntry {
            number: number.into(),
            issued_on: Some(day(2026, 11, 1)),
            received_on: received,
            party: "Sở Tài chính".into(),
            summary: "Công văn về dự toán".into(),
            receiver: "Tài chính - Kế toán, Nguyễn Văn A".into(),
            remark: String::new(),
        }
    }

    fn opts(direction: Direction) -> RegistryOptions {
        RegistryOptions {
            direction,
            parent_unit: String::new(),
            unit_name: "UBND xã Giả Lập".into(),
            from: Some(day(2026, 11, 1)),
            to: Some(day(2026, 11, 30)),
        }
    }

    type Book = Xlsx<Cursor<Vec<u8>>>;

    fn open(entries: &[RegistryEntry], o: &RegistryOptions) -> Book {
        open_workbook_from_rs(Cursor::new(export_registry_xlsx(entries, o).unwrap())).unwrap()
    }

    fn at(b: &mut Book, sheet: &str, r: u32, c: u32) -> Data {
        b.worksheet_range(sheet)
            .unwrap()
            .get_value((r, c))
            .cloned()
            .unwrap_or(Data::Empty)
    }

    fn text(b: &mut Book, sheet: &str, r: u32, c: u32) -> String {
        match at(b, sheet, r, c) {
            Data::DateTime(d) => {
                let (y, m, day, ..) = d.to_ymd_hms_milli();
                format!("{y:04}-{m:02}-{day:02}")
            }
            v => v.to_string(),
        }
    }

    fn row(b: &mut Book, r: u32) -> Vec<String> {
        (0..10).map(|c| text(b, CONTENT_SHEET, r, c)).collect()
    }

    #[test]
    fn so_den_dung_cot_dung_thu_tu_mau() {
        let e = [
            entry("9/B", Some(day(2026, 11, 20))),
            entry("10/A", Some(day(2026, 11, 3))),
            entry("2/A", Some(day(2026, 11, 3))),
            entry("KHONG-NGAY", None),
        ];
        let mut b = open(&e, &opts(Direction::Incoming));
        assert_eq!(b.sheet_names(), [COVER_SHEET, CONTENT_SHEET]);
        assert_eq!(row(&mut b, 0), INCOMING_HEADERS);
        assert_eq!(row(&mut b, 1)[9], "(10)");
        assert_eq!(
            row(&mut b, 2),
            [
                "2026-11-03",
                "",
                "Sở Tài chính",
                "2/A",
                "2026-11-01",
                "Công văn về dự toán",
                "Tài chính - Kế toán, Nguyễn Văn A",
                "",
                "",
                ""
            ],
            "số đến, ngày chuyển, ký nhận để trống"
        );
        let so: Vec<String> = (2..6).map(|r| text(&mut b, CONTENT_SHEET, r, 3)).collect();
        assert_eq!(so, ["2/A", "10/A", "9/B", "KHONG-NGAY"]);
    }

    #[test]
    fn so_di_dung_cot() {
        let mut e = entry("7/BC", None);
        e.remark = "Gửi trước bản mềm".into();
        let mut b = open(&[e], &opts(Direction::Outgoing));
        assert_eq!(row(&mut b, 0), OUTGOING_HEADERS);
        assert_eq!(
            row(&mut b, 2),
            [
                "7/BC",
                "2026-11-01",
                "Công văn về dự toán",
                "",
                "Sở Tài chính",
                "",
                "",
                "",
                "",
                "Gửi trước bản mềm"
            ]
        );
    }

    #[test]
    fn bia_theo_mau_va_cho_trong_de_ghi_tay() {
        let mut b = open(&[], &opts(Direction::Incoming));
        let bia = |b: &mut Book, r| text(b, COVER_SHEET, r, 0);
        assert!(bia(&mut b, 1).starts_with("...."), "chưa biết cơ quan chủ quản");
        assert_eq!(bia(&mut b, 2), "UBND XÃ GIẢ LẬP");
        assert_eq!(bia(&mut b, 8), "SỔ ĐĂNG KÝ VĂN BẢN ĐẾN");
        assert_eq!(bia(&mut b, 11), "Năm: 2026");
        assert_eq!(bia(&mut b, 13), "Từ ngày 01/11/2026 đến ngày 30/11/2026");
        assert!(bia(&mut b, 14).starts_with("Từ số ...."));
        // Không khai khoảng: lấy từ văn bản; qua hai năm ⇒ không đoán năm.
        let mut o = opts(Direction::Outgoing);
        (o.from, o.to) = (None, None);
        let mut cu = entry("1", None);
        cu.issued_on = Some(day(2025, 12, 30));
        let mut b = open(&[entry("2", None), cu], &o);
        assert_eq!(bia(&mut b, 8), "SỔ ĐĂNG KÝ VĂN BẢN ĐI");
        assert!(bia(&mut b, 11).starts_with("Năm: ...."));
        assert_eq!(bia(&mut b, 13), "Từ ngày 30/12/2025 đến ngày 01/11/2026");
    }

    #[test]
    fn chu_giong_cong_thuc_van_la_chuoi() {
        let mut e = entry("=1+1", Some(day(2026, 11, 3)));
        e.party = "@SUM(A1)".into();
        e.summary = "+cmd|' /C calc'!A0".into();
        e.remark = "=HYPERLINK(\"http://x\")".into();
        for d in [Direction::Incoming, Direction::Outgoing] {
            let mut o = opts(d);
            o.unit_name = "=2+2".into();
            let mut b = open(std::slice::from_ref(&e), &o);
            for s in [COVER_SHEET, CONTENT_SHEET] {
                assert!(b.worksheet_formula(s).unwrap().used_cells().next().is_none());
            }
            let r = row(&mut b, 2);
            for v in [&e.number, &e.party, &e.summary, &e.remark] {
                assert!(r.contains(v), "{v}");
            }
            assert!(matches!(at(&mut b, COVER_SHEET, 2, 0), Data::String(_)));
        }
    }

    #[test]
    fn qua_nhieu_dong_thi_tu_choi() {
        let e = vec![RegistryEntry::default(); MAX_ROWS + 1];
        assert!(export_registry_xlsx(&e, &opts(Direction::Incoming)).is_err());
    }
}
