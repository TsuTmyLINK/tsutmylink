import type { D1Migration } from 'cloudflare:test';
import type { Env as EnvApi } from '../src/env';

declare global {
  namespace Cloudflare {
    interface Env extends EnvApi {
      TEST_DANH_TINH_AGE: string;
      XAM_NHAP: string;
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
