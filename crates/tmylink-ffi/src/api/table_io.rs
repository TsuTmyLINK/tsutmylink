//! Nhập/xuất sổ văn bản CSV/XLSX (P5) - bọc [`tmylink_core::tabular`].
//!
//! Luồng nhập: Dart đọc byte tệp người dùng chọn → [`ImportDraft::open`] (đọc + giới hạn, giữ bảng trong Rust, không
//! đẩy cả tệp qua cầu nối) → [`ImportDraft::preview`] (tiêu đề, 20 dòng đầu, ánh xạ đoán) → người dùng sửa ánh xạ →
//! [`DirectoryHandle::check_import`] (lỗi theo dòng) → [`DirectoryHandle::commit_import`] (kiểm lại dưới khoá kho rồi
//! ghi một giao dịch - hoặc tất cả dòng hợp lệ, hoặc không dòng nào).

use flutter_rust_bridge::frb;
use tmylink_core::tabular::{self, Field, IssueKind, Table, TableFormat, registry, tracking};
use tmylink_core::{Document, Invalid, Page};

use super::directory::DirectoryHandle;
use super::documents::{DocDirection, DocumentQuery, query_filter};
use super::error::ApiResult;

/// Số dòng xem trước.
pub const PREVIEW_ROWS: usize = 20;

/// Trường văn bản gán cho cột tệp.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocField {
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
    /// Lãnh đạo chỉ đạo.
    Leader,
    /// Phòng / đơn vị phối hợp.
    CoDepartments,
    /// Sản phẩm / văn bản kết quả.
    ExpectedOutput,
    /// Ghi chú.
    Remark,
}

impl From<DocField> for Field {
    fn from(f: DocField) -> Self {
        match f {
            DocField::Direction => Self::Direction,
            DocField::Number => Self::Number,
            DocField::IssuedOn => Self::IssuedOn,
            DocField::ReceivedOn => Self::ReceivedOn,
            DocField::Issuer => Self::Issuer,
            DocField::Summary => Self::Summary,
            DocField::Assignee => Self::Assignee,
            DocField::Department => Self::Department,
            DocField::DueOn => Self::DueOn,
            DocField::Status => Self::Status,
            DocField::Priority => Self::Priority,
            DocField::DoneOn => Self::DoneOn,
            DocField::Leader => Self::Leader,
            DocField::CoDepartments => Self::CoDepartments,
            DocField::ExpectedOutput => Self::ExpectedOutput,
            DocField::Remark => Self::Remark,
        }
    }
}

impl From<Field> for DocField {
    fn from(f: Field) -> Self {
        match f {
            Field::Direction => Self::Direction,
            Field::Number => Self::Number,
            Field::IssuedOn => Self::IssuedOn,
            Field::ReceivedOn => Self::ReceivedOn,
            Field::Issuer => Self::Issuer,
            Field::Summary => Self::Summary,
            Field::Assignee => Self::Assignee,
            Field::Department => Self::Department,
            Field::DueOn => Self::DueOn,
            Field::Status => Self::Status,
            Field::Priority => Self::Priority,
            Field::DoneOn => Self::DoneOn,
            Field::Leader => Self::Leader,
            Field::CoDepartments => Self::CoDepartments,
            Field::ExpectedOutput => Self::ExpectedOutput,
            Field::Remark => Self::Remark,
        }
    }
}

/// Định dạng tệp.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TableKind {
    /// CSV UTF-8.
    Csv,
    /// Excel `.xlsx`.
    Xlsx,
}

/// Xem trước tệp nhập.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportPreview {
    /// Định dạng nhận theo nội dung tệp.
    pub kind: TableKind,
    /// Tiêu đề cột.
    pub headers: Vec<String>,
    /// Ánh xạ đoán theo tiêu đề (cùng độ dài `headers`).
    pub mapping: Vec<Option<DocField>>,
    /// Tối đa [`PREVIEW_ROWS`] dòng đầu.
    pub sample: Vec<Vec<String>>,
    /// Số dòng trong tệp của từng dòng xem trước.
    pub sample_lines: Vec<u32>,
    /// Tổng số dòng dữ liệu.
    pub row_count: u32,
    /// Các trang tính đã gộp (mẫu bảng theo dõi: mỗi cán bộ một trang cùng tiêu đề; CSV rỗng).
    pub sheets: Vec<String>,
    /// Số dòng dữ liệu của từng trang (cùng độ dài `sheets`) - giao diện cho chọn trang nhập.
    pub sheet_rows: Vec<u32>,
}

/// Lý do một dòng bị bỏ.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImportIssueKind {
    /// Thiếu giá trị bắt buộc.
    Empty,
    /// Quá dài (xem `max`).
    TooLong,
    /// Sai định dạng (ngày, trạng thái, độ khẩn, hướng).
    Format,
    /// Ngoài khoảng / trái quy tắc (vd. hạn trước ngày ban hành).
    OutOfRange,
    /// Có dấu hiệu văn bản mật - không nhập.
    Confidential,
    /// Trùng văn bản đã có hoặc dòng trước trong tệp.
    Duplicate,
}

/// Một dòng bị bỏ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportIssue {
    /// Tên trang tính chứa dòng (rỗng với CSV hoặc XLSX chỉ gộp một trang).
    pub sheet: String,
    /// Số dòng trong tệp.
    pub line: u32,
    /// Lý do.
    pub kind: ImportIssueKind,
    /// Trường lỗi (tên cột CSDL, vd. `due_on`) với lỗi giá trị.
    pub field: Option<String>,
    /// Độ dài tối đa với [`ImportIssueKind::TooLong`].
    pub max: Option<u32>,
}

/// Kết quả kiểm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportCheck {
    /// Số dòng sẽ nhập.
    pub valid: u32,
    /// Dòng bị bỏ, theo thứ tự dòng.
    pub issues: Vec<ImportIssue>,
}

/// Bảng tệp nhập đã đọc, giữ trong Rust giữa các bước xem trước → kiểm → ghi.
#[frb(opaque)]
pub struct ImportDraft {
    table: Table,
}

impl ImportDraft {
    /// Đọc tệp (CSV/XLSX nhận theo nội dung). Lỗi: `import.too_large|too_many_rows|too_many_columns|encoding|empty|malformed`.
    pub fn open(bytes: Vec<u8>) -> ApiResult<ImportDraft> {
        Ok(Self {
            table: tabular::read_table(&bytes)?,
        })
    }

    /// Tiêu đề, ánh xạ đoán, dòng đầu.
    #[frb(sync)]
    #[must_use]
    pub fn preview(&self) -> ImportPreview {
        let t = &self.table;
        let head = t.rows.iter().take(PREVIEW_ROWS);
        ImportPreview {
            kind: match t.format {
                TableFormat::Csv => TableKind::Csv,
                TableFormat::Xlsx => TableKind::Xlsx,
            },
            headers: t.headers.clone(),
            mapping: tabular::guess_mapping(&t.headers)
                .into_iter()
                .map(|f| f.map(Into::into))
                .collect(),
            sample: head.clone().map(|r| r.cells.clone()).collect(),
            sample_lines: head.map(|r| r.line).collect(),
            row_count: u32::try_from(t.rows.len()).unwrap_or(u32::MAX),
            sheets: t.sheets.clone(),
            sheet_rows: t.sheet_rows(),
        }
    }
}

fn issue(sheets: &[String], i: tabular::RowIssue) -> ImportIssue {
    let (kind, field, max) = match i.kind {
        IssueKind::Confidential => (ImportIssueKind::Confidential, None, None),
        IssueKind::Duplicate => (ImportIssueKind::Duplicate, None, None),
        IssueKind::Invalid { field, reason } => {
            let (kind, max) = match reason {
                Invalid::Empty => (ImportIssueKind::Empty, None),
                Invalid::TooLong { max } => (ImportIssueKind::TooLong, u32::try_from(max).ok()),
                Invalid::Format => (ImportIssueKind::Format, None),
                Invalid::OutOfRange => (ImportIssueKind::OutOfRange, None),
            };
            (kind, Some(field.to_owned()), max)
        }
    };
    // Chỉ ghi tên trang khi tệp gộp nhiều trang - một trang thì số dòng đã đủ chỉ chỗ.
    let sheet = if sheets.len() > 1 {
        usize::try_from(i.sheet)
            .ok()
            .and_then(|k| sheets.get(k))
            .cloned()
            .unwrap_or_default()
    } else {
        String::new()
    };
    ImportIssue {
        sheet,
        line: i.line,
        kind,
        field,
        max,
    }
}

fn plan(
    store: &tmylink_core::Store,
    draft: &ImportDraft,
    mapping: Vec<Option<DocField>>,
    default_direction: DocDirection,
    sheets: &[u32],
) -> ApiResult<tabular::ImportPlan> {
    let mapping: Vec<Option<Field>> = mapping.into_iter().map(|f| f.map(Into::into)).collect();
    Ok(tabular::plan_import_sheets(
        &draft.table,
        &mapping,
        default_direction.into(),
        &store.document_keys()?,
        (!sheets.is_empty()).then_some(sheets),
    )?)
}

impl DirectoryHandle {
    /// Kiểm theo ánh xạ: số dòng hợp lệ + lỗi theo dòng. `sheets`: chỉ số trang tính được nhập (rỗng ⇒ mọi trang); trần
    /// [`tabular::MAX_ROWS`] tính trên trang được chọn. Lỗi: `import.summary_not_mapped|duplicate_mapping|mapping_mismatch|
    /// too_many_rows|empty`.
    pub fn check_import(
        &self,
        draft: &ImportDraft,
        mapping: Vec<Option<DocField>>,
        default_direction: DocDirection,
        sheets: Vec<u32>,
    ) -> ApiResult<ImportCheck> {
        let p = plan(&*self.lock()?, draft, mapping, default_direction, &sheets)?;
        Ok(ImportCheck {
            valid: u32::try_from(p.documents.len()).unwrap_or(u32::MAX),
            issues: p
                .issues
                .into_iter()
                .map(|i| issue(&draft.table.sheets, i))
                .collect(),
        })
    }

    /// Kiểm lại dưới khoá kho (kho có thể đã đổi từ lúc xem) rồi ghi mọi dòng hợp lệ trong MỘT giao dịch. Trả số đã ghi.
    pub fn commit_import(
        &self,
        draft: &ImportDraft,
        mapping: Vec<Option<DocField>>,
        default_direction: DocDirection,
        sheets: Vec<u32>,
    ) -> ApiResult<u32> {
        let mut store = self.lock()?;
        let p = plan(&store, draft, mapping, default_direction, &sheets)?;
        let docs: Vec<Document> = p.documents.into_iter().map(|(_, d)| d).collect();
        store.insert_many(&docs)?;
        Ok(u32::try_from(docs.len()).unwrap_or(u32::MAX))
    }

    /// Xuất mọi văn bản khớp bộ lọc của bảng (bỏ phân trang, giữ thứ tự sắp) thành CSV/XLSX.
    pub fn export_documents(&self, query: DocumentQuery, kind: TableKind) -> ApiResult<Vec<u8>> {
        let docs = self.all_matching(&query)?;
        Ok(match kind {
            TableKind::Csv => tabular::export_csv(&docs)?,
            TableKind::Xlsx => tabular::export_xlsx(&docs)?,
        })
    }

    /// Xuất "Bảng theo dõi, đôn đốc thực hiện văn bản giao việc" đúng mẫu (`.xlsx`, mỗi cán bộ một trang tính) từ các văn
    /// bản khớp bộ lọc của bảng đôn đốc, lọc tiếp theo kỳ theo dõi (ADR-0015 mục 2.1 điểm 4).
    ///
    /// Tên đơn vị lấy từ Cài đặt, chưa đặt thì từ gói cấu hình cài gần nhất (ADR-0019 mục 2.4 điểm 9); cơ quan cấp trên/địa danh để
    /// trống; chức danh người duyệt theo mẫu.
    pub fn export_tracking(&self, query: DocumentQuery, options: TrackingExport) -> ApiResult<Vec<u8>> {
        let unit_name = self.lock()?.unit_name()?;
        let opts = options.into_core(unit_name)?;
        let docs = self.all_matching(&query)?;
        Ok(tracking::export_tracking_xlsx(&docs, &opts)?)
    }

    /// Mọi văn bản đến hoặc đi trên máy, đổi sang dòng của sổ đăng ký (ADR-0025), kèm tên đơn vị cho bìa.
    pub fn registry_source(&self, direction: DocDirection) -> ApiResult<RegistrySource> {
        let unit_name = self.lock()?.unit_name()?;
        let docs = self.all_matching(&DocumentQuery {
            text: None,
            direction: Some(direction),
            statuses: vec![],
            assignee: None,
            leader: None,
            department: None,
            no_due: false,
            overdue_on: None,
            due_from: None,
            due_to: None,
            sort: super::documents::DocSort::IssuedOn,
            descending: false,
            page: 1,
            page_size: 200,
        })?;
        let date = |d: Option<tmylink_core::CivilDate>| d.map(|d| d.to_string());
        Ok(RegistrySource {
            unit_name,
            entries: docs
                .into_iter()
                .map(|d| RegistryRow {
                    receiver: [d.department.trim(), d.assignee.trim()]
                        .into_iter()
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(", "),
                    number: d.number,
                    issued_on: date(d.issued_on),
                    received_on: date(d.received_on),
                    party: d.issuer,
                    summary: d.summary,
                    remark: d.remark,
                })
                .collect(),
        })
    }

    /// Mọi văn bản khớp bộ lọc (bỏ phân trang, giữ thứ tự sắp).
    fn all_matching(&self, query: &DocumentQuery) -> ApiResult<Vec<Document>> {
        let (filter, sort, descending) = query_filter(query)?;
        let store = self.lock()?;
        let mut docs = Vec::new();
        let mut number = 1;
        loop {
            let size = tmylink_core::query::PAGE_SIZES[tmylink_core::query::PAGE_SIZES.len() - 1];
            let r = store.query_documents(&filter, sort, descending, Page::new(number, size)?)?;
            let done = r.items.is_empty() || u64::from(number) >= r.pages();
            docs.extend(r.items.into_iter().map(|s| s.data));
            if done {
                break;
            }
            number += 1;
        }
        drop(store);
        Ok(docs)
    }
}

/// Một dòng của sổ đăng ký văn bản (ADR-0025). Ngày `YYYY-MM-DD`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegistryRow {
    /// Số, ký hiệu.
    pub number: String,
    /// Ngày tháng văn bản.
    pub issued_on: Option<String>,
    /// Ngày đến.
    pub received_on: Option<String>,
    /// Sổ đến: tác giả. Sổ đi: nơi nhận.
    pub party: String,
    /// Tên loại và trích yếu.
    pub summary: String,
    /// Đơn vị hoặc người nhận (sổ đến).
    pub receiver: String,
    /// Ghi chú.
    pub remark: String,
}

/// Nguồn của sổ ở chế độ Trên máy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegistrySource {
    /// Tên đơn vị (Cài đặt hoặc gói cấu hình).
    pub unit_name: String,
    /// Các dòng.
    pub entries: Vec<RegistryRow>,
}

/// Tuỳ chọn xuất sổ. Ngày `YYYY-MM-DD`; `None` ⇒ lấy theo văn bản trong sổ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegistryExport {
    /// Sổ đến hay đi.
    pub direction: DocDirection,
    /// Tên đơn vị trên bìa.
    pub unit_name: String,
    /// Từ ngày.
    pub from: Option<String>,
    /// Đến ngày.
    pub to: Option<String>,
}

/// Dựng sổ đăng ký `.xlsx` theo Phụ lục IV Nghị định 30/2020/NĐ-CP (ADR-0025).
pub fn export_registry(rows: Vec<RegistryRow>, options: RegistryExport) -> ApiResult<Vec<u8>> {
    let (entries, options) = registry_input(rows, options)?;
    Ok(registry::export_registry_xlsx(&entries, &options)?)
}

/// Tệp `.pdf` của sổ và các ký tự phông không in được.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegistryPdf {
    /// Nội dung tệp.
    pub bytes: Vec<u8>,
    /// Ký tự in thành ô vuông, không trùng.
    pub missing: Vec<String>,
}

/// Cùng sổ đó dạng `.pdf` để in. `regular`, `bold`: phông TrueType của app (chỉ nhúng chữ có dùng).
pub fn export_registry_pdf(
    rows: Vec<RegistryRow>,
    options: RegistryExport,
    regular: Vec<u8>,
    bold: Vec<u8>,
) -> ApiResult<RegistryPdf> {
    let (entries, options) = registry_input(rows, options)?;
    let pdf = tmylink_core::tabular::registry_pdf::export_registry_pdf(&entries, &options, &regular, &bold)?;
    Ok(RegistryPdf {
        bytes: pdf.bytes,
        missing: pdf.missing.into_iter().map(String::from).collect(),
    })
}

fn registry_input(
    rows: Vec<RegistryRow>,
    options: RegistryExport,
) -> ApiResult<(Vec<registry::RegistryEntry>, registry::RegistryOptions)> {
    let date = |field: &'static str, d: Option<String>| {
        d.map(|d| {
            d.trim().parse::<tmylink_core::CivilDate>().map_err(|_| {
                super::error::ApiError::from(tmylink_core::Error::Invalid {
                    field,
                    reason: Invalid::Format,
                })
            })
        })
        .transpose()
    };
    let entries = rows
        .into_iter()
        .map(|r| {
            Ok(registry::RegistryEntry {
                number: r.number,
                issued_on: date("issued_on", r.issued_on)?,
                received_on: date("received_on", r.received_on)?,
                party: r.party,
                summary: r.summary,
                receiver: r.receiver,
                remark: r.remark,
            })
        })
        .collect::<ApiResult<Vec<_>>>()?;
    let options = registry::RegistryOptions {
        direction: options.direction.into(),
        parent_unit: String::new(),
        unit_name: options.unit_name,
        from: date("from", options.from)?,
        to: date("to", options.to)?,
    };
    Ok((entries, options))
}

/// Loại kỳ theo dõi.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrackingPeriodKind {
    /// Tháng (`index` 1-12).
    Month,
    /// Quý (`index` 1-4).
    Quarter,
    /// Năm (`index` bỏ qua).
    Year,
}

/// Tuỳ chọn xuất bảng theo dõi.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrackingExport {
    /// Loại kỳ.
    pub period: TrackingPeriodKind,
    /// Năm của kỳ.
    pub year: u16,
    /// Tháng 1-12 hoặc quý 1-4.
    pub index: u8,
    /// Hôm nay `YYYY-MM-DD` (giờ địa phương).
    pub today: String,
    /// Ngưỡng "sắp tới hạn" (ngày, 0-30).
    pub due_soon_days: u16,
}

impl TrackingExport {
    fn into_core(self, unit_name: String) -> ApiResult<tracking::TrackingOptions> {
        let period = match self.period {
            TrackingPeriodKind::Month => tracking::Period::Month {
                year: self.year,
                month: self.index,
            },
            TrackingPeriodKind::Quarter => tracking::Period::Quarter {
                year: self.year,
                quarter: self.index,
            },
            TrackingPeriodKind::Year => tracking::Period::Year { year: self.year },
        };
        let today = self
            .today
            .trim()
            .parse::<tmylink_core::CivilDate>()
            .map_err(|_| tmylink_core::Error::Invalid {
                field: "today",
                reason: Invalid::Format,
            })?;
        Ok(tracking::TrackingOptions {
            parent_unit: String::new(),
            unit_name,
            place: String::new(),
            approver_title: String::new(),
            period,
            today,
            due_soon_days: self.due_soon_days,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::directory::generate_db_key;
    use crate::api::documents::DocSort;
    use crate::api::error::ApiError;

    fn open() -> ApiResult<(tempfile::TempDir, DirectoryHandle)> {
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let path = dir.path().join("t.db").to_string_lossy().into_owned();
        let h = DirectoryHandle::open(path, generate_db_key()?, true)?;
        Ok((dir, h))
    }

    fn query() -> DocumentQuery {
        DocumentQuery {
            text: None,
            direction: None,
            statuses: vec![],
            assignee: None,
            leader: None,
            department: None,
            no_due: false,
            due_from: None,
            due_to: None,
            overdue_on: None,
            sort: DocSort::Number,
            descending: false,
            page: 1,
            page_size: 10,
        }
    }

    const CSV: &str = "Số;Trích yếu;Hạn xử lý;Độ mật\n1/UBND;Một;05/12/2026;\n2/UBND;;;\n3/UBND;Ba;31/02/2026;\n4/UBND;Bốn;;Mật\n5/UBND;Năm;;\n";

    #[test]
    fn xem_truoc_kiem_ghi_xuat() -> ApiResult<()> {
        let (_dir, h) = open()?;
        let draft = ImportDraft::open(CSV.as_bytes().to_vec())?;
        let p = draft.preview();
        assert_eq!(p.kind, TableKind::Csv);
        assert_eq!(p.row_count, 5);
        assert_eq!(p.sample_lines, [2, 3, 4, 5, 6]);
        assert_eq!(
            p.mapping,
            [
                Some(DocField::Number),
                Some(DocField::Summary),
                Some(DocField::DueOn),
                None
            ]
        );
        let c = h.check_import(&draft, p.mapping.clone(), DocDirection::Incoming, vec![])?;
        assert_eq!(c.valid, 2);
        let kinds: Vec<_> = c
            .issues
            .iter()
            .map(|i| (i.line, i.kind, i.field.as_deref()))
            .collect();
        assert_eq!(
            kinds,
            [
                (3, ImportIssueKind::Empty, Some("summary")),
                (4, ImportIssueKind::Format, Some("due_on")),
                (5, ImportIssueKind::Confidential, None),
            ]
        );
        assert_eq!(
            h.commit_import(&draft, p.mapping.clone(), DocDirection::Incoming, vec![])?,
            2
        );
        // Lần hai: hai dòng đã có ⇒ trùng, không ghi gì.
        assert_eq!(
            h.commit_import(&draft, p.mapping.clone(), DocDirection::Incoming, vec![])?,
            0
        );

        let bad = h.check_import(&draft, vec![None; 4], DocDirection::Incoming, vec![]);
        assert_eq!(
            bad.err().map(|e| e.code).as_deref(),
            Some("import.summary_not_mapped")
        );

        let bytes = h.export_documents(query(), TableKind::Csv)?;
        let text = String::from_utf8_lossy(&bytes);
        assert_eq!(text.lines().count(), 3, "tiêu đề + 2 văn bản, bỏ phân trang");
        assert!(text.contains("05/12/2026"));
        let x = h.export_documents(
            DocumentQuery {
                text: Some("nam".into()),
                ..query()
            },
            TableKind::Xlsx,
        )?;
        let back = ImportDraft::open(x)?.preview();
        assert_eq!(
            (back.kind, back.row_count),
            (TableKind::Xlsx, 1),
            "xuất theo bộ lọc"
        );
        Ok(())
    }

    #[test]
    fn tep_hong_co_ma_on_dinh() {
        let code = |b: &[u8]| ImportDraft::open(b.to_vec()).err().map(|e| e.code);
        assert_eq!(code(b"\xff\xfe").as_deref(), Some("import.encoding"));
        assert_eq!(code(b"PK\x03\x04").as_deref(), Some("import.malformed"));
        assert_eq!(code(b"").as_deref(), Some("import.empty"));
    }

    /// Sổ đăng ký (ADR-0025): lấy dòng từ kho theo chiều, dựng tệp từ dòng bất kỳ, ngày sai khuôn thì từ chối.
    #[test]
    fn xuat_so_dang_ky() -> ApiResult<()> {
        let (_dir, h) = open()?;
        h.set_unit_name("UBND phường Mẫu".into())?;
        let draft = ImportDraft::open(CSV.as_bytes().to_vec())?;
        let map = draft.preview().mapping;
        h.commit_import(&draft, map, DocDirection::Incoming, vec![])?;
        let src = h.registry_source(DocDirection::Incoming)?;
        assert_eq!(src.unit_name, "UBND phường Mẫu");
        assert_eq!(src.entries.len(), 2);
        let opts = |from: Option<&str>| RegistryExport {
            direction: DocDirection::Incoming,
            unit_name: src.unit_name.clone(),
            from: from.map(str::to_owned),
            to: None,
        };
        let bytes = export_registry(src.entries.clone(), opts(Some("2026-01-01")))?;
        assert!(bytes.starts_with(b"PK"));
        assert!(export_registry(src.entries.clone(), opts(Some("01/01/2026"))).is_err());
        let font = include_bytes!("../../../../apps/tmylink/assets/fonts/Inter-Regular.ttf").to_vec();
        let pdf = export_registry_pdf(src.entries.clone(), opts(None), font.clone(), font.clone())?;
        assert!(pdf.bytes.starts_with(b"%PDF-"));
        assert!(export_registry_pdf(src.entries.clone(), opts(None), font, vec![1, 2, 3]).is_err());
        Ok(())
    }

    #[test]
    fn xuat_bang_theo_doi_theo_bo_loc_va_ky() -> ApiResult<()> {
        let (_dir, h) = open()?;
        let draft = ImportDraft::open(CSV.as_bytes().to_vec())?;
        let mapping = draft.preview().mapping;
        h.commit_import(&draft, mapping, DocDirection::Incoming, vec![])?;
        let opts = |period, index| TrackingExport {
            period,
            year: 2026,
            index,
            today: "2026-12-16".into(),
            due_soon_days: 3,
        };
        let x = h.export_tracking(query(), opts(TrackingPeriodKind::Quarter, 4))?;
        let back = ImportDraft::open(x)?.preview();
        assert_eq!(back.kind, TableKind::Xlsx);
        assert_eq!(back.headers[1], "Số, ký hiệu & Ngày tháng văn bản");
        assert_eq!(back.sheet_rows.len(), back.sheets.len());
        assert_eq!(back.sheet_rows.iter().sum::<u32>(), back.row_count);
        let again = ImportDraft::open(h.export_tracking(query(), opts(TrackingPeriodKind::Quarter, 4))?)?;
        let m = again.preview().mapping;
        let picked = h.check_import(&again, m.clone(), DocDirection::Incoming, vec![0])?;
        assert_eq!(picked.issues.len(), 2, "văn bản đã có trong kho ⇒ trùng");
        let none = h.check_import(&again, m, DocDirection::Incoming, vec![7]);
        assert_eq!(
            none.err().map(|e| e.code),
            Some("import.empty".to_owned()),
            "chỉ số trang ngoài khoảng"
        );
        let bad = h.export_tracking(query(), opts(TrackingPeriodKind::Month, 13));
        assert_eq!(bad.err().map(|e| e.code), Some("record.invalid".to_owned()));
        let mut o = opts(TrackingPeriodKind::Year, 0);
        o.today = "16/12/2026".into();
        assert!(h.export_tracking(query(), o).is_err());
        Ok(())
    }
}
