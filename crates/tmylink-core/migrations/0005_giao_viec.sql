-- Lược đồ v5 - trường theo mẫu "Bảng theo dõi, đôn đốc thực hiện văn bản giao việc" (ADR-0015 mục 2.1). KHÔNG sửa sau khi phát hành.
--
-- Bốn cột văn bản thường, mặc định rỗng: dữ liệu cũ giữ nguyên, không cần chép lại bảng. Chỉ mục tìm kiếm (documents_fts) do lõi ghi
-- theo Entity::fts_columns: bản ghi cũ có `leader` rỗng nên không cần lập lại chỉ mục.

ALTER TABLE documents ADD COLUMN leader TEXT NOT NULL DEFAULT '';
ALTER TABLE documents ADD COLUMN co_departments TEXT NOT NULL DEFAULT '';
ALTER TABLE documents ADD COLUMN expected_output TEXT NOT NULL DEFAULT '';
ALTER TABLE documents ADD COLUMN remark TEXT NOT NULL DEFAULT '';
