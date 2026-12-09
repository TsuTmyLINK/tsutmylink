#!/usr/bin/env python3
"""Kiểm chéo định dạng kho SQLCipher v4 của tmylink-core (SQLite3MC) bằng SQLCipher độc lập của Zetetic (P11 M6).

Cách chạy (venv riêng, gói `sqlcipher3-binary`):
  TMYLINK_SQLCIPHER_OUT=/tmp/k.tmydb cargo test -p tmylink-core --test store_encryption -- --ignored
  python3 -I scripts/kiem-cheo-sqlcipher.py /tmp/k.tmydb
Khoá mẫu `[0x42; 32]` chỉ dùng cho kiểm thử (không phải khoá thật).
"""
import sys

import sqlcipher3

KEY_OK = "x'" + "42" * 32 + "'"
KEY_SAI = "x'" + "43" * 32 + "'"


def mo(path: str, key: str):
    c = sqlcipher3.connect(path)
    c.execute(f'PRAGMA key = "{key}"')
    c.execute("PRAGMA cipher_compatibility = 4")
    return c


def main() -> int:
    path = sys.argv[1]
    c = mo(path, KEY_OK)
    phien_ban = c.execute("PRAGMA cipher_version").fetchone()[0]
    bang = {r[0] for r in c.execute("SELECT name FROM sqlite_schema WHERE type = 'table'")}
    assert "documents" in bang, f"thiếu bảng documents: {sorted(bang)}"
    so = c.execute("SELECT count(*) FROM documents").fetchone()[0]
    assert so == 1, so
    kiem = c.execute("PRAGMA cipher_integrity_check").fetchall()
    assert kiem == [], kiem
    c.close()
    try:
        mo(path, KEY_SAI).execute("SELECT count(*) FROM sqlite_schema").fetchone()
    except sqlcipher3.DatabaseError:
        pass
    else:
        raise AssertionError("sai khoá mà vẫn đọc được")
    print(f"ĐẠT: SQLCipher {phien_ban} mở được kho (cipher_compatibility=4), {len(bang)} bảng, "
          "cipher_integrity_check sạch (HMAC mọi trang), sai khoá bị từ chối")
    return 0


if __name__ == "__main__":
    sys.exit(main())
