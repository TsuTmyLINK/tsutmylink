//! Xuất "BẢNG THEO DÕI, ĐÔN ĐỐC THỰC HIỆN VĂN BẢN GIAO VIỆC" đúng mẫu đơn vị (ADR-0015 mục 1.1 + 2.1 điểm 4, Phase GV2).
//!
//! Bố cục mỗi trang tính (một cán bộ một trang, như mẫu): dòng 1-2 tên đơn vị (trái) + quốc hiệu, tiêu ngữ (phải); dòng 4 tên
//! bảng; dòng 5 kỳ theo dõi; dòng 6 tên cán bộ; dòng 7 tiêu đề 11 cột A-K; dữ liệu từ dòng 8; cuối trang khối chữ ký. Tệp xuất
//! NHẬP LẠI được bằng [`super::read_table`] + [`super::plan_import`] (tiêu đề dò trong 20 dòng đầu, dòng chữ ký bị bỏ).
//!
//! An toàn (T21): mọi ô văn bản ghi dạng chuỗi (không bao giờ là công thức); tên trang tính lấy từ dữ liệu người dùng được
//! làm sạch theo luật Excel.

use std::collections::HashMap;

use rust_xlsxwriter::{
    Color, ExcelDateTime, Format, FormatAlign, FormatBorder, Workbook, Worksheet, XlsxError,
};

use super::{TableError, quote_escaped};
use crate::error::{Error, Invalid, Result};
use crate::model::{CivilDate, Document, Status};
use crate::text::fold;

/// Kỳ theo dõi.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Period {
    /// Tháng `month` (1-12) năm `year`.
    Month {
        /// Năm.
        year: u16,
        /// Tháng 1-12.
        month: u8,
    },
    /// Quý `quarter` (1-4) năm `year`.
    Quarter {
        /// Năm.
        year: u16,
        /// Quý 1-4.
        quarter: u8,
    },
    /// Cả năm.
    Year {
        /// Năm.
        year: u16,
    },
}

impl Period {
    /// Ngày đầu và ngày cuối kỳ (gồm cả hai).
    pub fn bounds(self) -> Result<(CivilDate, CivilDate)> {
        let bad = || Error::invalid("period", Invalid::OutOfRange);
        let (year, first, last) = match self {
            Self::Month { year, month } if (1..=12).contains(&month) => (year, month, month),
            Self::Quarter { year, quarter } if (1..=4).contains(&quarter) => {
                (year, quarter * 3 - 2, quarter * 3)
            }
            Self::Year { year } => (year, 1, 12),
            _ => return Err(bad()),
        };
        let start = CivilDate::new(year, first, 1).map_err(|_| bad())?;
        let end = CivilDate::new(year, last, days_in_month(year, last)).map_err(|_| bad())?;
        Ok((start, end))
    }

    /// Nhãn kỳ theo dõi của mẫu: "Tháng 12 năm 2026", "Quý IV năm 2026", "Năm 2026".
    #[must_use]
    pub fn label(self) -> String {
        match self {
            Self::Month { year, month } => format!("Tháng {month} năm {year}"),
            Self::Quarter { year, quarter } => {
                let roman = ["I", "II", "III", "IV"]
                    .get(usize::from(quarter.saturating_sub(1)))
                    .copied()
                    .unwrap_or("?");
                format!("Quý {roman} năm {year}")
            }
            Self::Year { year } => format!("Năm {year}"),
        }
    }
}

const fn is_leap(y: u16) -> bool {
    (y.is_multiple_of(4) && !y.is_multiple_of(100)) || y.is_multiple_of(400)
}

const fn days_in_month(y: u16, m: u8) -> u8 {
    match m {
        2 if is_leap(y) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Số ngày từ 1970-01-01 (thuật toán ngày dân sự của H. Hinnant) - để tính khoảng cách ngày không cần thư viện thời gian.
fn day_number(d: CivilDate) -> i64 {
    let (y, m, day) = d.ymd();
    let (y, m, day) = (i64::from(y), i64::from(m), i64::from(day));
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Số ngày từ `from` tới `to` (âm nếu `to` trước `from`).
#[must_use]
pub fn days_between(from: CivilDate, to: CivilDate) -> i64 {
    day_number(to) - day_number(from)
}

/// Trần số ngày "sắp tới hạn" (tô vàng).
pub const MAX_DUE_SOON_DAYS: u16 = 30;
/// Số trang tính cán bộ tối đa; cán bộ thứ [`MAX_SHEETS`] trở đi gộp vào trang [`OTHERS_SHEET`].
pub const MAX_SHEETS: usize = 100;
/// Trang của văn bản chưa có chuyên viên xử lý.
pub const UNASSIGNED_SHEET: &str = "Chưa giao";
/// Trang gộp khi quá [`MAX_SHEETS`] cán bộ.
pub const OTHERS_SHEET: &str = "Cán bộ khác";
/// Độ dài tối đa (ký tự) của ô đầu trang/chữ ký do người dùng nhập.
pub const MAX_HEADING_CHARS: usize = 200;

/// Thông tin đầu trang + chữ ký của bảng theo dõi.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrackingOptions {
    /// Cơ quan cấp trên (dòng 1 bên trái, vd. "UBND XÃ …"); rỗng ⇒ bỏ.
    pub parent_unit: String,
    /// Tên đơn vị lập bảng (dòng 2 bên trái, vd. "VĂN PHÒNG HĐND VÀ UBND"; app lấy từ gói cấu hình).
    pub unit_name: String,
    /// Địa danh ở dòng ngày ký ("…, ngày … tháng … năm …"); rỗng ⇒ chỉ "Ngày … tháng … năm …".
    pub place: String,
    /// Chức danh người duyệt ở khối chữ ký bên phải (mẫu: "LÃNH ĐẠO VĂN PHÒNG").
    pub approver_title: String,
    /// Kỳ theo dõi.
    pub period: Period,
    /// Hôm nay (giờ địa phương - giao diện quyết định): tính "Quá hạn", tô màu, ngày ký.
    pub today: CivilDate,
    /// Văn bản còn mở có hạn trong `[hôm nay, hôm nay + due_soon_days]` được tô vàng (0..=[`MAX_DUE_SOON_DAYS`]).
    pub due_soon_days: u16,
}

/// Mức đôn đốc của một văn bản tại ngày `today` (nhóm của bảng đôn đốc, ADR-0015 mục 2.1 điểm 4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Urgency {
    /// Đã xong hoặc huỷ.
    Closed,
    /// Còn mở, hạn trước hôm nay.
    Overdue,
    /// Còn mở, hạn trong `[hôm nay, hôm nay + n]`.
    DueSoon,
    /// Còn mở, chưa có hạn.
    NoDue,
    /// Còn mở, hạn còn xa.
    OnTrack,
}

/// Văn bản còn phải xử lý.
#[must_use]
pub const fn is_open(s: Status) -> bool {
    matches!(s, Status::New | Status::InProgress)
}

/// Mức đôn đốc của `d` tại `today` với ngưỡng "sắp tới hạn" `due_soon_days` ngày.
#[must_use]
pub fn urgency(d: &Document, today: CivilDate, due_soon_days: u16) -> Urgency {
    if !is_open(d.status) {
        return Urgency::Closed;
    }
    match d.due_on {
        None => Urgency::NoDue,
        Some(due) => match days_between(today, due) {
            k if k < 0 => Urgency::Overdue,
            k if k <= i64::from(due_soon_days) => Urgency::DueSoon,
            _ => Urgency::OnTrack,
        },
    }
}

/// Văn bản thuộc kỳ theo dõi `[start, end]`: ngày giao (ngày nhận, không có thì ngày ban hành) trong kỳ; hoặc giao trước kỳ
/// (hay không ghi ngày) mà vẫn còn mở; hoặc đã xong nhưng xong từ đầu kỳ trở đi (kể cả xong SAU kỳ - suốt kỳ nó còn mở; xuất
/// lại kỳ đã qua vẫn đủ dòng). Đã xong mà không ghi ngày xong (thường do nhập từ tệp): thuộc kỳ nếu có ngày giao trước kỳ,
/// không có cả hai ngày thì không (tránh lặp ở mọi kỳ). Văn bản giao SAU kỳ không thuộc kỳ.
#[must_use]
pub fn in_period(d: &Document, start: CivilDate, end: CivilDate) -> bool {
    let assigned = d.received_on.or(d.issued_on);
    if assigned.is_some_and(|a| a > end) {
        return false;
    }
    if assigned.is_some_and(|a| a >= start) || is_open(d.status) {
        return true;
    }
    match d.done_on {
        Some(x) => x >= start,
        None => assigned.is_some(),
    }
}

/// Tiêu đề 11 cột A-K đúng mẫu (khớp bảng nhận diện khi nhập lại).
pub const HEADERS: [&str; 11] = [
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
];
const WIDTHS: [f64; 11] = [5.0, 22.0, 48.0, 18.0, 20.0, 20.0, 20.0, 12.0, 24.0, 14.0, 18.0];
const LAST_COL: u16 = 10;
/// Dòng tiêu đề bảng (0-based: dòng 7 của bảng tính).
const HEADER_ROW: u32 = 6;

/// Tình trạng tiến độ hiển thị: "Quá hạn" tính từ hạn, không lưu (ADR-0015 mục 1.1 cột J).
fn progress_label(d: &Document, today: CivilDate) -> &'static str {
    if urgency(d, today, 0) == Urgency::Overdue {
        return "Quá hạn";
    }
    super::status_label(d.status)
}

/// Ô B của mẫu: "số ký hiệu ngày dd/mm/yyyy".
fn number_cell(d: &Document) -> String {
    match (d.number.trim(), d.issued_on) {
        (n, Some(date)) if !n.is_empty() => format!("{n} ngày {}", super::date_vn(Some(date))),
        ("", Some(date)) => format!("ngày {}", super::date_vn(Some(date))),
        (n, _) => n.to_owned(),
    }
}

/// Ô đầu trang/chữ ký do người dùng nhập: bỏ ký tự điều khiển, gộp khoảng trắng, cắt ở [`MAX_HEADING_CHARS`].
pub(super) fn clean_heading(s: &str) -> String {
    let s: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(MAX_HEADING_CHARS)
        .collect()
}

/// Số ký tự tối đa của tên trang tính Excel.
const SHEET_NAME_MAX: usize = 31;

/// Tên trang tính hợp lệ với Excel từ tên cán bộ (dữ liệu người dùng): bỏ `[]:*?/\` và ký tự điều khiển/vô hình, không bắt
/// đầu/kết thúc bằng `'`, tối đa 31 ký tự, khác "History" (Excel dành riêng); rỗng ⇒ [`UNASSIGNED_SHEET`].
fn sheet_base(name: &str) -> String {
    let s: String = super::clean_sheet_name(name)
        .chars()
        .filter(|c| !matches!(c, '[' | ']' | ':' | '*' | '?' | '/' | '\\' | '…'))
        .collect();
    let s = s.trim().trim_matches('\'').trim();
    let mut s: String = s.chars().take(SHEET_NAME_MAX).collect();
    s = s.trim_end().trim_end_matches('\'').to_owned();
    if s.is_empty() {
        return UNASSIGNED_SHEET.to_owned();
    }
    if s.eq_ignore_ascii_case("history") {
        s.push_str(" (1)");
    }
    s
}

/// Tên không trùng (không phân biệt hoa thường như Excel): thêm " (2)", " (3)"… và cắt phần gốc để vừa 31 ký tự.
fn unique_sheet(base: &str, used: &mut Vec<String>) -> String {
    let key = |s: &str| s.to_lowercase();
    let mut name = base.to_owned();
    let mut n = 2_u32;
    while used.iter().any(|u| *u == key(&name)) {
        let suffix = format!(" ({n})");
        let keep = SHEET_NAME_MAX.saturating_sub(suffix.chars().count());
        let head: String = base.chars().take(keep).collect();
        name = format!("{}{suffix}", head.trim_end());
        n += 1;
    }
    used.push(key(&name));
    name
}

/// Chia văn bản theo cán bộ (giữ thứ tự gặp trong `docs`), trang sắp theo tên không dấu; "Chưa giao" và "Cán bộ khác" ở cuối.
fn group_by_assignee(docs: &[&Document]) -> Vec<(String, Vec<usize>)> {
    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, d) in docs.iter().enumerate() {
        let who = d.assignee.split_whitespace().collect::<Vec<_>>().join(" ");
        let e = groups.entry(who.clone()).or_default();
        if e.is_empty() {
            order.push(who);
        }
        e.push(i);
    }
    order.sort_by_cached_key(|n| (n.is_empty(), fold(n), n.clone()));
    let mut out: Vec<(String, Vec<usize>)> = Vec::new();
    let mut others: Vec<usize> = Vec::new();
    for who in order {
        let rows = groups.remove(&who).unwrap_or_default();
        if !who.is_empty() && out.len() >= MAX_SHEETS {
            others.extend(rows);
        } else {
            out.push((who, rows));
        }
    }
    if !others.is_empty() {
        others.sort_unstable();
        // "Chưa giao" (nếu có) đứng sau "Cán bộ khác".
        let at = out.iter().position(|(w, _)| w.is_empty()).unwrap_or(out.len());
        out.insert(at, (OTHERS_SHEET.to_owned(), others));
    }
    out
}

struct Formats {
    left_head: Format,
    left_head_bold: Format,
    right_head: Format,
    motto: Format,
    title: Format,
    period: Format,
    officer: Format,
    header: Format,
    cell: Format,
    center: Format,
    date: Format,
    sign_title: Format,
    sign_note: Format,
    sign_date: Format,
}

impl Formats {
    fn new(fill: Option<u32>) -> Self {
        let font = |f: Format| f.set_font_name("Times New Roman").set_font_size(12);
        let boxed = |f: Format| {
            let f = font(f)
                .set_border(FormatBorder::Thin)
                .set_text_wrap()
                .set_align(FormatAlign::Top);
            match fill {
                Some(c) => f.set_background_color(Color::RGB(c)),
                None => f,
            }
        };
        let center = |f: Format| f.set_align(FormatAlign::Center);
        Self {
            left_head: center(font(Format::new())),
            left_head_bold: center(font(Format::new()).set_bold()),
            right_head: center(font(Format::new()).set_bold()),
            motto: center(
                font(Format::new())
                    .set_bold()
                    .set_underline(rust_xlsxwriter::FormatUnderline::Single),
            ),
            title: center(font(Format::new()).set_bold().set_font_size(14)),
            period: center(font(Format::new()).set_italic()),
            officer: font(Format::new()).set_bold(),
            header: center(boxed(Format::new()).set_bold())
                .set_align(FormatAlign::VerticalCenter)
                .set_background_color(Color::RGB(0x00D9_E1F2)),
            cell: boxed(Format::new()),
            center: center(boxed(Format::new())),
            date: center(boxed(Format::new()).set_num_format("dd/mm/yyyy")),
            sign_title: center(font(Format::new()).set_bold()),
            sign_note: center(font(Format::new()).set_italic()),
            sign_date: center(font(Format::new()).set_italic()),
        }
    }
}

/// Tô nền theo mức đôn đốc: quá hạn đỏ nhạt, sắp tới hạn vàng nhạt.
const FILL_OVERDUE: u32 = 0x00F8_D7DA;
const FILL_DUE_SOON: u32 = 0x00FF_F3CD;

/// Xuất bảng theo dõi: lọc `docs` theo kỳ ([`in_period`]), mỗi cán bộ một trang tính. Không có văn bản nào trong kỳ ⇒ vẫn
/// tạo một trang "Chưa giao" trống (đúng mẫu để in/điền tay).
pub fn export_tracking_xlsx(docs: &[Document], opts: &TrackingOptions) -> Result<Vec<u8>> {
    if opts.due_soon_days > MAX_DUE_SOON_DAYS {
        return Err(Error::invalid("due_soon_days", Invalid::OutOfRange));
    }
    let (start, end) = opts.period.bounds()?;
    let picked: Vec<&Document> = docs.iter().filter(|d| in_period(d, start, end)).collect();
    let mut groups = group_by_assignee(&picked);
    if groups.is_empty() {
        groups.push((String::new(), Vec::new()));
    }
    let x = |_: XlsxError| Error::from(TableError::Export);
    let plain = Formats::new(None);
    let overdue = Formats::new(Some(FILL_OVERDUE));
    let soon = Formats::new(Some(FILL_DUE_SOON));
    let mut wb = Workbook::new();
    let mut used = Vec::new();
    for (who, rows) in &groups {
        let name = unique_sheet(&sheet_base(who), &mut used);
        let ws = wb.add_worksheet();
        ws.set_name(&name).map_err(x)?;
        write_heading(ws, opts, who, &plain).map_err(x)?;
        let mut r = HEADER_ROW + 1;
        for (n, &i) in rows.iter().enumerate() {
            let d = picked[i];
            let f = match urgency(d, opts.today, opts.due_soon_days) {
                Urgency::Overdue => &overdue,
                Urgency::DueSoon => &soon,
                _ => &plain,
            };
            write_row(ws, r, n + 1, d, opts.today, f)?;
            r += 1;
        }
        let last_data = r - 1;
        if rows.is_empty() {
            // Một dòng trống có kẻ ô để điền tay.
            for c in 0..=LAST_COL {
                ws.write_blank(r, c, &plain.cell).map_err(x)?;
            }
            r += 1;
        } else {
            ws.autofilter(HEADER_ROW, 0, last_data, LAST_COL).map_err(x)?;
        }
        write_signature(ws, r + 1, opts, &plain).map_err(x)?;
        ws.set_freeze_panes(HEADER_ROW + 1, 0).map_err(x)?;
        ws.set_repeat_rows(HEADER_ROW, HEADER_ROW).map_err(x)?;
        ws.set_landscape();
        ws.set_paper_size(9); // A4
        ws.set_print_fit_to_pages(1, 0);
    }
    wb.save_to_buffer().map_err(x)
}

fn write_heading(
    ws: &mut Worksheet,
    opts: &TrackingOptions,
    who: &str,
    f: &Formats,
) -> std::result::Result<(), XlsxError> {
    for (c, w) in WIDTHS.iter().enumerate() {
        ws.set_column_width(u16::try_from(c).unwrap_or(LAST_COL), *w)?;
    }
    let parent = clean_heading(&opts.parent_unit).to_uppercase();
    let unit = clean_heading(&opts.unit_name).to_uppercase();
    if !parent.is_empty() {
        ws.merge_range(0, 0, 0, 3, &parent, &f.left_head)?;
    }
    if !unit.is_empty() {
        ws.merge_range(1, 0, 1, 3, &unit, &f.left_head_bold)?;
    }
    ws.merge_range(
        0,
        5,
        0,
        LAST_COL,
        "CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM",
        &f.right_head,
    )?;
    ws.merge_range(1, 5, 1, LAST_COL, "Độc lập - Tự do - Hạnh phúc", &f.motto)?;
    ws.merge_range(
        3,
        0,
        3,
        LAST_COL,
        "BẢNG THEO DÕI, ĐÔN ĐỐC THỰC HIỆN VĂN BẢN GIAO VIỆC",
        &f.title,
    )?;
    ws.merge_range(4, 0, 4, LAST_COL, &opts.period.label(), &f.period)?;
    let officer = if who.is_empty() {
        "Văn bản chưa giao chuyên viên".to_owned()
    } else {
        format!("Chuyên viên: {}", clean_heading(who))
    };
    ws.write_string_with_format(5, 1, officer, &f.officer)?;
    for (c, h) in HEADERS.iter().enumerate() {
        ws.write_string_with_format(HEADER_ROW, u16::try_from(c).unwrap_or(0), *h, &f.header)?;
    }
    ws.set_row_height(HEADER_ROW, 45)?;
    Ok(())
}

/// Ô văn bản: luôn là chuỗi; giữ khứ hồi với giá trị vốn bắt đầu bằng `'` + ký tự công thức (như [`super::export_xlsx`]).
fn text(ws: &mut Worksheet, r: u32, c: u16, t: &str, f: &Format) -> Result<()> {
    let x = |_: XlsxError| Error::from(TableError::Export);
    if t.is_empty() {
        ws.write_blank(r, c, f).map_err(x)?;
    } else if quote_escaped(t) {
        ws.write_string_with_format(r, c, format!("'{t}"), f).map_err(x)?;
    } else {
        ws.write_string_with_format(r, c, t, f).map_err(x)?;
    }
    Ok(())
}

fn write_row(
    ws: &mut Worksheet,
    r: u32,
    serial: usize,
    d: &Document,
    today: CivilDate,
    f: &Formats,
) -> Result<()> {
    let x = |_: XlsxError| Error::from(TableError::Export);
    ws.write_number_with_format(r, 0, u32::try_from(serial).unwrap_or(u32::MAX), &f.center)
        .map_err(x)?;
    text(ws, r, 1, &number_cell(d), &f.cell)?;
    text(ws, r, 2, &d.summary, &f.cell)?;
    text(ws, r, 3, &d.leader, &f.cell)?;
    text(ws, r, 4, &d.department, &f.cell)?;
    text(ws, r, 5, &d.assignee, &f.cell)?;
    text(ws, r, 6, &d.co_departments, &f.cell)?;
    match d.due_on {
        Some(v) => {
            let (y, m, day) = v.ymd();
            let dt = ExcelDateTime::from_ymd(y, m, day).map_err(x)?;
            ws.write_datetime_with_format(r, 7, &dt, &f.date).map_err(x)?;
        }
        None => {
            ws.write_blank(r, 7, &f.date).map_err(x)?;
        }
    }
    text(ws, r, 8, &d.expected_output, &f.cell)?;
    text(ws, r, 9, progress_label(d, today), &f.center)?;
    text(ws, r, 10, &d.remark, &f.cell)?;
    Ok(())
}

fn write_signature(
    ws: &mut Worksheet,
    r: u32,
    opts: &TrackingOptions,
    f: &Formats,
) -> std::result::Result<(), XlsxError> {
    let (y, m, d) = opts.today.ymd();
    let place = clean_heading(&opts.place);
    let date = if place.is_empty() {
        format!("Ngày {d:02} tháng {m:02} năm {y}")
    } else {
        format!("{place}, ngày {d:02} tháng {m:02} năm {y}")
    };
    let approver = match clean_heading(&opts.approver_title).to_uppercase() {
        a if a.is_empty() => "LÃNH ĐẠO VĂN PHÒNG".to_owned(),
        a => a,
    };
    ws.merge_range(r, 7, r, LAST_COL, &date, &f.sign_date)?;
    ws.merge_range(r + 1, 1, r + 1, 3, "NGƯỜI LẬP BIỂU", &f.sign_title)?;
    ws.merge_range(r + 1, 7, r + 1, LAST_COL, &approver, &f.sign_title)?;
    ws.merge_range(r + 2, 1, r + 2, 3, "(Ký, ghi rõ họ tên)", &f.sign_note)?;
    ws.merge_range(r + 2, 7, r + 2, LAST_COL, "(Ký, ghi rõ họ tên)", &f.sign_note)?;
    Ok(())
}

#[cfg(test)]
mod tests;
