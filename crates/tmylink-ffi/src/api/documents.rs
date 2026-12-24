//! Sổ văn bản đến/đi (P5): bọc [`tmylink_core::Store::query_documents`] + thêm/sửa/xoá cho Dart.
//!
//! Hợp đồng phân trang theo `DATA_TABLE.md` mục 8: cỡ trang lạ quy về mốc hợp lệ gần nhất không lớn hơn nó (không báo
//! lỗi), trần 200; trang vượt trang cuối trả danh sách rỗng kèm tổng đúng. "Hôm nay" (quá hạn, ngày xong) do Dart
//! quyết theo giờ địa phương và truyền xuống dạng `YYYY-MM-DD` - lõi không phụ thuộc múi giờ.

use tmylink_core::query::PAGE_SIZES;
use tmylink_core::{
    CivilDate, Direction, Document, DocumentFilter, DocumentSort, Invalid, Page, Status, Stored,
};

use super::directory::DirectoryHandle;
use super::error::{ApiError, ApiResult};

/// Hướng văn bản.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocDirection {
    /// Văn bản đến.
    Incoming,
    /// Văn bản đi.
    Outgoing,
}

/// Trạng thái xử lý. "Quá hạn" không phải trạng thái - tính từ hạn + hôm nay.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocStatus {
    /// Mới.
    New,
    /// Đang xử lý.
    InProgress,
    /// Đã xong.
    Done,
    /// Huỷ / không xử lý.
    Cancelled,
}

/// Cột sắp xếp.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocSort {
    /// Hạn xử lý (không hạn xếp cuối).
    DueOn,
    /// Ngày ban hành.
    IssuedOn,
    /// Lần sửa cuối.
    Updated,
    /// Số, ký hiệu.
    Number,
    /// Độ liên quan (chỉ khi có ô tìm; không có thì như `Updated`).
    Relevance,
}

/// Một văn bản (DTO). Ngày dạng `YYYY-MM-DD`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentDto {
    /// Id.
    pub id: String,
    /// Đến/đi.
    pub direction: DocDirection,
    /// Số, ký hiệu.
    pub number: String,
    /// Ngày ban hành.
    pub issued_on: Option<String>,
    /// Ngày nhận.
    pub received_on: Option<String>,
    /// Cơ quan ban hành / nơi nhận.
    pub issuer: String,
    /// Trích yếu.
    pub summary: String,
    /// Người xử lý.
    pub assignee: String,
    /// Bộ phận xử lý.
    pub department: String,
    /// Hạn xử lý.
    pub due_on: Option<String>,
    /// Trạng thái.
    pub status: DocStatus,
    /// Độ khẩn 0 Thường, 1 Khẩn, 2 Hoả tốc (ADR-0016).
    pub priority: i64,
    /// Ngày xong.
    pub done_on: Option<String>,
    /// Lãnh đạo chỉ đạo.
    pub leader: String,
    /// Phòng / đơn vị phối hợp.
    pub co_departments: String,
    /// Sản phẩm / văn bản kết quả.
    pub expected_output: String,
    /// Ghi chú.
    pub remark: String,
    /// Lần sửa cuối (ms Unix).
    pub updated_ms: i64,
}

/// Dữ liệu biểu mẫu thêm/sửa. Ngày `YYYY-MM-DD` hoặc `None`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentInput {
    /// Đến/đi.
    pub direction: DocDirection,
    /// Số, ký hiệu.
    pub number: String,
    /// Ngày ban hành.
    pub issued_on: Option<String>,
    /// Ngày nhận.
    pub received_on: Option<String>,
    /// Cơ quan ban hành / nơi nhận.
    pub issuer: String,
    /// Trích yếu (bắt buộc).
    pub summary: String,
    /// Người xử lý.
    pub assignee: String,
    /// Bộ phận xử lý.
    pub department: String,
    /// Hạn xử lý.
    pub due_on: Option<String>,
    /// Trạng thái.
    pub status: DocStatus,
    /// Độ khẩn 0-2: Thường, Khẩn, Hoả tốc (ADR-0016).
    pub priority: i64,
    /// Ngày xong - chỉ giữ khi trạng thái `Done` (trạng thái khác ⇒ bỏ).
    pub done_on: Option<String>,
    /// Lãnh đạo chỉ đạo.
    pub leader: String,
    /// Phòng / đơn vị phối hợp.
    pub co_departments: String,
    /// Sản phẩm / văn bản kết quả.
    pub expected_output: String,
    /// Ghi chú.
    pub remark: String,
}

/// Cột người/đơn vị cho ô lọc bảng đôn đốc.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocValueColumn {
    /// Lãnh đạo chỉ đạo.
    Leader,
    /// Phòng chuyên môn chủ trì.
    Department,
    /// Chuyên viên trực tiếp xử lý.
    Assignee,
}

impl From<DocValueColumn> for tmylink_core::DocumentColumn {
    fn from(c: DocValueColumn) -> Self {
        match c {
            DocValueColumn::Leader => Self::Leader,
            DocValueColumn::Department => Self::Department,
            DocValueColumn::Assignee => Self::Assignee,
        }
    }
}

/// Truy vấn bảng văn bản.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentQuery {
    /// Ô tìm (có/không dấu).
    pub text: Option<String>,
    /// Đến/đi (`None` = cả hai).
    pub direction: Option<DocDirection>,
    /// Trạng thái thuộc danh sách (rỗng = mọi trạng thái).
    pub statuses: Vec<DocStatus>,
    /// Người xử lý (khớp đúng).
    pub assignee: Option<String>,
    /// Lãnh đạo chỉ đạo (khớp đúng; bảng đôn đốc).
    pub leader: Option<String>,
    /// Phòng chuyên môn chủ trì (khớp đúng; bảng đôn đốc).
    pub department: Option<String>,
    /// Chỉ văn bản chưa có hạn.
    pub no_due: bool,
    /// Hạn từ ngày (gồm).
    pub due_from: Option<String>,
    /// Hạn đến ngày (gồm).
    pub due_to: Option<String>,
    /// Chỉ văn bản quá hạn tính tới ngày này (hôm nay theo giờ địa phương).
    pub overdue_on: Option<String>,
    /// Cột sắp.
    pub sort: DocSort,
    /// Giảm dần.
    pub descending: bool,
    /// Trang (từ 1; 0 ⇒ 1).
    pub page: u32,
    /// Cỡ trang - lạ ⇒ mốc hợp lệ gần nhất không lớn hơn (`DATA_TABLE.md` 8.1).
    pub page_size: u32,
}

/// Một trang kết quả + tổng để hiện "1-10 / 42 (lọc từ 128)".
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentPage {
    /// Bản ghi.
    pub items: Vec<DocumentDto>,
    /// Tổng bản ghi khớp bộ lọc.
    pub total: u32,
    /// Tổng bản ghi cùng hướng (đến/đi) khi bỏ mọi lọc khác - để ghi "(lọc từ N)".
    pub unfiltered_total: u32,
    /// Trang đã lấy.
    pub page: u32,
    /// Cỡ trang đã áp (sau khi quy về mốc hợp lệ).
    pub page_size: u32,
    /// Tổng số trang (ít nhất 1).
    pub total_pages: u32,
}

/// Đoạn chữ có dấu hiệu văn bản mật hay không - đồng bộ, dùng ngay khi gõ.
#[must_use]
#[flutter_rust_bridge::frb(sync)]
pub fn text_looks_confidential(text: &str) -> bool {
    tmylink_core::tabular::text_looks_confidential(text)
}

/// Từng đoạn chữ có dấu hiệu văn bản mật hay không (cùng luật máy chủ) - kiểm trước khi đưa văn bản lên đơn vị.
#[must_use]
pub fn texts_look_confidential(texts: Vec<String>) -> Vec<bool> {
    texts
        .iter()
        .map(|t| tmylink_core::tabular::text_looks_confidential(t))
        .collect()
}

/// Cỡ trang hợp lệ: mốc lớn nhất không vượt `n`; nhỏ hơn mốc đầu ⇒ mốc đầu (`DATA_TABLE.md` 8.1).
#[must_use]
pub(crate) fn normalize_page_size(n: u32) -> u32 {
    PAGE_SIZES
        .iter()
        .rev()
        .copied()
        .find(|s| *s <= n)
        .unwrap_or(PAGE_SIZES[0])
}

impl From<DocDirection> for Direction {
    fn from(d: DocDirection) -> Self {
        match d {
            DocDirection::Incoming => Self::Incoming,
            DocDirection::Outgoing => Self::Outgoing,
        }
    }
}

impl From<Direction> for DocDirection {
    fn from(d: Direction) -> Self {
        match d {
            Direction::Incoming => Self::Incoming,
            Direction::Outgoing => Self::Outgoing,
        }
    }
}

impl From<DocStatus> for Status {
    fn from(s: DocStatus) -> Self {
        match s {
            DocStatus::New => Self::New,
            DocStatus::InProgress => Self::InProgress,
            DocStatus::Done => Self::Done,
            DocStatus::Cancelled => Self::Cancelled,
        }
    }
}

impl From<Status> for DocStatus {
    fn from(s: Status) -> Self {
        match s {
            Status::New => Self::New,
            Status::InProgress => Self::InProgress,
            Status::Done => Self::Done,
            Status::Cancelled => Self::Cancelled,
        }
    }
}

impl From<DocSort> for DocumentSort {
    fn from(s: DocSort) -> Self {
        match s {
            DocSort::DueOn => Self::DueOn,
            DocSort::IssuedOn => Self::IssuedOn,
            DocSort::Updated => Self::Updated,
            DocSort::Number => Self::Number,
            DocSort::Relevance => Self::Relevance,
        }
    }
}

/// Ngày `YYYY-MM-DD`; chuỗi rỗng = không có; sai ⇒ `record.invalid` kèm tên trường.
fn date(field: &'static str, v: Option<&str>) -> ApiResult<Option<CivilDate>> {
    match v.map(str::trim) {
        None | Some("") => Ok(None),
        Some(s) => s.parse::<CivilDate>().map(Some).map_err(|_| {
            ApiError::from(tmylink_core::Error::Invalid {
                field,
                reason: Invalid::Format,
            })
        }),
    }
}

fn dto(s: Stored<Document>) -> DocumentDto {
    let d = s.data;
    let text = |v: Option<CivilDate>| v.map(|x| x.to_string());
    DocumentDto {
        id: s.id,
        direction: d.direction.into(),
        number: d.number,
        issued_on: text(d.issued_on),
        received_on: text(d.received_on),
        issuer: d.issuer,
        summary: d.summary,
        assignee: d.assignee,
        department: d.department,
        due_on: text(d.due_on),
        status: d.status.into(),
        priority: d.priority,
        done_on: text(d.done_on),
        leader: d.leader,
        co_departments: d.co_departments,
        expected_output: d.expected_output,
        remark: d.remark,
        updated_ms: s.updated_ms,
    }
}

/// Chuyển biểu mẫu thành bản ghi lõi: cắt khoảng trắng đầu/cuối, kiểm ngày; ngày xong chỉ giữ khi `Done`.
pub(crate) fn to_document(i: DocumentInput) -> ApiResult<Document> {
    let status: Status = i.status.into();
    let done_on = if status == Status::Done {
        date("done_on", i.done_on.as_deref())?
    } else {
        None
    };
    Ok(Document {
        direction: i.direction.into(),
        number: i.number.trim().to_owned(),
        issued_on: date("issued_on", i.issued_on.as_deref())?,
        received_on: date("received_on", i.received_on.as_deref())?,
        issuer: i.issuer.trim().to_owned(),
        summary: i.summary.trim().to_owned(),
        assignee: i.assignee.trim().to_owned(),
        department: i.department.trim().to_owned(),
        due_on: date("due_on", i.due_on.as_deref())?,
        status,
        priority: i.priority,
        done_on,
        leader: i.leader.trim().to_owned(),
        co_departments: i.co_departments.trim().to_owned(),
        expected_output: i.expected_output.trim().to_owned(),
        remark: i.remark.trim().to_owned(),
    })
}

/// Bộ lọc lõi + cột sắp + chiều từ truy vấn của bảng (dùng chung cho xem bảng và xuất tệp).
pub(crate) fn query_filter(q: &DocumentQuery) -> ApiResult<(DocumentFilter, DocumentSort, bool)> {
    let filter = DocumentFilter {
        text: q.text.clone().filter(|t| !t.trim().is_empty()),
        direction: q.direction.map(Into::into),
        statuses: q.statuses.iter().copied().map(Into::into).collect(),
        assignee: q.assignee.clone().filter(|a| !a.trim().is_empty()),
        leader: q.leader.clone().filter(|a| !a.trim().is_empty()),
        department: q.department.clone().filter(|a| !a.trim().is_empty()),
        no_due: q.no_due,
        due_from: date("due_from", q.due_from.as_deref())?,
        due_to: date("due_to", q.due_to.as_deref())?,
        overdue_on: date("overdue_on", q.overdue_on.as_deref())?,
    };
    Ok((filter, q.sort.into(), q.descending))
}

impl DirectoryHandle {
    /// Ghi (đè) nháp biểu mẫu đang sửa dở ngay trước khi chạy bộ cài (`APP_INTEGRITY.md` 2.7 bước 4). Nháp nằm trong kho
    /// SQLCipher, không đồng bộ, không vào `.tsubak`. Lỗi `record.invalid` (`draft_slot`/`draft`) khi tên ô sai/quá cỡ.
    pub fn put_draft(&self, slot: String, content: String) -> ApiResult<()> {
        Ok(self.lock()?.put_draft(&slot, &content)?)
    }

    /// Lấy nháp rồi xoá (đọc một lần, ở lần mở đầu sau cập nhật).
    pub fn take_draft(&self, slot: String) -> ApiResult<Option<String>> {
        Ok(self.lock()?.take_draft(&slot)?)
    }

    /// Xoá nháp (cài đặt lỗi ⇒ biểu mẫu vẫn mở, nháp đã ghi thành cũ).
    pub fn clear_draft(&self, slot: String) -> ApiResult<()> {
        Ok(self.lock()?.clear_draft(&slot)?)
    }

    /// Lọc + sắp + phân trang sổ văn bản.
    pub fn query_documents(&self, query: DocumentQuery) -> ApiResult<DocumentPage> {
        let size = normalize_page_size(query.page_size);
        let number = query.page.max(1);
        let (filter, sort, descending) = query_filter(&query)?;
        let store = self.lock()?;
        let r = store.query_documents(&filter, sort, descending, Page::new(number, size)?)?;
        let base = DocumentFilter {
            direction: filter.direction,
            ..DocumentFilter::default()
        };
        let unfiltered_total = if base == filter {
            r.total
        } else {
            store
                .query_documents(&base, DocumentSort::Updated, true, Page::default())?
                .total
        };
        let n32 = |n: u64| u32::try_from(n).unwrap_or(u32::MAX);
        Ok(DocumentPage {
            total: n32(r.total),
            unfiltered_total: n32(unfiltered_total),
            page: number,
            page_size: size,
            total_pages: n32(r.pages()),
            items: r.items.into_iter().map(dto).collect(),
        })
    }

    /// Giá trị khác rỗng, không trùng của một cột (ô lọc bảng đôn đốc), sắp không dấu, tối đa 500.
    pub fn document_values(&self, column: DocValueColumn) -> ApiResult<Vec<String>> {
        Ok(self.lock()?.document_values(column.into())?)
    }

    /// Một văn bản; không có ⇒ `record.not_found`.
    pub fn get_document(&self, id: String) -> ApiResult<DocumentDto> {
        self.lock()?
            .get::<Document>(&id)?
            .map(dto)
            .ok_or_else(|| ApiError::new("record.not_found", "không tìm thấy văn bản"))
    }

    /// Thêm văn bản. Sai ⇒ `record.invalid` kèm `field`.
    pub fn create_document(&self, input: DocumentInput) -> ApiResult<DocumentDto> {
        let doc = to_document(input)?;
        Ok(dto(self.lock()?.insert(&doc)?))
    }

    /// Sửa văn bản.
    pub fn update_document(&self, id: String, input: DocumentInput) -> ApiResult<DocumentDto> {
        let doc = to_document(input)?;
        Ok(dto(self.lock()?.update(&id, &doc)?))
    }

    /// Xoá văn bản (bia mộ - đồng bộ xoá sang thiết bị khác).
    pub fn delete_document(&self, id: String) -> ApiResult<()> {
        Ok(self.lock()?.delete::<Document>(&id)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::directory::generate_db_key;

    fn open() -> ApiResult<(tempfile::TempDir, DirectoryHandle)> {
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let path = dir.path().join("t.db").to_string_lossy().into_owned();
        let h = DirectoryHandle::open(path, generate_db_key()?, true)?;
        Ok((dir, h))
    }

    fn input(summary: &str) -> DocumentInput {
        DocumentInput {
            direction: DocDirection::Incoming,
            number: " 12/UBND-VP ".into(),
            issued_on: Some("2026-12-01".into()),
            received_on: Some("2026-12-02".into()),
            issuer: "UBND tỉnh Mẫu".into(),
            summary: summary.into(),
            assignee: "Nguyễn Văn Mẫu".into(),
            department: "Văn phòng".into(),
            due_on: Some("2026-12-10".into()),
            status: DocStatus::New,
            priority: 1,
            done_on: Some("2026-12-05".into()),
            leader: " Lãnh đạo Mẫu ".into(),
            co_departments: "Phòng Mẫu".into(),
            expected_output: "Báo cáo".into(),
            remark: String::new(),
        }
    }

    fn query() -> DocumentQuery {
        DocumentQuery {
            text: None,
            direction: Some(DocDirection::Incoming),
            statuses: vec![],
            assignee: None,
            leader: None,
            department: None,
            no_due: false,
            due_from: None,
            due_to: None,
            overdue_on: None,
            sort: DocSort::DueOn,
            descending: false,
            page: 1,
            page_size: 10,
        }
    }

    #[test]
    fn co_trang_quy_ve_moc_hop_le() {
        assert_eq!(normalize_page_size(0), 10);
        assert_eq!(normalize_page_size(25), 20);
        assert_eq!(normalize_page_size(200), 200);
        assert_eq!(normalize_page_size(5000), 200);
    }

    #[test]
    fn them_sua_xoa_va_loc() -> ApiResult<()> {
        let (_dir, h) = open()?;
        let a = h.create_document(input("Kế hoạch chuyển đổi số mẫu"))?;
        assert_eq!(a.number, "12/UBND-VP");
        assert_eq!(
            (a.leader.as_str(), a.expected_output.as_str()),
            ("Lãnh đạo Mẫu", "Báo cáo"),
            "4 trường v5 khứ hồi + cắt khoảng trắng"
        );
        // Trạng thái khác `Done` ⇒ bỏ ngày xong.
        assert_eq!(a.done_on, None);
        let mut b = input("Báo cáo tình hình mẫu");
        b.due_on = Some("2026-12-03".into());
        b.status = DocStatus::Done;
        let b = h.create_document(b)?;
        assert_eq!(b.done_on.as_deref(), Some("2026-12-05"));
        let mut out = input("Công văn đi mẫu");
        out.direction = DocDirection::Outgoing;
        h.create_document(out)?;

        let p = h.query_documents(query())?;
        assert_eq!((p.total, p.unfiltered_total, p.total_pages), (2, 2, 1));
        assert_eq!(p.items[0].id, b.id, "hạn sớm hơn xếp trước");

        let p = h.query_documents(DocumentQuery {
            text: Some("chuyen doi".into()),
            ..query()
        })?;
        assert_eq!((p.total, p.unfiltered_total), (1, 2));
        assert_eq!(p.items[0].id, a.id);

        // Quá hạn tính tới 11/12: chỉ văn bản chưa xong có hạn < 11/12 - b đã xong nên không tính.
        let p = h.query_documents(DocumentQuery {
            overdue_on: Some("2026-12-11".into()),
            ..query()
        })?;
        assert_eq!(p.total, 1);
        assert_eq!(p.items[0].id, a.id);

        let p = h.query_documents(DocumentQuery {
            statuses: vec![DocStatus::Done],
            page: 9,
            page_size: 33,
            ..query()
        })?;
        assert_eq!((p.total, p.items.len(), p.page_size, p.page), (1, 0, 20, 9));

        let mut edit = input("Kế hoạch chuyển đổi số (sửa)");
        edit.status = DocStatus::InProgress;
        let a2 = h.update_document(a.id.clone(), edit)?;
        assert_eq!(a2.status, DocStatus::InProgress);
        assert_eq!(
            h.get_document(a.id.clone())?.summary,
            "Kế hoạch chuyển đổi số (sửa)"
        );

        h.delete_document(a.id.clone())?;
        assert_eq!(
            h.get_document(a.id).map_err(|e| e.code).err().as_deref(),
            Some("record.not_found")
        );
        assert_eq!(h.query_documents(query())?.total, 1);
        Ok(())
    }

    #[test]
    fn loi_bieu_mau_chi_dung_truong() -> ApiResult<()> {
        let (_dir, h) = open()?;
        let field = |i: DocumentInput| h.create_document(i).err().and_then(|e| e.field);
        assert_eq!(field(input("  ")).as_deref(), Some("summary"));
        let mut i = input("x");
        i.due_on = Some("2026-02-30".into());
        assert_eq!(field(i).as_deref(), Some("due_on"));
        let mut i = input("x");
        i.received_on = Some("2026-11-01".into());
        assert_eq!(field(i).as_deref(), Some("received_on"));
        let mut i = input("x");
        i.priority = 5;
        assert_eq!(field(i).as_deref(), Some("priority"));
        let mut i = input("x");
        i.issued_on = Some(String::new());
        i.received_on = Some(" ".into());
        assert!(h.create_document(i).is_ok(), "ngày rỗng = không có");
        let bad = h.query_documents(DocumentQuery {
            due_from: Some("hôm qua".into()),
            ..query()
        });
        assert_eq!(bad.err().and_then(|e| e.field).as_deref(), Some("due_from"));
        Ok(())
    }
}
