/**
 * API DataSource — 呼叫後端 REST API
 *
 * 後端完成後，把 src/config.js 的 DATA_SOURCE 改成 'api' 即可，UI 不需任何修改。
 * 端點規格：docs/api.md；資料表：db/schema.sql。
 */
import { createHttp, toQueryString } from './http.js';
import { AppError } from '../../shared/errors.js';

/** @returns {import('../contracts.js').DataSource} */
export function createApiDataSource({ baseUrl = '/api', pollMs = 15000 } = {}) {
  const http = createHttp(baseUrl);
  const enc = encodeURIComponent;

  return {
    auth: {
      login: (account, password, { remember = false } = {}) => http.post('/auth/login', { account, password, remember: !!remember }),
      logout: () => http.post('/auth/logout'),
      async me() {
        try { return await http.get('/auth/me'); }
        catch (e) { if (e.status === 401) return null; throw e; }
      },
      updateMe: (input) => http.patch('/auth/me', input),
      forgotPassword: (input) => http.post('/auth/forgot-password', input),
      signupOptions: () => http.get('/auth/signup-options'),
      requestAccount: (input) => http.post('/auth/signup', input),
      myAccess: () => http.get('/auth/me/access'),
    },

    signups: {
      list: () => http.get('/signups'),
      approve: (id, edits = {}) => http.post(`/signups/${enc(id)}/approve`, edits),
      reject: (id) => http.post(`/signups/${enc(id)}/reject`, {}),
    },
    passwordResets: {
      list: () => http.get('/password-resets'),
      approve: (id, { userId = '' } = {}) => http.post(`/password-resets/${enc(id)}/approve`, { userId }),
      reject: (id) => http.post(`/password-resets/${enc(id)}/reject`),
    },

    workflows: {
      list: () => http.get('/workflows'),
      save: (def, { announce = null, asDraft = false } = {}) => (def.id
        ? http.put(`/workflows/${enc(def.id)}`, { ...def, announce, asDraft })
        : http.post('/workflows', { ...def, announce, asDraft })),
      setViewers: (id, viewers) => http.put(`/workflows/${enc(id)}/viewers`, { viewers }),
      setStartBy: (id, startBy) => http.put(`/workflows/${enc(id)}/start-by`, { start_by: startBy }),
      remove: (id) => http.del(`/workflows/${enc(id)}`),
      deleted: () => http.get('/workflows/deleted'),
      restore: (id) => http.post(`/workflows/${enc(id)}/restore`),
      purge: (id) => http.post(`/workflows/${enc(id)}/purge`),
    },

    support: {
      request: (input) => http.post('/support/requests', input),
    },

    org: {
      get: () => http.get('/org'),
      save: (o) => http.put('/org', o),
    },

    warehouses: {
      list: () => http.get('/warehouses'),
      save: (wh, { createWorkflow = false, joinWorkflowId = '' } = {}) => (wh.id
        ? http.put(`/warehouses/${enc(wh.id)}`, { ...wh, createWorkflow, joinWorkflowId })
        : http.post('/warehouses', { ...wh, createWorkflow, joinWorkflowId })),
      remove: (id, { withWorkflows = false } = {}) => http.del(`/warehouses/${enc(id)}${withWorkflows ? '?withWorkflows=1' : ''}`),
      deleted: () => http.get('/warehouses/deleted'),
      restore: (id) => http.post(`/warehouses/${enc(id)}/restore`),
      purge: (id) => http.post(`/warehouses/${enc(id)}/purge`),
    },

    settings: {
      terms: () => http.get('/settings/terms'),
      saveTerms: (map) => http.put('/settings/terms', map),
      announce: () => http.get('/settings/announce'),
      saveAnnounce: (body) => http.put('/settings/announce', body),
      trash: () => http.get('/settings/trash'),
      saveTrash: (body) => http.put('/settings/trash', body),
      setup: () => http.get('/settings/setup'),
      finishSetup: () => http.post('/settings/setup/finish', {}),
      stocktake: () => http.get('/settings/stocktake'),
      saveStocktake: (body) => http.put('/settings/stocktake', body),
    },

    drafts: {
      list: () => http.get('/drafts'),
      save: (workflowId, input) => http.put(`/drafts/${enc(workflowId)}`, input),
      remove: (workflowId) => http.del(`/drafts/${enc(workflowId)}`),
    },
    todos: {
      list: () => http.get('/todos'),
      add: (input) => http.post('/todos', input),
      update: (id, patch) => http.patch(`/todos/${enc(id)}`, patch),
      remove: (id) => http.del(`/todos/${enc(id)}`),
    },
    announcements: {
      list: ({ all = false } = {}) => http.get(`/announcements${all ? '?all=1' : ''}`),
      save: (a) => (a.id ? http.put(`/announcements/${enc(a.id)}`, a) : http.post('/announcements', a)),
      remove: (id) => http.del(`/announcements/${enc(id)}`),
      deleted: () => http.get('/announcements/deleted'),
      restore: (id) => http.post(`/announcements/${enc(id)}/restore`),
      purge: (id) => http.post(`/announcements/${enc(id)}/purge`),
    },

    workflowTemplates: {
      list: () => http.get('/workflow-templates'),
      save: (t) => (t.id ? http.put(`/workflow-templates/${enc(t.id)}`, t) : http.post('/workflow-templates', t)),
      remove: (id) => http.del(`/workflow-templates/${enc(id)}`),
      deleted: () => http.get('/workflow-templates/deleted'),
      restore: (id) => http.post(`/workflow-templates/${enc(id)}/restore`),
      purge: (id) => http.post(`/workflow-templates/${enc(id)}/purge`),
    },

    archives: {
      list: () => http.get('/archive-targets'),
      save: (t) => (t.id ? http.put(`/archive-targets/${enc(t.id)}`, t) : http.post('/archive-targets', t)),
      remove: (id, { unlock = false } = {}) => http.del(`/archive-targets/${enc(id)}${unlock ? '?unlock=1' : ''}`),
      deleted: () => http.get('/archive-targets/deleted'),
      restore: (id) => http.post(`/archive-targets/${enc(id)}/restore`),
      purge: (id) => http.post(`/archive-targets/${enc(id)}/purge`),
      board: () => http.get('/archive-board'),
      assign: (body) => http.post('/archive-board/assign', body),
      place: (body) => http.post('/archive-board/place', body),
      saveLocation: (body) => (body?.from ? http.put('/archive-locations', body) : http.post('/archive-locations', body)),
      removeLocation: (body) => http.post('/archive-locations/remove', body),
    },

    records: {
      search: (query = {}) => http.get(`/records/search${toQueryString(query)}`),
      list: (query = {}) => http.get(`/records${toQueryString(query)}`),
      schedule: (workflowId) => http.get(`/records/schedule?workflowId=${enc(workflowId)}`), // 🗓️ 流程的排班表
      batch: (workflowId, key) => http.get(`/records/batch?workflowId=${enc(workflowId)}&key=${enc(key)}`), // 📅 定時收單的一批
      batches: () => http.get('/records/batches'),
      releaseBatch: (workflowId, key) => http.post('/records/batch/release', { workflowId, key }), // 📅 提早收單
      get: (id) => http.get(`/records/${enc(id)}`),
      create: (workflowId, data, { quotaReason = '', warehouseId = '', onBehalfOf = '' } = {}) => http.post('/records', { workflowId, data, quotaReason, warehouseId, onBehalfOf }),
      onBehalfOptions: (workflowId) => http.get(`/records/on-behalf?workflowId=${enc(workflowId)}`),
      act: (id, { taskId, decision, note = '', data = null, deadlines = null, to = '' }) => http.post(`/records/${enc(id)}/actions`, { taskId, decision, note, ...(data ? { data } : {}), ...(deadlines ? { deadlines } : {}), ...(to ? { to } : {}) }),
      withdraw: (id, { note = '' } = {}) => http.post(`/records/${enc(id)}/withdraw`, { note }),
      void: (id, { note = '' } = {}) => http.post(`/records/${enc(id)}/void`, { note }),
      undo: (id) => http.post(`/records/${enc(id)}/undo`, {}),
      remind: (id, { taskId, note = '' } = {}) => http.post(`/records/${enc(id)}/remind`, { taskId, note }),
      signerOptions: (id, taskId) => http.get(`/records/${enc(id)}/signers?taskId=${enc(taskId)}`),
      addSigner: (id, action) => http.post(`/records/${enc(id)}/signers`, action),
      removeSigner: (id, action) => http.post(`/records/${enc(id)}/signers/remove`, action),
      resubmit: (id, data, { quotaReason = '', warehouseId = '' } = {}) => http.post(`/records/${enc(id)}/resubmit`, { data, quotaReason, warehouseId }),
    },

    reports: {
      available: () => http.get('/reports/available'),
      /** @param {{ from?: string, to?: string, warehouseId?: string, unitId?: string }} q */
      get: (q = {}) => http.get(`/reports?from=${enc(q.from || '')}&to=${enc(q.to || '')}&warehouseId=${enc(q.warehouseId || '')}&unitId=${enc(q.unitId || '')}`),
    },
    audit: {
      context: (ids) => http.get(`/audit/context?ids=${enc(JSON.stringify(ids || []))}`),
      /** @param {{ from?: string, to?: string }} q 日期 YYYY-MM-DD（含當天） */
      list: (q = {}) => http.get(`/audit?from=${enc(q.from || '')}&to=${enc(q.to || '')}`),
    },
    quota: {
      check: (workflowId, data, { warehouseId = '', onBehalfOf = '' } = {}) => http.post('/quota/check', { workflowId, data, warehouseId, onBehalfOf }),
      items: (workflowId) => http.get(`/quota/items?workflowId=${enc(workflowId)}`),
    },

    locations: {
      list: () => http.get('/locations'),
      save: (body) => (body?.from ? http.put('/locations', body) : http.post('/locations', body)),
      remove: (body) => http.post('/locations/remove', body),
      move: (body) => http.post('/locations/move', body),
    },
    inventory: {
      catalog: () => http.get('/inventory/catalog'),
      summary: ({ warehouseId } = {}) => http.get(`/warehouses/${enc(warehouseId)}/summary`),
      movements: ({ warehouseId, ...query } = {}) => http.get(`/warehouses/${enc(warehouseId)}/movements${toQueryString(query)}`),
      saveTypes: (input) => http.put('/inventory/types', input),
      saveItem: (item) => (item.id ? http.put(`/inventory/items/${enc(item.id)}`, item) : http.post('/inventory/items', item)),
      receive: (input) => http.post('/inventory/receipts', input),
      adjust: (input) => http.post('/inventory/adjustments', input),
      transfer: (input) => http.post('/inventory/transfers', input),
      stocktake: ({ warehouseId, month = '' }) => http.get(`/warehouses/${enc(warehouseId)}/stocktake?month=${enc(month)}`),
      importStocktake: ({ warehouseId, ...body }) => http.post(`/warehouses/${enc(warehouseId || '_new')}/stocktake`, body), // _new：要匯到還沒建的倉庫（只比對）
      editStocktake: ({ warehouseId, ...body }) => http.put(`/warehouses/${enc(warehouseId)}/stocktake`, body), // ✏️ 直接改本月的盤存表
      removeItem: (id) => http.del(`/inventory/items/${enc(id)}`),
      deletedItems: ({ warehouseId }) => http.get(`/inventory/items/deleted?warehouseId=${enc(warehouseId)}`),
      restoreItem: (id) => http.post(`/inventory/items/${enc(id)}/restore`),
      purgeItem: (id) => http.post(`/inventory/items/${enc(id)}/purge`),
    },

    units: {
      list: () => http.get('/units'),
      save: (u) => (u.id ? http.put(`/units/${enc(u.id)}`, u) : http.post('/units', u)),
      remove: (id) => http.del(`/units/${enc(id)}`),
      deleted: () => http.get('/units/deleted'),
      restore: (id) => http.post(`/units/${enc(id)}/restore`),
      purge: (id) => http.post(`/units/${enc(id)}/purge`),
      usage: (query = {}) => http.get(`/units/usage${toQueryString(query)}`),
      quotaItems: () => http.get('/units/quota-items'),
    },

    assets: {
      summary: () => http.get('/assets/summary'),
      list: (query = {}) => http.get(`/assets${toQueryString(query)}`),
      get: (id) => http.get(`/assets/${enc(id)}`),
      nextNo: (category) => http.get(`/assets/next-no?category=${enc(category)}`),
      save: (a) => (a.id ? http.put(`/assets/${enc(a.id)}`, a) : http.post('/assets', a)),
      transfer: (id, input) => http.post(`/assets/${enc(id)}/transfer`, input),
      respond: (id, input) => http.post(`/assets/${enc(id)}/respond`, input),
      cancelTransfer: (id) => http.post(`/assets/${enc(id)}/cancel-transfer`),
      setStatus: (id, input) => http.post(`/assets/${enc(id)}/status`, input),
      report: (id, input) => http.post(`/assets/${enc(id)}/report`, input),
      resolveReport: (id, input = {}) => http.post(`/assets/${enc(id)}/resolve-report`, input),
      history: (query = {}) => http.get(`/assets/history${toQueryString(query)}`),
      checks: () => http.get('/assets/checks'),
      checkItems: (query = {}) => http.get(`/assets/check-items${toQueryString(query)}`),
      startCheck: (input = {}) => http.post('/assets/checks', input),
      confirm: (id, input) => http.post(`/assets/${enc(id)}/check`, input),
      closeCheck: (checkId) => http.post(`/assets/checks/${enc(checkId)}/close`),
      remove: (id) => http.del(`/assets/${enc(id)}`),
      deleted: () => http.get('/assets/deleted'),
      restore: (id) => http.post(`/assets/${enc(id)}/restore`),
      purge: (id) => http.post(`/assets/${enc(id)}/purge`),
      categories: () => http.get('/asset-categories'),
      saveCategory: (c) => (c.existingCode ? http.put(`/asset-categories/${enc(c.existingCode)}`, c) : http.post('/asset-categories', c)),
      removeCategory: (code) => http.del(`/asset-categories/${enc(code)}`),
      deletedCategories: () => http.get('/asset-categories/deleted'),
      restoreCategory: (code) => http.post(`/asset-categories/${enc(code)}/restore`),
      purgeCategory: (code) => http.post(`/asset-categories/${enc(code)}/purge`),
    },

    notifications: {
      list: () => http.get('/notifications'),
      markRead: (ids = null) => http.post('/notifications/read', { ids }),
      quick: (body) => http.post('/notifications/quick', body),
    },

    /**
     * 即時更新：目前以輪詢實作（每 pollMs 毫秒、以及切回此分頁時）。
     * 後端若提供 Server-Sent Events（GET /api/events），可改成：
     *   const es = new EventSource(`${baseUrl}/events`, { withCredentials: true });
     *   es.onmessage = () => onChange();  return () => es.close();
     */
    realtime: {
      subscribe(onChange) {
        const timer = setInterval(() => { if (document.visibilityState === 'visible') onChange(); }, pollMs);
        const onVisible = () => { if (document.visibilityState === 'visible') onChange(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
      },
    },

    users: {
      list: () => http.get('/users'),
      access: (id) => http.get(`/users/${enc(id)}/access`),
      reorder: (ids) => http.put('/users/order', { ids }),
      create: (input) => http.post('/users', input),
      reissueTemp: (input) => http.post('/users/temp-passwords', input),
      importMany: (input) => http.post('/users/import', input),
      update: (id, patch) => http.patch(`/users/${enc(id)}`, patch),
      remove: (id) => http.del(`/users/${enc(id)}`),
      deleted: () => http.get('/users/deleted'),
      restore: (id, { account } = {}) => http.post(`/users/${enc(id)}/restore`, account ? { account } : {}),
      purge: (id) => http.post(`/users/${enc(id)}/purge`),
    },

    permissions: {
      get: () => http.get('/permissions'),
      save: (map) => http.put('/permissions', map),
    },

    grants: {
      list: (query = {}) => http.get(`/permission-grants${toQueryString(query)}`),
      forUser: (userId) => http.get(`/users/${enc(userId)}/permissions`),
      create: (input) => http.post('/permission-grants', input),
      revoke: (id) => http.post(`/permission-grants/${enc(id)}/revoke`),
    },

    delegations: {
      mine: () => http.get('/delegations/mine'),
      list: (query = {}) => http.get(`/delegations${toQueryString(query)}`),
      create: (input) => http.post('/delegations', input),
      cancel: (id) => http.post(`/delegations/${enc(id)}/cancel`),
    },

    data: {
      stats: () => http.get('/admin/stats'),
      browse: (table, query = {}) => http.get(`/admin/tables/${enc(table)}${toQueryString(query)}`),
      amendRecord: (id, patch) => http.post(`/admin/records/${enc(id)}/amend`, patch),
      backup: () => http.get('/admin/backup'),
      restore: (dump) => http.post('/admin/restore', dump),
      autoBackups: () => http.get('/admin/backups'),
      restoreAutoBackup: (name) => http.post('/admin/backups/restore', { name }),
      purgeNotifications: (opts = {}) => http.post('/admin/notifications/purge', opts),
    },

    /** 📎 附件：檔案直接送（不是 JSON），回傳 { id, name, size, type } */
    files: {
      async upload(file) {
        let res;
        try {
          res = await fetch(`${baseUrl}/files`, {
            method: 'POST', credentials: 'include',
            headers: { Accept: 'application/json', 'Content-Type': 'application/octet-stream', 'X-File-Name': enc(file.name || '附件'), 'X-File-Type': file.type || 'application/octet-stream' },
            body: file,
          });
        } catch { throw new AppError('無法連線到伺服器，請檢查網路後再試', 0, 'NETWORK_ERROR'); }
        const payload = await res.json().catch(() => null);
        if (!res.ok) { const e = payload?.error || {}; throw new AppError(e.message || `上傳失敗（${res.status}）`, res.status, e.code || 'HTTP_ERROR'); }
        return payload;
      },
      /** 下載／顯示用的網址（看不到的人會拿到 403） */
      src: (id) => `${baseUrl}/files/${enc(id)}`,
      /** 圖片縮圖可以直接用網址 */
      thumbs: true,
    },

    registers: {
      list: (o = {}) => http.get(`/registers${o.all ? '?all=1' : ''}`),
      options: () => http.get('/registers/options'),
      get: (id) => http.get(`/registers/${enc(id)}`),
      save: (r) => (r.id ? http.put(`/registers/${enc(r.id)}`, r) : http.post('/registers', r)),
      remove: (id) => http.del(`/registers/${enc(id)}`),
      deleted: () => http.get('/registers/deleted'),
      restore: (id) => http.post(`/registers/${enc(id)}/restore`),
      purge: (id) => http.post(`/registers/${enc(id)}/purge`),
      addRow: (id, data) => http.post(`/registers/${enc(id)}/rows`, data),
      importRows: (id, body) => http.post(`/registers/${enc(id)}/import`, body),
      removeRows: (id, body) => http.post(`/registers/${enc(id)}/rows/remove`, body),
      updateRow: (rowId, data) => http.put(`/register-rows/${enc(rowId)}`, data),
      updateCell: (rowId, body) => http.patch(`/register-rows/${enc(rowId)}`, body), // ✏️ 表格上直接改一格
      removeRow: (rowId) => http.del(`/register-rows/${enc(rowId)}`),
      restoreRow: (rowId) => http.post(`/register-rows/${enc(rowId)}/restore`),
    },
    relations: {
      overview: () => http.get('/relations'),
      save: (g) => http.post('/relations', g),
      remove: (id) => http.del(`/relations/${enc(id)}`),
      dismiss: (o) => http.post('/relations/dismiss', o),
    },

    system: {
      reset: () => http.post('/system/reset'),
      storage: () => http.get('/system/storage'),
      setArchiveFiles: (o) => http.put('/system/archive-files', o),
      browseFolders: (path = '') => http.get(`/system/storage/browse${toQueryString({ path })}`),
      createFolder: (path, name) => http.post('/system/storage/folder', { path, name }),
      moveData: (o) => http.post('/system/storage/move', o),
      setBackupFolder: (folder) => http.put('/system/storage/backups', { folder }),
      publicLink: () => http.get('/system/public'),
      setPublicLink: (on) => http.put('/system/public', { on: !!on }),
      serverInfo: () => http.get('/system/server'),
      httpsInfo: () => http.get('/https'),
      setAutostart: (on) => http.put('/system/server', { autostart: !!on }),
      serverPower: (action) => http.post(`/system/server/${action === 'restart' ? 'restart' : 'shutdown'}`, {}),
    },
  };
}
