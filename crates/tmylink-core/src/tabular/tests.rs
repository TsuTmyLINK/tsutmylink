use std::collections::HashSet;

use super::*;

fn code(r: Result<Table>) -> Option<&'static str> {
    r.err().map(|e| e.code())
}

fn table(csv: &str) -> Result<Table> {
    read_table(csv.as_bytes())
}

fn doc(summary: &str, number: &str) -> Document {
    Document {
        direction: Direction::Incoming,
        number: number.into(),
        issued_on: Some(CivilDate::new(2026, 12, 1).unwrap_or_else(|_| unreachable!())),
        summary: summary.into(),
        issuer: "=HYPERLINK(\"http://x\")".into(),
        status: Status::Done,
        priority: 2,
        done_on: CivilDate::new(2026, 12, 3).ok(),
        due_on: CivilDate::new(2026, 12, 5).ok(),
        ..Document::default()
    }
}

#[test]
fn csv_tu_nhan_phan_cach_bom_va_dong_rong() -> Result<()> {
    let t = table(
        "\u{feff}Số, ký hiệu;Trích yếu;Hạn xử lý\r\n\r\n12/UBND;\"Kế hoạch; mẫu\";05/12/2026\r\n;;\r\n13/UBND;Báo cáo\r\n",
    )?;
    assert_eq!(t.format, TableFormat::Csv);
    assert_eq!(t.headers, ["Số, ký hiệu", "Trích yếu", "Hạn xử lý"]);
    assert_eq!(t.rows.len(), 2);
    assert_eq!(t.rows[0].line, 3, "số dòng tính cả dòng rỗng như bảng tính");
    assert_eq!(t.rows[0].cells[1], "Kế hoạch; mẫu");
    assert_eq!(t.rows[1].cells, ["13/UBND", "Báo cáo", ""], "đệm ô thiếu");
    Ok(())
}

#[test]
fn csv_loi_co_ma_on_dinh() {
    assert_eq!(code(read_table(b"\xff\xfeT\x00")), Some("import.encoding"));
    assert_eq!(code(table("")), Some("import.empty"));
    assert_eq!(code(table("Trích yếu\n")), Some("import.empty"));
    let wide = vec!["a"; MAX_COLS + 1].join(",");
    assert_eq!(code(table(&wide)), Some("import.too_many_columns"));
    let tall = format!("Trích yếu\n{}", "x\n".repeat(MAX_ROWS + 1));
    assert_eq!(code(table(&tall)), Some("import.too_many_rows"));
    assert!(table(&format!("Trích yếu\n{}", "x\n".repeat(MAX_ROWS))).is_ok());
    let big = vec![b'a'; MAX_INPUT_BYTES + 1];
    assert_eq!(code(read_table(&big)), Some("import.too_large"));
    assert_eq!(code(read_table(b"PK\x03\x04rac")), Some("import.malformed"));
}

#[test]
fn doan_anh_xa_theo_tieu_de_co_khong_dau() {
    let h: Vec<String> = [
        "STT",
        "Số, ký hiệu",
        "Ngay ban hanh",
        "TRÍCH YẾU",
        "Nơi gửi",
        "Hạn",
        "Trạng thái",
        "Trích yếu",
        "Đến/Đi",
    ]
    .map(String::from)
    .to_vec();
    let m = guess_mapping(&h);
    assert_eq!(
        m,
        [
            None,
            Some(Field::Number),
            Some(Field::IssuedOn),
            Some(Field::Summary),
            Some(Field::Issuer),
            Some(Field::DueOn),
            Some(Field::Status),
            None,
            Some(Field::Direction),
        ],
        "mỗi trường một cột - cột trái nhất thắng"
    );
}

#[test]
fn ke_hoach_nhap_bao_loi_theo_dong() -> Result<()> {
    let t = table(concat!(
        "\"Số, ký hiệu\",Ngày ban hành,Trích yếu,Hạn xử lý,Trạng thái,Độ ưu tiên,Hướng,Ngày xong\n",
        "1/UBND,01/12/2026,Hợp lệ,2026-12-10,Đang xử lý,Hoả tốc,Đi,02/12/2026\n",
        "2/UBND,31/02/2026,Sai ngày,,,,,\n",
        "3/UBND,,,,,,,\n",
        "4/UBND,01/12/2026,Hạn trước ngày ban hành,30/11/2026,,,,\n",
        "5/UBND,,Trạng thái lạ,,Chờ ký,,,\n",
        "6/UBND,,Ưu tiên lạ,,,Rất gấp,,\n",
        "7/MẬT,,Có dấu mật,,,,,\n",
        "8/UBND,,Báo cáo tuyệt mật về ...,,,,,\n",
        "1/ubnd,1/12/2026,Trùng dòng 2 (khác hoa thường),,,,đi,\n",
        "9/UBND,,Đã có trong CSDL,,,,,\n",
        "10/UBND,,Đổi mật khẩu hệ thống thư điện tử,,Xong,,vb đến,05/12/2026\n",
        ",,Không số - không xét trùng,,,,,\n",
        ",,Không số - không xét trùng,,,,,\n",
    ))?;
    let m = guess_mapping(&t.headers);
    assert!(m.iter().all(Option::is_some));
    let existing: HashSet<_> = [(Direction::Incoming, "9/ubnd".to_owned(), None)].into();
    let p = plan_import(&t, &m, Direction::Incoming, &existing)?;
    let lines: Vec<(u32, IssueKind)> = p.issues.iter().map(|i| (i.line, i.kind.clone())).collect();
    let inv = |field, reason| IssueKind::Invalid { field, reason };
    assert_eq!(
        lines,
        [
            (3, inv("issued_on", Invalid::Format)),
            (4, inv("summary", Invalid::Empty)),
            (5, inv("due_on", Invalid::OutOfRange)),
            (6, inv("status", Invalid::Format)),
            (7, inv("priority", Invalid::Format)),
            (8, IssueKind::Confidential),
            (9, IssueKind::Confidential),
            (10, IssueKind::Duplicate),
            (11, IssueKind::Duplicate),
        ]
    );
    let ok: Vec<u32> = p.documents.iter().map(|(l, _)| *l).collect();
    assert_eq!(ok, [2, 12, 13, 14]);
    let (_, first) = &p.documents[0];
    assert_eq!(first.direction, Direction::Outgoing);
    assert_eq!(first.priority, 2);
    assert_eq!(first.status, Status::InProgress);
    assert_eq!(first.done_on, None, "chưa xong ⇒ bỏ ngày xong");
    let (_, done) = &p.documents[1];
    assert_eq!((done.status, done.direction), (Status::Done, Direction::Incoming));
    assert_eq!(done.done_on.map(|d| d.to_string()).as_deref(), Some("2026-12-05"));
    Ok(())
}

#[test]
fn cot_do_mat_loai_dong_co_gia_tri() -> Result<()> {
    let t = table("Trích yếu,Độ mật\nA,\nB,Mật\nC,Thường\nD,x\n")?;
    let p = plan_import(
        &t,
        &guess_mapping(&t.headers),
        Direction::Incoming,
        &HashSet::new(),
    )?;
    assert_eq!(p.documents.len(), 2);
    assert_eq!(p.issues.iter().map(|i| i.line).collect::<Vec<_>>(), [3, 5]);
    Ok(())
}

#[test]
fn anh_xa_sai_bi_tu_choi() -> Result<()> {
    let t = table("A,B\nx,y\n")?;
    let e = |m: &[Option<Field>]| {
        plan_import(&t, m, Direction::Incoming, &HashSet::new())
            .err()
            .map(|e| e.code())
    };
    assert_eq!(e(&[None, None]), Some("import.summary_not_mapped"));
    assert_eq!(e(&[Some(Field::Summary)]), Some("import.mapping_mismatch"));
    assert_eq!(
        e(&[Some(Field::Summary), Some(Field::Summary)]),
        Some("import.duplicate_mapping")
    );
    Ok(())
}

#[test]
fn xuat_csv_chong_cong_thuc_va_nhap_lai_khu_hoi() -> Result<()> {
    let docs = [
        doc("Trích yếu, có dấu phẩy \"ngoặc\"", "12/UBND"),
        doc("-5 độ", ""),
    ];
    let bytes = export_csv(&docs)?;
    assert!(bytes.starts_with(b"\xEF\xBB\xBF"));
    let text = String::from_utf8_lossy(&bytes);
    assert!(text.contains("'=HYPERLINK"), "chống chèn công thức");
    assert!(text.contains("01/12/2026"));
    assert!(text.contains(",Hoả tốc,"));
    let t = read_table(&bytes)?;
    let m = guess_mapping(&t.headers);
    assert!(
        m.iter().all(Option::is_some),
        "tiêu đề xuất nhận lại đủ: {:?}",
        t.headers
    );
    let p = plan_import(&t, &m, Direction::Outgoing, &HashSet::new())?;
    assert!(p.issues.is_empty(), "{:?}", p.issues);
    let back: Vec<Document> = p.documents.into_iter().map(|(_, d)| d).collect();
    assert_eq!(back, docs, "xuất rồi nhập lại giữ nguyên");
    Ok(())
}

#[test]
fn xuat_xlsx_doc_lai_khu_hoi() -> Result<()> {
    let docs = [
        doc("Kế hoạch mẫu", "1/KH"),
        doc("+ Bổ sung", "2/KH"),
        doc("'@vốn có nháy", "3/KH"),
    ];
    let bytes = export_xlsx(&docs)?;
    let t = read_table(&bytes)?;
    assert_eq!(t.format, TableFormat::Xlsx);
    assert_eq!(t.headers.len(), Field::ALL.len());
    assert_eq!(
        t.rows[0].cells[2], "2026-12-01",
        "ô ngày thật đọc thành YYYY-MM-DD"
    );
    assert_eq!(
        t.rows[1].cells[4], "=HYPERLINK(\"http://x\")",
        "XLSX ghi chuỗi, không phải công thức"
    );
    let m = guess_mapping(&t.headers);
    let p = plan_import(&t, &m, Direction::Outgoing, &HashSet::new())?;
    let back: Vec<Document> = p.documents.into_iter().map(|(_, d)| d).collect();
    assert_eq!(back, docs);
    assert_eq!(export_xlsx(&[]).map(|b| b.is_empty()).ok(), Some(false));
    Ok(())
}

#[test]
fn xlsx_bo_qua_o_xa_khong_cap_phat_day() -> Result<()> {
    use rust_xlsxwriter::Workbook;
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let w = |r: std::result::Result<&mut rust_xlsxwriter::Worksheet, _>| {
        r.map(drop).map_err(|_| TableError::Export)
    };
    w(ws.write_string(0, 0, "Trích yếu"))?;
    w(ws.write_string(1, 0, "A"))?;
    w(ws.write_number(2, 0, 42.0))?;
    w(ws.write_string(1_048_575, 0, "dòng cuối"))?;
    let bytes = wb.save_to_buffer().map_err(|_| TableError::Export)?;
    let t = read_table(&bytes)?;
    assert_eq!(t.rows.len(), 3);
    assert_eq!(t.rows[1].cells[0], "42");
    assert_eq!(t.rows[2].line, 1_048_576);

    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    w(ws.write_string(0, 0, "Trích yếu"))?;
    w(ws.write_string(1, 16_383, "cột XFD"))?;
    let bytes = wb.save_to_buffer().map_err(|_| TableError::Export)?;
    assert_eq!(code(read_table(&bytes)), Some("import.too_many_columns"));
    Ok(())
}

#[test]
fn ngay_kieu_viet_nam() {
    let p = |s| parse_date(s).ok().flatten().map(|d| d.to_string());
    assert_eq!(p("5/1/2026").as_deref(), Some("2026-01-05"));
    assert_eq!(p("05-01-2026").as_deref(), Some("2026-01-05"));
    assert_eq!(p("05.01.2026").as_deref(), Some("2026-01-05"));
    assert_eq!(p("2026-01-05").as_deref(), Some("2026-01-05"));
    assert_eq!(parse_date(""), Ok(None));
    for bad in [
        "5/1/26",
        "1/13/2026",
        "29/02/2026",
        "a/b/cccc",
        "1/2/3/2026",
        "+1/1/2026",
    ] {
        assert!(parse_date(bad).is_err(), "{bad}");
    }
}

/// Sửa cỡ giải nén khai trong thư mục trung tâm của mục zip đầu tiên có tên chứa `name`.
fn patch_declared_size(bytes: &mut [u8], name: &[u8], size: u32) -> bool {
    let mut i = 0;
    while i + 46 < bytes.len() {
        if bytes[i..].starts_with(b"PK\x01\x02") {
            let n = usize::from(u16::from_le_bytes([bytes[i + 28], bytes[i + 29]]));
            if bytes[i + 46..]
                .get(..n)
                .is_some_and(|f| f.windows(name.len()).any(|w| w == name))
            {
                bytes[i + 24..i + 28].copy_from_slice(&size.to_le_bytes());
                return true;
            }
        }
        i += 1;
    }
    false
}

#[test]
fn xlsx_bom_zip_bi_chan_theo_co_khai() -> Result<()> {
    let good = export_xlsx(&[doc("A", "1")])?;
    let mut bomb = good.clone();
    assert!(patch_declared_size(&mut bomb, b"sheet1.xml", u32::MAX));
    assert_eq!(code(read_table(&bomb)), Some("import.too_large"));
    // Khai nhỏ hơn thật: bộ đọc zip dừng ở cỡ khai ⇒ hỏng, không đọc vượt.
    let mut liar = good;
    assert!(patch_declared_size(&mut liar, b"sheet1.xml", 10));
    assert_eq!(code(read_table(&liar)), Some("import.malformed"));
    Ok(())
}

/// Tệp giả cùng khuôn "Bảng theo dõi, đôn đốc thực hiện văn bản giao việc" (ADR-0015 mục 1.1): quốc hiệu + tên bảng ở trên, tiêu đề
/// dòng 7, mỗi cán bộ một trang, dòng chỉ có STT, khối chữ ký cuối trang; thêm một trang khác tiêu đề phải bị bỏ.
#[allow(clippy::too_many_lines)] // dữ liệu giả của 3 trang tính viết thẳng cho dễ đối chiếu với mẫu
fn mau_bang_theo_doi() -> Vec<u8> {
    use rust_xlsxwriter::Workbook;
    const TIEU_DE: [&str; 11] = [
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
    let mut wb = Workbook::new();
    let trang: [(&str, &[[&str; 11]]); 3] = [
        (
            "Cán bộ Giả A",
            &[
                [
                    "1",
                    "101/GIA-STC ngày 14/12/2026",
                    "Báo cáo kinh phí (giả)",
                    "Lãnh đạo Giả",
                    "Phòng Giả",
                    "Chuyên viên Giả 1",
                    "",
                    "17/12/2026",
                    "Báo cáo",
                    "",
                    "",
                ],
                [
                    "2",
                    "Công văn số 102/GIA-PGD\n ngày 11/12/2026",
                    "Điều chỉnh kế hoạch vốn (giả)",
                    "Lãnh đạo Giả",
                    "Phòng Giả",
                    "Chuyên viên Giả 1",
                    "Trạm Giả",
                    "",
                    "Phụ lục",
                    "Đang xử lý",
                    "gấp",
                ],
                [
                    "3",
                    "103/TTr-GIA 15/12/2026",
                    "Tờ trình mẫu (giả)",
                    "Lãnh đạo Giả",
                    "Phòng Giả",
                    "Chuyên viên Giả 2",
                    "",
                    "15/12/2026",
                    "Đã xử lý ",
                    "",
                    "",
                ],
                ["4", "", "", "", "", "", "", "", "", "", ""],
            ],
        ),
        (
            "Cán bộ Giả B",
            &[[
                "1",
                "104/GIA",
                "Góp ý dự thảo (giả)",
                "Lãnh đạo Giả 2",
                "Phòng Giả 2",
                "Chuyên viên Giả 3",
                "",
                "18/12/2026",
                "Văn bản góp ý",
                "",
                "",
            ]],
        ),
        ("Khác", &[["x", "y", "z", "", "", "", "", "", "", "", ""]]),
    ];
    for (i, (ten, dong)) in trang.iter().enumerate() {
        let ws = wb.add_worksheet();
        ws.set_name(*ten).unwrap_or_else(|_| unreachable!());
        let w = |ws: &mut rust_xlsxwriter::Worksheet, r: u32, c: u16, v: &str| {
            if ws.write_string(r, c, v).is_err() {
                unreachable!();
            }
        };
        w(ws, 0, 0, "UBND XÃ GIẢ");
        w(ws, 0, 6, "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM");
        w(ws, 3, 0, "BẢNG THEO DÕI, ĐÔN ĐỐC THỰC HIỆN VĂN BẢN GIAO VIỆC");
        w(ws, 4, 0, "(Kỳ theo dõi: Tháng 12 / Quý IV / Năm 2026)");
        if i == 2 {
            for (c, h) in ["Mã", "Tên", "Giá trị"].iter().enumerate() {
                w(ws, 6, u16::try_from(c).unwrap_or(0), h);
            }
        } else {
            for (c, h) in TIEU_DE.iter().enumerate() {
                w(ws, 6, u16::try_from(c).unwrap_or(0), h);
            }
        }
        let mut r = 7;
        for d in *dong {
            for (c, v) in d.iter().enumerate() {
                if !v.is_empty() {
                    w(ws, r, u16::try_from(c).unwrap_or(0), v);
                }
            }
            r += 1;
        }
        w(ws, r + 1, 1, "NGƯỜI LẬP BIỂU");
        w(ws, r + 1, 7, "LÃNH ĐẠO VĂN PHÒNG / PHÒNG TỔNG HỢP");
        w(ws, r + 2, 1, "(Ký, ghi rõ họ tên)");
        w(ws, r + 2, 7, "(Ký, ghi rõ họ tên)");
    }
    wb.save_to_buffer().unwrap_or_else(|_| unreachable!())
}

#[test]
fn nhap_mau_bang_theo_doi_don_doc() -> Result<()> {
    let t = read_table(&mau_bang_theo_doi())?;
    assert_eq!(
        t.sheets,
        ["Cán bộ Giả A", "Cán bộ Giả B"],
        "trang khác tiêu đề bị bỏ"
    );
    assert_eq!(
        t.headers[1], "Số, ký hiệu & Ngày tháng văn bản",
        "tiêu đề dò được ở dòng 7"
    );
    let m = guess_mapping(&t.headers);
    assert_eq!(
        m,
        [
            None,
            Some(Field::Number),
            Some(Field::Summary),
            Some(Field::Leader),
            Some(Field::Department),
            Some(Field::Assignee),
            Some(Field::CoDepartments),
            Some(Field::DueOn),
            Some(Field::ExpectedOutput),
            Some(Field::Status),
            Some(Field::Remark),
        ]
    );
    let p = plan_import(&t, &m, Direction::Incoming, &HashSet::new())?;
    assert!(
        p.issues.is_empty(),
        "dòng chỉ STT + khối chữ ký không thành lỗi: {:?}",
        p.issues
    );
    assert_eq!(p.documents.len(), 4);
    assert_eq!(p.skipped, 5, "dòng chỉ STT + 2 dòng chữ ký mỗi trang");
    assert_eq!(
        p.documents.len() + p.issues.len() + p.skipped as usize,
        t.rows.len()
    );
    let d = |i: usize| &p.documents[i].1;
    let ngay = |y, m, d| CivilDate::new(y, m, d).ok();
    assert_eq!(
        (d(0).number.as_str(), d(0).issued_on),
        ("101/GIA-STC", ngay(2026, 12, 14))
    );
    assert_eq!(d(0).leader, "Lãnh đạo Giả");
    assert_eq!(d(0).expected_output, "Báo cáo");
    assert_eq!(d(0).due_on, ngay(2026, 12, 17));
    assert_eq!(
        (d(1).number.as_str(), d(1).issued_on),
        ("Công văn số 102/GIA-PGD", ngay(2026, 12, 11)),
        "xuống dòng + 'ngày' được tách"
    );
    assert_eq!(
        (d(1).status, d(1).co_departments.as_str(), d(1).remark.as_str()),
        (Status::InProgress, "Trạm Giả", "gấp")
    );
    assert_eq!(
        d(1).expected_output,
        "Phụ lục",
        "cột tiến độ có giá trị ⇒ không đụng sản phẩm"
    );
    assert_eq!(
        (d(2).number.as_str(), d(2).issued_on),
        ("103/TTr-GIA", ngay(2026, 12, 15))
    );
    assert_eq!(
        (d(2).status, d(2).expected_output.as_str()),
        (Status::Done, ""),
        "'Đã xử lý' ghi nhầm ở cột sản phẩm ⇒ trạng thái"
    );
    assert_eq!(p.documents[3].0, 8);
    assert_eq!(d(3).assignee, "Chuyên viên Giả 3");
    Ok(())
}

#[test]
fn tach_so_ky_hieu_va_ngay() {
    let n = |y, m, d| CivilDate::new(y, m, d).ok();
    assert_eq!(split_number_date("12/UBND"), ("12/UBND".into(), None));
    assert_eq!(
        split_number_date("  12/UBND   ngày  05/12/2026 "),
        ("12/UBND".into(), n(2026, 12, 5))
    );
    assert_eq!(
        split_number_date("12/UBND, NGÀY 5/12/2026"),
        ("12/UBND".into(), n(2026, 12, 5))
    );
    assert_eq!(split_number_date("05/12/2026"), (String::new(), n(2026, 12, 5)));
    assert_eq!(split_number_date("196/BC/"), ("196/BC/".into(), None));
    assert_eq!(
        split_number_date("12/UBND ngày 31/02/2026"),
        ("12/UBND ngày 31/02/2026".into(), None),
        "ngày sai giữ nguyên"
    );
}

#[test]
fn trang_dau_khong_nhan_dien_duoc_tieu_de_giu_cach_cu() -> Result<()> {
    let t = table("Cột A,Cột B\nx,y\n")?;
    assert_eq!(t.headers, ["Cột A", "Cột B"]);
    assert_eq!(t.sheets.len(), 0);
    Ok(())
}

#[test]
fn xuat_xlsx_loc_du_moi_cot() -> Result<()> {
    use std::io::Read as _;
    let bytes = export_xlsx(&[doc("Lọc", "1/L")])?;
    let mut z = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| TableError::Malformed)?;
    let mut xml = String::new();
    z.by_name("xl/worksheets/sheet1.xml")
        .map_err(|_| TableError::Malformed)?
        .read_to_string(&mut xml)
        .map_err(|_| TableError::Malformed)?;
    assert!(
        xml.contains("<autoFilter ref=\"A1:P2\""),
        "nút lọc phủ đủ 16 cột (gồm 4 cột giao việc)"
    );
    Ok(())
}

#[test]
fn trang_bia_dung_dau_khong_chiem_tieu_de() -> Result<()> {
    use rust_xlsxwriter::Workbook;
    let mut wb = Workbook::new();
    let bia = wb.add_worksheet();
    bia.set_name("Hướng dẫn").map_err(|_| TableError::Export)?;
    bia.write_string(0, 0, "Điền mỗi cán bộ một trang")
        .map_err(|_| TableError::Export)?;
    let ws = wb.add_worksheet();
    ws.set_name("Cán bộ Giả").map_err(|_| TableError::Export)?;
    for (c, h) in ["Số ký hiệu", "Trích yếu", "Lãnh đạo chỉ đạo"].iter().enumerate() {
        ws.write_string(2, u16::try_from(c).unwrap_or(0), *h)
            .map_err(|_| TableError::Export)?;
    }
    for (c, v) in ["1/GIA", "Việc giả", "Lãnh đạo Giả"].iter().enumerate() {
        ws.write_string(3, u16::try_from(c).unwrap_or(0), *v)
            .map_err(|_| TableError::Export)?;
    }
    let t = read_table(&wb.save_to_buffer().map_err(|_| TableError::Export)?)?;
    assert_eq!(t.sheets, ["Cán bộ Giả"]);
    assert_eq!(t.headers[1], "Trích yếu");
    assert_eq!(t.rows.len(), 1);
    Ok(())
}

#[test]
fn dong_co_du_lieu_o_cot_chua_ghep_khong_bi_bo_im_lang() -> Result<()> {
    let t = table("Trích yếu,Số ký hiệu,Khác\nViệc A,1/X,\n,,dữ liệu thật\n,,5\n")?;
    let m = [Some(Field::Summary), Some(Field::Number), None];
    let p = plan_import(&t, &m, Direction::Incoming, &HashSet::new())?;
    let lines: Vec<(u32, IssueKind)> = p.issues.iter().map(|i| (i.line, i.kind.clone())).collect();
    assert_eq!(
        lines,
        [(
            3,
            IssueKind::Invalid {
                field: "summary",
                reason: Invalid::Empty
            }
        )],
        "dòng chỉ có STT vẫn là dòng đệm"
    );
    assert_eq!((p.documents.len(), p.skipped), (1, 1));
    Ok(())
}

/// Hồi quy fuzz `table_read`: mọi dòng phải thuộc đúng một nhóm (hợp lệ / lỗi / dòng đệm).
#[test]
fn moi_dong_thuoc_dung_mot_nhom() -> Result<()> {
    let t = read_table(include_bytes!(
        "../../../../fuzz/seeds/table_read/hoi-quy-dong-dem.csv"
    ))?;
    let by_position: Vec<Option<Field>> = (0..t.headers.len()).map(|i| Field::ALL.get(i).copied()).collect();
    for m in [guess_mapping(&t.headers), by_position] {
        if let Ok(p) = plan_import(&t, &m, Direction::Incoming, &HashSet::new()) {
            assert_eq!(
                p.documents.len() + p.issues.len() + p.skipped as usize,
                t.rows.len()
            );
        }
    }
    Ok(())
}

#[test]
fn ten_trang_tinh_duoc_lam_sach() {
    assert_eq!(clean_sheet_name(" Cán bộ\u{202e}A\u{0007} "), "Cán bộA");
    let dai = "ạ".repeat(100);
    let s = clean_sheet_name(&dai);
    assert_eq!(s.chars().count(), MAX_SHEET_NAME_CHARS + 1);
    assert!(s.ends_with('…'));
}

#[test]
fn truong_giao_viec_qua_tran_va_chong_cong_thuc() -> Result<()> {
    let dai = "a".repeat(201);
    let t = table(&format!("Trích yếu,Lãnh đạo chỉ đạo\nViệc,{dai}\n"))?;
    let m = guess_mapping(&t.headers);
    let p = plan_import(&t, &m, Direction::Incoming, &HashSet::new())?;
    assert!(
        matches!(
            p.issues.first().map(|i| &i.kind),
            Some(IssueKind::Invalid {
                field: "leader",
                reason: Invalid::TooLong { .. }
            })
        ),
        "{:?}",
        p.issues
    );
    let mut d = doc("Việc", "1/C");
    d.leader = "=1+1".into();
    d.co_departments = "+Phòng".into();
    d.expected_output = "-Báo cáo".into();
    d.remark = "@ghi chú".into();
    let csv = String::from_utf8(export_csv(&[d])?).map_err(|_| TableError::Encoding)?;
    for v in ["'=1+1", "'+Phòng", "'-Báo cáo", "'@ghi chú"] {
        assert!(csv.contains(v), "thiếu {v} trong {csv}");
    }
    Ok(())
}

/// GV2 (gom từ GV1): trang "Tổng hợp" chép lại mọi dòng của trang cán bộ ⇒ mở được dù tổng vượt [`MAX_ROWS`], bỏ trang đó thì
/// nhập được; trần nhập chỉ tính trang được chọn.
#[test]
fn chon_trang_tinh_tran_dong_chi_tinh_trang_duoc_lay() -> Result<()> {
    use rust_xlsxwriter::Workbook;
    let x = |_| TableError::Export;
    // 4 x per <= MAX_RAW_ROWS (đọc được), 2 x per <= MAX_ROWS (bỏ Tổng hợp thì nhập được), 4 x per > MAX_ROWS.
    let per = MAX_ROWS / 2 - 10;
    let mut wb = Workbook::new();
    for name in ["Tổng hợp", "Cán bộ A", "Cán bộ B"] {
        let ws = wb.add_worksheet();
        ws.set_name(name).map_err(x)?;
        for (c, h) in ["Số ký hiệu", "Trích yếu", "Lãnh đạo chỉ đạo"].iter().enumerate() {
            ws.write_string(0, u16::try_from(c).unwrap_or(0), *h).map_err(x)?;
        }
        let rows = if name == "Tổng hợp" { 2 * per } else { per };
        for r in 0..rows {
            let line = u32::try_from(r + 1).unwrap_or(u32::MAX);
            ws.write_string(line, 0, format!("{r}/{name}")).map_err(x)?;
            ws.write_string(line, 1, "Việc giả").map_err(x)?;
        }
    }
    let t = read_table(&wb.save_to_buffer().map_err(x)?)?;
    assert_eq!(t.sheets, ["Tổng hợp", "Cán bộ A", "Cán bộ B"]);
    let per32 = u32::try_from(per).unwrap_or(u32::MAX);
    assert_eq!(t.sheet_rows(), [2 * per32, per32, per32]);
    let m = guess_mapping(&t.headers);
    let keys = HashSet::new();
    assert_eq!(
        plan_import(&t, &m, Direction::Incoming, &keys)
            .err()
            .map(|e| e.code()),
        Some("import.too_many_rows"),
        "mọi trang: vượt trần nhập"
    );
    let p = plan_import_sheets(&t, &m, Direction::Incoming, &keys, Some(&[1, 2]))?;
    assert_eq!(p.documents.len(), 2 * per, "bỏ trang Tổng hợp");
    assert!(p.documents.iter().all(|(_, d)| !d.number.contains("Tổng hợp")));
    let a = plan_import_sheets(&t, &m, Direction::Incoming, &keys, Some(&[1, 9]))?;
    assert_eq!(a.documents.len(), per, "chỉ số ngoài khoảng bị bỏ qua");
    assert_eq!(
        plan_import_sheets(&t, &m, Direction::Incoming, &keys, Some(&[]))
            .err()
            .map(|e| e.code()),
        Some("import.empty")
    );
    Ok(())
}
