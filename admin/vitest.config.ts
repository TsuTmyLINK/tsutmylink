import { defineConfig } from 'vitest/config';

// Worker import `.wasm` thành WebAssembly.Module (luật CompiledWasm của wrangler); test nạp cùng kiểu.
export default defineConfig({
  plugins: [
    {
      name: 'wasm-module',
      enforce: 'pre',
      load(id) {
        if (!id.endsWith('.wasm')) return null;
        return `import { readFileSync } from 'node:fs'; export default new WebAssembly.Module(readFileSync(${JSON.stringify(id)}));`;
      },
    },
  ],
  test: { include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});
