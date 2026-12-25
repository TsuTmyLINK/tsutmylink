//! Nhập/xuất sổ văn bản CSV/XLSX (P5, THREAT_MODEL T21).
//!
//! Tệp nhập là dữ liệu KHÔNG tin cậy (tệp người dùng nhận qua email/Zalo): mọi giới hạn kiểm TRƯỚC khi cấp phát theo
//! kích thước tệp khai báo - cỡ tệp ([`MAX_INPUT_BYTES`]), cỡ giải nén XLSX khai trong thư mục zip ([`MAX_XLSX_UNPACKED`],
//! bộ đọc zip cũng chặn luồng giải nén vượt cỡ khai), số dòng ([`MAX_ROWS`]), số cột ([`MAX_COLS`]). XLSX đọc theo luồng
//! từng ô (không dựng bảng dày theo toạ độ ô lớn nhất - ô ở `XFD1048576` không làm cấp phát hàng tỉ ô). Không thực thi
//! công thức, macro, liên kết ngoài: chỉ đọc giá trị đã lưu.
//!
//! Xuất: CSV UTF-8 có BOM (Excel nhận đúng tiếng Việt), ô bắt đầu bằng `= + - @ TAB CR` được thêm `'` (chống chèn công
//! thức khi mở bằng bảng tính); XLSX ghi mọi ô văn bản dạng chuỗi (không bao giờ là công thức), ngày dạng ngày thật.
//!
//! Văn bản mật KHÔNG được đưa vào app (PLAN mục 5): dòng có dấu hiệu độ mật bị loại khỏi bản nhập kèm lý do
//! [`IssueKind::Confidential`]; giao diện luôn hiện cảnh báo trước khi chọn tệp.

use std::collections::HashSet;
use std::hash::BuildHasher;
use std::io::{Cursor, Read, Seek};

use calamine::{DataRef, Reader, Xlsx};
use unicode_normalization::UnicodeNormalization;

use crate::error::{Error, Invalid, Result};
use crate::model::{CivilDate, Direction, Document, Status};
use crate::text::{fold, lower};

/// Cỡ tệp nhập tối đa (16 MiB ≈ hơn 100.000 dòng sổ văn bản - đủ nhiều năm của một UBND cấp xã).
pub const MAX_INPUT_BYTES: usize = 16 * 1024 * 1024;
/// Tổng cỡ giải nén khai trong XLSX tối đa (chặn bom zip).
pub const MAX_XLSX_UNPACKED: u128 = 128 * 1024 * 1024;
/// Số dòng dữ liệu tối đa một lần nhập (không kể dòng tiêu đề) - tính trên các trang tính ĐƯỢC CHỌN nhập
/// ([`plan_import_sheets`]).
pub const MAX_ROWS: usize = 20_000;
/// Trần bộ nhớ khi ĐỌC XLSX nhiều trang: tổng dòng mọi trang (T32). Gấp đôi [`MAX_ROWS`] để tệp có trang "Tổng hợp" chép lại
/// mọi trang cán bộ vẫn mở được rồi bỏ trang đó ở màn xem trước.
pub const MAX_RAW_ROWS: usize = 2 * MAX_ROWS;
/// Số cột tối đa.
pub const MAX_COLS: usize = 64;

/// Lỗi đọc tệp bảng. Mã ổn định cho giao diện: `import.<tên>`.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum TableError {
    /// Tệp lớn hơn [`MAX_INPUT_BYTES`] hoặc XLSX giải nén lớn hơn [`MAX_XLSX_UNPACKED`].
    #[error("tệp quá lớn")]
    TooLarge,
    /// Quá [`MAX_ROWS`] dòng dữ liệu.
    #[error("quá {max} dòng")]
    TooManyRows {
        /// Giới hạn.
        max: usize,
    },
    /// Quá [`MAX_COLS`] cột.
    #[error("quá {max} cột")]
    TooManyColumns {
        /// Giới hạn.
        max: usize,
    },
    /// CSV không phải UTF-8 (Excel: "CSV UTF-8").
    #[error("tệp CSV không phải UTF-8")]
    Encoding,
    /// Không có dòng tiêu đề / không có dữ liệu.
    #[error("tệp không có dữ liệu")]
    Empty,
    /// Hỏng / không phải CSV hay XLSX (gồm `.xls` cũ, XLSX có mật khẩu).
    #[error("tệp hỏng hoặc không đúng định dạng")]
    Malformed,
    /// Chưa chọn cột "Trích yếu" (bắt buộc).
    #[error("chưa chọn cột trích yếu")]
    SummaryNotMapped,
    /// Một trường được gán cho hai cột.
    #[error("một trường gán cho hai cột")]
    DuplicateMapping,
    /// Số phần tử ánh xạ khác số cột.
    #[error("ánh xạ cột không khớp tệp")]
    MappingMismatch,
    /// Không ghi được tệp xuất.
    #[error("không tạo được tệp xuất")]
    Export,
}

impl TableError {
    /// Mã lỗi ổn định.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::TooLarge => "import.too_large",
            Self::TooManyRows { .. } => "import.too_many_rows",
            Self::TooManyColumns { .. } => "import.too_many_columns",
            Self::Encoding => "import.encoding",
            Self::Empty => "import.empty",
            Self::Malformed => "import.malformed",
            Self::SummaryNotMapped => "import.summary_not_mapped",
            Self::DuplicateMapping => "import.duplicate_mapping",
            Self::MappingMismatch => "import.mapping_mismatch",
            Self::Export => "export.failed",
        }
    }
}

/// Định dạng tệp bảng.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TableFormat {
    /// CSV UTF-8 (phân cách `,` `;` hoặc TAB - tự nhận theo dòng tiêu đề).
    Csv,
    /// Excel 2007+ (`.xlsx`).
    Xlsx,
}

impl TableFormat {
    /// Nhận định dạng theo nội dung (không tin đuôi tệp): chữ ký zip ⇒ XLSX, còn lại CSV.
    #[must_use]
    pub fn sniff(bytes: &[u8]) -> Self {
        if bytes.starts_with(b"PK\x03\x04") {
            Self::Xlsx
        } else {
            Self::Csv
        }
    }
}

/// Một dòng dữ liệu: số dòng trong tệp (từ 1, như bảng tính hiển thị) + các ô (đủ `headers.len()` phần tử).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    /// Trang tính chứa dòng (chỉ số trong [`Table::sheets`]; CSV và XLSX một trang luôn 0).
    pub sheet: u32,
    /// Số dòng trong tệp.
    pub line: u32,
    /// Giá trị ô (đã cắt khoảng trắng đầu/cuối).
    pub cells: Vec<String>,
}

/// Bảng đã đọc: dòng tiêu đề (dò trong [`HEADER_SCAN_ROWS`] dòng đầu, không thấy ⇒ dòng không rỗng đầu tiên) + các dòng dữ
/// liệu không rỗng phía dưới. XLSX nhiều trang tính (mẫu bảng theo dõi: mỗi cán bộ một trang) ⇒ gộp mọi trang có CÙNG tiêu đề với
/// trang đầu tiên có dữ liệu; trang khác tiêu đề bị bỏ (ADR-0015 mục 2.1 điểm 3).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Table {
    /// Định dạng đã nhận.
    pub format: TableFormat,
    /// Tên các trang tính đã gộp (CSV: rỗng).
    pub sheets: Vec<String>,
    /// Tiêu đề cột.
    pub headers: Vec<String>,
    /// Dòng dữ liệu.
    pub rows: Vec<Row>,
}

impl Table {
    /// Số dòng dữ liệu của từng trang trong [`Table::sheets`] (CSV: rỗng).
    #[must_use]
    pub fn sheet_rows(&self) -> Vec<u32> {
        let mut n = vec![0_u32; self.sheets.len()];
        for r in &self.rows {
            if let Some(x) = usize::try_from(r.sheet).ok().and_then(|i| n.get_mut(i)) {
                *x = x.saturating_add(1);
            }
        }
        n
    }
}

/// Đọc tệp CSV/XLSX (nhận định dạng theo nội dung).
pub fn read_table(bytes: &[u8]) -> Result<Table> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(TableError::TooLarge.into());
    }
    let format = TableFormat::sniff(bytes);
    let raw = match format {
        TableFormat::Csv => vec![(String::new(), read_csv(bytes)?)],
        TableFormat::Xlsx => read_xlsx(bytes)?,
    };
    shape(format, raw)
}

/// Dòng thô của một trang: `(số dòng, ô)`.
type RawRows = Vec<(u32, Vec<String>)>;

/// Số dòng không rỗng đầu trang được dò tìm dòng tiêu đề (mẫu đơn vị: quốc hiệu, tên đơn vị, tên bảng, kỳ theo dõi ở trên).
pub const HEADER_SCAN_ROWS: usize = 20;
/// Dòng dư cho khối chữ ký cuối trang (mẫu bảng theo dõi: 3 dòng; để dư) khi chặn cỡ một trang lúc đọc.
const SIGNATURE_ROWS: usize = 10;

/// Vị trí dòng tiêu đề trong các dòng không rỗng: dòng đầu tiên nhận diện được cột trích yếu và ít nhất 3 trường.
fn find_header(rows: &[(u32, Vec<String>)]) -> Option<usize> {
    rows.iter().take(HEADER_SCAN_ROWS).position(|(_, cells)| {
        let m = guess_mapping(cells);
        m.contains(&Some(Field::Summary)) && m.iter().flatten().count() >= 3
    })
}

/// Tiêu đề so sánh giữa các trang: dạng khoá, bỏ cột rỗng cuối.
fn header_signature(h: &[String]) -> Vec<String> {
    let mut k: Vec<String> = h.iter().map(|x| header_key(x)).collect();
    while k.last().is_some_and(String::is_empty) {
        k.pop();
    }
    k
}

/// Số ký tự tối đa của tên trang tính đưa ra giao diện (Excel giới hạn 31, XML tự sửa có thể dài hơn).
const MAX_SHEET_NAME_CHARS: usize = 64;

/// Tên trang tính là dữ liệu không tin cậy: bỏ ký tự điều khiển và ký tự định dạng vô hình/đảo chiều (giả nhãn "Trang …,
/// dòng …"), cắt theo KÝ TỰ (không theo byte) ở [`MAX_SHEET_NAME_CHARS`].
fn clean_sheet_name(name: &str) -> String {
    let invisible = |c: char| {
        c.is_control()
            || matches!(c, '\u{00ad}' | '\u{061c}' | '\u{180e}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}'
                | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206f}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}')
    };
    let s: String = name.chars().filter(|c| !invisible(*c)).collect();
    let s = s.trim();
    let mut out: String = s.chars().take(MAX_SHEET_NAME_CHARS).collect();
    if s.chars().nth(MAX_SHEET_NAME_CHARS).is_some() {
        out.push('…');
    }
    out
}

/// Chuẩn hoá dòng thô `(số dòng, ô)` của từng trang thành [`Table`]: bỏ dòng rỗng, dò tiêu đề, gộp trang cùng tiêu đề, đệm ô.
fn shape(format: TableFormat, sheets: Vec<(String, RawRows)>) -> Result<Table> {
    let sheets: Vec<(String, RawRows, Option<usize>)> = sheets
        .into_iter()
        .filter_map(|(name, raw)| {
            let raw: RawRows = raw
                .into_iter()
                .filter(|(_, cells)| cells.iter().any(|c| !c.is_empty()))
                .collect();
            let found = find_header(&raw);
            (!raw.is_empty()).then_some((name, raw, found))
        })
        .collect();
    // Có trang dò được tiêu đề ⇒ chỉ lấy các trang đó (trang bìa/hướng dẫn đứng đầu không chiếm chỗ tiêu đề); không trang
    // nào dò được ⇒ như trước: dòng đầu của trang đầu là tiêu đề, người dùng tự ghép cột.
    let any_found = sheets.iter().any(|(_, _, f)| f.is_some());
    let mut headers: Option<Vec<String>> = None;
    let mut names = Vec::new();
    let mut rows: Vec<Row> = Vec::new();
    for (name, raw, found) in sheets {
        let start = match (&headers, found) {
            (_, Some(i)) => i,
            (None, None) if !any_found => 0,
            _ => continue,
        };
        let mut it = raw.into_iter().skip(start);
        let Some((_, h)) = it.next() else { continue };
        match &headers {
            None => headers = Some(h),
            Some(first) if header_signature(first) == header_signature(&h) => {}
            Some(_) => continue,
        }
        let sheet = u32::try_from(names.len()).unwrap_or(u32::MAX);
        names.push(clean_sheet_name(&name));
        for (line, cells) in it {
            if rows.len() == MAX_RAW_ROWS {
                return Err(TableError::TooManyRows { max: MAX_ROWS }.into());
            }
            rows.push(Row { sheet, line, cells });
        }
    }
    let mut headers = headers.ok_or(TableError::Empty)?;
    if format == TableFormat::Csv {
        names.clear();
    }
    let width = rows
        .iter()
        .map(|r| r.cells.len())
        .chain([headers.len()])
        .max()
        .unwrap_or(0);
    // Cột thừa ở bên phải (chỉ có dữ liệu, không tiêu đề) vẫn giữ để người dùng thấy và chọn bỏ.
    headers.resize(width, String::new());
    for r in &mut rows {
        r.cells.resize(width, String::new());
    }
    if rows.is_empty() {
        return Err(TableError::Empty.into());
    }
    Ok(Table {
        format,
        sheets: names,
        headers,
        rows,
    })
}

fn read_csv(bytes: &[u8]) -> Result<Vec<(u32, Vec<String>)>> {
    let text = std::str::from_utf8(bytes).map_err(|_| TableError::Encoding)?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    // Phân cách xuất hiện nhiều nhất ở dòng tiêu đề (Excel tiếng Việt thường lưu `;`).
    let delimiter = b",;\t"
        .iter()
        .copied()
        .max_by_key(|d| first.bytes().filter(|b| b == d).count())
        .unwrap_or(b',');
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(delimiter)
        .from_reader(text.as_bytes());
    let mut out = Vec::new();
    let mut record = csv::StringRecord::new();
    // Số dòng tự đếm: vị trí bản ghi của `csv` trỏ vào cuối bản ghi trước (trước các dòng rỗng), không phải dòng đầu.
    let (bytes, mut seen, mut line) = (text.as_bytes(), 0_usize, 1_u32);
    loop {
        match reader.read_record(&mut record) {
            Ok(false) => break,
            Ok(true) => {}
            Err(_) => return Err(TableError::Malformed.into()),
        }
        if record.len() > MAX_COLS {
            return Err(TableError::TooManyColumns { max: MAX_COLS }.into());
        }
        let mut start = record
            .position()
            .map_or(seen, |p| usize::try_from(p.byte()).unwrap_or(usize::MAX))
            .clamp(seen, bytes.len());
        while bytes.get(start).is_some_and(|b| matches!(b, b'\r' | b'\n')) {
            start += 1;
        }
        // Tệp nhập <= 16 MiB, đếm tuần tự một lượt - không cần `bytecount`.
        #[expect(clippy::naive_bytecount)]
        let newlines = bytes[seen..start].iter().filter(|&&b| b == b'\n').count();
        line = line.saturating_add(u32::try_from(newlines).unwrap_or(u32::MAX));
        seen = start;
        let cells: Vec<String> = record.iter().map(clean_cell).collect();
        if cells.iter().all(String::is_empty) {
            continue;
        }
        // Tiêu đề + MAX_ROWS dòng dữ liệu; chặn sớm để không giữ quá nhiều dòng trong bộ nhớ.
        if out.len() > MAX_ROWS {
            return Err(TableError::TooManyRows { max: MAX_ROWS }.into());
        }
        out.push((line, cells));
    }
    Ok(out)
}

/// Cắt khoảng trắng; bỏ `'` chống chèn công thức do chính app thêm khi xuất (khứ hồi xuất → nhập giữ nguyên giá trị).
fn clean_cell(c: &str) -> String {
    let c = c.trim();
    if quote_escaped(c) {
        c[1..].to_owned()
    } else {
        c.to_owned()
    }
}

fn read_xlsx(bytes: &[u8]) -> Result<Vec<(String, RawRows)>> {
    // Cỡ giải nén lấy từ thư mục trung tâm; bộ đọc zip chặn luồng giải nén của từng mục vượt cỡ đã khai, nên tổng
    // này là trần thật của bộ nhớ calamine có thể dùng (bom zip bị từ chối trước khi giải nén byte nào).
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| TableError::Malformed)?;
    let mut unpacked: u128 = 0;
    for i in 0..archive.len() {
        let size = archive.by_index_raw(i).map_err(|_| TableError::Malformed)?.size();
        unpacked = unpacked.saturating_add(u128::from(size));
    }
    if unpacked > MAX_XLSX_UNPACKED {
        return Err(TableError::TooLarge.into());
    }
    let mut wb: Xlsx<_> = Xlsx::new(Cursor::new(bytes)).map_err(|_| TableError::Malformed)?;
    let names = wb.sheet_names();
    if names.is_empty() {
        return Err(TableError::Empty.into());
    }
    // Trần bộ nhớ áp cho TỔNG mọi trang (T32); trần nhập [`MAX_ROWS`] tính sau, trên trang được chọn.
    let mut total = 0_usize;
    let mut out = Vec::with_capacity(names.len());
    for name in names {
        let cells = xlsx_cells(&mut wb, &name)?;
        total = total.saturating_add(cells.len());
        if total > MAX_RAW_ROWS.saturating_add(HEADER_SCAN_ROWS) {
            return Err(TableError::TooManyRows { max: MAX_ROWS }.into());
        }
        out.push((name, cells));
    }
    Ok(out)
}

fn xlsx_cells<RS: Read + Seek>(wb: &mut Xlsx<RS>, sheet: &str) -> Result<Vec<(u32, Vec<String>)>> {
    let mut cells = wb
        .worksheet_cells_reader(sheet)
        .map_err(|_| TableError::Malformed)?;
    let mut out: Vec<(u32, Vec<String>)> = Vec::new();
    while let Some(cell) = cells.next_cell().map_err(|_| TableError::Malformed)? {
        let (r, c) = cell.get_position();
        let text = data_text(cell.get_value());
        if text.is_empty() {
            continue;
        }
        let col = usize::try_from(c).unwrap_or(usize::MAX);
        if col >= MAX_COLS {
            return Err(TableError::TooManyColumns { max: MAX_COLS }.into());
        }
        let line = r.saturating_add(1);
        // Ô đến theo thứ tự dòng tăng dần (chuẩn OOXML); tệp sai thứ tự ⇒ coi là hỏng (không sắp lại cả tệp).
        match out.last_mut() {
            Some((l, row)) if *l == line => {
                if row.len() <= col {
                    row.resize(col + 1, String::new());
                }
                row[col] = text;
            }
            Some((l, _)) if *l > line => return Err(TableError::Malformed.into()),
            _ => {
                // Trần mỗi trang tính cả dòng đầu trang/chữ ký của mẫu đơn vị: trang đủ MAX_ROWS dòng dữ liệu vẫn mở được.
                if out.len() > MAX_ROWS + HEADER_SCAN_ROWS + SIGNATURE_ROWS {
                    return Err(TableError::TooManyRows { max: MAX_ROWS }.into());
                }
                let mut row = vec![String::new(); col + 1];
                row[col] = text;
                out.push((line, row));
            }
        }
    }
    Ok(out)
}

/// Giá trị ô XLSX thành chuỗi: số nguyên không kèm `.0`, ngày thành `YYYY-MM-DD`, ô lỗi (`#N/A`) thành rỗng.
fn data_text(v: &DataRef<'_>) -> String {
    match v {
        DataRef::String(s) => clean_cell(s),
        DataRef::SharedString(s) => clean_cell(s),
        DataRef::Int(i) => i.to_string(),
        DataRef::Float(f) => float_text(*f),
        DataRef::Bool(b) => b.to_string(),
        DataRef::DateTime(d) if d.is_datetime() => {
            let serial = d.as_f64();
            // Chỉ dải ngày hợp lệ của Excel (1900-01-01 .. 9999-12-31); ngoài dải ⇒ giữ số để báo lỗi định dạng.
            if serial.is_finite() && (1.0..2_958_466.0).contains(&serial) {
                let (y, m, day, ..) = d.to_ymd_hms_milli();
                CivilDate::new(y, m, day).map_or_else(|_| float_text(serial), |c| c.to_string())
            } else {
                float_text(serial)
            }
        }
        DataRef::DateTime(d) => float_text(d.as_f64()),
        DataRef::DateTimeIso(s) => s.get(..10).unwrap_or(s).to_owned(),
        DataRef::DurationIso(s) => s.clone(),
        DataRef::Error(_) | DataRef::Empty => String::new(),
    }
}

fn float_text(f: f64) -> String {
    if f.is_finite() && f.fract() == 0.0 && f.abs() < 1e15 {
        format!("{f:.0}")
    } else {
        f.to_string()
    }
}

/// Trường văn bản có thể gán cho một cột.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Field {
    /// Đến/đi.
    Direction,
    /// Số, ký hiệu.
    Number,
    /// Ngày ban hành.
    IssuedOn,
    /// Ngày nhận.
    ReceivedOn,
    /// Cơ quan ban hành / nơi nhận.
    Issuer,
    /// Trích yếu.
    Summary,
    /// Người xử lý.
    Assignee,
    /// Bộ phận xử lý.
    Department,
    /// Hạn xử lý.
    DueOn,
    /// Trạng thái.
    Status,
    /// Độ khẩn.
    Priority,
    /// Ngày xong.
    DoneOn,
    /// Lãnh đạo chỉ đạo (lược đồ v5).
    Leader,
    /// Phòng / đơn vị phối hợp.
    CoDepartments,
    /// Sản phẩm / văn bản kết quả.
    ExpectedOutput,
    /// Ghi chú.
    Remark,
}

impl Field {
    /// Mọi trường, theo thứ tự cột khi xuất.
    pub const ALL: [Self; 16] = [
        Self::Direction,
        Self::Number,
        Self::IssuedOn,
        Self::ReceivedOn,
        Self::Issuer,
        Self::Summary,
        Self::Assignee,
        Self::Department,
        Self::DueOn,
        Self::Status,
        Self::Priority,
        Self::DoneOn,
        Self::Leader,
        Self::CoDepartments,
        Self::ExpectedOutput,
        Self::Remark,
    ];

    /// Tên trường (trùng tên cột CSDL - giao diện dùng để đánh dấu lỗi).
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Self::Direction => "direction",
            Self::Number => "number",
            Self::IssuedOn => "issued_on",
            Self::ReceivedOn => "received_on",
            Self::Issuer => "issuer",
            Self::Summary => "summary",
            Self::Assignee => "assignee",
            Self::Department => "department",
            Self::DueOn => "due_on",
            Self::Status => "status",
            Self::Priority => "priority",
            Self::DoneOn => "done_on",
            Self::Leader => "leader",
            Self::CoDepartments => "co_departments",
            Self::ExpectedOutput => "expected_output",
            Self::Remark => "remark",
        }
    }

    /// Tiêu đề cột khi xuất (tiếng Việt - khớp bảng nhận diện khi nhập lại).
    #[must_use]
    pub fn header(self) -> &'static str {
        match self {
            Self::Direction => "Hướng",
            Self::Number => "Số, ký hiệu",
            Self::IssuedOn => "Ngày ban hành",
            Self::ReceivedOn => "Ngày nhận",
            Self::Issuer => "Cơ quan ban hành / nơi nhận",
            Self::Summary => "Trích yếu",
            Self::Assignee => "Người xử lý",
            Self::Department => "Bộ phận xử lý",
            Self::DueOn => "Hạn xử lý",
            Self::Status => "Trạng thái",
            Self::Priority => "Độ khẩn",
            Self::DoneOn => "Ngày xong",
            Self::Leader => "Lãnh đạo chỉ đạo",
            Self::CoDepartments => "Phòng / Đơn vị phối hợp",
            Self::ExpectedOutput => "Sản phẩm / Văn bản kết quả",
            Self::Remark => "Ghi chú",
        }
    }

    /// Tên tiêu đề thường gặp (đã bỏ dấu, chữ thường, dấu câu thành khoảng trắng).
    fn aliases(self) -> &'static [&'static str] {
        match self {
            Self::Direction => &["huong", "den di", "direction", "chieu", "van ban den di"],
            Self::Number => &[
                "so ky hieu",
                "so va ky hieu",
                "so ky hieu van ban",
                "so ky hieu ngay thang van ban",
                "so ky hieu va ngay thang van ban",
                "so van ban",
                "so hieu",
                "ky hieu",
                "so",
                "number",
            ],
            Self::IssuedOn => &[
                "ngay ban hanh",
                "ngay van ban",
                "ngay ky",
                "ngay thang van ban",
                "ngay thang",
                "issued on",
                "issued",
            ],
            Self::ReceivedOn => &["ngay nhan", "ngay den", "received on", "received"],
            Self::Issuer => &[
                "co quan ban hanh noi nhan",
                "co quan ban hanh",
                "noi ban hanh",
                "noi gui",
                "noi nhan",
                "noi gui noi nhan",
                "co quan",
                "don vi ban hanh",
                "tac gia",
                "issuer",
            ],
            Self::Summary => &[
                "trich yeu",
                "trich yeu noi dung",
                "trich yeu noi dung nhiem vu giao",
                "noi dung nhiem vu giao",
                "nhiem vu giao",
                "ten loai va trich yeu noi dung",
                "noi dung",
                "summary",
                "subject",
            ],
            Self::Assignee => &[
                "nguoi xu ly",
                "chuyen vien truc tiep xu ly",
                "chuyen vien xu ly",
                "can bo truc tiep xu ly",
                "can bo xu ly",
                "nguoi thuc hien",
                "nguoi giai quyet",
                "assignee",
            ],
            Self::Department => &[
                "bo phan xu ly",
                "phong chuyen mon chu tri",
                "phong chu tri",
                "don vi chu tri",
                "bo phan",
                "phong ban",
                "don vi xu ly",
                "department",
            ],
            Self::DueOn => &[
                "han xu ly",
                "han",
                "thoi han",
                "thoi han hoan thanh",
                "han hoan thanh",
                "han giai quyet",
                "due on",
                "due",
            ],
            Self::Status => &[
                "trang thai",
                "tinh trang",
                "tinh trang tien do",
                "tien do",
                "status",
            ],
            Self::Priority => &["do khan", "muc do khan", "do uu tien", "uu tien", "priority"],
            Self::DoneOn => &["ngay xong", "ngay hoan thanh", "ngay xu ly xong", "done on"],
            Self::Leader | Self::CoDepartments | Self::ExpectedOutput | Self::Remark => self.aliases_v5(),
        }
    }

    /// Tên tiêu đề của các trường lược đồ v5 (mẫu bảng theo dõi, ADR-0015).
    fn aliases_v5(self) -> &'static [&'static str] {
        match self {
            Self::Leader => &[
                "lanh dao chi dao",
                "lanh dao phu trach",
                "nguoi chi dao",
                "lanh dao",
                "leader",
            ],
            Self::CoDepartments => &[
                "phong don vi phoi hop",
                "don vi phoi hop",
                "phong phoi hop",
                "phoi hop",
                "co departments",
            ],
            Self::ExpectedOutput => &[
                "san pham van ban ket qua",
                "san pham",
                "van ban ket qua",
                "ket qua",
                "san pham dau ra",
                "expected output",
            ],
            Self::Remark => &["ghi chu", "remark", "note"],
            _ => &[],
        }
    }
}

/// Khoá so khớp tiêu đề: bỏ dấu, chữ thường, mọi ký tự không chữ/số thành khoảng trắng.
fn header_key(s: &str) -> String {
    fold(s)
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Tiêu đề cột độ mật (cột này có giá trị ⇒ dòng là văn bản mật).
const SECRECY_HEADERS: [&str; 4] = ["do mat", "muc do mat", "mat", "secrecy"];

/// Đoán ánh xạ cột → trường theo tiêu đề. Mỗi trường gán tối đa một cột (cột trái nhất thắng).
#[must_use]
pub fn guess_mapping(headers: &[String]) -> Vec<Option<Field>> {
    let mut used = HashSet::new();
    headers
        .iter()
        .map(|h| {
            let key = header_key(h);
            let f = Field::ALL
                .into_iter()
                .find(|f| !used.contains(f) && f.aliases().contains(&key.as_str()))?;
            used.insert(f);
            Some(f)
        })
        .collect()
}

/// Lý do một dòng không nhập được.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum IssueKind {
    /// Giá trị sai (định dạng, ngoài khoảng, quá dài, thiếu) - kèm tên trường.
    Invalid {
        /// Tên trường ([`Field::name`]).
        field: &'static str,
        /// Lý do.
        reason: Invalid,
    },
    /// Dòng có dấu hiệu văn bản mật - KHÔNG nhập.
    Confidential,
    /// Trùng văn bản đã có (cùng hướng + số, ký hiệu + ngày ban hành) hoặc trùng dòng trước trong tệp.
    Duplicate,
}

/// Một dòng bị bỏ khi nhập.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowIssue {
    /// Trang tính (chỉ số trong [`Table::sheets`]).
    pub sheet: u32,
    /// Số dòng trong tệp.
    pub line: u32,
    /// Lý do.
    pub kind: IssueKind,
}

/// Kết quả kiểm trước khi nhập.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ImportPlan {
    /// Văn bản hợp lệ kèm số dòng trong tệp.
    pub documents: Vec<(u32, Document)>,
    /// Dòng bị bỏ (theo thứ tự dòng).
    pub issues: Vec<RowIssue>,
    /// Số dòng đệm của mẫu (chỉ STT, khối chữ ký) được bỏ qua - không phải văn bản, không phải lỗi.
    pub skipped: u32,
}

/// Khoá chống trùng: hướng + số, ký hiệu (chữ thường, bỏ khoảng trắng thừa) + ngày ban hành. Văn bản không có số
/// không xét trùng (sổ cũ hay có dòng chưa vào số).
#[must_use]
pub fn duplicate_key(d: &Document) -> Option<(Direction, String, Option<CivilDate>)> {
    let number = lower(&d.number);
    (!number.is_empty()).then_some((d.direction, number, d.issued_on))
}

/// Ô của khối chữ ký cuối mẫu bảng theo dõi.
const SIGNATURE_CELLS: [&str; 6] = [
    "nguoi lap bieu",
    "ky ghi ro ho ten",
    "ky va ghi ro ho ten",
    "lanh dao van phong phong tong hop",
    "lanh dao van phong",
    "thu truong don vi",
];

/// Dòng ngày ký của khối chữ ký ("Xã A, ngày 16 tháng 12 năm 2026"; dạng khoá): kết thúc bằng `ngay N thang N nam NNNN`.
fn is_signing_date(key: &str) -> bool {
    let w: Vec<&str> = key.split(' ').collect();
    let num = |s: &str, max: usize| !s.is_empty() && s.len() <= max && s.bytes().all(|b| b.is_ascii_digit());
    matches!(w.as_slice(), [.., "ngay", d, "thang", m, "nam", y] if num(d, 2) && num(m, 2) && y.len() == 4 && num(y, 4))
}

/// Dòng không phải văn bản: mọi ô đã ghép cột đều trống và ô còn lại chỉ là STT (số) hoặc chữ ký (dòng in sẵn của mẫu),
/// hoặc trống trích yếu mà có ô chữ ký. Dòng có dữ liệu ở cột chưa ghép KHÔNG bị bỏ im lặng - đi kiểm như dòng thường.
fn is_filler_row(row: &Row, mapping: &[Option<Field>]) -> bool {
    let mapped = || {
        row.cells
            .iter()
            .zip(mapping)
            .filter_map(|(c, f)| f.map(|f| (c, f)))
    };
    let signature = |c: &String| {
        let k = header_key(c);
        SIGNATURE_CELLS.contains(&k.as_str()) || is_signing_date(&k)
    };
    if mapped().all(|(c, _)| c.is_empty()) {
        let serial = |c: &String| {
            let t = c.trim();
            !t.is_empty() && t.len() <= 6 && t.chars().all(|ch| ch.is_ascii_digit() || ch == '.')
        };
        return row
            .cells
            .iter()
            .all(|c| c.trim().is_empty() || serial(c) || signature(c));
    }
    let summary_empty = mapped().any(|(c, f)| f == Field::Summary && c.is_empty());
    summary_empty && row.cells.iter().any(signature)
}

/// Kiểm từng dòng theo ánh xạ: trích yếu bắt buộc, ngày/trạng thái/độ khẩn đúng dạng, quy tắc nghiệp vụ của
/// [`Document`], độ dài cột, dấu hiệu văn bản mật, trùng `existing` hoặc trùng dòng trước trong tệp.
pub fn plan_import<S: BuildHasher>(
    table: &Table,
    mapping: &[Option<Field>],
    default_direction: Direction,
    existing: &HashSet<(Direction, String, Option<CivilDate>), S>,
) -> Result<ImportPlan> {
    plan_import_sheets(table, mapping, default_direction, existing, None)
}

/// Như [`plan_import`] nhưng chỉ lấy dòng của các trang tính `sheets` (chỉ số trong [`Table::sheets`]); `None` ⇒ mọi trang.
/// Trần [`MAX_ROWS`] tính trên dòng của trang được chọn. Chỉ số ngoài khoảng bị bỏ qua; không còn dòng nào ⇒
/// `import.empty`.
pub fn plan_import_sheets<S: BuildHasher>(
    table: &Table,
    mapping: &[Option<Field>],
    default_direction: Direction,
    existing: &HashSet<(Direction, String, Option<CivilDate>), S>,
    sheets: Option<&[u32]>,
) -> Result<ImportPlan> {
    let picked = |r: &&Row| sheets.is_none_or(|k| k.contains(&r.sheet));
    let count = table.rows.iter().filter(picked).count();
    if count == 0 {
        return Err(TableError::Empty.into());
    }
    if count > MAX_ROWS {
        return Err(TableError::TooManyRows { max: MAX_ROWS }.into());
    }
    if mapping.len() != table.headers.len() {
        return Err(TableError::MappingMismatch.into());
    }
    let mut seen = HashSet::new();
    for f in mapping.iter().flatten() {
        if !seen.insert(*f) {
            return Err(TableError::DuplicateMapping.into());
        }
    }
    if !seen.contains(&Field::Summary) {
        return Err(TableError::SummaryNotMapped.into());
    }
    let secrecy_cols: Vec<usize> = table
        .headers
        .iter()
        .enumerate()
        .filter(|(_, h)| SECRECY_HEADERS.contains(&header_key(h).as_str()))
        .map(|(i, _)| i)
        .collect();
    let mut plan = ImportPlan::default();
    let mut in_file = HashSet::new();
    for row in table.rows.iter().filter(picked) {
        if is_filler_row(row, mapping) {
            plan.skipped = plan.skipped.saturating_add(1);
            continue;
        }
        let issue = |kind| RowIssue {
            sheet: row.sheet,
            line: row.line,
            kind,
        };
        if looks_confidential(row, &secrecy_cols) {
            plan.issues.push(issue(IssueKind::Confidential));
            continue;
        }
        let doc = match row_document(row, mapping, default_direction) {
            Ok(d) => d,
            Err((field, reason)) => {
                plan.issues.push(issue(IssueKind::Invalid { field, reason }));
                continue;
            }
        };
        if let Some(key) = duplicate_key(&doc)
            && (existing.contains(&key) || !in_file.insert(key))
        {
            plan.issues.push(issue(IssueKind::Duplicate));
            continue;
        }
        plan.documents.push((row.line, doc));
    }
    Ok(plan)
}

type FieldError = (&'static str, Invalid);

fn row_document(
    row: &Row,
    mapping: &[Option<Field>],
    default_direction: Direction,
) -> std::result::Result<Document, FieldError> {
    let mut d = Document {
        direction: default_direction,
        ..Document::default()
    };
    let mut status_given = false;
    for (cell, field) in row.cells.iter().zip(mapping) {
        let Some(field) = *field else { continue };
        let bad = |reason| (field.name(), reason);
        let date = || parse_date(cell).map_err(|()| bad(Invalid::Format));
        match field {
            Field::Direction => {
                if let Some(v) = parse_direction(cell).map_err(|()| bad(Invalid::Format))? {
                    d.direction = v;
                }
            }
            Field::Number => {
                let (number, issued) = split_number_date(cell);
                d.number = number;
                if d.issued_on.is_none() {
                    d.issued_on = issued;
                }
            }
            Field::IssuedOn => {
                if let Some(v) = date()? {
                    d.issued_on = Some(v);
                }
            }
            Field::ReceivedOn => d.received_on = date()?,
            Field::Issuer => d.issuer.clone_from(cell),
            Field::Summary => d.summary.clone_from(cell),
            Field::Assignee => d.assignee.clone_from(cell),
            Field::Department => d.department.clone_from(cell),
            Field::DueOn => d.due_on = date()?,
            Field::Status => {
                status_given = !cell.is_empty();
                d.status = parse_status(cell).map_err(|()| bad(Invalid::Format))?;
            }
            Field::Priority => d.priority = parse_priority(cell).map_err(|()| bad(Invalid::Format))?,
            Field::DoneOn => d.done_on = date()?,
            Field::Leader => d.leader.clone_from(cell),
            Field::CoDepartments => d.co_departments.clone_from(cell),
            Field::ExpectedOutput => d.expected_output.clone_from(cell),
            Field::Remark => d.remark.clone_from(cell),
        }
    }
    // Mẫu bảng theo dõi của đơn vị hay ghi trạng thái nhầm vào cột sản phẩm ("Đã xử lý") khi cột tiến độ trống ⇒ chuẩn hoá thành
    // trạng thái, sản phẩm để trống (ADR-0015 mục 1.1).
    if !status_given && let Ok(st @ (Status::Done | Status::InProgress)) = parse_status(&d.expected_output) {
        d.status = st;
        d.expected_output.clear();
    }
    // Như biểu mẫu: ngày xong chỉ có nghĩa khi đã xong.
    if d.status != Status::Done {
        d.done_on = None;
    }
    crate::store::validate(&d).map_err(|e| match e {
        Error::Invalid { field, reason } => (field, reason),
        _ => ("summary", Invalid::Format),
    })?;
    Ok(d)
}

/// Ô "Số, ký hiệu & Ngày tháng văn bản" của mẫu bảng theo dõi: `13725/STC-NSX ngày 14/12/2026`, `3383/TTr-PKT 15/12/2026`,
/// có thể xuống dòng/khoảng trắng thừa. Trả số ký hiệu (khoảng trắng gộp một) + ngày nếu phần cuối là ngày hợp lệ; còn lại giữ nguyên.
fn split_number_date(cell: &str) -> (String, Option<CivilDate>) {
    let s = cell.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut parts: Vec<&str> = s.split(' ').collect();
    let Some(last) = parts.last().copied() else {
        return (s, None);
    };
    let Ok(Some(date)) = parse_date(last) else {
        return (s, None);
    };
    parts.pop();
    if parts.last().is_some_and(|w| header_key(w) == "ngay") {
        parts.pop();
    }
    let number = parts
        .join(" ")
        .trim_end_matches([',', ';', '-'])
        .trim()
        .to_owned();
    if number.is_empty() {
        // Ô chỉ có ngày: không coi là số ký hiệu.
        return (String::new(), Some(date));
    }
    (number, Some(date))
}

/// Ngày: `YYYY-MM-DD`, `D/M/YYYY`, `D-M-YYYY`, `D.M.YYYY` (kiểu Việt Nam: ngày trước tháng). Rỗng ⇒ không có.
fn parse_date(s: &str) -> std::result::Result<Option<CivilDate>, ()> {
    if s.is_empty() {
        return Ok(None);
    }
    if let Ok(d) = s.parse::<CivilDate>() {
        return Ok(Some(d));
    }
    let parts: Vec<&str> = s.split(['/', '-', '.']).collect();
    let [d, m, y] = parts.as_slice() else {
        return Err(());
    };
    let num = |p: &str, max_len: usize| -> std::result::Result<u16, ()> {
        if p.is_empty() || p.len() > max_len || !p.bytes().all(|b| b.is_ascii_digit()) {
            return Err(());
        }
        p.parse().map_err(|_| ())
    };
    if y.len() != 4 {
        return Err(());
    }
    let (d, m, y) = (num(d, 2)?, num(m, 2)?, num(y, 4)?);
    let (d, m) = (u8::try_from(d).map_err(|_| ())?, u8::try_from(m).map_err(|_| ())?);
    CivilDate::new(y, m, d).map(Some).map_err(|_| ())
}

fn parse_direction(s: &str) -> std::result::Result<Option<Direction>, ()> {
    match header_key(s).as_str() {
        "" => Ok(None),
        "den" | "van ban den" | "vb den" | "incoming" | "in" => Ok(Some(Direction::Incoming)),
        "di" | "van ban di" | "vb di" | "outgoing" | "out" => Ok(Some(Direction::Outgoing)),
        _ => Err(()),
    }
}

fn parse_status(s: &str) -> std::result::Result<Status, ()> {
    match header_key(s).as_str() {
        "" | "moi" | "chua xu ly" | "new" => Ok(Status::New),
        // "Quá hạn" là tình trạng TÍNH từ hạn ở bảng theo dõi xuất ra (ADR-0015 mục 1.1 cột J) ⇒ còn mở, đang xử lý.
        "dang xu ly" | "dang giai quyet" | "in progress" | "in_progress" | "qua han" => {
            Ok(Status::InProgress)
        }
        "da xong" | "xong" | "hoan thanh" | "da hoan thanh" | "da xu ly" | "done" => Ok(Status::Done),
        "huy" | "da huy" | "khong xu ly" | "cancelled" | "canceled" => Ok(Status::Cancelled),
        _ => Err(()),
    }
}

fn parse_priority(s: &str) -> std::result::Result<i64, ()> {
    match header_key(s).as_str() {
        "" | "0" | "thuong" | "binh thuong" | "normal" => Ok(0),
        // Độ khẩn (ADR-0016): "Cao" của bản cũ = Khẩn; Thượng khẩn làm tròn LÊN Hoả tốc để không lỡ hạn. Số "2" và
        // "urgent" mang nghĩa Khẩn ở bảng tính soạn theo bản cũ ⇒ Khẩn (không tự nâng lên Hoả tốc); Hoả tốc chỉ nhận
        // từ nhãn chữ.
        "1" | "2" | "khan" | "cao" | "high" | "urgent" => Ok(1),
        "hoa toc" | "thuong khan" | "hoa toc hen gio" => Ok(2),
        _ => Err(()),
    }
}

/// Dấu hiệu văn bản mật: cột độ mật có giá trị (khác "thường/không"), cụm "tối mật/tuyệt mật/độ mật/văn bản mật/tài liệu
/// mật/bí mật nhà nước" ở bất kỳ ô nào, hoặc chữ "MẬT" viết hoa đứng riêng (dấu chỉ độ mật). So khớp CÓ dấu - bản
/// không dấu "mat" trùng "mặt/mất" quá nhiều. Báo nhầm thì người dùng nhập tay - an toàn hơn để lọt văn bản mật.
fn looks_confidential(row: &Row, secrecy_cols: &[usize]) -> bool {
    let marked = secrecy_cols.iter().any(|&i| {
        let v = header_key(row.cells.get(i).map_or("", String::as_str));
        !matches!(v.as_str(), "" | "thuong" | "khong" | "khong mat" | "0")
    });
    marked || row.cells.iter().any(|c| text_looks_confidential(c))
}

/// Một đoạn chữ có dấu hiệu văn bản mật - cùng luật máy chủ (`server/src/chuan-hoa.ts` `coDauHieuMat`). Dùng khi nhập bảng tính và
/// trước khi đưa văn bản lên máy chủ đơn vị (THREAT_MODEL T12, ADR-0022 mục 2.7).
#[must_use]
pub fn text_looks_confidential(text: &str) -> bool {
    // Chữ dán từ PDF/macOS hay ở dạng dấu tách rời; máy chủ chuẩn hoá NFC trước khi xét.
    let text: String = text.nfc().collect();
    crate::attachment::looks_confidential(&text)
        || text
            .split(|ch: char| !ch.is_alphanumeric())
            .any(|w| lower(w) == "mật" && w != lower(w))
}

/// Ô bắt đầu bằng ký tự này được bảng tính hiểu là công thức.
const FORMULA_START: [char; 6] = ['=', '+', '-', '@', '\t', '\r'];

/// Giá trị dạng `'…'` + ký tự công thức (kể cả không có `'`): khi xuất thêm một `'`, khi nhập bỏ một `'` - khứ hồi
/// giữ nguyên mọi giá trị.
fn needs_quote(s: &str) -> bool {
    s.trim_start_matches('\'').starts_with(FORMULA_START)
}

fn quote_escaped(s: &str) -> bool {
    s.starts_with('\'') && needs_quote(s)
}

/// Ô CSV an toàn khi mở bằng bảng tính: thêm `'` trước ký tự công thức.
fn csv_safe(s: &str) -> String {
    if needs_quote(s) {
        format!("'{s}")
    } else {
        s.to_owned()
    }
}

fn direction_label(d: Direction) -> &'static str {
    match d {
        Direction::Incoming => "Đến",
        Direction::Outgoing => "Đi",
    }
}

fn status_label(s: Status) -> &'static str {
    match s {
        Status::New => "Mới",
        Status::InProgress => "Đang xử lý",
        Status::Done => "Đã xong",
        Status::Cancelled => "Huỷ",
    }
}

fn priority_label(p: i64) -> &'static str {
    match p {
        1 => "Khẩn",
        2 => "Hoả tốc",
        _ => "Thường",
    }
}

/// Ngày kiểu Việt Nam `DD/MM/YYYY` (CSV) - nhập lại được.
fn date_vn(d: Option<CivilDate>) -> String {
    d.map(|d| {
        let (y, m, day) = d.ymd();
        format!("{day:02}/{m:02}/{y:04}")
    })
    .unwrap_or_default()
}

/// Giá trị xuất của một trường.
enum Value<'a> {
    Text(&'a str),
    Date(Option<CivilDate>),
}

fn value(d: &Document, f: Field) -> Value<'_> {
    match f {
        Field::Direction => Value::Text(direction_label(d.direction)),
        Field::Number => Value::Text(&d.number),
        Field::Issuer => Value::Text(&d.issuer),
        Field::Summary => Value::Text(&d.summary),
        Field::Assignee => Value::Text(&d.assignee),
        Field::Department => Value::Text(&d.department),
        Field::Status => Value::Text(status_label(d.status)),
        Field::Priority => Value::Text(priority_label(d.priority)),
        Field::IssuedOn => Value::Date(d.issued_on),
        Field::ReceivedOn => Value::Date(d.received_on),
        Field::DueOn => Value::Date(d.due_on),
        Field::DoneOn => Value::Date(d.done_on),
        Field::Leader => Value::Text(&d.leader),
        Field::CoDepartments => Value::Text(&d.co_departments),
        Field::ExpectedOutput => Value::Text(&d.expected_output),
        Field::Remark => Value::Text(&d.remark),
    }
}

/// Xuất CSV UTF-8 (BOM, phân cách `,`, CRLF), đủ 16 cột theo [`Field::ALL`].
pub fn export_csv(docs: &[Document]) -> Result<Vec<u8>> {
    let mut w = csv::WriterBuilder::new()
        .terminator(csv::Terminator::CRLF)
        .from_writer(b"\xEF\xBB\xBF".to_vec());
    let io = |_| Error::from(TableError::Export);
    w.write_record(Field::ALL.map(Field::header)).map_err(io)?;
    for d in docs {
        let row = Field::ALL.map(|f| match value(d, f) {
            Value::Date(v) => date_vn(v),
            Value::Text(t) => csv_safe(t),
        });
        w.write_record(&row).map_err(io)?;
    }
    w.into_inner().map_err(|_| Error::from(TableError::Export))
}

/// Xuất XLSX: một trang "Sổ văn bản", tiêu đề đậm + cố định + lọc tự động, ngày là ngày thật (`dd/mm/yyyy`), ô văn bản
/// luôn là chuỗi (không bao giờ là công thức).
pub fn export_xlsx(docs: &[Document]) -> Result<Vec<u8>> {
    use rust_xlsxwriter::{ExcelDateTime, Format, Workbook};
    let x = |_| Error::from(TableError::Export);
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    ws.set_name("Sổ văn bản").map_err(x)?;
    let bold = Format::new().set_bold();
    let date_fmt = Format::new().set_num_format("dd/mm/yyyy");
    let widths = [
        8.0, 16.0, 13.0, 13.0, 28.0, 60.0, 22.0, 18.0, 13.0, 13.0, 11.0, 13.0, 18.0, 22.0, 24.0, 24.0,
    ];
    for (c, (f, w)) in Field::ALL.iter().zip(widths).enumerate() {
        let c = u16::try_from(c).map_err(|_| Error::from(TableError::Export))?;
        ws.write_string_with_format(0, c, f.header(), &bold).map_err(x)?;
        ws.set_column_width(c, w).map_err(x)?;
    }
    for (r, d) in docs.iter().enumerate() {
        let r = u32::try_from(r + 1).map_err(|_| Error::from(TableError::Export))?;
        for (c, f) in Field::ALL.iter().enumerate() {
            let c = u16::try_from(c).map_err(|_| Error::from(TableError::Export))?;
            match value(d, *f) {
                Value::Date(Some(v)) => {
                    let (y, m, day) = v.ymd();
                    let dt = ExcelDateTime::from_ymd(y, m, day).map_err(x)?;
                    ws.write_datetime_with_format(r, c, &dt, &date_fmt).map_err(x)?;
                }
                Value::Text(t) if !t.is_empty() => {
                    // Ô XLSX là chuỗi nên không cần `'` chống công thức; chỉ giữ khứ hồi với giá trị vốn bắt đầu bằng `'=`.
                    if quote_escaped(t) {
                        ws.write_string(r, c, format!("'{t}")).map_err(x)?;
                    } else {
                        ws.write_string(r, c, t).map_err(x)?;
                    }
                }
                Value::Date(None) | Value::Text(_) => {}
            }
        }
    }
    let last_row = u32::try_from(docs.len()).map_err(|_| Error::from(TableError::Export))?;
    let last_col = u16::try_from(Field::ALL.len() - 1).map_err(|_| Error::from(TableError::Export))?;
    ws.autofilter(0, 0, last_row, last_col).map_err(x)?;
    ws.set_freeze_panes(1, 0).map_err(x)?;
    wb.save_to_buffer().map_err(x)
}

/// Khoá chống trùng của mọi văn bản còn hiệu lực (bỏ bia mộ).
pub type DuplicateKeys = HashSet<(Direction, String, Option<CivilDate>)>;

impl crate::Store {
    /// Khoá [`duplicate_key`] của mọi văn bản có số, ký hiệu (để [`plan_import`] bỏ dòng đã có).
    pub fn document_keys(&self) -> Result<DuplicateKeys> {
        let mut st = self.conn.prepare(
            "SELECT direction, number, issued_on FROM documents WHERE deleted = 0 AND number <> ''",
        )?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })?;
        let mut keys = DuplicateKeys::new();
        for row in rows {
            let (direction, number, issued) = row?;
            let direction = if direction == Direction::Outgoing.as_str() {
                Direction::Outgoing
            } else {
                Direction::Incoming
            };
            let issued = issued.and_then(|s| s.parse::<CivilDate>().ok());
            keys.insert((direction, lower(&number), issued));
        }
        Ok(keys)
    }
}

pub mod registry;
pub mod registry_pdf;
pub mod tracking;

#[cfg(test)]
mod tests;
