/**
 * 依 CONFIG.DATA_SOURCE 建立資料來源
 */
import { assertDataSource } from './contracts.js';
import { createLocalDataSource } from './local/local-data-source.js';
import { createApiDataSource } from './api/api-data-source.js';

/** @returns {import('./contracts.js').DataSource} */
export function createDataSource(config) {
  const ds = config.DATA_SOURCE === 'api'
    ? createApiDataSource({ baseUrl: config.API_BASE_URL, pollMs: config.LIVE_POLL_MS })
    : createLocalDataSource({ prefix: config.STORAGE_PREFIX });
  return assertDataSource(ds);
}
