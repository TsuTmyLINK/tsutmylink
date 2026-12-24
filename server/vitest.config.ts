import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { generateIdentity, identityToRecipient } from 'age-encryption';
import { defineConfig } from 'vitest/config';

// Test chạy trong runtime Workers thật (workerd qua miniflare) với cấu hình staging: DO SQLite, D1, R2, giới hạn tần suất là bản cục bộ.
// Khoá age của test sinh mới mỗi lần chạy (không có khoá riêng nào trong repo); KHOA_THU là giá trị rõ ràng giả.
export default defineConfig(async () => {
  const danhTinh = await generateIdentity();
  const nguoiNhan = await identityToRecipient(danhTinh);
  const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc', environment: 'staging' },
        miniflare: {
          bindings: {
            KEK_TEP: `1:${btoa('test-kek-gia-khong-phai-bi-mat00')}`,
            KHOA_THU: 'test-token-not-real-0123456789abcdef',
            SAO_LUU_NGUOI_NHAN: nguoiNhan,
            TEST_DANH_TINH_AGE: danhTinh,
            TEST_MIGRATIONS: migrations,
            XAM_NHAP: process.env['XAM_NHAP'] ?? '',
          },
        },
      }),
    ],
    test: { include: ['test/**/*.test.ts'], setupFiles: ['./test/chuan-bi.ts'], testTimeout: 30_000 },
  };
});
