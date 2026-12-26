//! Truy vấn lọc / sắp / phân trang / tìm kiếm (ngân sách PLAN mục 4: < 100 ms lọc, < 50 ms tìm ở 10.000 bản ghi).

use rusqlite::types::Value as SqlValue;

use crate::error::{Error, Invalid, Result};
use crate::model::{CivilDate, Direction, Document, Entity, Status, Stored, System};
use crate::store::{Store, read_stored, select_list};
use crate::text;

/// Các cỡ trang cho phép (`DATA_TABLE.md` mục 2).
pub const PAGE_SIZES: [u32; 5] = [10, 20, 50, 100, 200];

/// Trang cần lấy (đánh số từ 1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Page {
    number: u32,
    size: u32,
}

impl Default for Page {
    fn default() -> Self {
        Self { number: 1, size: 10 }
    }
}

impl Page {
    /// Trang `number` (>= 1), cỡ thuộc [`PAGE_SIZES`].
    pub fn new(number: u32, size: u32) -> Result<Self> {
        if number == 0 {
            return Err(Error::invalid("page", Invalid::OutOfRange));
        }
        if !PAGE_SIZES.contains(&size) {
            return Err(Error::invalid("page_size", Invalid::OutOfRange));
        }
        Ok(Self { number, size })
    }

    /// Số trang.
    #[must_use]
    pub fn number(self) -> u32 {
        self.number
    }

    /// Cỡ trang.
    #[must_use]
    pub fn size(self) -> u32 {
        self.size
    }

    /// Vị trí bắt đầu.
    #[must_use]
    pub fn offset(self) -> u64 {
        u64::from(self.number - 1) * u64::from(self.size)
    }
}

/// Một trang kết quả.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageResult<T> {
    /// Bản ghi của trang.
    pub items: Vec<T>,
    /// Tổng số bản ghi khớp.
    pub total: u64,
    /// Trang đã lấy.
    pub page: Page,
}

impl<T> PageResult<T> {
    pub(crate) fn new(items: Vec<T>, total: i64, page: Page) -> Self {
        Self {
            items,
            total: u64::try_from(total).unwrap_or(0),
            page,
        }
    }

    /// Tổng số trang (ít nhất 1).
    #[must_use]
    pub fn pages(&self) -> u64 {
        self.total.div_ceil(u64::from(self.page.size)).max(1)
    }
}

/// Bộ lọc sổ văn bản. Mọi điều kiện kết hợp bằng VÀ.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DocumentFilter {
    /// Ô tìm kiếm (có/không dấu, khớp tiền tố từng từ).
    pub text: Option<String>,
    /// Đến/đi.
    pub direction: Option<Direction>,
    /// Trạng thái thuộc danh sách (rỗng = mọi trạng thái).
    pub statuses: Vec<Status>,
    /// Người xử lý (khớp đúng).
    pub assignee: Option<String>,
    /// Lãnh đạo chỉ đạo (khớp đúng; bảng đôn đốc - ADR-0015 mục 2.1 điểm 4).
    pub leader: Option<String>,
    /// Phòng chuyên môn chủ trì (khớp đúng).
    pub department: Option<String>,
    /// Chỉ văn bản chưa có hạn xử lý.
    pub no_due: bool,
    /// Hạn từ ngày (gồm).
    pub due_from: Option<CivilDate>,
    /// Hạn đến ngày (gồm).
    pub due_to: Option<CivilDate>,
    /// Chỉ văn bản quá hạn tính tới ngày này (hạn < ngày này và chưa xong/huỷ).
    pub overdue_on: Option<CivilDate>,
}

/// Số giá trị tối đa [`crate::Store::document_values`] trả về (ô lọc; người dùng gõ tìm nếu nhiều hơn).
pub const MAX_DISTINCT_VALUES: usize = 500;

/// Cột người/đơn vị lấy giá trị cho ô lọc của bảng đôn đốc.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocumentColumn {
    /// Lãnh đạo chỉ đạo.
    Leader,
    /// Phòng chuyên môn chủ trì.
    Department,
    /// Chuyên viên trực tiếp xử lý.
    Assignee,
}

impl DocumentColumn {
    /// Tên cột SQL (hằng - không bao giờ ghép chuỗi người dùng).
    const fn as_sql(self) -> &'static str {
        match self {
            Self::Leader => "leader",
            Self::Department => "department",
            Self::Assignee => "assignee",
        }
    }
}

/// Cột sắp xếp sổ văn bản.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum DocumentSort {
    /// Theo hạn xử lý (không hạn xếp cuối).
    #[default]
    DueOn,
    /// Theo ngày ban hành.
    IssuedOn,
    /// Theo lần sửa cuối.
    Updated,
    /// Theo số ký hiệu.
    Number,
    /// Theo độ liên quan (chỉ khi có ô tìm kiếm; không có thì như `Updated`).
    Relevance,
}

impl Store {
    /// Lọc + sắp + phân trang sổ văn bản.
    pub fn query_documents(
        &self,
        filter: &DocumentFilter,
        sort: DocumentSort,
        descending: bool,
        page: Page,
    ) -> Result<PageResult<Stored<Document>>> {
        let mut from = String::from("documents d");
        let mut cond = vec!["d.deleted = 0".to_owned()];
        let mut p: Vec<SqlValue> = Vec::new();
        let fts = filter.text.as_deref().and_then(text::fts_query);
        if let Some(q) = fts.as_ref() {
            from.push_str(" JOIN documents_fts ON documents_fts.rowid = d.seq");
            p.push(SqlValue::Text(q.clone()));
            cond.push(format!("documents_fts MATCH ?{}", p.len()));
        }
        if let Some(dir) = filter.direction {
            p.push(SqlValue::Text(dir.as_str().into()));
            cond.push(format!("d.direction = ?{}", p.len()));
        }
        if !filter.statuses.is_empty() {
            let mut ph = Vec::new();
            for s in &filter.statuses {
                p.push(SqlValue::Text(s.as_str().into()));
                ph.push(format!("?{}", p.len()));
            }
            cond.push(format!("d.status IN ({})", ph.join(", ")));
        }
        if let Some(a) = filter.assignee.as_deref() {
            p.push(SqlValue::Text(text_nfc(a)));
            cond.push(format!("d.assignee = ?{}", p.len()));
        }
        if let Some(a) = filter.leader.as_deref() {
            p.push(SqlValue::Text(text_nfc(a)));
            cond.push(format!("d.leader = ?{}", p.len()));
        }
        if let Some(a) = filter.department.as_deref() {
            p.push(SqlValue::Text(text_nfc(a)));
            cond.push(format!("d.department = ?{}", p.len()));
        }
        if filter.no_due {
            cond.push("d.due_on IS NULL".to_owned());
        }
        if let Some(d) = filter.due_from {
            p.push(SqlValue::Text(d.to_string()));
            cond.push(format!("d.due_on >= ?{}", p.len()));
        }
        if let Some(d) = filter.due_to {
            p.push(SqlValue::Text(d.to_string()));
            cond.push(format!("d.due_on <= ?{}", p.len()));
        }
        if let Some(d) = filter.overdue_on {
            p.push(SqlValue::Text(d.to_string()));
            cond.push(format!(
                "d.due_on < ?{} AND d.status IN ('new', 'in_progress')",
                p.len()
            ));
        }
        let dir = if descending { "DESC" } else { "ASC" };
        let order = match (sort, fts.is_some()) {
            (DocumentSort::DueOn, _) => format!("d.due_on IS NULL, d.due_on {dir}, d.seq {dir}"),
            (DocumentSort::IssuedOn, _) => format!("d.issued_on IS NULL, d.issued_on {dir}, d.seq {dir}"),
            (DocumentSort::Number, _) => format!("d.number {dir}, d.seq {dir}"),
            (DocumentSort::Relevance, true) => "documents_fts.rank, d.seq DESC".to_owned(),
            (DocumentSort::Updated | DocumentSort::Relevance, _) => {
                format!("d.updated_ms {dir}, d.seq {dir}")
            }
        };
        let where_ = cond.join(" AND ");
        let total: i64 = self.conn.query_row(
            &format!("SELECT count(*) FROM {from} WHERE {where_}"),
            rusqlite::params_from_iter(p.iter()),
            |r| r.get(0),
        )?;
        let n = p.len();
        p.push(SqlValue::Integer(i64::from(page.size())));
        p.push(SqlValue::Integer(
            i64::try_from(page.offset()).unwrap_or(i64::MAX),
        ));
        let sql = format!(
            "SELECT {} FROM {from} WHERE {where_} ORDER BY {order} LIMIT ?{} OFFSET ?{}",
            select_list(Entity::Document, "d."),
            n + 1,
            n + 2
        );
        let mut stmt = self.conn.prepare_cached(&sql)?;
        let items = stmt
            .query_map(rusqlite::params_from_iter(p.iter()), |r| {
                Ok(read_stored::<Document>(r, Entity::Document))
            })?
            .map(|x| x?)
            .collect::<Result<Vec<_>>>()?;
        Ok(PageResult::new(items, total, page))
    }

    /// Các giá trị khác rỗng, không trùng của một cột người/đơn vị (ô lọc của bảng đôn đốc), sắp theo chữ thường không
    /// dấu, tối đa [`MAX_DISTINCT_VALUES`] giá trị.
    pub fn document_values(&self, column: DocumentColumn) -> Result<Vec<String>> {
        let col = column.as_sql();
        let sql = format!(
            "SELECT DISTINCT {col} FROM documents WHERE deleted = 0 AND {col} <> '' LIMIT {}",
            MAX_DISTINCT_VALUES + 1
        );
        let mut stmt = self.conn.prepare_cached(&sql)?;
        let mut out = stmt
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        out.truncate(MAX_DISTINCT_VALUES);
        out.sort_by_cached_key(|v| (text::fold(v), v.clone()));
        Ok(out)
    }

    /// Tìm hệ thống cho bảng lệnh `Ctrl+K`: mục ghim trước, rồi theo độ liên quan. Ô trống ⇒ mục ghim + thứ tự.
    pub fn search_systems(&self, query: &str, limit: u32) -> Result<Vec<Stored<System>>> {
        let limit = i64::from(limit.clamp(1, 200));
        let cols = select_list(Entity::System, "s.");
        let mut out = Vec::new();
        let mut push = |r: &rusqlite::Row<'_>| -> rusqlite::Result<()> {
            out.push(read_stored::<System>(r, Entity::System));
            Ok(())
        };
        if let Some(q) = text::fts_query(query) {
            let sql = format!(
                "WITH hit(id, rank) AS (
                   SELECT s.id, systems_fts.rank FROM systems s JOIN systems_fts ON systems_fts.rowid = s.seq
                   WHERE systems_fts MATCH ?1
                   UNION ALL
                   SELECT d.id, danhba_fts.rank FROM danhba_systems d JOIN danhba_fts ON danhba_fts.rowid = d.seq
                   WHERE danhba_fts MATCH ?1)
                 SELECT {cols} FROM hit JOIN directory_systems s ON s.id = hit.id
                 ORDER BY s.pinned DESC, hit.rank, s.id LIMIT ?2"
            );
            let mut stmt = self.conn.prepare_cached(&sql)?;
            let mut rows = stmt.query(rusqlite::params![q, limit])?;
            while let Some(r) = rows.next()? {
                push(r)?;
            }
        } else {
            let sql = format!(
                "SELECT {cols} FROM directory_systems s ORDER BY s.pinned DESC, s.sort_order, s.name, s.id LIMIT ?1"
            );
            let mut stmt = self.conn.prepare_cached(&sql)?;
            let mut rows = stmt.query([limit])?;
            while let Some(r) = rows.next()? {
                push(r)?;
            }
        }
        out.into_iter().collect()
    }
}

fn text_nfc(s: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    s.nfc().collect()
}

/// Trần số ngày của [`DocumentStats::due_by_day`].
pub const MAX_STATS_DAYS: u32 = 31;

/// Đếm theo trạng thái.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct StatusCounts {
    /// Mới.
    pub new: u64,
    /// Đang xử lý.
    pub in_progress: u64,
    /// Đã xong.
    pub done: u64,
    /// Huỷ.
    pub cancelled: u64,
}

impl StatusCounts {
    /// Tổng mọi trạng thái.
    #[must_use]
    pub fn total(&self) -> u64 {
        self.new + self.in_progress + self.done + self.cancelled
    }

    fn add(&mut self, status: &str, n: u64) {
        match status {
            "new" => self.new += n,
            "in_progress" => self.in_progress += n,
            "done" => self.done += n,
            _ => self.cancelled += n,
        }
    }
}

/// Số liệu trang Tổng quan (P6) - chỉ đếm, đọc từ kho cục bộ.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DocumentStats {
    /// Văn bản đến theo trạng thái.
    pub incoming: StatusCounts,
    /// Văn bản đi theo trạng thái.
    pub outgoing: StatusCounts,
    /// Chưa xong/huỷ và hạn trước `today`.
    pub overdue: u64,
    /// Chưa xong/huỷ, hạn đúng ngày `today + i` (i = 0..days).
    pub due_by_day: Vec<u64>,
}

impl Store {
    /// Đếm văn bản cho trang Tổng quan. `today` do giao diện quyết theo giờ địa phương; `days` kẹp 1..=31.
    pub fn document_stats(&self, today: CivilDate, days: u32) -> Result<DocumentStats> {
        let days = days.clamp(1, MAX_STATS_DAYS);
        let mut out = DocumentStats {
            due_by_day: vec![0; days as usize],
            ..DocumentStats::default()
        };
        let mut stmt = self.conn.prepare_cached(
            "SELECT direction, status, count(*) FROM documents WHERE deleted = 0 GROUP BY direction, status",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (dir, status, n) = row?;
            let n = u64::try_from(n).unwrap_or(0);
            if dir == Direction::Outgoing.as_str() {
                out.outgoing.add(&status, n);
            } else {
                out.incoming.add(&status, n);
            }
        }
        let today_s = today.to_string();
        out.overdue = u64::try_from(self.conn.query_row(
            "SELECT count(*) FROM documents
             WHERE deleted = 0 AND status IN ('new', 'in_progress') AND due_on < ?1",
            [&today_s],
            |r| r.get::<_, i64>(0),
        )?)
        .unwrap_or(0);
        let mut stmt = self.conn.prepare_cached(
            "SELECT CAST(julianday(due_on) - julianday(?1) AS INTEGER), count(*) FROM documents
             WHERE deleted = 0 AND status IN ('new', 'in_progress')
               AND due_on >= ?1 AND due_on < date(?1, '+' || ?2 || ' days')
             GROUP BY 1",
        )?;
        let rows = stmt.query_map(rusqlite::params![today_s, days], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (k, n) = row?;
            if let Some(slot) = usize::try_from(k).ok().and_then(|k| out.due_by_day.get_mut(k)) {
                *slot += u64::try_from(n).unwrap_or(0);
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_rules() {
        assert!(Page::new(0, 10).is_err());
        assert!(Page::new(1, 25).is_err());
        let p = Page::new(3, 20).unwrap();
        assert_eq!((p.number(), p.size(), p.offset()), (3, 20, 40));
        assert_eq!(Page::default().size(), 10);
        let r: PageResult<u8> = PageResult::new(vec![], 41, p);
        assert_eq!(r.pages(), 3);
        assert_eq!(PageResult::<u8>::new(vec![], 0, p).pages(), 1);
    }
}
