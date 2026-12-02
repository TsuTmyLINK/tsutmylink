//! Chuẩn hoá tiếng Việt cho tìm kiếm - MODULE DUY NHẤT của lõi làm việc này (`SEARCH_AND_FILTER.md` mục 3.2).
//!
//! Pipeline (mục 3.1): NFC → chữ thường → bỏ dấu (xử lý riêng `đ`/`Đ` vì NFD không tách được) → gộp khoảng trắng →
//! bỏ dấu câu. Chỉ mục lưu song song bản có dấu và bản không dấu (mục 3.1 bước 4); truy vấn gõ có dấu thì so khớp
//! đúng dấu, gõ không dấu thì khớp mọi cách viết.

use std::ops::Range;

use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::{decompose_canonical, is_combining_mark};

/// Bỏ dấu + chữ thường cho MỘT ký tự (có thể ra rỗng nếu là dấu tổ hợp rời).
fn fold_char(c: char, out: &mut String) {
    match c {
        'đ' | 'Đ' => out.push('d'),
        _ if c.is_ascii() => out.push(c.to_ascii_lowercase()),
        _ => decompose_canonical(c, |d| {
            if !is_combining_mark(d) {
                out.extend(d.to_lowercase());
            }
        }),
    }
}

/// Chuỗi chuẩn hoá để so khớp không dấu: `"Đường  Phố"` → `"duong pho"`.
#[must_use]
pub fn fold(input: &str) -> String {
    let mut raw = String::with_capacity(input.len());
    for c in input.chars() {
        fold_char(c, &mut raw);
    }
    collapse_ws(&raw)
}

/// Chuỗi chuẩn hoá giữ dấu: NFC + chữ thường + gộp khoảng trắng.
#[must_use]
pub fn lower(input: &str) -> String {
    let s: String = input.nfc().flat_map(char::to_lowercase).collect();
    collapse_ws(&s)
}

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Có ký tự mang dấu tiếng Việt (hoặc `đ`) không.
#[must_use]
pub fn has_diacritics(input: &str) -> bool {
    lower(input) != fold(input)
}

/// Tách từ (âm tiết) đã chuẩn hoá: chuỗi chữ/số liên tiếp; dấu câu là ranh giới.
fn words(normalized: &str) -> impl Iterator<Item = &str> {
    normalized
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
}

/// Nội dung đưa vào chỉ mục FTS5 cho các trường của một bản ghi: từ có dấu rồi từ không dấu (bỏ trùng).
#[must_use]
pub fn index_text<'a>(fields: impl IntoIterator<Item = &'a str>) -> String {
    let mut out = String::new();
    for f in fields {
        let (l, d) = (lower(f), fold(f));
        for w in words(&l).chain(words(&d)) {
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(w);
        }
    }
    out
}

/// Số ký tự chữ/số tối thiểu của ô tìm kiếm (`SEARCH_AND_FILTER.md` mục 4, `MIN_QUERY_LENGTH` mặc định 2).
pub const MIN_QUERY_CHARS: usize = 2;

/// Biểu thức MATCH FTS5 cho ô tìm kiếm: mọi từ phải khớp tiền tố (gõ tới đâu ra tới đó). `None` nếu chưa đủ
/// [`MIN_QUERY_CHARS`] ký tự chữ/số (không lọc theo chữ). Từ chỉ gồm chữ/số nên không chèn được cú pháp FTS5.
#[must_use]
pub fn fts_query(input: &str) -> Option<String> {
    let norm = if has_diacritics(input) {
        lower(input)
    } else {
        fold(input)
    };
    if words(&norm).map(|w| w.chars().count()).sum::<usize>() < MIN_QUERY_CHARS {
        return None;
    }
    let parts: Vec<String> = words(&norm).map(|w| format!("\"{w}\"*")).collect();
    (!parts.is_empty()).then(|| parts.join(" "))
}

/// Khoảng byte trong chuỗi GỐC cần tô sáng cho truy vấn (mục 4: ánh xạ ngược, không tô trên chuỗi đã chuẩn hoá).
/// Gõ không dấu vẫn tô đúng chữ có dấu; gõ có dấu chỉ tô chữ đúng dấu.
#[must_use]
pub fn highlight(original: &str, query: &str) -> Vec<Range<usize>> {
    let accented = has_diacritics(query);
    let qn = if accented { lower(query) } else { fold(query) };
    let terms: Vec<Vec<char>> = words(&qn).map(|w| w.chars().collect()).collect();
    if terms.is_empty() {
        return Vec::new();
    }
    // Mỗi ký tự đã chuẩn hoá kèm khoảng byte của ký tự gốc sinh ra nó; dấu tổ hợp rời gộp vào ký tự trước.
    let mut seq: Vec<(char, Range<usize>)> = Vec::with_capacity(original.len());
    let mut buf = String::new();
    // NFC trước để dấu tổ hợp rời của bản có dấu gộp vào chữ cái; vẫn ánh xạ về vị trí trong chuỗi gốc.
    for (start, c) in original.char_indices() {
        let end = start + c.len_utf8();
        buf.clear();
        if accented {
            buf.extend(c.to_lowercase());
        } else {
            fold_char(c, &mut buf);
        }
        if is_combining_mark(c) {
            if let Some(last) = seq.last_mut() {
                last.1.end = end;
                if accented {
                    // Ghép dấu vào chữ trước để so khớp có dấu với văn bản dạng NFD.
                    let composed: String = [last.0, c].iter().collect::<String>().nfc().collect();
                    let mut it = composed.chars();
                    if let (Some(ch), None) = (it.next(), it.next()) {
                        last.0 = ch;
                    }
                }
            }
            continue;
        }
        for d in buf.chars() {
            seq.push((d, start..end));
        }
    }
    let mut ranges: Vec<Range<usize>> = Vec::new();
    let mut i = 0;
    while i < seq.len() {
        if !seq[i].0.is_alphanumeric() {
            i += 1;
            continue;
        }
        let mut j = i;
        while j < seq.len() && seq[j].0.is_alphanumeric() {
            j += 1;
        }
        let word: Vec<char> = seq[i..j].iter().map(|x| x.0).collect();
        let best = terms.iter().filter(|t| word.starts_with(t)).map(Vec::len).max();
        if let Some(n) = best {
            let r = seq[i].1.start..seq[i + n - 1].1.end;
            match ranges.last_mut() {
                Some(prev) if prev.end >= r.start => prev.end = prev.end.max(r.end),
                _ => ranges.push(r),
            }
        }
        i = j;
    }
    ranges
}

#[cfg(test)]
mod tests {
    use super::*;

    const VOWELS: [(&str, char); 12] = [
        ("a", 'a'),
        ("a\u{306}", 'a'),
        ("a\u{302}", 'a'),
        ("e", 'e'),
        ("e\u{302}", 'e'),
        ("i", 'i'),
        ("o", 'o'),
        ("o\u{302}", 'o'),
        ("o\u{31b}", 'o'),
        ("u", 'u'),
        ("u\u{31b}", 'u'),
        ("y", 'y'),
    ];
    const TONES: [&str; 6] = ["", "\u{300}", "\u{301}", "\u{309}", "\u{303}", "\u{323}"];

    /// Đủ 72 nguyên âm × hai kiểu chữ = 144 chữ (134 chữ có dấu + 10 chữ trơn), ở cả dạng dựng sẵn (NFC) và tổ hợp
    /// (NFD), cùng `đ`/`Đ`.
    #[test]
    fn full_vietnamese_alphabet_folds() {
        let mut count = 0;
        for (base, plain) in VOWELS {
            for tone in TONES {
                let decomposed = format!("{base}{tone}");
                let composed: String = decomposed.nfc().collect();
                assert_eq!(
                    composed.chars().count(),
                    1,
                    "phải có dạng dựng sẵn: {decomposed:?}"
                );
                for form in [composed.clone(), decomposed.clone()] {
                    let upper: String = form.to_uppercase();
                    for s in [form.as_str(), upper.as_str()] {
                        assert_eq!(fold(s), plain.to_string(), "{s:?}");
                        assert_eq!(lower(s), composed, "{s:?}");
                        assert_eq!(has_diacritics(s), base.len() > 1 || !tone.is_empty(), "{s:?}");
                        count += 1;
                    }
                }
            }
        }
        assert_eq!(count, 12 * 6 * 2 * 2);
        assert_eq!(fold("đĐ"), "dd");
        assert!(has_diacritics("đ"));
        assert_eq!(fold("Ủy ban nhân dân xã Núi Cấm"), "uy ban nhan dan xa nui cam");
        assert_eq!(fold("  Sở\tTư  pháp\n"), "so tu phap");
        assert_eq!(lower("SỞ  Y TẾ"), "sở y tế");
    }

    #[test]
    fn index_and_query() {
        let idx = index_text(["Số 123/UBND-VP", "Đề nghị hỗ trợ"]);
        assert_eq!(idx, "số 123 ubnd vp so 123 ubnd vp đề nghị hỗ trợ de nghi ho tro");
        assert_eq!(fts_query("ho tro").as_deref(), Some("\"ho\"* \"tro\"*"));
        assert_eq!(fts_query("hỗ TRỢ").as_deref(), Some("\"hỗ\"* \"trợ\"*"));
        assert_eq!(fts_query("\"* OR NEAR(").as_deref(), Some("\"or\"* \"near\"*"));
        assert_eq!(fts_query("  -- ;; "), None);
        assert_eq!(fts_query("h"), None);
        assert_eq!(fts_query("h ;"), None);
        assert_eq!(fts_query("h a").as_deref(), Some("\"h\"* \"a\"*"));
    }

    #[test]
    fn highlight_maps_back_to_original() {
        let s = "Hỗ trợ xã Núi Cấm";
        let hl = |q| highlight(s, q).into_iter().map(|r| &s[r]).collect::<Vec<_>>();
        assert_eq!(hl("ho nui"), vec!["Hỗ", "Núi"]);
        assert_eq!(hl("cam"), vec!["Cấm"]);
        assert_eq!(hl("ca"), vec!["Cấ"]);
        assert_eq!(hl("cấ"), vec!["Cấ"]);
        assert_eq!(hl("cà"), Vec::<&str>::new());
        assert_eq!(highlight(s, ""), Vec::<Range<usize>>::new());
        // Văn bản dạng NFD + gõ có dấu
        let d: String = "Đề nghị".nfd().collect();
        let got: Vec<&str> = highlight(&d, "đề").into_iter().map(|r| &d[r]).collect();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].nfc().collect::<String>(), "Đề");
        let got: Vec<&str> = highlight(&d, "nghi").into_iter().map(|r| &d[r]).collect();
        assert_eq!(got[0].nfc().collect::<String>(), "nghị");
        // hai từ truy vấn chồng nhau trên cùng một chữ ⇒ một khoảng
        assert_eq!(highlight("abc", "a ab").len(), 1);
    }
}
