import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', '.wrangler/**'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // Mặc định từ chối: cấm any, cấm eval, cấm HTML chèn thô (CSP không cho inline nhưng chặn cả ở mã).
      '@typescript-eslint/no-explicit-any': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-restricted-properties': ['error', { property: 'innerHTML', message: 'Dùng textContent / DOM API (CSP chặt, ADR-0019 mục 2.8).' }],
    },
  },
  { files: ['*.config.js', 'scripts/**/*.mjs'], extends: [tseslint.configs.disableTypeChecked], languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly', WebAssembly: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly', Buffer: 'readonly', crypto: 'readonly', fetch: 'readonly' } } },
);
