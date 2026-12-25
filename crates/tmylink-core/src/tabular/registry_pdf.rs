//! Sổ đăng ký văn bản dạng `.pdf` (ADR-0025): cùng nội dung, cùng thứ tự với `.xlsx`, khổ A4 ngang, lặp tiêu đề mỗi trang.
//!
//! Phông do app đưa vào (Inter đã đóng gói sẵn), chỉ nhúng các chữ có dùng. Không đọc PDF, không chạy mã, không liên kết ngoài. Chữ ghi kèm bảng
//! `ToUnicode` nên tìm và chép được trong trình xem PDF.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Write as _;

use pdf_writer::types::{CidFontType, FontFlags, SystemInfo, UnicodeCmap};
use pdf_writer::{Content, Filter, Finish, Name, Pdf, Rect, Ref, Str, TextStr};
use skrifa::instance::{LocationRef, Size};
use skrifa::{FontRef, GlyphId, MetadataProvider as _};
use subsetter::GlyphRemapper;
use unicode_normalization::UnicodeNormalization;

use super::registry::{
    INCOMING_HEADERS, INCOMING_WIDTHS, OUTGOING_HEADERS, OUTGOING_WIDTHS, RegistryCell, RegistryEntry,
    RegistryOptions, cover_lines, registry_cells, sorted,
};
use super::{MAX_ROWS, TableError};
use crate::error::{Error, Invalid, Result};
use crate::model::Direction;

/// A4 ngang (điểm).
const PAGE: (f32, f32) = (841.89, 595.28);
const MARGIN: f32 = 34.0;
const BOTTOM: f32 = 42.0;
const SIZE: f32 = 9.0;
const LEAD: f32 = 12.5;
const PAD: f32 = 4.0;
/// Cột ngày rộng ít nhất chừng này: đủ `dd/mm/yyyy` và lề hai bên.
const DATE_WIDTH: f32 = 60.0;
/// Mỗi văn bản cao ít nhất chừng này dòng: đủ chỗ ký nhận bằng tay.
const MIN_LINES: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Weight {
    Regular,
    Bold,
}

/// Một phông đang dùng: chữ nào ra ô chữ (glyph) nào, rộng bao nhiêu.
struct Font<'a> {
    data: &'a [u8],
    face: FontRef<'a>,
    em: f32,
    cache: HashMap<char, (u16, f32)>,
    glyphs: GlyphRemapper,
    /// Ô chữ mới ⇒ (chữ, bề rộng phần nghìn em).
    used: BTreeMap<u16, (char, f32)>,
    /// Chữ không có trong phông (in thành ô vuông).
    missing: BTreeSet<char>,
}

impl<'a> Font<'a> {
    fn new(data: &'a [u8]) -> Result<Self> {
        let face = FontRef::new(data).map_err(|_| Error::from(TableError::Export))?;
        let em = f32::from(
            face.metrics(Size::unscaled(), LocationRef::default())
                .units_per_em,
        );
        if em <= 0.0 {
            return Err(TableError::Export.into());
        }
        Ok(Self {
            em,
            data,
            face,
            cache: HashMap::new(),
            glyphs: GlyphRemapper::new(),
            used: BTreeMap::new(),
            missing: BTreeSet::new(),
        })
    }

    /// (ô chữ gốc, bề rộng tính theo em).
    fn glyph(&mut self, c: char) -> (u16, f32) {
        if let Some(g) = self.cache.get(&c) {
            return *g;
        }
        let id = self
            .face
            .charmap()
            .map(c)
            .and_then(|g| u16::try_from(g.to_u32()).ok())
            .unwrap_or(0);
        let w = self
            .face
            .glyph_metrics(Size::unscaled(), LocationRef::default())
            .advance_width(GlyphId::from(id))
            .unwrap_or(0.0);
        let g = (id, w / self.em);
        self.cache.insert(c, g);
        g
    }

    fn width(&mut self, s: &str, size: f32) -> f32 {
        s.chars().map(|c| self.glyph(c).1).sum::<f32>() * size
    }

    /// Mã hai byte của từng ô chữ (Identity-H).
    fn encode(&mut self, s: &str) -> Vec<u8> {
        s.chars()
            .flat_map(|c| {
                let (gid, w) = self.glyph(c);
                if gid == 0 {
                    self.missing.insert(c);
                }
                let new = self.glyphs.remap(gid);
                self.used.entry(new).or_insert((c, w * 1000.0));
                new.to_be_bytes()
            })
            .collect()
    }
}

/// Bỏ ký tự điều khiển và ký tự vốn không nhìn thấy; dấu đầu dòng của Word (phông Symbol) đổi thành `•`; ghép dấu (phông có sẵn chữ Việt dựng sẵn, không cần xếp dấu rời).
fn clean(s: &str) -> String {
    s.nfc()
        .filter(|c| {
            !matches!(
                c,
                '\u{ad}' | '\u{200b}'..='\u{200f}' | '\u{2060}' | '\u{feff}' | '\u{fe0e}' | '\u{fe0f}'
            )
        })
        .map(|c| match c {
            '\n' => c,
            '\u{f0b7}' => '•',
            _ if c.is_control() => ' ',
            _ => c,
        })
        .collect()
}

/// Ngắt dòng theo từ; từ dài hơn cột thì cắt giữa từ. Không bao giờ bỏ chữ.
fn wrap(f: &mut Font<'_>, text: &str, width: f32) -> Vec<String> {
    let mut out = Vec::new();
    for para in clean(text).split('\n') {
        let mut line = String::new();
        let mut w = 0.0_f32;
        for word in para.split_whitespace() {
            let ww = f.width(word, SIZE);
            let first = f.width(word.split_inclusive(['-', '/']).next().unwrap_or(word), SIZE);
            let space = if line.is_empty() { 0.0 } else { f.width(" ", SIZE) };
            if !line.is_empty() && w + space + ww > width && (ww <= width || w + space + first > width) {
                out.push(std::mem::take(&mut line));
                w = 0.0;
            } else if !line.is_empty() {
                line.push(' ');
                w += space;
            }
            // Số ký hiệu dài: ưu tiên xuống dòng sau `-`, `/`.
            for part in word.split_inclusive(['-', '/']) {
                if !line.is_empty() && w + f.width(part, SIZE) > width {
                    out.push(std::mem::take(&mut line));
                    w = 0.0;
                }
                for c in part.chars() {
                    let cw = f.glyph(c).1 * SIZE;
                    if !line.is_empty() && w + cw > width {
                        out.push(std::mem::take(&mut line));
                        w = 0.0;
                    }
                    line.push(c);
                    w += cw;
                }
            }
        }
        if !line.is_empty() {
            out.push(line);
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq)]
struct Run {
    weight: Weight,
    size: f32,
    x: f32,
    y: f32,
    text: String,
}

/// Một trang đã xếp: chữ và khung ô `(x, y dưới, rộng, cao)`.
#[derive(Debug, Default)]
struct Sheet {
    texts: Vec<Run>,
    boxes: Vec<(f32, f32, f32, f32)>,
}

/// Số dòng ⇒ điểm; số dòng một trang luôn nhỏ hơn nhiều so với trần `u16`.
fn lines_height(n: usize) -> f32 {
    f32::from(u16::try_from(n).unwrap_or(u16::MAX)) * LEAD
}

struct Layout<'a> {
    /// Thường, đậm.
    fonts: [Font<'a>; 2],
    /// Mép trái từng cột, thêm mép phải của cột cuối.
    edges: Vec<f32>,
    headers: [&'static str; 10],
    sheets: Vec<Sheet>,
    /// Mép dưới của dòng vừa vẽ trên trang cuối.
    y: f32,
}

impl<'a> Layout<'a> {
    fn new(fonts: [Font<'a>; 2], direction: Direction) -> Self {
        // Cột ngày, và cột trích yếu nhường chỗ cho chúng.
        let (headers, widths, dates, summary): (_, _, &[usize], _) = match direction {
            Direction::Incoming => (INCOMING_HEADERS, INCOMING_WIDTHS, &[0, 4], 5),
            Direction::Outgoing => (OUTGOING_HEADERS, OUTGOING_WIDTHS, &[1], 2),
        };
        #[allow(clippy::cast_possible_truncation)] // bề rộng cột là hằng số nhỏ
        let widths = widths.map(|w| w as f32);
        let scale = (PAGE.0 - 2.0 * MARGIN) / widths.iter().sum::<f32>();
        let mut widths = widths.map(|w| w * scale);
        for d in dates {
            let more = (DATE_WIDTH - widths[*d]).max(0.0);
            widths[*d] += more;
            widths[summary] -= more;
        }
        let mut edges = vec![MARGIN];
        let mut x = MARGIN;
        for w in widths {
            x += w;
            edges.push(x);
        }
        Self {
            fonts,
            edges,
            headers,
            sheets: Vec::new(),
            y: 0.0,
        }
    }

    fn font(&mut self, w: Weight) -> &mut Font<'a> {
        &mut self.fonts[usize::from(w == Weight::Bold)]
    }

    fn sheet(&mut self) -> &mut Sheet {
        if self.sheets.is_empty() {
            self.sheets.push(Sheet::default());
        }
        let last = self.sheets.len() - 1;
        &mut self.sheets[last]
    }

    fn centered(&mut self, weight: Weight, size: f32, (left, right): (f32, f32), y: f32, text: &str) {
        let text = clean(text);
        let x = (left + right - self.font(weight).width(&text, size)) / 2.0;
        self.sheet().texts.push(Run {
            weight,
            size,
            x,
            y,
            text,
        });
    }

    fn cover(&mut self, rows: &[&RegistryEntry], opts: &RegistryOptions) {
        self.sheets.push(Sheet::default());
        self.sheet()
            .boxes
            .push((MARGIN, MARGIN, PAGE.0 - 2.0 * MARGIN, PAGE.1 - 2.0 * MARGIN));
        let room = PAGE.0 - 4.0 * MARGIN;
        for (r, text, size, bold, _) in cover_lines(rows, opts) {
            let weight = if bold { Weight::Bold } else { Weight::Regular };
            let mut size = f32::from(u16::try_from(size).unwrap_or(13));
            // Tên đơn vị dài: thu nhỏ cho vừa một dòng, không tràn khung.
            let w = self.font(weight).width(&clean(&text), size);
            if w > room {
                size *= room / w;
            }
            let y = PAGE.1 - 62.0 - f32::from(u16::try_from(r).unwrap_or(0)) * 20.5;
            self.centered(weight, size, (MARGIN, PAGE.0 - MARGIN), y, &text);
        }
    }

    /// Trang nội dung mới: tiêu đề cột và dòng (1)…(10).
    fn content_sheet(&mut self) {
        self.sheets.push(Sheet::default());
        self.y = PAGE.1 - MARGIN;
        let heads: Vec<Vec<String>> = (0..10)
            .map(|c| {
                let w = self.edges[c + 1] - self.edges[c] - 2.0 * PAD;
                let h = self.headers[c];
                wrap(self.font(Weight::Bold), h, w)
            })
            .collect();
        let index: Vec<Vec<String>> = (1..=10).map(|n| vec![format!("({n})")]).collect();
        for (cells, weight) in [(heads, Weight::Bold), (index, Weight::Regular)] {
            let n = cells.iter().map(Vec::len).max().unwrap_or(1);
            self.row(&cells, 0, n, weight, |_| true);
        }
    }

    /// Vẽ dòng chữ thứ `from..from + n` của các ô thành một hàng có khung.
    fn row(
        &mut self,
        cells: &[Vec<String>],
        from: usize,
        n: usize,
        weight: Weight,
        center: impl Fn(usize) -> bool,
    ) {
        let height = lines_height(n) + 2.0 * PAD;
        let top = self.y;
        self.y -= height;
        for (c, lines) in cells.iter().enumerate() {
            let (left, right) = (self.edges[c], self.edges[c + 1]);
            let bottom = self.y;
            self.sheet().boxes.push((left, bottom, right - left, height));
            for (i, text) in lines.iter().skip(from).take(n).enumerate() {
                let y = top - PAD - lines_height(i) - SIZE;
                if center(c) {
                    self.centered(weight, SIZE, (left, right), y, text);
                } else {
                    self.sheet().texts.push(Run {
                        weight,
                        size: SIZE,
                        x: left + PAD,
                        y,
                        text: text.clone(),
                    });
                }
            }
        }
    }

    /// Số dòng chữ còn xếp được trên trang hiện tại.
    fn room(&self) -> usize {
        let free = self.y - BOTTOM - 2.0 * PAD;
        (1..100).take_while(|n| lines_height(*n) <= free).count()
    }

    fn entry(&mut self, e: &RegistryEntry, direction: Direction) {
        let cells = registry_cells(e, direction);
        let lines: Vec<Vec<String>> = cells
            .iter()
            .enumerate()
            .map(|(c, v)| {
                let w = self.edges[c + 1] - self.edges[c] - 2.0 * PAD;
                match v {
                    RegistryCell::Date(d) => vec![super::date_vn(*d)],
                    RegistryCell::Text(t) => wrap(self.font(Weight::Regular), t, w),
                    RegistryCell::Blank => Vec::new(),
                }
            })
            .collect();
        let total = lines.iter().map(Vec::len).max().unwrap_or(0).max(MIN_LINES);
        // Không đủ chỗ cho cả hàng ⇒ sang trang mới; hàng dài hơn cả trang thì cắt tiếp qua trang sau, không mất chữ.
        if self.room() < total {
            self.content_sheet();
        }
        let mut from = 0;
        while from < total {
            let n = self.room().clamp(1, total - from);
            self.row(&lines, from, n, Weight::Regular, |c| {
                matches!(cells[c], RegistryCell::Date(_))
            });
            from += n;
            if from < total {
                self.content_sheet();
            }
        }
    }
}

fn layout<'a>(
    entries: &[RegistryEntry],
    opts: &RegistryOptions,
    regular: &'a [u8],
    bold: &'a [u8],
) -> Result<Layout<'a>> {
    if entries.len() > MAX_ROWS {
        return Err(Error::invalid("entries", Invalid::OutOfRange));
    }
    let rows = sorted(entries, opts.direction);
    let mut l = Layout::new([Font::new(regular)?, Font::new(bold)?], opts.direction);
    l.cover(&rows, opts);
    l.content_sheet();
    if rows.is_empty() {
        l.entry(&RegistryEntry::default(), opts.direction);
    }
    for e in rows {
        l.entry(e, opts.direction);
    }
    // Số trang của phần nội dung (không tính bìa).
    let total = l.sheets.len() - 1;
    for i in 1..=total {
        let text = format!("Trang {i}/{total}");
        let w = l.font(Weight::Regular).width(&text, SIZE);
        l.sheets[i].texts.push(Run {
            weight: Weight::Regular,
            size: SIZE,
            x: (PAGE.0 - w) / 2.0,
            y: 22.0,
            text,
        });
    }
    Ok(l)
}

/// Tệp `.pdf` và các chữ phông không có (in thành ô vuông, để app báo người dùng).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegistryPdf {
    /// Nội dung tệp.
    pub bytes: Vec<u8>,
    /// Chữ không in được, không trùng.
    pub missing: Vec<char>,
}

/// Xuất sổ đăng ký `.pdf`. `regular`, `bold`: tệp phông TrueType có đủ chữ Việt.
pub fn export_registry_pdf(
    entries: &[RegistryEntry],
    opts: &RegistryOptions,
    regular: &[u8],
    bold: &[u8],
) -> Result<RegistryPdf> {
    let Layout {
        mut fonts, sheets, ..
    } = layout(entries, opts, regular, bold)?;
    let mut next = 1;
    let mut id = || {
        let r = Ref::new(next);
        next += 1;
        r
    };
    let (catalog, tree, info) = (id(), id(), id());
    let font_ids = [id(), id()];
    let mut pdf = Pdf::new();
    pdf.catalog(catalog).pages(tree);
    pdf.document_info(info).title(TextStr(match opts.direction {
        Direction::Incoming => "Sổ đăng ký văn bản đến",
        Direction::Outgoing => "Sổ đăng ký văn bản đi",
    }));
    let mut kids = Vec::with_capacity(sheets.len());
    for sheet in &sheets {
        let (page, content) = (id(), id());
        kids.push(page);
        let mut p = pdf.page(page);
        p.parent(tree).contents(content);
        let mut res = p.resources();
        let mut names = res.fonts();
        for (name, font) in FONT_NAMES.iter().zip(font_ids) {
            names.pair(Name(name), font);
        }
        names.finish();
        res.finish();
        p.finish();
        let data = deflate(&draw(sheet, &mut fonts))?;
        pdf.stream(content, &data).filter(Filter::FlateDecode);
    }
    pdf.pages(tree)
        .media_box(Rect::new(0.0, 0.0, PAGE.0, PAGE.1))
        .count(i32::try_from(kids.len()).map_err(|_| Error::from(TableError::Export))?)
        .kids(kids);
    for ((font, root), name) in fonts
        .iter()
        .zip(font_ids)
        .zip(["TSUREG+Inter-Regular", "TSUBLD+Inter-Bold"])
    {
        embed(&mut pdf, font, root, name, &mut id)?;
    }
    let missing: BTreeSet<char> = fonts.iter().flat_map(|f| f.missing.iter().copied()).collect();
    Ok(RegistryPdf {
        bytes: pdf.finish(),
        missing: missing.into_iter().collect(),
    })
}

const FONT_NAMES: [&[u8]; 2] = [b"F0", b"F1"];

fn draw(sheet: &Sheet, fonts: &mut [Font<'_>; 2]) -> Vec<u8> {
    let mut c = Content::new();
    c.set_line_width(0.5);
    for (x, y, w, h) in &sheet.boxes {
        c.rect(*x, *y, *w, *h);
    }
    c.stroke();
    for t in &sheet.texts {
        let i = usize::from(t.weight == Weight::Bold);
        c.begin_text();
        c.set_font(Name(FONT_NAMES[i]), t.size);
        c.next_line(t.x, t.y);
        c.show(Str(&fonts[i].encode(&t.text)));
        c.end_text();
    }
    c.finish().into_vec()
}

fn deflate(data: &[u8]) -> Result<Vec<u8>> {
    let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    z.write_all(data)
        .and_then(|()| z.finish())
        .map_err(|_| Error::from(TableError::Export))
}

fn embed(pdf: &mut Pdf, f: &Font<'_>, root: Ref, name: &str, id: &mut impl FnMut() -> Ref) -> Result<()> {
    let (cid, desc, cmap_id, file) = (id(), id(), id(), id());
    let system = SystemInfo {
        registry: Str(b"Adobe"),
        ordering: Str(b"Identity"),
        supplement: 0,
    };
    let name = Name(name.as_bytes());
    pdf.type0_font(root)
        .base_font(name)
        .encoding_predefined(Name(b"Identity-H"))
        .descendant_font(cid)
        .to_unicode(cmap_id);
    let mut d = pdf.cid_font(cid);
    d.subtype(CidFontType::Type2)
        .base_font(name)
        .system_info(system)
        .font_descriptor(desc)
        .default_width(0.0)
        .cid_to_gid_map_predefined(Name(b"Identity"));
    let mut widths = d.widths();
    for (gid, (_, w)) in &f.used {
        widths.consecutive(*gid, [*w]);
    }
    widths.finish();
    d.finish();
    let k = 1000.0 / f.em;
    let m = f.face.metrics(Size::unscaled(), LocationRef::default());
    let b = m.bounds.unwrap_or_default();
    pdf.font_descriptor(desc)
        .name(name)
        .flags(FontFlags::SYMBOLIC)
        .bbox(Rect::new(b.x_min * k, b.y_min * k, b.x_max * k, b.y_max * k))
        .italic_angle(0.0)
        .ascent(m.ascent * k)
        .descent(m.descent * k)
        .cap_height(m.cap_height.unwrap_or_default() * k)
        .stem_v(90.0)
        .font_file2(file);
    let mut cmap = UnicodeCmap::new(Name(b"TsuUnicode"), system);
    for (gid, (c, _)) in &f.used {
        // Ô 0 là "không có chữ này trong phông": không gán chữ nào.
        if *gid != 0 {
            cmap.pair(*gid, *c);
        }
    }
    pdf.cmap(cmap_id, &cmap.finish());
    let data = subsetter::subset(f.data, 0, &f.glyphs).map_err(|_| Error::from(TableError::Export))?;
    let len = i32::try_from(data.len()).map_err(|_| Error::from(TableError::Export))?;
    let packed = deflate(&data)?;
    let mut s = pdf.stream(file, &packed);
    s.filter(Filter::FlateDecode);
    s.pair(Name(b"Length1"), len);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::CivilDate;

    const REGULAR: &[u8] = include_bytes!("../../../../apps/tmylink/assets/fonts/Inter-Regular.ttf");
    const BOLD: &[u8] = include_bytes!("../../../../apps/tmylink/assets/fonts/Inter-Bold.ttf");

    fn entry(n: u16, summary: &str) -> RegistryEntry {
        let day = |d| CivilDate::new(2026, 11, d).ok();
        RegistryEntry {
            number: format!("{n:05}/UBND-VP"),
            issued_on: day(2),
            received_on: day(3),
            party: "Uỷ ban nhân dân tỉnh Giả Lập".into(),
            summary: summary.into(),
            receiver: "Địa chính - Xây dựng, Nguyễn Văn Công".into(),
            remark: String::new(),
        }
    }

    fn opts(direction: Direction) -> RegistryOptions {
        RegistryOptions {
            direction,
            parent_unit: String::new(),
            unit_name: "Uỷ ban nhân dân xã Giả Lập".into(),
            from: None,
            to: None,
        }
    }

    /// Chữ của mọi trang nội dung, nối theo thứ tự vẽ.
    fn text(l: &Layout<'_>) -> String {
        l.sheets
            .iter()
            .skip(1)
            .flat_map(|s| s.texts.iter().map(|t| t.text.as_str()))
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// Mọi dòng chữ (trừ số trang) nằm gọn trong một ô, cách mép ít nhất 2 điểm.
    fn chu_nam_trong_o(l: &mut Layout<'_>) {
        for i in 0..l.sheets.len() {
            for t in l.sheets[i].texts.clone() {
                if t.text.starts_with("Trang ") {
                    continue;
                }
                let w = l.font(t.weight).width(&t.text, t.size);
                let fits = l.sheets[i].boxes.iter().any(|(x, y, bw, h)| {
                    t.x >= x + 2.0 && t.x + w <= x + bw - 2.0 && t.y >= y + 2.0 && t.y + t.size <= y + h
                });
                assert!(fits, "tràn ô: {}", t.text);
            }
        }
    }

    #[test]
    fn ten_don_vi_dai_van_nam_trong_bia() {
        let mut o = opts(Direction::Incoming);
        o.unit_name = "Uỷ ban nhân dân xã có tên gọi rất dài ".repeat(6);
        chu_nam_trong_o(&mut layout(&[], &o, REGULAR, BOLD).unwrap());
    }

    #[test]
    fn so_ky_hieu_dai_xuong_dong_sau_dau_gach() {
        let mut f = Font::new(REGULAR).unwrap();
        assert_eq!(wrap(&mut f, "1234/QĐ-UBND-VHXH", 60.0), ["1234/QĐ-", "UBND-VHXH"]);
    }

    #[test]
    fn du_moi_van_ban_khong_tran_trang() {
        let long = "Rà soát, thống kê hồ sơ đề nghị cấp giấy chứng nhận quyền sử dụng đất ".repeat(3);
        let e: Vec<_> = (0..200).map(|n| entry(n, &long)).collect();
        for d in [Direction::Incoming, Direction::Outgoing] {
            let mut l = layout(&e, &opts(d), REGULAR, BOLD).unwrap();
            assert!(l.sheets.len() > 5);
            let all = text(&l);
            for x in &e {
                let so = x.number.split('/').next().unwrap();
                assert_eq!(all.matches(so).count(), 1, "{so}");
            }
            assert!(all.contains(&format!("Trang {0}/{0}", l.sheets.len() - 1)));
            chu_nam_trong_o(&mut l);
            for s in &l.sheets {
                for (x, y, w, h) in &s.boxes {
                    assert!(*x >= MARGIN - 0.1 && x + w <= PAGE.0 - MARGIN + 0.1);
                    assert!(*y >= MARGIN - 0.1 && y + h <= PAGE.1 - MARGIN + 0.1);
                }
            }
        }
    }

    #[test]
    fn hang_dai_hon_mot_trang_cat_tiep_khong_mat_chu() {
        let words: Vec<String> = (0..1500).map(|n| format!("chữ{n}")).collect();
        let l = layout(
            &[entry(1, &words.join(" "))],
            &opts(Direction::Incoming),
            REGULAR,
            BOLD,
        )
        .unwrap();
        assert!(l.sheets.len() > 3);
        let all = text(&l);
        let found: Vec<&str> = all.split_whitespace().filter(|w| w.starts_with("chữ")).collect();
        assert_eq!(found, words);
    }

    #[test]
    fn ngat_dong_giu_du_chu_va_khong_vuot_cot() {
        let mut f = Font::new(REGULAR).unwrap();
        for s in [
            "một hai ba bốn năm sáu bảy tám chín mười",
            "TừRấtDàiKhôngCóKhoảngTrắngNàoĐểNgắtDòngCả ngắn",
            "xuống\ndòng\tvà ký tự\u{7} điều khiển",
            "  ",
        ] {
            let lines = wrap(&mut f, s, 60.0);
            for l in &lines {
                assert!(f.width(l, SIZE) <= 60.5, "{l}");
            }
            let bare = |s: &str| {
                s.chars()
                    .filter(|c| !c.is_whitespace() && !c.is_control())
                    .collect::<String>()
            };
            assert_eq!(bare(&lines.concat()), bare(s));
        }
    }

    #[test]
    fn tep_pdf_hop_le_va_nhung_phong_da_cat() {
        let bytes = export_registry_pdf(&[entry(1, "Công văn")], &opts(Direction::Incoming), REGULAR, BOLD)
            .unwrap()
            .bytes;
        assert!(bytes.starts_with(b"%PDF-"));
        assert!(bytes.trim_ascii_end().ends_with(b"%%EOF"));
        assert!(
            bytes.len() < 120_000,
            "phông đã cắt còn chữ có dùng: {}",
            bytes.len()
        );
        // Không có văn bản nào vẫn ra tệp; phông hỏng thì báo lỗi, không ra tệp thiếu chữ.
        assert!(export_registry_pdf(&[], &opts(Direction::Outgoing), REGULAR, BOLD).is_ok());
        assert!(export_registry_pdf(&[], &opts(Direction::Outgoing), b"khong phai phong", BOLD).is_err());
        if let Some(dir) = std::env::var_os("TMY_PDF_MAU") {
            let mut e: Vec<_> = (1..40)
                .map(|n| entry(n, "Công văn về việc rà soát, thống kê hồ sơ đề nghị cấp giấy chứng nhận quyền sử dụng đất tồn đọng"))
                .collect();
            e[3].remark = "Đã chuyển bản giấy; =1+1; ẰẴỮỘ ỷ ỹ".into();
            for (d, n) in [(Direction::Incoming, "den.pdf"), (Direction::Outgoing, "di.pdf")] {
                let b = export_registry_pdf(&e, &opts(d), REGULAR, BOLD).unwrap().bytes;
                std::fs::write(std::path::Path::new(&dir).join(n), b).unwrap();
            }
        }
    }

    #[test]
    fn bao_chu_khong_in_duoc_bo_ky_tu_vo_hinh() {
        let pdf = |s: &str| {
            export_registry_pdf(&[entry(1, s)], &opts(Direction::Incoming), REGULAR, BOLD)
                .unwrap()
                .missing
        };
        assert_eq!(
            pdf("gạch\u{ad}nối \u{2060}vô\u{200b}hình \u{f0b7} đầu dòng\u{a0}Word"),
            Vec::<char>::new()
        );
        assert_eq!(pdf("họp 漢 và 漢 😀"), ['漢', '😀']);
    }

    /// Mọi chữ Việt có trong phông (không rơi về ô trống).
    #[test]
    fn phong_du_chu_viet() {
        let base = "aăâeêioôơuưyAĂÂEÊIOÔƠUƯY";
        for data in [REGULAR, BOLD] {
            let mut f = Font::new(data).unwrap();
            for b in base.chars() {
                for tone in ["", "\u{300}", "\u{301}", "\u{303}", "\u{309}", "\u{323}"] {
                    let s = clean(&format!("{b}{tone}"));
                    assert_eq!(s.chars().count(), 1, "{s}");
                    assert!(s.chars().all(|c| f.glyph(c).0 != 0), "{s}");
                }
            }
            assert!("đĐ\u{2013}\u{2014}“”…/·".chars().all(|c| f.glyph(c).0 != 0));
        }
    }
}
