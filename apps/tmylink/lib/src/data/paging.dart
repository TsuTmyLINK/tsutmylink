/// Mốc cỡ trang chuẩn (`DATA_TABLE.md` mục 2) - không thêm, không bớt, không có "Tất cả". Mặc định là mốc đầu.
const pageSizes = [10, 20, 50, 100, 200];

/// Cỡ trang hợp lệ: mốc lớn nhất không vượt `n` (như lõi - `DATA_TABLE.md` 8.1).
int normalizePageSizeLocal(int n) => pageSizes.lastWhere((s) => s <= n, orElse: () => pageSizes.first);

/// Trang mới khi đổi cỡ trang, GIỮ bản ghi đầu đang nhìn thấy (`DATA_TABLE.md` mục 4):
/// `floor(chỉ_số_bản_ghi_đầu / mốc_mới) + 1`.
int pageKeepingFirstRow({required int page, required int oldSize, required int newSize}) =>
    ((page - 1) * oldSize) ~/ newSize + 1;
