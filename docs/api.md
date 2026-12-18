# 後端 API 規格

前端的 `api` 資料來源（`src/data/api/api-data-source.js`）會呼叫以下端點。
後端完成後，把 `src/config.js` 的 `DATA_SOURCE` 改成 `'api'`，前端不需要其他修改。

- 資料表：`db/schema.sql`
- 資料形狀（JSDoc）：`src/data/contracts.js`
- 參考實作：`src/data/local/local-data-source.js`。它在瀏覽器裡模擬後端，每支 API 的權限檢查、資料驗證、流程推進都寫在這個檔案裡。
- **可以跑的後端**：`server/`（`python3 server/server.py`）。用同一份參考實作在伺服器上執行，HTTP 路由對照表在 `server/engine.mjs` 的 `ROUTES`；cookie、防暴力破解、安全標頭在 `server/server.py`。正式後端可以照著改寫成 Node／其他語言＋`db/schema.sql`。

## 共通規則

| 項目 | 規則 |
|---|---|
| Base URL | `/api`（可在 `src/config.js` 的 `API_BASE_URL` 修改） |
| 格式 | Request／Response 都用 JSON（UTF-8） |
| 身分驗證 | 登入後由後端發 **httpOnly、Secure、SameSite=Lax** 的 session cookie；前端以 `credentials: 'include'` 送出，不在 JS 保存 token |
| 時間 | ISO 8601 字串，例如 `2026-12-01T06:05:00.000Z` |
| 權限 | **每支 API 都必須在後端檢查權限**。前端隱藏按鈕只是顯示，不是安全機制 |

### 錯誤格式

```json
{ "error": { "code": "FORBIDDEN", "message": "您沒有執行此動作的權限", "details": null } }
```

| HTTP | code | 使用時機 |
|---|---|---|
| 401 | `UNAUTHORIZED` | 未登入或 session 過期，帳號密碼錯誤也用這個 |
| 403 | `FORBIDDEN` | 已登入但沒有權限、帳號已停用，或要刪除自己 |
| 403 | `PASSWORD_CHANGE_REQUIRED` | 用暫時密碼登入，還沒設定新密碼（除了 `GET/PATCH /auth/me`、登出，其他 API 都回這個） |
| 404 | `NOT_FOUND` | 找不到資料 |
| 409 | `CONFLICT` | 帳號重複、單據狀態已被別人變更、要刪除最後一位管理員、單位還有人或還被設定用到 |
| 422 | `VALIDATION_ERROR` | 資料驗證失敗；`details` 放欄位錯誤，例如 `{ "item": "請填寫「領取品項」" }` |
| 503 | `STORAGE_ERROR` | 資料存不進去（資料夾連不到／NAS 斷線、資料檔被別的程式改過、被別的伺服器接手）或重置／還原前備份不了。**這次的動作不算**（資料維持上一次存好的樣子），可以稍後再試 |

`message` 會直接顯示給使用者，請用繁體中文。

---

## 資料形狀

```jsonc
// User：不含密碼。title 是職稱，顯示在姓名後面（「陳美玲 組長」），也能用來指派
{ "id": "u2", "account": "chen", "name": "陳美玲", "title": "組長", "unitId": "unit_3a", "role": "manager", "avatar": "陳", "active": true }

// Session：user 另附 unitName
{ "user": { /* User */, "unitName": "一堂" }, "permissions": ["record.view_all", "report.export"] }

// Unit：單位（units + unit_supervisors + unit_quotas）
{ "id": "unit_3a", "name": "一堂", "phone": "(03)365-1285 分機 260、256", "location": "一堂", "note": "", "active": true,
  "supervisors": ["u2"],                                   // 單位主管：超量時由主管審核
  "quotas": [ { "workflow_id": "warehouse_req", "item": "成人紙尿褲(箱)", "per_request": 5, "monthly": 10 } ] }  // null = 不限

// QuotaCheck：填單時即時檢查（POST /quota/check，可帶 onBehalfOf＝用對方的單位算）
{ "applies": true, "unitName": "一堂", "item": "成人紙尿褲(箱)", "qty": 8,
  "perRequest": 5, "monthly": 10, "usedBefore": 3, "limited": true, "over": true, "overBy": 3,
  "reasons": ["超過單次上限 5（本次 8）", "超過每月上限 10（本月已領 3，加上本次共 11）"],
  "supervisorNames": ["陳美玲 堂長"] }                       // 不回傳主管 id；applies=false 時 why = 'disabled' | 'no_unit'

// 對象（Slot）：流程裡用來指定「誰」的字串
//   "user:u2"        指定人員
//   "title:水電師傅"  某職稱的所有人
//   "applicant"      申請人本人
//   "unit_supervisor" 申請人的單位主管：依申請人所屬單位的主管設定決定，不含申請人自己（自己就是主管＝沒有這一層、跳過；單位沒設主管才往上級單位找）
//   "unit_supervisor:2"～":5" 往上第 2～5 層主管（主管的主管…，沿著單位的 parent_id 往上找）
//   "everyone"       所有人（只用在 start_by）

// Workflow：流程配方（workflows 資料表）
{
  "id": "warehouse_req", "name": "倉儲領貨", "icon": "📦", "prefix": "WR", "desc": "…",
  "category": "物品領用",                        // 申請頁分類
  "active": true, "version": 3, "createdAt": "…", // createdAt = 上線時間（14 天內標 NEW）
  "people": { "u2": "陳美玲 堂長" },              // GET /workflows 附上流程中指定人員的顯示名稱（申請頁「由誰審核」）
  "start_by": ["everyone"],                      // 誰可以發起（admin 一律可以）
  "summary_fields": ["item", "qty"],              // 卡片摘要（summarize）：日期「12/21（一）～12/23（三）」（結束日期自動配對，見 pairedEndDate）、天數「3 天」、數量「× 2」
  "fields": [
    { "key": "item", "label": "領取品項", "type": "select", "required": true, "options": ["成人紙尿褲(箱)", "…"] },
    { "key": "qty", "label": "數量", "type": "stepper", "required": true, "min": 1, "max": 99, "default": 1 },
    { "key": "purpose", "label": "用途 / 單位", "type": "textarea", "required": true, "maxLength": 200, "placeholder": "…" }
  ],                                             // 一張單領好幾樣：type "itemlist"（見「一張單領好幾樣」），這時不用 qty 欄位
  "archive": { "target_id": "at_wh", "notify": [], "include_rejected": true },   // 歸檔到哪裡、通知誰、駁回是否也歸檔
  "quota": { "enabled": true, "item_field": "item", "qty_field": "qty" },        // 數量管控：依單位上限檢查
  "inventory": { "enabled": true, "item_field": "item", "qty_field": "qty", "deduct_task_id": "wr_stock" },  // 扣庫存掛在這一步（審核／處理／確認），完成時自動扣
  "stages": [                                    // 依序執行；同一階段的 tasks 同時進行
    { "tasks": [
      { "id": "wr_approve", "type": "APPROVE", "label": "領貨審核",
        "assignees": ["user:u2", "user:u5"], "mode": "sequential", "notify_assignee": true }
    ] },
    { "tasks": [
      { "id": "wr_notify", "type": "NOTIFY", "label": "通知申請人領取", "targets": ["applicant"] },
      { "id": "wr_stock", "type": "EXECUTE", "label": "發放並扣帳", "assignees": ["warehouse_managers"], "mode": "any",
        "action_text": "已發放", "require_note": false, "notify_assignee": true }
    ] },
    { "tasks": [                                 // 👍 確認：發出去之後，請領的人確認有沒有領到
      { "id": "wr_pickup", "type": "CONFIRM", "label": "確認已領到", "assignees": ["applicant"], "mode": "any",
        "action_text": "已領到", "problem_notify": [], "notify_assignee": true,
        "problem_text": "沒拿到", "notify_text": "東西發了，拿到請按已領到" }   // 🔘 按鈕與通知文字（選填，見下方）
      // ⏳ 確認可以加 "wait_field": "<申請時填的日期欄位 key>"：那個日期過了（隔天 0 點）才請他確認，見下方「⏳ 等日期」
    ] }
  ]
}

// WorkflowRecord：records JOIN users，再加上 record_history、record_watchers
{
  "id": "WR-20261201-001",
  "workflowId": "warehouse_req",
  "snapshot": { "name": "倉儲領貨", "icon": "📦", "prefix": "WR", "version": 3, "fields": [ … ], "stages": [ … ],
                "summary_fields": [ … ], "people": { "u2": "陳美玲 堂長", "u5": "張淑芬 主任" },
                "conflict": { … } },           // 有開 🗓️ 時間・排班表時才有（條件文字「同一個人時間重疊」要用 same）
  "applicantId": "u1",
  "applicantName": "王小明 照服員",    // 後端帶出，前端不需要成員名單
  "filedBy": null,                    // 🤝 別人代填時 { id, name }（見「代別人申請」）
  "data": { "item": "成人紙尿褲(箱)", "qty": 3, "purpose": "一堂每週補貨" },
  "status": "IN_PROGRESS",            // PENDING | IN_PROGRESS | COMPLETED | REJECTED | WITHDRAWN | RETURNED | VOIDED（作廢）
  "stageIndex": 0,                    // 指向 snapshot.stages
  "tasks": {                          // 已啟動步驟的進度
    "wr_approve": { "status": "active", "slots": ["user:u2", "user:u5"], "pointer": 1,
                    "approvals": [ { "userId": "u2", "name": "陳美玲 堂長", "time": "…", "note": "OK" } ] }
  },
  "watchers": ["u2", "u5"],           // 被通知或被指派過的人
  "people": { "u1": "王小明 照服員", "u2": "陳美玲 堂長", "u5": "張淑芬 主任" },
  "unitId": "unit_3a", "unitName": "一堂",   // 申請當下的單位
  "unitSupervisors": ["u2"],          // 該單位的主管（顯示用）
  "supervisorChain": [["u2"], ["u5"]], // ⬆ 往上的主管：[第 1 層, 第 2 層, …]，「申請人的單位主管」「往上第 N 層主管」用
  "quota": {                          // 上限檢查結果；超量時含需求說明與主管決定（永久保留）
    "unitId": "unit_3a", "unitName": "一堂", "item": "成人紙尿褲(箱)", "qty": 8, "perRequest": 5, "monthly": 10,
    "usedBefore": 3, "over": true, "overBy": 3, "reasons": [ … ], "reason": "週末兩位住民腹瀉，需加量",
    "decision": "approved", "decidedBy": "陳美玲 堂長", "decidedById": "u2", "decidedAt": "…", "decisionNote": "已確認，同意" },
  "archive": null,                    // 歸檔後：{ targetId, targetName, location, archiveNo: "WH-2026-0003", archivedAt, retainUntil }
  "createdAt": "…", "updatedAt": "…",
  "history": [
    { "stageIndex": -1, "taskId": "form", "type": "FORM", "label": "建立單據", "action": "submit",
      "actorId": "u1", "actorName": "王小明 照服員", "time": "…", "note": "" },
    { "stageIndex": 0, "taskId": "wr_approve", "type": "APPROVE", "label": "領貨審核", "action": "approve",
      "actorId": "u2", "actorName": "陳美玲 堂長", "time": "…", "note": "OK", "progress": "1/2" }
  ]
}

// ArchiveTarget：歸檔目標（archive_targets 資料表）
{ "id": "at_wh", "code": "WH", "name": "倉儲領用紀錄", "location": "B1 檔案室 A 櫃", "retention_years": 3, "note": "", "active": true }

// Page：分頁結果
{ "items": [ … ], "total": 87, "page": 2, "pageSize": 20, "pages": 5 }

// Notification
{ "id": "123", "recordId": "WR-20261201-001", "text": "【倉儲領貨】…｜請審核「領貨審核」：成人紙尿褲(箱) × 3", "time": "…", "read": false }

// MutationResult：建立單據和處理步驟時回傳
{ "record": { /* WorkflowRecord */ }, "events": [ { "type": "notify", "recordId": "…", "label": "請審核「領貨審核」", "names": "張淑芬 主任" } ] }
```

步驟的審核或處理方式（`mode`）：

| mode | 用在 | 行為 |
|---|---|---|
| `sequential` 依序審核 | APPROVE | `assignees` 依順序一位接一位審核，全部通過才完成。任何一位駁回，整張單結束 |
| `any` 任一人 | APPROVE、EXECUTE | `assignees` 中任一人處理即完成。職稱會展開成該職稱的所有人 |
| `round_robin` 輪流分派 | APPROVE、EXECUTE | 啟動時從 `assignees` 展開的人員（依 id 排序）中，選出上次那位的下一位，記在 `assignment_rotations` |

同一階段的所有步驟都完成，才進入下一階段。同階段中任一審核被駁回時：
- 其他進行中的步驟改為 `cancelled`。
- 單據變成 `REJECTED`。

資料表欄位對應：
- `snapshot`：`records.workflow_snapshot`。
- `stageIndex`：`records.stage_index`。
- `tasks`：`records.task_states`。
- `people`：`records.people`。
- `archive`：`records.archive_*` 欄位，未歸檔時為 `null`。
- `watchers`：`record_watchers.user_id`。
- `desc`：`workflows.description`。
- `history[].actorId`：`record_history.actor_id`，為 NULL 時回傳 `"system"`。
- `Notification.read`：等於 `read_at IS NOT NULL`。
- `time`：等於 `created_at`。

---

## 端點

### 身分驗證

| 方法 | 路徑 | Body | 回應 | 說明 |
|---|---|---|---|---|
| POST | `/auth/login` | `{ account, password, remember? }` | `200 Session` + Set-Cookie | 帳號不分大小寫；密碼錯誤回 401；帳號停用回 403；暫時密碼過期回 401。`remember: true`＝保持登入：cookie 留 400 天、伺服器記在 `sessions.json`（重開還在），30 天沒用才失效；沒帶＝瀏覽器關掉就登出（伺服器端 7 天沒用失效）。不會因為閒置幾分鐘就登出 |
| POST | `/auth/logout` | — | `204` | 刪除 session |
| GET | `/auth/me` | — | `200 Session`；未登入回 `401` | 前端每次重繪都會呼叫。`user.mustChangePassword = true` 表示要先設定新密碼 |
| PATCH | `/auth/me` | `{ currentPassword?, account?, password? }` 或 `{ ext }` | `200 Session` | 改自己的帳號、密碼（見下方）；只送 `{ ext }`＝改自己的分機（最多 20 字，不用密碼） |
| POST | `/auth/forgot-password` | `{ who, note? }` | `200 { ok: true }` | **不用登入**。忘記密碼：通知系統管理員（見下方） |
| GET | `/auth/signup-options` | | `200 { units: [{ id, name, titles }] }` | **不用登入**。申請帳號可以選的單位；`titles` 只有最低層級的職稱 |
| POST | `/auth/signup` | `{ name, unitId, title?, ext?, account, password, note? }` | `200 { ok: true }` | **不用登入**。申請帳號：存成待審核、通知系統管理員（見下方） |
| GET | `/auth/me/access` | — | `200 MyAccess` | 我的職權（只算自己的） |

**改自己的帳號、密碼（`PATCH /auth/me`）：**
- 平常一定要帶 `currentPassword`（不對回 422，`details.currentPassword`）。可以只改帳號、只改密碼，或兩個都改。
- 帳號規則同新增人員（3–20 個英文、數字或 `. _ -`，不分大小寫不能重複，重複回 422 `details.account`）。新密碼不能和目前的一樣。
- 姓名、單位、職稱不能自己改（影響層級與權限），由 `user.manage` 的人改。分機可以自己改（`{ ext }`，不用 `currentPassword`）。

**忘記密碼：**
1. 登入頁「忘記密碼？」→ `POST /auth/forgot-password`，`who` 填帳號或姓名（帳號也忘了可以填姓名），`note` 填怎麼聯絡（選填）。
   - 不論帳號存不存在都回一樣的結果，避免被拿來試帳號；同一個人已經有待處理的申請就不重複建立。請加上每個 IP 的頻率限制。
   - 通知所有有 `user.manage` 的人（系統管理員），通知連到「👥 人員清單」。
2. 管理員先**當面或電話確認是本人**，再 `POST /password-resets/:id/approve`：產生 8 碼暫時密碼（不用 0/O、1/l/I），**24 小時內有效**，原本的密碼立刻失效。暫時密碼只在這次回應裡出現，請管理員當面或電話告知。
3. 本人用暫時密碼登入 → `mustChangePassword`，其他 API 都回 403 `PASSWORD_CHANGE_REQUIRED`，畫面只顯示「請設定新密碼」。
4. `PATCH /auth/me { password, account? }`（這時不用 `currentPassword`）：新密碼不能和暫時密碼一樣；帳號想改可以順便改。成功後清掉 `mustChangePassword`。
- 過期還沒改：登入回 401「暫時密碼已過期…」。

**📝 申請帳號：**
1. 登入頁「📝 申請帳號」→ `POST /auth/signup`：姓名、單位（必填）、職稱（只能選那個單位最低層級的職稱，可空白）、分機、想用的帳號、密碼（本人自己設，只存雜湊）、說明。帳號不能跟現有的或待審核的重複；同一 IP 每小時 5 次；待審核最多 100 件。
2. 通知所有有 `user.manage` 的人（系統管理員），通知連到「👥 人員清單」，那裡會出現「📝 帳號申請」。
3. `GET /signups`（`user.manage`）列出申請（不含密碼）；任何一位 `POST /signups/:id/approve { name?, unitId?, title?, ext?, account?, password?, tempDays? }` → 建立帳號，`role: "staff"`。沒給的照申請時填的（預設層級最低，跟基層人員一樣）；審核的人可以改（本人打錯時補救）。密碼一律是暫時的（同新增人員：`mustChangePassword`，`tempDays` 預設 7 天）：`password` 空白＝用本人申請時設的，填了＝改用這組。本人收到歡迎通知；已經被別人處理過回 409。`POST /signups/:id/reject`＝不同意。處理後密碼雜湊就刪掉。

**管理員給的密碼＝暫時密碼：** `POST /users`、`PATCH /users/:id` 帶 `temporary: true`（畫面一律這樣送：新增帳號、重設密碼、試用帳號）→ 同上 `mustChangePassword`，本人第一次登入要改成自己的；`tempDays`（1–30，預設 7）天內沒登入就失效。不帶 `temporary` 直接設密碼＝正式密碼，原本的暫時密碼作廢。

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/password-resets` | — | `200 PasswordReset[]`（待處理在前；附 `people: [{ id, name, account, unitName }]`、`handledByName`） | `user.manage` |
| POST | `/password-resets/:id/approve` | `{ userId? }` | `200 { userId, name, account, tempPassword, expiresAt }` | `user.manage`。符合的人不只一位或找不到時要帶 `userId`（422）；已處理過 409；不能替自己發（403） |
| POST | `/password-resets/:id/reject` | — | `200 { ok: true }` | `user.manage` |

**我的職權（`GET /auth/me/access`）：** `{ isAdmin, permissions, assigned, rankOf, temporary, canStart, viewAll, warehouses: [{ id, name, icon, active, manage, view }], supervisorOf, steps: [{ workflowId, workflowName, icon, taskId, label, type }] }`
- `rankOf`：`{ [權限]: 層級名稱 }`（層級給的權限，畫面顯示「🪜 ○○以上都有」）；`assigned`：指定給他的權限。
- **別人的職權（`GET /users/:id/access`）：** 同樣的形狀，另附 `cannotStart: [{ id, name, icon, startBy: string[] }]`（不能申請的業務＋現在誰可以申請，回答「為什麼不能」）。需要 `user.manage`／`unit.manage`／`access.manage`／`permission.grant`／`delegation.manage`，否則 403。人員視窗的「🧾 ○○ 能做什麼」用這個。
- `steps`：啟用中的流程裡，審核／處理步驟的負責人符合自己的（「申請人的單位主管」→ 自己是某單位主管；「倉庫管理人員」→ 自己能管理那個倉庫）。
- 畫面上每一項雙擊（手機連點兩下）→ 確認 → 前往對應的頁面。

### 流程設定（＝前台「📝 申請」頁的申請業務）

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/workflows` | — | `200 Workflow[]`（含停用的；附 `people`） | 已登入 |
| POST | `/workflows` | `Workflow`（不含 id）＋ `announce?: { enabled, message }` ＋ `asDraft?: boolean`（先存草稿：沒設定完也能存，不上線） | `201 Workflow` | `workflow.manage` |
| PUT | `/workflows/:id` | `Workflow` ＋ `announce?` ＋ `asDraft?` | `200 Workflow` | `workflow.manage`（`viewers` 只有 `access.manage` 能改，否則保留原值） |
| PUT | `/workflows/:id/viewers` | `{ viewers: slot[] }` | `200 Workflow` | `access.manage`（🔐 資料權限：誰可以查看此業務的全部單據） |
| PUT | `/workflows/:id/start-by` | `{ start_by: slot[] }` | `200 Workflow` | `access.manage` 或 `workflow.manage`（🔐 資料權限：誰可以申請；`['everyone']` = 所有人，新業務預設；空的 = 只有系統管理員） |

- 有「庫存連動」的流程，`GET /workflows` 回傳時品項欄位的 `options` 自動等於所選倉庫的啟用中品項，並標 `auto_options: true`；儲存時這個欄位的選項不必送（會清空，讀取時再帶入）。
- `people` 另含 key `warehouse_managers`：「○○管理人員：姓名」，給申請頁的流程說明用。
- 單據可見範圍：申請人、經手人、被通知或被指派的人；加上 `record.view_all`（全部業務）或該流程 `viewers` 符合的人。
- ⏱️ `conflict: { enabled, date, end_date, start, end, same: [欄位key｜"@applicant"], rules? }`（選填，規則見 `src/domain/conflicts.js`、`src/domain/time-rules.js`）：🗓️ 時間・排班表。`date` 必填（日期欄位）；`end_date` 到哪一天（日期）；`start`／`end` 幾點（時間欄位，不填＝整天；只有開始＝那一分鐘；結束比開始早＝跨夜到隔天）；`same` 同一個什麼才算衝突（姓名、下拉、文字、單位、電話欄位，或 `@applicant` 申請人；空的＝任何兩張）。欄位不對、途中才填的欄位 → 422。**流程的時間規則寫在流程圖的 🔀 條件上**（`@time:<type>`，見「🔀 條件分支」）：送出、補正重送時跟同一個業務還有效的單（`PENDING`、`IN_PROGRESS`、`COMPLETED`、`RETURNED`）比，算出 `record.timeHits`，接 🚫 `REJECT` 的符合 → 不能送出（422），接審核的符合 → 多走那一關；結束日期比開始早 → 422。駁回、撤回、作廢的不算。流程的 `conflict.rules` 只留 `cover`（存檔時其他的拿掉）；檢查、排班表用的規則＝`flowConflict(wf)`（流程圖上的時間條件：接駁回的 `mode: "block"`、其他 `warn`，加上 `cover`）。
  - 📏 `rules: [{ id, type, n?, per?, days?, source?, mode }]`（**登記表**用；流程只有 `cover`。最多 10 條；沒有 `rules`＝只有 `[{ id: "r1", type: "overlap", n: 1, mode: "block" }]`，舊的設定照舊）。`mode: "block"｜"warn"`（`cover` 不用）。`type`：
    - `overlap` 時間不能重疊（`n`＝同一時間最多幾筆，1～50，只能有一條）；`count` 次數上限（`per: "day"｜"week"｜"month"`，`n` 1～999）；`hours` 時數上限（`per`、`n` 小時；要有 `start`、`end`）；`rest` 中間要休息（`n` 1～72 小時；要有 `start`）；`streak` 最多連續 `n` 天（1～60）；`cover` 每天至少 `n` 筆（`days: "all"｜"weekday"`；只在排班表標缺人、不擋）；`cross` 不能跟別的表撞（`source: "reg:<登記表id>"｜"wf:<流程id>"`，不能是自己；那個表沒開時間規則或刪掉＝不比；比「同一個」第一個的名字，`@applicant`／`@by` 用帳號的名字）。
    - 數字超出範圍、`per`／`days` 不對、`cross` 沒選、需要的時間欄位沒選 → 422（只在 `enabled` 時檢查）。`id` 沒給或重複會自動給 `r1`、`r2`…。

`announce.enabled` 且流程啟用中時，在同一交易內新增一則公告：新增流程為 `new_service`，修改流程為 `update`。內容由 `serviceAnnouncement` 產生，見 `src/domain/announcements.js`。

### 📐 流程模板（規則見 `src/domain/workflow-templates.js`、`validateTemplate`）

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/workflow-templates` | — | `200 Template[]`（內建的在前，`builtIn: true`；接著自己存的，最近改的在前） | `workflow.manage` |
| POST | `/workflow-templates` | `{ name, icon?, desc?, flow }` | `201 Template` | `workflow.manage` |
| PUT | `/workflow-templates/:id` | `{ name?, icon?, desc?, flow? }`：沒給的沿用原本的（只給 `flow` = 覆蓋內容） | `200 Template` | `workflow.manage` |

- `Template`：`{ id, name, icon, desc, flow, builtIn?, createdAt, createdBy, createdByName, updatedAt, updatedByName }`。
- `flow` 只留流程的樣子：`icon, desc, category, fields, stages, summary_fields, start_by, archive, quota, inventory, conflict`。`id`、`name`、`prefix`、`viewers`、欄位的 `auto_options` 不存。
- `stages` 的條件（`stage.when`、`task.when`）只留 `@time:*`、`@quota`（`templateStages`）；看欄位、前面步驟結果的條件拿掉，`otherwise` 也拿掉；只剩這種條件的 `REJECT` 整個拿掉。留下條件的階段 `else: 'skip'`（任務的 `branch_else: 'skip'`）。`conflict.enabled` 為 false 時不存。
- 插入時 `conflict` 只在這個流程還沒開時帶過來（`fields`／`same` 的欄位代碼跟著換），以此為基底＝換成模板的；兩種都是：有 `quota.enabled` 但流程圖上沒有 `@quota` → 自動在最前面加 `{when:[{field:'@quota',op:'over'}], else:'skip', tasks:[APPROVE 超量審核（UNIT_SUPERVISOR）]}`（`addQuotaGate`）。💬 流程精靈開「從倉庫領」、流程設定打開庫存連動自動開數量管控時也一樣。
- 模板內容不必完整（例如還沒指定審核人），插入或當基底後在流程裡設定，存流程時才完整檢查。檢查：名稱 1–20 字、不和內建或其他模板同名；說明 ≤ 80 字；至少一個欄位或步驟；步驟類型只能是 NOTIFY / APPROVE / EXECUTE / CONFIRM / REGISTER / REJECT；JSON ≤ 1000000 字元。
- 內建模板（`tpl_supply`、`tpl_repair`、`tpl_simple`）寫在程式裡：PUT、DELETE → 422。
- 插入與以此為基底在前端做（`insertTemplate`、`applyTemplateAsBase`），步驟代碼一律換新。

### 公告

| 方法 | 路徑 | Body／Query | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/announcements` | `?all=1`（含下架、過期；需 `announcement.manage`） | `200 Announcement[]`（置頂優先、新到舊） | 已登入 |
| POST | `/announcements` | `{ type, title, body, workflowId, pinned, expiresAt }` | `201 Announcement` | `announcement.manage` |
| GET | `/settings/announce` | — | `200 { maxDays, options: [7, 14, 30, 60, 90, 180, 365, 0] }` | 已登入（發布視窗要知道最晚能選哪天） |
| PUT | `/settings/announce` | `{ maxDays }`（`0` = 不限制） | `200` 同 GET | `announcement.policy` |
| PUT | `/announcements/:id` | 同上 ＋ `active` | `200 Announcement` | `announcement.manage` |
| DELETE | `/announcements/:id` | — | `204` | `announcement.manage` |

```jsonc
// Announcement
{ "id": "an_…", "type": "new_service", "title": "新增申請業務：交通車預約", "body": "…", "workflowId": "wf_…",
  "pinned": false, "publishAt": "…", "expiresAt": "", "active": true, "authorId": "u4", "authorName": "系統管理員",
  "createdAt": "…", "updatedAt": "…" }
```

驗證規則見 `validateAnnouncement`（`src/core/announcements.js`）。

**過期時間**：`expiresAt` 是日期 `YYYY-MM-DD`，顯示到那天結束，過了就不出現在首頁（`?all=1` 還看得到，可以延長或刪除）。
- 最長天數 `maxDays` 由有 `announcement.policy` 的人設定（預設 90 天），從儲存那天起算；超過回 `422`「公告最長 N 天：最晚只能顯示到 …」。
- 沒填日期：`maxDays > 0` 時自動帶 min(30, maxDays) 天後；`maxDays = 0` 才可以不過期。
- 新增流程自動發布的公告也一樣帶預設過期時間。舊資料升級一次（`announce-expiry`）：沒有過期時間的公告補成 90 天後。**即時更新**：前端每次即時更新都會重新讀取公告和流程；出現新的公告，或新的可申請業務時，畫面會跳出提示。

POST 和 PUT 的規則：
- 用 `validateWorkflow`（`src/core/workflow-rules.js`）驗證並正規化。失敗回 422，`details.list` 放所有錯誤訊息。
- 數量只是防呆用的上限（`LIMITS`）：欄位 100、階段 100、同一階段的步驟 20、指定的人／職稱 100、下拉選項 200、連動倉庫 20；條件每個箭頭 10 條。
- 🔘 **按鈕與通知文字**（選填，空的＝用預設，不存）：
  - `approve_text`／`reject_text`／`return_text`（審核，≤ 10 字）＝「核准」「駁回」「退回」按鈕；`action_text`（處理、確認，≤ 10 字）＝完成／確認按鈕；`problem_text`（確認，≤ 10 字）＝「有問題」按鈕；處理也有 `return_text`。
  - `reject_notify`（審核，≤ 100 字）＝駁回時通知申請人的話：`【流程】單號｜<reject_notify>：駁回原因`（預設「申請已被駁回」）；`return_notify`（審核、處理，≤ 100 字）＝退回補正時：`【流程】單號｜↩ <return_notify>（步驟・經手人）：原因`（預設「被退回補正」，後面再加「。請修改後重新送出」）。
  - `notify_text`（≤ 100 字）＝輪到時通知的文字：`【流程】單號｜<notify_text>（申請人・單位）：摘要`（預設是「請審核「步驟」」之類）；📣 通知步驟＝`<notify_text>（申請人・單位）：摘要`（預設用步驟名稱）。「（申請人・單位）」只給不是申請人的人；摘要的品項全部列出（不是「等 N 樣」）；文字結尾自己打的「：」會拿掉。輪到時的通知帶 `cat: "todo"`（🔔 分到「📥 要我處理」）。
  - 💬 **變數**（`src/domain/notify-vars.js`）：`notify_text`／`reject_notify`／`return_notify` 可以寫 `{...}`，送出通知那一刻換成值：
    - 日期（以送出那天算，顯示 `12/23（三）`）：`{今天}` `{明天}` `{後天}` `{3天後}`、`{本週三}`／`{這週三}`、`{下週三}`、`{下下週三}`、`{最近的週三}`（明天起第一個）；「週」也可以寫「星期」「禮拜」。
    - 這張單：`{申請人}` `{單位}` `{單號}` `{申請日期}` `{申請內容}`（完整摘要）`{經手人}`（最近一位按下去的人）。
    - 欄位名稱：`{領取品項}`（品項清單全部列出）、`{可提供時間}`（途中才填的也可以）；日期欄位顯示 `12/23（三）`，沒填＝「（未填）」。文字裡已經放了 `{申請人}`／摘要的欄位，就不再自動加「（申請人・單位）」／摘要。
    - 儲存時檢查：不認得的 `{…}` → 422；用到途中才填的欄位，但那一步在同一個或更後面的階段（還沒填）→ 422。
  - 只保留該類型用得到的：審核 `approve_text reject_text return_text notify_text reject_notify return_notify`、處理 `action_text return_text notify_text return_notify`、確認 `action_text problem_text notify_text`、通知 `notify_text`。太長 422。
- 每次儲存 `version + 1`。
- `prefix` 建立後不可修改。
- 不提供刪除，請改用 `active: false` 停用。
- 已建立的單據用自己的 `workflow_snapshot`，修改配方不影響進行中的單據。

### 倉庫

一個倉庫＝一組品項＋誰能查看／管理。系統管理員（role = admin）一律可以查看、管理所有倉庫（`can()` 對 admin 一律為真）。權限判斷見 `src/core/access.js` 的 `canViewWarehouse`、`canManageWarehouse`：
- **可以管理**：角色權限 `inventory.manage`（全部倉庫），或符合倉庫的 `managers`。
- **可以查看**：權限 `inventory.view`（查看庫存，所有倉庫；預設主管以上），或可以管理，或符合倉庫的 `viewers`。

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/warehouses` | — | `200 Warehouse[]`（看得到的；附 `canView`、`canManage`、`managerNames`、`itemCount`） | 已登入。`warehouse.manage`／`access.manage` 看得到全部（含停用、含 `managers`、`viewers`）；`workflow.manage` 看得到全部啟用中的（設定庫存連動用） |
| POST | `/warehouses` | `Warehouse` ＋ `createWorkflow?: boolean` ＋ `joinWorkflowId?: string` | `201 { warehouse, workflow }` | `warehouse.manage`；有 `managers`／`viewers` 需 `access.manage`；`createWorkflow`、`joinWorkflowId` 需 `workflow.manage` |
| PUT | `/warehouses/:id` | 同上 | `200 { warehouse, workflow }` | 基本資料需 `warehouse.manage`，`managers`／`viewers` 需 `access.manage`（沒權限的欄位保留原值） |
| GET | `/warehouses/:id/summary` | — | `200 { warehouseId, items: [{ ...InventoryItem, reserved, available, monthIn, monthOut }], linkedWorkflows: [{ id, name, icon }] }` | 能查看此倉庫 |
| GET | `/warehouses/:id/movements` | `?itemId=&type=IN｜OUT｜ADJUST&from=&to=&keyword=&page=&pageSize=` | `200 Page`（StockMovement，新到舊） | 能查看此倉庫 |

```jsonc
// Warehouse
{ "id": "wh_med", "name": "醫療庫存", "icon": "🩺", "location": "B1 倉庫", "note": "", "active": true,
  "managers": ["user:u2"], "viewers": ["pos:unit_2n:主任"] }   // slot 格式同流程（user: / title: / everyone）
```

- `joinWorkflowId`：把這個倉庫加進現有的申請業務（`inventory.warehouse_ids` 加上它），回應的 `workflow` 是更新後的業務。一個業務可以從好幾個倉庫領（見下方「一個業務、好幾個倉庫」）。
- `createWorkflow`：同一個交易內建立「○○領用」流程（範本見 `src/domain/warehouses.js` 的 `requisitionWorkflow`）：單位主管審核 → 通知申請人來領＋通知 `warehouse_managers` 備貨 → 申請人 `CONFIRM`「確認已領到」（`deduct_task_id` 指向這一步，確認時自動扣）；單號前綴自動取 `WAA`、`WAB`…；名稱重複時加（2）。流程驗證失敗就整個不寫入。
- 停用倉庫：還有啟用中的流程連到它時回 **409**。
- `managers` 或名稱異動時，此倉庫進行中的單據同步 `warehouse_managers`、`warehouse_name`（扣帳改由新的管理人員處理）。

**📍 地點（倉庫的分類，`core/locations.js`）：** 倉庫的 `location` 就是它所在的地點；`settings.locations` 記地點順序和還沒有倉庫的地點（倉庫上寫了、清單沒有的也算，排在後面）。搬倉庫只改 `location`，品項、數量、申請業務都不動。

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/locations` | — | `200 { locations: string[], canManage, warehouses: [{ id, name, icon, location, active, itemCount }] }` | 已登入（庫存頁依地點分組）；`warehouses` 只給能管理地點的人（全部倉庫，含看不到庫存的） |
| POST | `/locations` | `{ name }` | `201 { name, moved: 0 }` | `location.manage` 或 `warehouse.manage`；名稱 1–30 字、不可重複（422） |
| PUT | `/locations` | `{ from, name }` | `200 { name, from, moved }` | 同上；改名＝裡面的倉庫一起改（`moved` = 幾個），順序不變；`from` 不存在 404 |
| POST | `/locations/remove` | `{ name }` | `200 { name, moved }` | 同上；裡面的倉庫變成未指定地點（`location: ""`），倉庫本身不刪 |
| POST | `/locations/move` | `{ warehouseIds: [], location }` | `200 { location, moved: [{ id, name, from }] }` | 同上；一次搬好幾個；`location: ""` = 未指定；地點還沒有就直接新增；已經在那裡的不算在 `moved` |

### 庫存

| 方法 | 路徑 | Body／Query | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/inventory/catalog` | — | `200 [{ id, name, unit, image, warehouseId }]`（啟用中倉庫的啟用中品項，不含數量） | 已登入（填單看圖選品項） |
| POST | `/inventory/items` | `{ warehouseId, name, unit, safety_stock, note, image }` | `201 InventoryItem`（stock = 0） | 能管理該倉庫；名稱在同一倉庫內不可重複 |
| PUT | `/inventory/types` | `{ warehouseId, types: [{ name, words, from? }], items?: [{ id, category }] }` | `200 { warehouse, types, changed }` | 能管理該倉庫。🗂️ 類型設定：類型清單照順序存在倉庫（`itemTypes`）；`from`＝原本名稱（改名時品項跟著換）；拿掉的類型、`category: ""` ＝依關鍵字自動。品項回傳時帶 `type`（實際類型）、`typeAt`（順序） |
| PUT | `/inventory/items/:id` | `{ unit, safety_stock, note, category, active, image }` | `200 InventoryItem` | 能管理品項所屬倉庫；`name`、`warehouseId` 不可改。只換圖片時也送整筆（`image: ""` = 移除圖片） |
| POST | `/inventory/receipts` | 進貨單，見下方（帶 `warehouseId`） | `201 Receipt` | 能管理該倉庫 |
| POST | `/inventory/adjustments` | `{ itemId, counted, reason }` | `201 StockMovement`（type = ADJUST，qty = 差額） | 能管理品項所屬倉庫；數量相同回 422 |
| POST | `/inventory/transfers` | `{ fromWarehouseId, toWarehouseId, note?, lines: [{ itemId, qty }] }` | `201 { transferNo, from, to, lines, movements, createdItems }` | **兩邊倉庫都能管理**（缺一邊回 403，訊息說明需要對方倉庫的權限） |
| GET | `/warehouses/:id/stocktake?month=YYYY-MM` | `month` 省略 = 本月 | `200 { warehouseId, warehouseName, label, title, month, monthText, asOf, canEdit, rows: [{ no, itemId, name, unit, opening, in, out, closing, note, itemNote }], totals }` | 能查看該倉庫；未來的月份 422；`canEdit` = 本月而且能管理該倉庫（可以直接改）；`itemNote` = 品項自己的備考（不含自動加的「本月含」） |
| PUT | `/warehouses/:id/stocktake` | `{ changes: [{ itemId, count?, was?, unit?, note? }] }` | `200 { warehouseId, warehouseName, changes: [{ itemId, name, stock, count?, diff?, unit?, unitFrom?, note?, noteFrom? }], adjusted, updated, warnings }` | ✏️ 直接改本月的盤存表，跟匯入同權限（能管理該倉庫）。`count` = 本月餘存，跟系統不同記成盤點調整（備註「盤存表直接修改：系統 a → b」）；`was` = 畫面上看到的數量，跟系統現在的不同（剛有人進貨／領用）422；單位、備考改品項（備考可清空）；有一列不對整批 422 |
| POST | `/warehouses/:id/stocktake` | `{ rows: [{ line, name, unit, count, note }], fileName?, title?, label?, month?, apply? }` | `200 { create, change, same, missing, errors, warnings, monthNotice, applied }` | 能管理該倉庫；`apply` 不是 true 時只比對、不寫入；超過 500 列或沒有列 422。**還沒有的倉庫**：`:id` 用 `_new`、帶 `newWarehouse: { name }` 只比對（全部算新品項，需要 `warehouse.manage`；名稱重複 422）；確定匯入時畫面先 `POST /warehouses`（同時建「○○領用」業務），再用新的 id 送 `apply: true` |
| GET／PUT | `/system/public` | PUT `{ on }` | `200 { on, status: off｜downloading｜starting｜ready｜error, url, error, since, installed, viaTunnel }` | `public.manage`。🌐 公開網址（Cloudflare 臨時通道，`server/tunnel.py`；開關記在資料夾的 `public.json`，重開自動再連）。經過通道的請求：IP 用 `CF-Connecting-IP`（只信任從 127.0.0.1 進來的）、`Origin` 是通道網址也算本站 |
| GET／PUT | `/system/server` | PUT `{ autostart }` | `200 { autostart: { supported, platform, on, wanted, where, changedBy, changedAt }, startedAt, host, port, urls, https: { port, urls, ca, until, daysLeft }｜null, background, here, log, platform, backup: { last: { name, time, reason, size }｜null, count, folder }, version: { running, disk: { commit, fp, at }, changed } }` | `server.manage`。🖥️ 系統開關（`server/background.py`）：開機自動開啟（Windows「啟動」資料夾的 .vbs、Mac 的 LaunchAgents、Linux 的 autostart；關掉記在 `server/autostart.json`，之後啟動不會自己打開）。`here`＝按的人就在架系統的電腦上；`background`＝開在背景（關掉視窗不會停） |
| GET | `/https` | — | `200 { port: number｜null, ca: boolean, secure: boolean }` | 不用登入。🔒 這台有沒有另外開 https（`server/https/` 有憑證時 start 會帶 `--https-port`）：`port`＝https 的 port、`ca`＝可以下載根憑證（`GET /ca.crt`，`application/x-x509-ca-cert`，只有公開的那一半）、`secure`＝這個請求是不是 https。手機「🔒 改用 https」用它組網址 `https://同一個主機:port/`。https 的登入 cookie 叫 `__Host-wf_sid`（`Secure`），http 的叫 `wf_sid`；https 也認 http 的 |
| POST | `/system/server/shutdown`、`/system/server/restart` | — | `200 { ok, restart, backup, backupProblem }`（回應送出約 1 秒後才關） | `server.manage`。關閉整個系統（關閉前先自動備份 `db-…-before-shutdown.json`，備份不了照樣關）；重新啟動＝關好後在背景再開（雙擊 start 開的會經過 `launch.py --restart` 重新找網路位址、同一個 port）。`restart` 也接受從 127.0.0.1 帶 `X-Control-Token`（`server/.control-<port>.json` 裡的鑰匙，只有這台電腦的這個使用者讀得到）：更新程式後雙擊 start 用它套用新版。每個回應都帶 `X-Storesystem-Version`（程式版本），網頁看到換了會提醒重新整理 |
| GET | `/settings/setup` | — | `200 { pending, people?, warehouses?, items? }` | 🚀 剛架好的系統（空資料夾第一次啟動）：有 `user.manage` 的人首頁先顯示「開始使用」（匯入人員、匯入盤存表）；其他人一律 `{ pending: false }` |
| POST | `/settings/setup/finish` | — | `200 { pending: false }` | `user.manage`（按「完成，開始使用」） |
| GET／PUT | `/settings/stocktake` | PUT `{ title }`（空白 = 預設「物品盤存表」） | `200 { title, defaultTitle }` | GET 已登入；PUT 能管理任何一個倉庫 |

**📋 盤存表（`core/stocktake.js`、檔案在 `core/stocktake-file.js`、讀檔在 `shared/spreadsheet.js`）：**
- 格式跟機關原本的試算表一樣：標題／《類別》＋中華民國年月／編號｜名稱｜單位｜本月盤存｜本月進庫｜本月領用｜本月餘存｜備考／總計。.ods 的本月餘存、總計是公式（`=D+E−F`、`SUM`），A4 直式、每頁重複表頭。
- 匯出（GET）：依進出紀錄算出那個月。
  - 本月餘存 ＝ 現在數量 − 之後月份的進出；本月進庫 ＝ 進貨＋移轉入；本月領用 ＝ 領用出庫＋移轉出；本月盤存 ＝ 餘存 − 進庫 ＋ 領用。
  - 盤點調整、匯入、以前用進貨單登記的「期初數量」都算進本月盤存（盤存＝點過的數量）；備考後面自動加「（本月含：移入 3、移出 2、盤點調整 −1）」，手動盤點才列，匯入的不列。
  - 品項順序：上次匯入的表的順序，其餘照建立順序排在後面。停用的品項有數字才列；以前的月份只列那時候已經有的。
- 匯入（POST）：瀏覽器讀 .ods／.xlsx／.csv（UTF-8 或 Big5），找表頭（名稱＋本月餘存／數量），一個檔可以好幾張表、一張 CSV 可以好幾段。
  - 依名稱比對（全形半形、大小寫、空白都不管）。**本月餘存當成現在的實際數量**：不一樣的記一筆 ADJUST，備註「匯入盤存表（檔名《類別》）：系統 X → 表上 Y」。
  - 表上有、系統沒有 → 新增品項（最低庫存 0），數量用 ADJUST 記「新品項，表上 Y」。單位不同 → 改單位；備考有寫且不同 → 改備註（空白不清掉）。系統有、表上沒有 → 不動（`missing` 列出來）。
  - 同名不同單位（例如盒、支各一列）→ 第二個加上單位「名稱（支）」；同名同單位 → 第二列略過。
  - 有問題的列（不是數字、負數、小數、新品項沒有單位…）放在 `errors` 略過，其餘照常匯入。改了之後不夠發已申請未領的 → `warnings`。
  - 表上的月份不是本月 → `monthNotice` 提醒。
  - 寫入時記下標題（有「盤存表」三個字才記）、類別、品項順序（`settings.stocktake`），下次匯出跟原本的表一樣。`GET /warehouses` 每個倉庫附 `sheetLabel`，畫面用來猜哪張表要匯到哪個倉庫。

**倉庫之間移轉（`POST /inventory/transfers`）：**
- 用 `validateTransfer`（core/inventory.js）驗證：同一個倉庫、品項不在移出倉庫、數量不對 → 422；同一個品項多行會合併。
- **最多只能移「剩餘可領」**（倉庫實際 − 已申請未領），避免已經核准、等著領的東西被移走；超過回 422。
- 目的倉庫有**同名**品項 → 數量加上去（單位不同 422、已停用 422）；沒有 → 在目的倉庫新增（名稱、單位、圖片沿用，最低庫存 0），回傳在 `createdItems`。
- 目的倉庫已停用 → 422。
- 同一個交易寫兩筆 `stock_movements`：移出倉庫 `TRANSFER_OUT`（qty 負數）、移入倉庫 `TRANSFER_IN`（qty 正數），同一個 `transfer_no`（TR-YYYYMMDD-001，每天重新編號），各自記 `counterpart_warehouse_id`。
- 通知：移入倉庫的管理人員（不含自己）；移出後剩餘可領跌破最低庫存 → 移出倉庫的管理人員。
- 本月進出（`monthIn`／`monthOut`）把移轉入、移轉出也算進去。

```jsonc
// InventoryItem（stock = 倉庫實際數量；summary 另附 reserved = 已申請未領、available = 剩餘可領）
{ "id": "item_diaper", "warehouseId": "wh_med", "name": "成人紙尿褲(箱)", "unit": "箱", "stock": 28, "safety_stock": 10, "note": "", "active": true,
  "image": "https://…/diaper.jpg" }   // 圖片網址；前端上傳時送 data URL（已縮成最長邊 480px 的 JPEG），後端存到檔案儲存後回傳網址
// StockMovement
{ "id": "…", "itemId": "item_diaper", "itemName": "成人紙尿褲(箱)", "type": "OUT", "qty": 3, "balanceAfter": 25,
  "date": "", "supplier": "", "note": "倉儲領貨・王小明 照服員", "recordId": "WR-20261201-003",
  "actorId": "u2", "actorName": "陳美玲 堂長", "createdAt": "…" }
```

```jsonc
// POST /inventory/receipts：進貨單（一張單多個品項，都在同一個倉庫）
{ "warehouseId": "wh_util", "date": "2026-12-01", "supplier": "安心醫材", "note": "發票 AB123",
  "lines": [
    { "itemId": "item_glove", "qty": 5 },              // 現有品項
    { "newName": "口罩(盒)", "unit": "盒", "qty": 20 }  // 新品項：直接建立（safety_stock 0、image ""）
  ] }
// 201 Receipt
{ "receiptNo": "IN-20261201-001", "date": "2026-12-01", "supplier": "安心醫材", "note": "發票 AB123",
  "movements": [ /* StockMovement × 行數，receiptNo 相同 */ ], "createdItems": [ /* 新建立的 InventoryItem */ ] }
```

- 驗證見 `validateReceipt`：至少 1 行、最多 30 行；錯誤訊息帶行號（前端會送 `row` = 畫面上的行號）。
- 新品項名稱不能和同一倉庫的現有品項（含停用）重複；同一張單同名的新品項只建立一次，單位要一致。
- **整張單同一個交易**：建立新品項、寫入每一行 `stock_movements`、更新 `stock`；任何一行錯誤就整張回 422，什麼都不寫。
- 同一品項出現多行時，依序入帳，各行 `balanceAfter` 分別計算。
- 舊格式 `{ itemId, qty, … }`（單一品項）仍接受，視為一行。
- 品項以「倉庫 id ＋ 名稱」識別（`stockKey`）；已申請未領依單據的 `warehouseId`（舊單據沒有時用快照的 `inventory.warehouse_id`）計算。

#### 一個業務、好幾個倉庫

- 流程設定 `inventory.warehouse_ids: string[]`（最多 20 個，照勾選順序）；`inventory.warehouse_id` 一律等於第一個（相容舊資料）。舊資料只有 `warehouse_id` 時當成只有那一個（`warehouseIdsOf`）。
- 品項欄位的選項＝這些倉庫啟用中品項的聯集；填單畫面依倉庫分組。
- 單據記下從哪個倉庫領：`record.warehouseId`。`POST /records`、`POST /records/:id/resubmit`、`POST /quota/check` 可以帶 `warehouseId`：
  - 帶了但不在這個業務的倉庫裡 → **422**。
  - 沒帶：品項只在一個倉庫 → 用那個；好幾個倉庫都有同名品項 → **422**「在好幾個倉庫都有，請重新選擇品項」。
- 已申請未領、扣帳、庫存檢查、補貨通知都用單據的 `warehouseId`；扣帳步驟由「申請的品項所在的倉庫」的管理人員處理。
- 刪除倉庫：只從這個倉庫領的業務要一起刪（`withWorkflows`，否則 409）；也從別的倉庫領的業務只拿掉這個倉庫（需 `workflow.manage`，否則 403），倉庫記下 `detachedFrom`。回應 `{ id, name, workflows, detachedFrom }`。
- 恢復倉庫：`detachedFrom` 的業務自動加回這個倉庫，回應附 `reattachedWorkflows`。

#### 一張單領好幾樣（品項清單，`type: "itemlist"`）

規則見 `src/domain/item-lines.js`、`validateFormData`。**領用一律一張單可以領好幾樣，沒有開關**：

- `PUT/POST /workflows`（以及模板、編輯器）存流程時，`validateWorkflow` 會把庫存連動／數量管控的品項欄位從下拉選單改成品項清單：
  - 原本的數量欄位沒有別的地方用到就拿掉。
  - 每一樣的上限沿用它的 `max`。
  - 它的 key 記在 `qty_key`。
- 舊資料：後端啟動時做一次升級（`upgrades` 記 `multi-item`），既有的領用業務照上面的規則改好，版本 +1。已送出的單照舊（快照）。
- 舊的寫法送來（品項是一個品名、數量在 `qty_key`，沒記就看 `qty`）照常接受，當成一行。這適用於 `POST /records`、`/records/:id/resubmit`、`/quota/check`。

- 欄位：`{ "key": "item", "label": "領取品項", "type": "itemlist", "required": true, "options": [], "max": 99, "qty_key": "qty" }`（`qty_key` 選填）。`max` 是每一樣最多幾個（1–9999，預設 99）。庫存連動時 `options` 自動帶入倉庫品項，和下拉選單一樣。
- `quota.item_field`／`inventory.item_field` 指向品項清單時，`qty_field` 一律存成 `""`（數量在每一行裡）。
- 值：`[{ "item": "原子筆", "qty": 2, "warehouseId": "wh_x" }, …]`（`POST /records` 也接受 JSON 字串）。同一個倉庫的同一樣東西會合併；一張最多 30 樣。
- 驗證（422，`details[key]`）：
  - 必填卻一樣都沒選 →「請選擇「領取品項」（至少一樣）」。
  - 超過 30 樣、不在選項裡的東西。
  - 數量不是 1–`max` 的整數。
- 每一行沒帶 `warehouseId` 時自動判斷，規則同上面的單一品項：只在一個倉庫就用那個，好幾個倉庫都有就 422。單據另記：
  - `record.warehouseIds`：照清單順序，不重複。
  - `record.warehouseId`：第一個倉庫。
  - `record.warehouseName`：用「、」串起來。
  - `record.warehouseManagers`：這些倉庫管理人員的聯集。
- 庫存不夠：任何一樣不夠就整張 409，`details.stock` 是第一樣不夠的。已申請未領、低庫存通知都一樣一樣算，各算在自己的倉庫。
- 扣帳：先檢查每一樣，任何一樣不夠就整個 409、什麼都不扣；都夠才每一樣各記一筆 OUT。
  - `record.stockOut = { lines: [{ itemId, itemName, unit, qty, balanceAfter, warehouseId }], time }`。
  - 只有一樣時另外攤平成舊格式（`itemName`、`qty`…），舊畫面照常可用。
  - 歷程寫「已出庫 3 樣：…」。
- `POST /quota/check`：品項清單時回應另含 `lines: [{ item, qty, warehouseId, quota, stock }]`（`quota` 是這一樣對單位上限的檢查），`stock = { multi: true, blocked }`。
  - 只有一樣時，`stock` 和上限的數字（`perRequest`、`monthly`、`usedBefore`…）照一張一樣的格式攤平。
- 數量管控：每一樣各自對單位上限。`QuotaCheck` 另含 `lines`；`item` 是品名用「、」串起來；`qty` 是總數；`reasons` 前面標「品名」。
  - 本月已領：每張單照自己的快照計算，改成好幾樣之前送的單也算進去。
- 舊的單（下拉選單＋數量欄位）照常可用：所有計算都把它當成只有一行的清單。

規則見 `src/core/inventory.js`：
- **已申請未領**（reserved）：進行中、流程有啟用庫存連動、還沒扣帳的單據，依品項加總。
- **剩餘可領**（available）= 倉庫實際數量 − 已申請未領。這是畫面上的主要數字，最低庫存（`safety_stock`）與狀態都以它判斷。
- **領用出庫**：扣庫存「掛在」流程 `inventory.deduct_task_id` 那一步，可以是 `APPROVE`、`EXECUTE`、`CONFIRM`（`NOTIFY` 不行，存流程時 422）。那一步完成時，`POST /records/:id/actions` 在同一交易內：
  - 扣減 `inventory_items.stock`、新增 `stock_movements`（type = OUT，記錄 `record_id`）、寫入 `records.stock_out`。
  - 完成的時機：`EXECUTE` = `decision: execute`；`APPROVE` = 最後一位 `approve`（依序審核要全部核准）；`CONFIRM` = `decision: confirm`（`problem` 不扣）。
  - 歷程那一筆加 `stock`（「已出庫 3 支，結存 7 支」）；回應的 `events` 多一個 `{ type: 'stockout', recordId, label: '品項 × 數量' }`。
  - **帳上不夠扣**（品項不存在／停用或庫存不足）：
    - `EXECUTE`：回 **409**，整個動作不生效。
    - `APPROVE`／`CONFIRM`：動作照樣成立；在下一個階段插入 `{ id: 'stock_fix', type: 'EXECUTE', label: '⚠ 補扣帳', assignees: ['warehouse_managers'] }`，單據快照的 `deduct_task_id` 改指 `stock_fix`。歷程那一筆加 `stockFail`（不帶數字），`events` 多一個 `{ type: 'stockfix' }`。`stock_fix` 按完成時照 `EXECUTE` 的規則扣（還不夠就 409）。
- **庫存數字的可見範圍**：只有能查看該倉庫的人（`canViewWarehouse`）拿得到數字。其他人：
  - `POST /quota/check` 的 `stock` 只有 `{ found, name, qty, unit, blocked, warehouseId, warehouseName, hidden: true }`。
  - `GET /records`、`/records/:id`、`/records/search` 回傳的單據：`stockOut.balanceAfter` 移除，歷程的 `stock` 去掉「，結存…」。
  - `POST /records` 的 `lowstock` 事件 `names` 為空；庫存不夠的 409 `details.stock` 沒有 `available`（訊息本身不帶數字）。
- **超量時的需求說明**：流程 `quota.reason_field` 指定的文字欄位平常選填；超量時必填（422，`details[reason_field]`），內容存成 `record.quota.reason`。沒指定時沿用 body 的 `quotaReason`。
- **庫存不夠不能申請**：`POST /records` 時，若申請數量 > 剩餘可領（或品項不存在／已停用），回 **409**（不存在為 422），`details.stock = { warehouseId, warehouseName, item, unit, qty, available }`。`POST /quota/check` 的 `stock` 另含 `blocked`、`warehouseId`、`warehouseName`，前端據此停用送出按鈕。
- **扣庫存提醒**：輪到 `deduct_task_id` 那一步時的通知文字附「📦 完成時系統會自動從「倉庫」扣 品項 × 數量」。
- **低庫存通知**：送出申請時，若剩餘可領因此跌破最低庫存（或歸零），在同一交易內通知該倉庫的管理人員（`managers`）與有 `inventory.manage` 角色權限的人，訊息開頭是倉庫名稱，例如「【醫療庫存】…」。扣帳出庫時不再重複通知。
- **已出庫的單**：資料修正時不能改品項或數量（409），請改用盤點調整。
- **填單提示**：`POST /quota/check` 的回應另含 `stock: { found, name, qty, unit, onHand, reserved, available, safety }`，只回傳該品項的數字。

### 權限（綁層級）

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/permissions` | — | `200 { [權限]: rankId｜'', "@people": { [權限]: slot[] } }` | `user.manage`／`unit.manage`／`access.manage` |
| PUT | `/permissions` | 同上（整份） | `200` 同 GET | `user.manage` |

畫面（🔑 功能權限）是一張依層級分的圖：一列一層（上面最高，最上面是「只有系統管理員」＝ `''`），每列只放門檻剛好是這一層的權限；拖曳方塊到別列就是 `PUT /permissions` 改這一個權限的值。

- 每個權限**兩種只能一種**：
  - 🪜 依層級：`[權限]: rankId`＝從哪一層以上開始有。
  - 👤 指定人員：`"@people": { [權限]: slot[] }`，slot 跟流程的「誰可以申請」同一種格式（`user:<id>`、`unit:<id>`、`unit:<id>:<rankId>`、`pos:<unitId>:<職稱>`、`everyone`）。有指定人員時，那個權限的 rankId 一律存成 `''`。最多 200 個。
  - 都沒有（`''` 而且沒有指定人員）＝還沒設定，只有系統管理員。
- 存的時候拿掉已經不存在的人、單位、層級；某個權限的指定人員全部不存在了回 `422`。新加進去的 `user:` 會收到通知「【權限】X 指定你可以使用「…」」。
- 指定人員裡用到的層級（`unit:<id>:<rankId>`）也算「使用中」，組織圖不能刪掉那個層級。
- 畫面：🪜 依層級（📥 還沒設定、👤 指定人員、各層級三種區）、🗺️ 組織圖（列＝層級、欄＝單位，每個人標出權限；預設只看特殊的，可以打開「顯示層級預設的權限」全部列出）、👤 依人員（表）；最上面可以篩選「有這些權限的人」（全部都有／有任一個）。
- 人員的權限：`role === 'admin'` → 全部；指定人員的權限看他符不符合其中一個 slot；其他看層級是否達到門檻（`permissionsFor`）。`GET /auth/me/access` 另附 `assigned`（指定給他的權限）。`GET /auth/me` 的 `permissions` 就是這樣算的，另附 `user.rankName`。
- 舊的 `role_permissions`（staff／manager）在升級時換算：每個權限取原本有這個權限的人裡最低的層級當門檻；`manager` 角色改成一般帳號。

### 另外開給某個人、或整個單位的權限（`permission_grants`）

層級原本沒有的權限，可以短暫（或永久）開給一個人（組織圖點人名、🔑 功能權限 👤 依人員），或**整個單位**（🔑 功能權限 👤 依人員的「🏢 單位」那一列：現在和以後在這個單位的人都有，離開就沒有）。到期或收回就失效（每次請求都重新算，不用排程），紀錄保留。

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/permission-grants?userId=&unitId=&status=active` | — | `200 PermissionGrant[]`（有效中的在前，再依開啟時間新到舊；附 `userName`（整個單位＝「整個○○」）、`unitName`、`status: active｜expired｜revoked`；`userId`＝給這個人的，含開給他整個單位的） | `permission.grant`／`user.manage`／`unit.manage`／`access.manage` |
| GET | `/users/:id/permissions` | — | `200 { user: { id, name, role, active }, byRank: string[], byPeople: string[], grants: PermissionGrant[] }`（人員設定視窗：`byRank`＝層級給的（綁層級的權限）、`byPeople`＝指定給他的（👤 指定人員的權限）＋這個人的紀錄） | 同上 |
| POST | `/permission-grants` | `{ userId 或 unitId, perms: string[], until?: ISO｜'', reason? }` | `201 PermissionGrant` | `permission.grant` |
| POST | `/permission-grants/:id/revoke` | — | `200 PermissionGrant`（`status: 'revoked'`） | `permission.grant` |

- `until` 空的＝永久（直到收回）；要在現在之後（422）。`reason` 選填，最多 100 字。
- **只能開自己有的權限**（403，訊息列出沒有的權限）；**不能開給自己**，也不能開給自己所在的單位（403，系統管理員除外）；系統管理員本來就有全部（422）；停用的帳號不行（422）；`userId`、`unitId` 只能給一個（422）；單位不存在 404。
- 收回：開的人、系統管理員，或自己有這些權限的人（其他 403）；已經到期或收回的 409。
- 開啟、收回都會通知那個人（整個單位＝單位裡現在的每個人）。`GET /auth/me` 的 `permissions` 會加上有效中的；`GET /auth/me/access` 另附 `temporary: { [權限]: { until, reason, grantedByName, unitName? } }`（層級本來就有的不列；`unitName`＝開給整個單位的）。
- 被權限門檻用到的層級不能刪。

### 職務代理人（`delegations`）

請假、出差時，設定「誰、從什麼時候、到什麼時候、由誰代理」。這段期間**輪到被代理人審核、處理、確認的步驟，代理人也能處理**（`access.delegateFor`；每次請求都重新算，不用排程）：出現在代理人的「📥 我承辦的」，輪到時也通知代理人（`【代 王小明】…`），歷程記 `actorName: '李大華 組長（代 王小明）'`、`onBehalfOf`、`onBehalfOfName`。

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/delegations/mine` | — | `200 { mine: Delegation[], covering: Delegation[], candidates: {id,name,title,unitName}[] }`（我請誰代理、我現在代理誰、我可以選誰） | 所有人 |
| GET | `/delegations?userId=&status=active｜current` | — | `200 Delegation[]`（`userId` 比對被代理人或代理人；`current`＝代理中＋預定） | `delegation.manage`／`user.manage`／`unit.manage`／`access.manage`／`permission.grant` |
| POST | `/delegations` | `{ userId?, delegateId, from?, until, reason? }` | `201 Delegation` | 自己的：所有人；別人的：`delegation.manage` |
| POST | `/delegations/:id/cancel` | — | `200 Delegation`（`status: 'cancelled'`） | 被代理人、代理人、設定的人、`delegation.manage` |

- `Delegation`：`{ id, userId（被代理人）, delegateId（代理人）, from, until, reason, createdBy, createdByName, createdAt, cancelledAt?, cancelledBy?, cancelledByName?, principalName, delegateName, status: active｜upcoming｜ended｜cancelled }`。
- 自己設定時只能選**同單位的同事、自己單位的主管、自己管的單位的人**（403），不會拿到整個機構的名單；有 `delegation.manage` 可以選任何人、幫任何人設定。
- `from` 不給＝現在（過去的時間也從現在開始）；`until` 必填，要在現在、也要在 `from` 之後（422）；一次最長 366 天（422）。`reason` 選填，最多 100 字。
- 同一段時間重複設定同一位代理人 409；代理人自己這段時間也設定了代理（他也不在）409。
- 不代理：被代理人**自己提出的申請**；代理人也不能代人審核**自己的申請**；不轉代理（B 代理 A、B 又請 C 代理時，C 只代理 B 自己的）。同一步驟代理人已經用自己的身分核准過，就不能再代被代理人核准一次。
- 設定時通知代理人（別人幫忙設定的，也通知被代理人）；取消時通知另一方。到期自動失效；代理期間經手過的單，之後仍看得到（曾經手處理）。

**流程草稿**：`POST/PUT /workflows` 可帶 `asDraft: true`。
- 驗證不過時仍會存，只要名稱與單號前綴可用即可。這時 `active: false`，`incomplete` 是還缺的項目清單。
- 驗證通過但用草稿存，也一律不上線。
- 草稿要上線，必須用一般儲存並通過完整驗證。

**單位＋職稱**：slot `pos:<unitId>:<title>` = 某單位的某職稱（顯示「保健組主任」）。舊的 `title:<職稱>` 是所有單位的同名職稱；升級時若只有一個單位有這個職稱，會自動換成 `pos:`。

### 層級與職稱

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/org` | — | `200 { ranks: [{ id, name }], units: [{ id, name, active, titles: [{ title, rankId }] }] }`（層級由低到高） | 已登入 |
| PUT | `/org` | `{ ranks: [{ id?, name }], units: [{ id, titles }], unitOrder?: string[] }` | `200` 同 GET | `unit.manage` |

- `PUT /org` 同一個交易內寫入層級表與各單位職稱；驗證見 `validateRanks`、`validateUnit`。
- 顯示順序（組織圖拖曳）：`titles` 的順序＝同一格裡由上到下；`unitOrder`＝單位由左到右（選填，沒列到的照原本順序排在後面；有不存在的單位 404）。`GET /units`、各處的單位清單也照這個順序。
- 還在流程（`start_by`、`viewers`、步驟、歸檔通知）或倉庫（`managers`、`viewers`）裡使用的層級不能刪（422）；有職稱在的階層也不能刪。
- 人員的層級＝`units[user.unitId].titles` 裡 `title === user.title` 的 `rankId`（`createOrg().rankIdOf`）。

**依單位與層級的對象（slot）**，可以用在所有指定「誰」的地方：

| slot | 意思 |
|---|---|
| `unit:<unitId>` | 該單位全體 |
| `unit:<unitId>:<rankId>` | 該單位、這一層以上 |
| `rank:<rankId>` | 各單位、這一層以上 |
| `applicant_unit` | 申請人單位的同仁（只用在步驟、通知；不含申請人） |
| `applicant_unit:<rankId>` | 申請人單位、這一層以上（同上） |

- 比對時要帶組織資料（`slotMatches(slot, user, rec, org)`）；層級以 id 記錄，改名稱或順序後仍指向同一個層級。
- `GET /workflows` 的 `people` 另含 `unit:<id>`、`rank:<id>` 的名稱；單據快照的 `people` 也會記下當時的名稱。

### 單位與領用上限

| 方法 | 路徑 | Body／Query | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/units` | — | `200 Unit[]` | 已登入 |
| POST | `/units` | `Unit`（不含 id） | `201 Unit` | `unit.manage` |
| PUT | `/units/:id` | `Unit` | `200 Unit` | `unit.manage` |
| DELETE | `/units/:id` | — | `204` | `unit.manage` |
| GET | `/units/usage` | `?month=YYYY-MM` | `200 { month, rows: [{ unitId, workflowId, item, used, perRequest, monthly }] }` | `unit.manage` |
| GET | `/units/quota-items` | — | `200 QuotaItems[]` | `unit.manage`；庫存數字另看倉庫查看權限 |
| POST | `/quota/check` | `{ workflowId, data, warehouseId? }` | `200 QuotaCheck` | 已登入，檢查申請人自己的單位 |
| GET | `/quota/items?workflowId=` | — | `200 { stock: [...], quota: { unitName, items: [{ item, perRequest, monthly, used }] } \| null }` | 可以申請這個業務的人（否則 403）；`stock` 是連動倉庫的每一樣：有倉庫檢視權限 `{ warehouseId, name, unit, available, low }`，沒有的只有 `{ warehouseId, name, unit, out }`（不給數字）；`quota` 是申請人自己單位的上限與本月已領，沒單位為 null |

`Unit`：`{ id, name, phone, location, note, active, supervisors: [userId], quotas, titles }`。`phone`（電話／分機，最多 60 字）、`location`（位置，最多 20 字）可以空白。

`GET /units` 每個單位另附 `supervisorPeople: { userId: 顯示名稱 }`，填單時用來顯示「由哪位單位主管審核」。

`GET /units/quota-items`：單位設定「領用上限」用的品項清單，**依倉庫分組**。只列出開了數量管控的業務。
```jsonc
[{ "id": "wf_...", "name": "秘書室物品領用", "icon": "📦",
   "groups": [
     { "warehouseId": "wh_...", "name": "文具", "icon": "✏️", "canView": true,
       "items": [{ "name": "原子筆 藍", "unit": "支", "available": 40, "onHand": 45, "safety_stock": 10 }] },
     { "warehouseId": "wh_...", "name": "清潔", "icon": "🧴", "canView": false,
       "items": [{ "name": "洗手乳", "unit": "瓶" }] },          // 沒有查看這個倉庫的權限 → 不給數字
     { "warehouseId": "", "name": "其他品項", "icon": "📋", "canView": false,
       "items": [{ "name": "…" }] }                               // 品項欄位自己的選項、不在連動倉庫裡的
   ] }]
```
- 倉庫順序照業務「庫存連動」選的倉庫；同名品項只出現在第一個倉庫。
- `available` = 剩餘可領（現有 − 待審／待處理預扣），`onHand` = 現有，跟領用畫面算法一樣。
- 沒有連庫存的業務只有一組，名稱是「品項」。

**數量管控預設開啟：**
- 有庫存連動的業務（倉庫的「領用申請」、「物品領用」模板、新建時開庫存連動）預設 `quota.enabled = true`，品項欄位跟庫存連動同一個。
- `POST/PUT /workflows` 沒帶 `quota` 時，跟著 `inventory.enabled`；有帶就照送來的（`enabled: false` 可以關）。
- 舊資料升級一次（`upgradeOnce('quota-default-on')`）：有庫存連動、數量管控沒開的業務 → 打開。之後自己關掉不會再被打開。
- 舊資料升級一次（`upgradeOnce('quota-gate-in-flow')`）：開了數量管控、流程圖上還沒有 `@quota` 的業務 → 最前面加上「🔀 📊 超過單位上限 → ✅ 超量審核」那一關（意思跟以前系統自己插的一樣），版本 +1。
- 舊資料升級一次（`upgradeOnce('time-rules-in-flow')`）：流程 `conflict.rules` 裡「擋下來」的規則 → 流程圖最前面的「🔀 `@time:<type>` → 🚫 駁回」（一條一個階段，`cross` 帶 `name`），「只提醒」的拿掉，`conflict.rules` 只留 `cover`；版本 +1。
- 開著但單位沒設任何上限＝不限：`checkQuota` 回 `{ applies: false, why: 'no_rules' }`，不算用量、不檢查、不顯示上限提示。
- `GET /workflows` 每筆另含 `quotaLimited`：數量管控開著，**而且**我的單位對這個業務有設上限。填單畫面只在 `true` 時顯示上限提示。

**⏳ 等日期才請他確認（`CONFIRM.wait_field`）：**
- 驗證：`wait_field` 要是流程裡、申請時就填的（沒有 `fill_at`）`date` 欄位，不然 422「要等的日期欄位不在了…」。
- 確認步驟啟動時（`holdUntilDate`，`src/core/engine.js`）：那個日期的隔天 0 點（本地時間，`dayAfterISO`）還沒到 → 先不通知，`tasks[id]` 多 `waitUntil`（ISO），`since` 也設成那一刻（⏰ 逾時、「等了多久」從那天算）；歷程 `wait`「等「結束日期」1/6（三）過了，1/7（四）起再請王小明 照服員確認銷假」；事件 `{ type: 'wait', label, note }`。日期已經過了 → 照常。
- 到了：跟 ⏰ 逾時一起掃（每個請求順便、最多一分鐘一次；伺服器另外定時叫），`wakeHeld` 設 `woken: true` 並照常通知（`announceTurn`）。
- 還沒到的：`access.ownTasks／proxyTasks` 不算（不列進待辦、不算數字），`access.laterTasks` 列出來給單據詳情「⏳ 1/7（四）起再請你確認」——要提早按照樣 `POST /records/:id/actions`。`heldUntil(state)`（`src/domain/workflows.js`）判斷。
- 升級（一次，`confirm-wait-date`）：已經有的流程，確認按鈕是已銷假／已回來／已還車／已歸還／已上完課…（`waitFieldFor`）而且有日期欄位 → 補上 `wait_field`（有「結束、回程、歸還」的日期用它，沒有用最後一個日期），流程版本 +1；已經送出的單照原本的走。

**「申請人的單位主管」（`unit_supervisor`）、⬆ 往上第 N 層主管（`unit_supervisor:2`～`:5`）：**
- 可以用在審核、處理的負責人，以及通知對象、歸檔通知。不能用在「誰可以發起」。
- 單位有 `parent_id`（⬆ 上級單位，選填）。`supervisorChain`（`src/domain/units.js`）：從申請人的單位沿著 `parent_id` 往上，每個單位取「在職、不是申請人、前面層級沒出現過」的主管當一層；這個單位沒有這種主管（例如沒設主管）就再往上，不算一層。例外：申請人自己就是自己單位的主管（同單位沒有別的在職主管）→ 第 1 層是 `[]`（那一關跳過），上級單位的主管是第 2 層。最多 5 層。🙋 找真人、逾時的 `assignee_supervisor` 用第一個不是空的層（`nearestSupervisors`）。升級（一次，`self-supervisor-skip`）：進行中、申請人是自己單位主管的單，重算後目前的主管審核沒人＝照規則跳過。
  - 例：一堂 → 保健組 → 秘書室；王小明送單 `[[陳美玲], [張淑芬], [周秀英]]`；堂長陳美玲自己送單 `[[張淑芬], [周秀英]]`。
- 設定畫面的提醒（`chainGaps(level, applicants, units, activeIds)`、`chainGapText`，`src/domain/units.js`）：可以申請的人（`start_by` 展開）裡，`supervisorChain` 不到這一層的 → 單位名稱、人數；流程編輯器的方塊、步驟設定、💬 精靈的選項和最後確認寫「⚠ 組織圖還沒設「上級單位」…這一關會跳過」，附前往組織圖。只是提醒，不擋存檔。
- 送單時寫入 `record.supervisorChain`（和 `unitSupervisors`）；關卡啟動時再以當下的單位設定更新一次。舊單沒有 `supervisorChain` 時，第 1 層＝`unitSupervisors` 去掉申請人。
- 比對時排除申請人自己。
- **👤 同一個人剛核准過**（`passRepeatedApprover`，`src/core/engine.js`）：「審核」啟動時，緊接在前面、有人經手的那一關（中間只有通知、紀錄、略過的、沒主管跳過的就再往前找）全部是審核、都通過了，而且這一關現在排的人裡有人在那裡核准過（或他的職務代理人代他按過）→ 這一關**自動通過**：`approvals` 記 `{ userId: 那個人, auto: true, repeat: true, note }`、`tasks[id].repeat = true`、歷程 `approve` 由「系統」、note「陳美玲 堂長剛在「超量審核」核准過，這一關自動通過」；超量審核 `quota.decision = 'approved'`（`decidedById`＝那個人）；掛在這一步的扣庫存照扣。依序審核只跳過第一位（之後照原本的 `skipRepeatedApprovers`／沒主管跳過），後面還有人就輪下去。不自動的：中間有處理／確認、前一關駁回、這一關有途中要填的欄位（`fill_at`）或是別的步驟的 `timeout.set_by`。事件 `{ type: 'repeat', label, note }`；依序審核只過了第一位、後面還有人時也發，多 `partial: true`（畫面寫「他那一位也一起通過了，接著輪下一位」）。升級（一次，`repeat-approver-pass`）：進行中、還沒有人按的審核照這個規則判斷（`passRepeatedApprovers`）。
- **⏭ 申請人沒有這一層的主管**（自己就是單位主管、上面沒有更高的主管、單位沒設主管）：「審核」只排了主管（`unit_supervisor`／`:N`，任一人、全部、輪流）→ 那一關**跳過**（`approvals` 記一筆 `{ userId: 'system', auto: true, note }`、歷程 `approve` 由「系統」、`tasks[id].noSupervisor = true`；算通過：後面的路、掛在這一步的扣庫存照通過走；超量審核 `quota.decision = 'approved'`）。依序審核只跳過那一層（`approvals[i].skipped = true`），換下一位；最後一位之後也沒人＝這一關完成。跳過的關不能被「退回到這一步」。送出時的事件 `{ type: 'nosup', label, note }`。
  - 改版前已經卡在「沒有人負責」的：升級時（`upgradeOnce('no-supervisor-skip')`）照同樣規則跳過一次。之後主管被拿掉的進行中單據**不會**自動跳過（主管改到一半不能被當成沒有主管），照舊標 `unassigned`、由代理處理。
  - 其他對象（職稱、指定的人…）找不到人：照舊 `unassigned`，需要代理處理。
- **主管或上級單位異動：** `PUT /units/:id` 改了 `supervisors` 或 `parent_id` 時，同一交易內重算所有進行中單據的 `supervisorChain`（和該單位單據的 `unitSupervisors`）。
- `parent_id` 驗證：要是另一個存在的單位、不能是自己、不能繞成一圈（422）。是別的單位的上級單位時不能刪除（409）。
- **依序審核遇到同一人：** 下一位的人選都已經在前面核准過時，自動通過並記錄歷程。例如第一關單位主管、第二關指定人員剛好是同一人。
- 輪流分派的計數鍵含單位：`<workflow>:<task>:<unit>`。

規則：
- 用 `validateUnit` 驗證。有設定上限的單位一定要有單位主管。
- **刪除單位（軟刪除）：** 寫入 `deleted = true, deleted_at`，從 `GET /units`、`GET /org` 消失；名稱可以再用。
  - 單位裡還有人員 → 409，訊息列出姓名。
  - 流程（發起、審核、處理、通知、查看）或倉庫（查看、管理）還用到 `unit:<id>`／`pos:<id>:…` → 409，訊息列出哪裡。
  - 以前單據上的單位名稱是當時的快照，不受影響。
- 用量的計算方式：同單位、同流程、同品項、同一個月份，**不含被駁回的單**；待審中的單會先計入。
- `/quota/check` 只回傳加總數字和主管姓名，不回傳其他人的單據。

**超量流程**（`POST /records`，規則見 `src/core/quota.js` 和 `src/core/engine.js`）：
1. 依申請人所屬單位用 `checkQuota` 計算。超量、而且流程上有超量審核時，Body 必須帶 `quotaReason`（額外需求說明，最多 300 字）；沒帶就回 422，`details.quota_reason`。
2. 超過時怎麼走**寫在流程圖上**：`{ when: [{ field: "@quota", op: "over" }], else: "skip", tasks: [{ id: "<前綴>_quota", type: "APPROVE", label: "超量審核", assignees: ["unit_supervisor"], mode: "any" }] }`（`addQuotaGate`；內建的領貨、材料領用、倉庫領用、📐 物品領用模板預設就有）。系統不再自己插一關。
   - 「超量審核」＝`isQuotaGate`：條件寫 `@quota` 的審核（舊單據的 `gate: "quota"`／`quota_gate` 照舊）。申請人本人不能審自己的超量；沒有其他主管時需代理。系統會傳訊息給主管，內容含超量內容與需求說明。
   - 超量時一定要 `quotaReason`（`quotaOverAction(stages)`＝`review`）；改成接 🚫 `REJECT`（`reject`）＝超過就 422「🚫 不能送出：📊 超過單位上限…」，不用寫說明；都沒有（`none`）＝照常送出，單上標超量。`POST /quota/check` 回應多 `overAction: "review"｜"reject"｜"none"`。
3. 在同一交易內新增一筆 `quota_exceptions`。
4. 主管核准或駁回時，更新 `quota_exceptions.decision`、`decided_by`、`decided_at`、`decision_note`，並同步寫入 `records.quota`。紀錄**只新增不刪除**。
5. 核准後接著跑原本的流程。駁回則整張單結束（依流程設定決定是否歸檔）。

### 歸檔目標

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/archive-targets` | — | `200 ArchiveTarget[]` | 已登入 |
| POST | `/archive-targets` | `ArchiveTarget`（不含 id） | `201 ArchiveTarget` | `archive.manage` 或 `data.manage` |
| PUT | `/archive-targets/:id` | `ArchiveTarget` | `200 ArchiveTarget` | `archive.manage` 或 `data.manage` |
| GET | `/archive-board` | — | `200 { targets, locations, workflows, canTargets, canWorkflows }` | `archive.manage`、`data.manage` 或 `workflow.manage` |
| POST | `/archive-board/assign` | `{ workflowIds, targetId, includeRejected? }` | `200 { target, moved }` | `archive.manage`、`data.manage` 或 `workflow.manage` |
| POST | `/archive-board/place` | `{ targetIds, kind, location?, unlock? }` | `200 { kind, location, moved }` | `archive.manage` 或 `data.manage` |
| POST | `/archive-locations` | `{ name }` | `201 { name, moved: 0 }` | `archive.manage` 或 `data.manage` |
| PUT | `/archive-locations` | `{ from, name }` | `200 { name, from, moved }` | `archive.manage` 或 `data.manage` |
| POST | `/archive-locations/remove` | `{ name }` | `200 { name }` | `archive.manage` 或 `data.manage` |

```jsonc
// ArchiveTarget
{ "id": "at_ea", "code": "EA", "name": "電子歸檔", "kind": "electronic", "location": "", "retention_years": 5,
  "note": "", "active": true, "builtin": true }
// kind：electronic = 只做電子歸檔（不需要紙本，location 一律空白）；paper = 紙本＋電子（location 必填）
// locations：紙本放的全部地點（同時存好幾個地方，各放一份）；location = 第一個。舊資料只有 location 也照收
```

規則：
- 用 `validateArchiveTarget` 驗證。
- `code` 建立後不可修改。
- 還有啟用中的流程在用時，不能停用，回 409。
- 內建的 `at_ea`「電子歸檔」（`builtin: true`）：新流程與新增倉庫一起建立的申請業務預設用它（`defaultArchiveTargetId`）。不鎖定，但改成紙本、停用要帶 `unlock: true`（沒帶回 422），刪除要 `DELETE /archive-targets/at_ea?unlock=1`（沒帶回 409）；畫面上會先請使用者確認。確認過就拿掉 `builtin`，之後跟一般的目標一樣。
- 單據的 `archive` 另記 `kind`；電子歸檔的 `location` 為空字串。

🗄️ 歸檔設定（拖曳畫面）用的 API：
- `GET /archive-board`：`targets` 多了 `filed`（歸檔了幾張）、`expired`（逾保存期限幾張），含停用的目標；`workflows` 是每個申請業務歸到哪（`targetId`）。
- `assign`：申請業務改歸到另一個目標，流程版本加 1。已送出的單照送出時的設定（快照）。目標停用中 → 422。只改一個業務時可以一起改 `includeRejected`（被駁回的也歸檔）。
- `place`：`kind: 'electronic'` → 只做電子歸檔（`location` 清空）；`kind: 'paper'` → 紙本放在 `location`（還沒有這個存放地點就新增）。紙本可以放好幾個地點（`locations`，`location` 是第一個）：`from`＝從哪個地點拖出來的（只搬那一份；拖到電子＝只拿掉那一份）、`copy: true`＝多放一份、`places: [...]`＝直接指定全部地點（↩ 復原用，`[]` = 只做電子）。回應的 `moved[]` 有 `before`、`after`（地點陣列）。內建的 `at_ea` 改成紙本要帶 `unlock: true`（沒帶回 409，畫面會先問使用者），之後就解開。
- 紙本存放地點存在設定 `archiveLocations`（順序＋還沒放東西的地點），紙本目標寫了、清單沒有的也算。改名時放在那裡的目標一起改，已歸檔的單照原本寫的；還放著目標的地點不能刪（409）。

**歸檔：** 流程全部完成時，或設定了 `include_rejected` 的單被駁回時，在同一交易內完成以下事項：
1. UPSERT `archive_sequences` 取號，產生 `<code>-<年度>-<4 位流水號>`。
2. 寫入 `records.archive_*`。
3. 計算 `retain_until`（歸檔時間 + 保存年限；0 年 = NULL）。
4. 新增一筆 `ARCHIVE` 歷程。
5. 通知 `archive.notify`。

### 單據

| 方法 | 路徑 | Body／Query | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/records/search` | 見下方「搜尋參數」 | `200 Page`（items 為 WorkflowRecord） | 只含 `canView` 為真的單據 |
| GET | `/records` | `?workflowId=&status=&keyword=` | `200 WorkflowRecord[]`（新到舊） | 只回傳 `canView` 為真的單據 |
| GET | `/records/on-behalf` | `?workflowId=` | `200 [{ id, name, title, unitId, unitName }]` | `record.on_behalf`（403）。可以代為申請的人：啟用中、能申請這個業務（`canStart`）、不含自己。**路由排在 `/records/:id` 前面** |
| GET | `/records/batch` | `?workflowId=&key=` | `200 { workflow: { id, name, icon }, key, label, cutoff, schedule, released, releasedAt, planned, rows: [{ id, status, applicantName, unitName, summary, createdAt, now, open? }], hidden, totals: [{ item, qty, byUnit }], bulk: [{ taskId, type, label, action, ids }], canRelease }` | 📅 定時收單的一批（`key`＝`<taskId>@<cutoff>`，還沒收的「下一批」也可以看）。`rows` 只列看得到的（可以提早收的人——倉庫管理人員、收單方塊 `notify` 的人——收單前也看得到這一批，好先備貨；那些單自己還沒經手時 `open: false`，詳情要等送到他那一步），`hidden`＝看不到的張數；`totals`＝品項合計（有庫存連動照庫存的品項＋數量，否則品項清單欄位；同一樣東西才加，`byUnit` 各申請單位）；`bulk`＝輪到自己、不用另外填東西（備註必填、途中填的欄位、定期限）的審核／處理／確認，可以一次按；`released`＝這一批沒有還在等的單；`planned`＝提早收的話原本的收單時間；`canRelease`＝還有在等的單而且可以提早收。找不到 404。**路由排在 `/records/:id` 前面** |
| GET | `/records/batches` | — | `200 [{ workflowId, name, icon, key, label, cutoff, count, waiting }]` | 📅 看得到的單所在的批次；可以提早收的人也列還在等的批次（等收單的在前面，再依收單時間新到舊，最多 60 批） |
| POST | `/records/batch/release` | `{ workflowId, key }` | `200 { count, key }` | ⏩ 提早收單：現在就把這一批往下送；收掉的單收單時間改成現在（`key` 是這一批新的 key，原本的時間記在 `planned`），之後才到的單留在原本的 key、算下一批（通知照樣合併，寫「X 提早收單（原本 …）」）。只有 `workflow.manage`、這些單的倉庫管理人員、收單方塊 `notify` 的人；不然 403；已經收過 422 |
| GET | `/records/schedule` | `?workflowId=` | `200 { workflow: { id, name, icon, fields, conflict, canApply }, rows: [...], dayCounts? }` | 🗓️ 流程的排班表：這個業務還有效的單（`PENDING`、`IN_PROGRESS`、`COMPLETED`、`RETURNED`）。看得到的：`{ id, status, applicantId, applicantName, data（沒有附件欄位）, issues?, conflict? }`；看不到的：「同一個」都是下拉選單或沒選時給 `{ id: "busy-N", busy: true, status, data（只有時間、同一個的欄位） }`，同一個是人的不給。`issues`＝📏 不符合哪些規則 `[{ key, type, mode, text, from, ids }]`（用全部的單算；同一個問題在好幾張單上 `key` 一樣）；`dayCounts`＝有「每天至少幾筆」時每天幾筆 `{ "YYYY-MM-DD": n }`（全部的單）。沒開時間規則 422、找不到 404。**路由排在 `/records/:id` 前面** |
| GET | `/records/:id` | — | `200 WorkflowRecord` | `canView`，否則 403 |
| POST | `/records` | `{ workflowId, data, quotaReason?, warehouseId?, onBehalfOf? }` | `201 MutationResult` | `canStart`：流程啟用中，且符合 `start_by`（admin 一律可以）。`data` 用 `validateFormData` 驗證（含下方「📅 日期與天數」）。帶 `onBehalfOf` 見下方「代別人申請」 |
| POST | `/records/:id/actions` | `{ taskId, decision: "approve"｜"reject"｜"execute"｜"fail"｜"confirm"｜"problem"｜"return", note, data?, deadlines?, to? }`（`data`＝途中填寫的欄位；`deadlines` 見 ⏰ 逾時 `set_by`；`to`＝退回到前面哪一步，見下方） | `200 MutationResult` | `canActTask`：此步驟現在的負責人、他的職務代理人，或有 `record.proxy_act` |
| POST | `/records/:id/undo` | — | `200 MutationResult` | 只有剛剛按核准的那個人；見下方「↩ 收回核准」 |
| POST | `/records/:id/void` | `{ note }`（必填，≤ 200 字） | `200 MutationResult` | `record.void`（403），而且看得到這張單（403）；只限 `PENDING`／`IN_PROGRESS`／`RETURNED`（409）。見下方「🚫 作廢」 |
| POST | `/records/:id/withdraw` | `{ note? }` | `200 MutationResult` | **只有申請人**（403）；已結束 409（`RETURNED` 也可以撤回）；已出庫 409 |
| POST | `/records/:id/resubmit` | `{ data, quotaReason?, warehouseId? }` | `200 MutationResult` | **只有申請人**（403）；不是 `RETURNED` 409；流程停用 409；驗證、上限、庫存同 `POST /records` |
| GET | `/records/:id/signers` | `?taskId=` | `200 [{ id, name, unitName }]` | `canActTask`（403）。臨時加簽／會簽可以選的人：啟用中、不是申請人、不是自己 |
| POST | `/records/:id/signers` | `{ taskId, userId, kind: "cosign"｜"after", note? }` | `200 MutationResult` | `canActTask`（403）；只限 `APPROVE`（422）；已經核准過、已經請過 409；一步最多 10 位（409） |
| POST | `/records/:id/signers/remove` | `{ taskId, userId }` | `200 MutationResult` | 加他的人，或 `canActTask`（403）；已經簽了、這一步已經結束 409 |
| POST | `/records/:id/remind` | `{ taskId, note? }` | `200 MutationResult` | 看得到這張單、但不是這一步負責人的人（負責人自己 403）；只限 `CONFIRM` 步驟（422）；同一步 10 分鐘一次（409） |

**➕ 臨時加簽／會簽（`/records/:id/signers`）：**
- `tasks[id].extra = [{ userId, name, kind, addedById, addedByName, time, note, done, doneAt?, doneBy?, notified? }]`。`kind: 'cosign'`（會簽）＝現在就一起審；`'after'`（加簽）＝原本排的人都核准之後才輪到他。
- 原本排的人都核准了 → `tasks[id].baseDone = true`，通知還沒輪到的加簽者；這一步要 `baseDone` 而且 `extra` 都 `done` 才完成（扣庫存也是這時候）。
- 加的人用一般的 `POST /records/:id/actions` 核准／駁回（`canActTask`：會簽隨時、加簽要 `baseDone` 之後）。`approvals` 那一筆有 `extra: true`；歷程 approve 有 `sign: kind`；加人 `action: 'addsign'`、取消 `action: 'unsign'`（`names`＝對方）。
- 事件：`{ type: 'addsign', recordId, label, names }`。

**👍 確認（`type: 'CONFIRM'`）：** 和審核很像，但不是決定准不准，而是請某人確認一件事（例如東西有沒有領到）。
- `decision: 'confirm'`：這一步完成、往下走。歷程 `action: 'confirm'`；之前回報過問題的話加 `resolved: true`，並通知當時被通知的人「沒問題了」。
- `decision: 'problem'`（`note` 必填）：**不會結束這張單**，這一步維持 `active`，`tasks[id].problem = { userId, name, time, note }`；歷程 `action: 'problem'`（`names` = 通知了誰）。
  - 通知：前一個有人經手的階段裡實際按下核准／完成／確認的人（例如發放的倉庫管理人員）＋ 步驟的 `problem_notify`；都沒有時，有庫存連動就通知倉庫管理人員。
  - 處理好之後，確認的人再送一次 `confirm`。
- 提醒（`/remind`）：通知目前還沒確認的人；`tasks[id].remindedAt` 記時間；歷程 `action: 'remind'`。
- 事件：`{ type: 'problem' | 'remind', recordId, label, names }`。
- 舊流程升級（一次性）：「申請人本人、和扣庫存同一階段」的處理步驟（原本的「確認已領取」）改成 `CONFIRM`，移到扣庫存的下一個階段；流程版本 +1。進行中的單依原本的快照，照舊用 `execute`。

**↩ 退回到前面某一步（`decision: 'return'` ＋ `to: <步驟代碼>`）：** 審核、處理步驟可以退回到前面做過的步驟，那一步重新處理，後面照流程再走一次（不用退回申請人）。
- 可以退回到哪裡：`returnTargets(rec, taskId)`（`src/domain/workflows.js`，前後端共用）＝前面階段「實際做過」（`done`、不是被略過）的審核／處理／確認，不含系統補扣帳；已經出庫／入庫的只能退到扣庫存那一步之後。不能退到那裡 409；`note` 必填（422）。
- 目標那一步重新 `active`（`redo: true`，輪流分派還是給原本那一位）；它後面所有階段的步驟（含按退回的這一步）的 `tasks[id]` 清掉，之後照流程重新啟動（條件重新判斷）；`stageIndex` 回到目標的階段；目標在「駁回時」那條路之前時清掉 `record.rejected`。
- 歷程加一筆 `action: 'return'`，另含 `to: { taskId, label }`、`reset: [步驟代碼…]`（這些步驟之前的紀錄，畫面收在「🔁 退回重新處理」）。
- 通知目標那一步的負責人（不管有沒有勾「輪到時通知」）：「↩ X從「這一步」退回，請重新審核「那一步」：摘要｜💬 原因」；同一階段其他還在等的人「先不用處理」。事件 `{ type: 'return', recordId, label, to }`。
- 沒帶 `to`＝退回申請人補正（原本的行為，見下方）。

**↩ 收回核准（`POST /records/:id/undo`）：** 按錯了，馬上收回自己剛剛的核准（畫面上「✔ 已核准」訊息的「↩ 復原」，一次核准好幾張也一樣）。
- `POST /records/:id/actions` 的 `decision: 'approve'` 可以收回時，回應多一個 `undo: true`。這些情況不能收回：這一下扣了庫存、編了號、歸檔或寫進登記表，或單已經結束。
- 條件：同一個人、10 分鐘內、之後沒有人再處理過這張單（`updatedAt`、歷程筆數沒變）。不符合時回 409，訊息會說明原因，例如「後面已經有人處理過了，不能收回；要更正請用「↩ 退回」」。
- 收回後，單據回到核准前的樣子（輪流分派的順序也還原），歷程加一筆 `action: 'undo'`（`taskId`、`label`、`note`「按錯了，收回核准」）。剛才被通知的人會收到「X 收回了「步驟」的核准，先不用處理」。
- 收回的資料只存在記憶體，伺服器重新啟動後就不能收回了。

**🚫 作廢（`POST /records/:id/void`）：** 需要 `record.void`（沒有預設層級＝只有 admin，可以在 🔑 權限圖下放）。
- `status = 'VOIDED'`；進行中的步驟 `cancelled`；`record.voided = { byId, byName, time, note }`；歷程 `action: 'void'`（已出庫／入庫的另含 `stock` 說明：庫存不會自動加回／扣回）。不歸檔、不能恢復。
- 不佔庫存；單位用量不算，**除非東西已經出庫**（`stockOut`）。
- 通知申請人（和 `filedBy`）「🚫 這張申請已由 X 作廢：原因」、現在輪到的人（和他們的職務代理人）「已由 X 作廢，不用處理了」。申請人之後可以「再申請一次」。

**🤝 代別人申請（`onBehalfOf`）：** 需要 `record.on_behalf`（沒有預設層級＝只有 admin，要在 🔑 權限圖下放）。
- `onBehalfOf` 空的或等於自己＝自己申請。否則：沒權限 403；找不到或已停用 422「找不到要代為申請的人（可能已停用）」（`details.on_behalf`）；對方不能申請這個業務 403。代填的人自己不用能申請（流程要啟用中）。
- 單據的申請人＝對方（單位、單位主管、上限、`canStart` 都照對方算）；`record.filedBy = { id, name }`＝實際填的人，也加進 `people`，之後看得到這張單（`canView`：歷程有他）。
- 歷程第一筆 `actorId`／`actorName`＝填的人、`onBehalfOf`＝對方姓名、`note`「由 X 代 Y 申請」。附件、庫存數字用填的人的身分處理。
- 通知申請人「【流程】單號｜🤝 X幫你送出了申請：摘要」。退回補正後由申請人重送，`filedBy` 保留。
- `POST /quota/check` 也可以帶 `onBehalfOf`（同樣的檢查），用對方的單位算上限。

**撤回（`POST /records/:id/withdraw`）：** `status = 'WITHDRAWN'`；進行中的步驟 `cancelled`；歷程加一筆 `action: 'withdraw'`（含原因）；已申請未領的數量釋出（`reservedByItem` 只算進行中）；單位本月用量不算撤回的單；不歸檔；通知現在輪到的人「不用處理了」。畫面上可以「再申請一次」（前端帶入原本的 `data` 開新申請）。

**↩ 退回補正（`decision: 'return'`）：** 審核（`APPROVE`）、處理（`EXECUTE`）步驟可以退回申請人修改，不用駁回重填。
- `note` 必填（申請人會看到，422）；已出庫的不能退回（409）。
- `status = 'RETURNED'`；進行中的步驟 `cancelled`；`rec.returned = { taskId, label, byId, byName, time, note }`；歷程 `action: 'return'`。
- 退回中的單**不算單位本月用量、不佔庫存**（`reservedByItem`、`checkQuota` 都不算），也不歸檔。
- 通知申請人「↩ 被退回補正…」；同一階段其他還沒處理的人「先不用處理」。事件 `{ type: 'return', recordId, label }`。
- **重新送出（`/resubmit`）**：同一個單號，用**現在的流程**從第一關重新跑（重新檢查上限、庫存、重新指派）；之前的歷程都保留，加一筆 `action: 'resubmit'`（`note` 列出改了哪些欄位：「數量：5 → 3」）；`rec.returns` 累積每一次的退回；第一關通知加「（補正後重新送出）」。

### 📅 日期與天數、卡片摘要（規則見 `src/domain/workflows.js`）

- 開始／結束日期配對（`pairedEndDate(flow, key)`）：有開 `conflict` 用 `conflict.date`／`conflict.end_date`；否則看名稱「開始→結束」「起→迄」「起→止」（同一個前綴）。
- `validateFormData` 送單、補正重送時多擋（422，錯誤放在後面那個欄位）：
  - 結束日期比開始日期早：`{ "<結束日期key>": "「結束日期」不能比「開始日期」早" }`。
  - 天數比日期多（`daysLink(flow)`：名稱有「天數」的 `stepper`／`number` 欄位，加上一組配對的日期，都不是途中才填）：`{ "<天數key>": "「天數」不能比「開始日期」～「結束日期」的 3 天多" }`。日數用 `spanDays(from, to)`（含頭尾）。天數比較少可以（扣掉假日）。
- 申請表：天數依日期自動帶（自己改過就不再自動蓋掉）；改開始日期、結束日期比它早時，結束日期跟著改成同一天。
- 名稱像「職務代理人」「交接」「陪同」「聯絡人」「受訪」「轉給」的人員欄位不預先帶申請人自己（`otherPerson`），可以從同事清單選（同 `GET /delegations/mine` 的 `candidates`：同單位、自己的主管、自己管的單位；不給全部成員名單）。
- 單據詳情「不會走到」（`knownUnmet(when, rec)`，`src/domain/conditions.js`）：還在跑的單（`PENDING`／`IN_PROGRESS`），還沒走到的階段／步驟，條件裡已經確定不符合的規則：申請內容（途中才填、還沒填的不算）、`_unit`、`@time`、`@quota`；`@task:` 不判斷。有＝畫成略過「這張不會走到這一步（…不符合）」。只是顯示，流程照樣走到時才判斷。
- `summarize(flow, data)`（卡片、通知的摘要）：照 `summary_fields`；日期寫「12/21（一）」，有配對的結束日期就合成「12/21（一）～12/23（三）」（舊流程沒勾結束日期也會帶上）；名稱是「天數／人數／次數／時數…」寫「3 天」；數量類寫「原子筆 × 2」。精靈建的流程預設勾前 4 個欄位（不含附件、勾選、長文字、人員）。
- 條件文字的範圍（`scopeText(conflict, fields)`，`src/domain/conflicts.js`）：`same` 只有申請人／登記的人＝「同一個人」，其他＝「同一個「會議室」」；`timeCondText`、`describeWhen`、`flowChecksText` 都帶這個前綴（「⏱️ 同一個人時間重疊」）。

### 📝 申請單草稿（`drafts`）

填到一半自動存在伺服器，每個人每個業務一份（id `dr_<userId>_<workflowId>`）。只有自己看得到。

| 方法 | 路徑 | Body | 回應 | 說明 |
|---|---|---|---|---|
| GET | `/drafts` | — | `200 Draft[]`（最近存的在前面） | `Draft = { id, userId, workflowId, data, onBehalfOf, createdAt, updatedAt, workflowName, icon, canStart, onBehalfName }`；業務被刪掉的 `workflowName`＝「（業務已刪除）」、`canStart: false` |
| PUT | `/drafts/:workflowId` | `{ data, onBehalfOf? }` | `200 Draft` | 同一個業務蓋掉舊的；只留這個流程有的欄位 key；JSON ≤ 200000 字元（422）；一人最多 50 份（409）；帶別人的 `onBehalfOf` 要有 `record.on_behalf`（403）；流程不存在 404 |
| DELETE | `/drafts/:workflowId` | — | `204` | 沒有也一樣 204 |

- 不驗證必填（還沒填完）；送出時才驗證。`POST /records` 成功（自己或代別人）會刪掉填的人那個業務的草稿。
- 前端：開表單自動帶回草稿（退回補正、「再申請一次」不帶），停下來 1 秒存一次、關掉時存；「🗂️ 我的申請」有「📝 草稿」區。
- 自動存的 `/drafts/…` 成功時**不寫進操作紀錄**（`audit.log`）和主控台，失敗（4xx）照常寫。

### 📌 我的待辦（`todos`，規則見 `src/domain/todos.js`）

每個人自己記的事情，只有自己看得到、改得到（別人的 id → 404）。`Todo = { id, userId, text, due, time, done, doneAt, remindedAt, createdAt, updatedAt }`；`due`＝`YYYY-MM-DD` 或空、`time`＝`HH:MM` 或空（沒有 `due` 就一定是空）。

| 方法 | 路徑 | Body | 回應 | 說明 |
|---|---|---|---|---|
| GET | `/todos` | — | `200 Todo[]` | 排序交給畫面（`sortTodos`：過期、今天、明天、之後、沒日期、做完的） |
| POST | `/todos` | `{ text, due?, time?, done? }` | `200 Todo` | `text` 必填、最多 100 字；日期、時間不對 → 422（`details.list`）；一人最多 300 件（409）。↩ 復原刪除也用這個 |
| PATCH | `/todos/:id` | `{ text?, due?, time?, done? }` | `200 Todo` | 只改送來的；`done` 改成 true 記 `doneAt`；改了日期或時間＝重新提醒 |
| DELETE | `/todos/:id` | — | `200 Todo`（刪掉的那件） | 直接刪（不進已刪除）；畫面 ↩ 復原＝再 POST 一次 |

- ⏰ 到期提醒：有 `due`、還沒做、還沒提醒過，到了 `due` + `time`（沒有時間＝那天 08:00，伺服器的時區）→ 通知本人一則 `{ cat: 'todo', link: { view: 'todos' }, text: '📌 待辦（14:00）：…' }`，記 `remindedAt`。新增、改日期時提醒時間已經過了（補記以前的事）就不提醒。每個請求順便檢查（最多一分鐘一次），伺服器另外每小時（`tick`）。
- 做完超過 30 天的同一個檢查裡自動刪掉。
- 備份（`⬇ 下載完整備份`、還原）包含 `todos`。
- 系統的待辦（輪到我處理的單、待補正、財產、補貨）不存資料，畫面從原本的資料算（`App._systemTodos`）。

### 財產保管（🏷️，規則見 `src/domain/assets.js`、`src/core/assets.js`）

| 方法 | 路徑 | Body／Query | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/assets/summary` | — | `{ canViewAll, canManage, supervisor, mine, receive, check, reports }` | 已登入（選單、首頁用） |
| GET | `/assets` | `?scope=mine&keyword=&category=&status=&unitId=&flag=problem｜pending｜over&page=` | `Page<Asset>` | 看全部：`asset.view`／`asset.manage`；其他人只有自己保管的、等自己接收的、自己當主管的單位的 |
| GET | `/assets/:id` | — | `Asset`（含 `history`，新到舊） | 同上，看不到回 403 |
| GET | `/assets/next-no` | `?category=MED` | `"MED-0005"` | `asset.manage` |
| POST／PUT | `/assets`、`/assets/:id` | `{ category, no, name, spec, location, custodianId(新增時), acquiredAt, cost, lifeYears, note }` | `Asset` | `asset.manage`。保管人：任何單位的任何人；保管單位 = 保管人的單位。編號不能重複（含已刪除的） |
| POST | `/assets/:id/transfer` | `{ toUserId, location?, note? }` | `Asset`（`pending`） | `asset.manage`；已報廢 409 |
| POST | `/assets/:id/respond` | `{ accept, note? }` | `Asset` | **只有新保管人**（403）；接收 → 保管人、單位、地點換新 |
| POST | `/assets/:id/cancel-transfer` | — | `Asset` | `asset.manage` |
| POST | `/assets/:id/status` | `{ status: IN_USE｜REPAIR｜IDLE｜SCRAPPED, note }` | `Asset` | `asset.manage`；報廢、撤銷報廢要寫原因（422） |
| POST | `/assets/:id/report` | `{ kind: repair｜lost｜transfer｜scrap｜other, note }` | `Asset` | 保管人、單位主管；通知所有 `asset.manage` 的人 |
| POST | `/assets/:id/resolve-report` | `{ note? }` | `Asset` | `asset.manage`；通知回報的人 |
| GET | `/assets/history` | `?keyword=&action=&page=` | `Page<{ at, byName, action, note, assetId, no, name }>` | 看得到的財產 |
| GET／POST | `/assets/checks` | `{ title? }` | 目前與以前的盤點（進度、異常、還沒確認的人）／開始盤點 | 看全部的人才拿得到全體進度；開始要 `asset.manage`，同時只能一次（409） |
| GET | `/assets/check-items?checkId=&result=&unitId=&category=&keyword=&page=&pageSize=` | — | 盤點明細：那次盤點（沒給＝進行中的）每一件＋結果；`result`＝`waiting`／`done`／`ok`／`damaged`／`missing`／`problem`；回傳 `{ check, counts, items, total, page, pages }`，`pageSize=0`＝全部（匯出 CSV） | 看全部財產的人（`asset.view` 或 `asset.manage`）；找不到盤點 404 |
| POST | `/assets/:id/check` | `{ result: ok｜damaged｜missing, note }` | `Asset` | 保管人（或 `asset.manage`）；不是 ok 要寫說明並通知財產管理人員 |
| POST | `/assets/checks/:id/close` | — | `{ total, done }` | `asset.manage` |
| DELETE／GET／POST | `/assets/:id`、`/assets/deleted`、`/assets/:id/restore` | — | 刪除與恢復 | `asset.manage`；移交中不能刪（409） |
| GET | `/asset-categories` | — | `[{ code, name, icon, active, count }]` | 已登入（停用的只給管理類別／管理財產的人） |
| POST | `/asset-categories` | `{ code, name, icon }` | `201 Category` | **`asset.category`**（獨立權限，可以下放給任何層級）。代碼 2–6 個英數、英文開頭，不能和任何類別（含已刪除）重複 |
| PUT | `/asset-categories/:code` | `{ name, icon, active }` | `Category` | `asset.category`；代碼不能改 |
| DELETE／GET／POST | `/asset-categories/:code`、`/asset-categories/deleted`、`/asset-categories/:code/restore` | — | 刪除與恢復 | `asset.category`；還有財產（含已報廢）用到 → 409，請改用停用 |

- 刪除人員：還保管（或等接收）未報廢的財產 → 409；刪除單位：還有財產 → 409。
- 有 `asset.manage` 的人也可以讀 `GET /users`（選保管人）。

### 刪除與恢復（每一種資料都一樣）

| 資料 | 刪除 | 已刪除清單 | 恢復 | 權限 |
|---|---|---|---|---|
| 品項 | `DELETE /inventory/items/:id` | `GET /inventory/items/deleted?warehouseId=` | `POST /inventory/items/:id/restore` | 能管理該倉庫 |
| 倉庫 | `DELETE /warehouses/:id?withWorkflows=1` → `{ id, name, workflows }` | `GET /warehouses/deleted` | `POST /warehouses/:id/restore` → `{ ...Warehouse, restoredWorkflows: [{ id, name }], warning }` | `warehouse.manage`；`withWorkflows` 另需 `workflow.manage`（否則 403） |
| 流程 | `DELETE /workflows/:id` → `{ open }` | `GET /workflows/deleted` | `POST /workflows/:id/restore` → `{ workflow, warning }` | `workflow.manage` |
| 歸檔目標 | `DELETE /archive-targets/:id` | `GET /archive-targets/deleted` | `POST /archive-targets/:id/restore` | `archive.manage` 或 `data.manage` |
| 流程模板 | `DELETE /workflow-templates/:id` | `GET /workflow-templates/deleted` | `POST /workflow-templates/:id/restore` | `workflow.manage` |
| 公告 | `DELETE /announcements/:id` | `GET /announcements/deleted` | `POST /announcements/:id/restore` | `announcement.manage` |
| 單位 | `DELETE /units/:id` | `GET /units/deleted` | `POST /units/:id/restore` | `unit.manage` |
| 人員 | `DELETE /users/:id` | `GET /users/deleted`（附 `originalAccount`） | `POST /users/:id/restore` `{ account? }` | `user.manage` |

- 都是**軟刪除**：`deleted = true, deleted_at, deleted_by`；一般查詢一律加 `WHERE NOT deleted`，所以刪除後從清單、申請選項、待辦、補貨數字都消失。歷程、進出紀錄、單據快照照樣保留。
- 已刪除清單回傳 `{ id, name, icon, deletedAt, deletedByName, … }`。
- 恢復 = 回到刪除前（`active_before`）；名稱被新的佔用回 409（請先改名）。人員原帳號被用走回 409 `details.code = 'ACCOUNT_TAKEN'`，帶 `{ account }` 再試；人員恢復時把 `restore_info.supervisorOf` 的單位主管加回去，並同步進行中單據。
- 不能刪的情況回 409 並說明：品項還有數量（`details.stock`）或已申請未領；倉庫還有東西，或還有進行中（含退回補正）、還沒扣帳的單要從這裡領；倉庫還有業務從這裡領而沒帶 `withWorkflows=1` → 409 `details.workflows: [{ id, name }]`（畫面據此問要不要一起刪）；歸檔目標還有業務在用或已有單據歸檔；預設電子歸檔 422。
- 單號前綴、歸檔代碼不能和已刪除的重複（422），恢復時才不會撞號。
- 流程恢復時連到的倉庫／歸檔目標已刪除 → 恢復成停用並回 `warning`。
- 倉庫連同業務一起刪除：業務標 `deleted_with_warehouse`；恢復倉庫時這些業務一起恢復成原本的啟用狀態（另外刪的不會）；已經有同名的新業務 → 留在已刪除並回 `warning`。單獨恢復這種業務時清掉 `deleted_with_warehouse`。

#### 永久刪除（不能再恢復）

| 資料 | 永久刪除 | 權限（和刪除一樣） | 一起永久刪除的 |
|---|---|---|---|
| 品項 | `POST /inventory/items/:id/purge` | 能管理該倉庫 | — （進出紀錄留著，改記 `warehouse_id`，品名照樣顯示） |
| 倉庫 | `POST /warehouses/:id/purge` → `{ id, name, workflows: [name] }` | `warehouse.manage` | 倉庫裡的品項、進出紀錄、跟著倉庫一起刪的業務（`deleted_with_warehouse`） |
| 流程 | `POST /workflows/:id/purge` | `workflow.manage` | — |
| 歸檔目標 | `POST /archive-targets/:id/purge` | `archive.manage` 或 `data.manage` | — |
| 流程模板 | `POST /workflow-templates/:id/purge` | `workflow.manage` | — |
| 公告 | `POST /announcements/:id/purge` | `announcement.manage` | — |
| 單位 | `POST /units/:id/purge` | `unit.manage` | — |
| 人員 | `POST /users/:id/purge` | `user.manage` | 他的通知、代理設定、臨時權限、只寄給他的重設密碼申請 |
| 財產 | `POST /assets/:id/purge` | `asset.manage` | — |
| 財產類別 | `POST /asset-categories/:code/purge` | `asset.category` | 還有財產（含已刪除）用到 → 409 |

- 只能永久刪除**已刪除**的資料；找不到（已經永久刪除或恢復了）→ 404。回 `{ id, name }`。
- 單據、進出紀錄存的是名稱副本（申請人、單位、倉庫、業務、品名），永久刪除後照樣顯示；單號從現有單據算，不會撞號。
- **自動永久刪除**：刪除超過保留天數（預設 3 天）的資料自動永久刪除。檢查時機：每次 API 請求（最多每分鐘一次）、伺服器啟動時、伺服器每小時（`WF_TICK_SECONDS` 可改）。伺服器畫面會顯示刪了幾筆，`audit.log` 記 `{ event: 'auto_purge', count, kinds }`（不記內容）。
- 已刪除清單每一筆另附 `purgeAt`（ISO，什麼時候會自動永久刪除；不自動 → `''`）。
- 備份檔（`server/data/backups/`）裡還是有永久刪除前的資料。

#### 保留天數

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/settings/trash` | — | `200 { days, options: [1, 3, 7, 14, 30, 0] }` | 已登入（畫面要顯示「幾天後永久刪除」） |
| PUT | `/settings/trash` | `{ days }`（`0` = 不自動刪除） | `200 { days, options, purged }`（改短了馬上刪掉已過期的，`purged` 是筆數） | `trash.manage` |

- 不在 `options` 裡 → 422。存在 `settings` 表 key `trash`（`{ "days": 3 }`），沒有就是 3 天。

#### 搜尋參數（`GET /records/search`，規則見 `src/core/query.js`）

| 參數 | 說明 |
|---|---|
| `workflowId`、`status` | 相等 |
| `keyword` | 單號、流程名稱、申請人、表單內容、歷程備註、歸檔編號、歸檔目標，包含即可，不分大小寫 |
| `person` | 申請人或任何處理過的人（`record_history.actor_name`），包含即可 |
| `from`、`to` | 申請日期 `YYYY-MM-DD`，含當天，用機構所在時區 |
| `archive` | 歸檔目標 id；`__any` 已歸檔；`__none` 尚未歸檔；`__expired` 已逾保存期限 |
| `archiveYear` | 歸檔年度（依歸檔時間），歸檔查詢頁的「抽屜」用 |
| `expired` | `true` 時只要已逾保存期限的單 |
| `quota` | `over` 超量申請；`pending`、`approved`、`rejected` 依主管決定篩選 |
| `unitId` | 申請單位 |
| `fields` | JSON 字串，例如 `{"item":"醫療手套(盒)","purpose":"大廳"}`。文字欄位用「包含」，其他欄位用「相等」 |
| `mine` | `1`／`true`：只要我申請的（申請人是我，或由我代填 `filedBy`）。紀錄頁的「🙋 我申請的」、申請頁的「🗂️ 我的申請」用這個 |
| `sort` | `newest`（預設）、`oldest`、`updated`、`archive`（歸檔編號，舊 → 新）、`archived`（歸檔時間，新 → 舊） |
| `page`、`pageSize` | 從 1 開始；`pageSize=0` 代表全部（匯出 CSV 用） |

歸檔查詢頁左側的檔案櫃件數，由 `buildArchiveIndex`（`src/core/query.js`）依「有權限檢視的單據」計算，後端可以用同一個函式。資料量大時，可以改由後端提供 `GET /records/archive-index`，回傳每個歸檔目標每年的件數與逾期件數。

`taskId` 用來指定要處理哪個步驟，因為平行階段可能同時有好幾個步驟。

`canView` 和 `canActTask` 的規則寫在 `src/core/access.js`：
- 依序審核只有目前順位的人能處理。
- 同一步驟中，已核准過的人不能再核准一次。

### 通知（只處理目前登入者自己的通知）

| 方法 | 路徑 | Body | 回應 |
|---|---|---|---|
| GET | `/notifications` | — | `200 Notification[]`（新到舊） |
| POST | `/notifications/read` | `{ ids: string[] }`；`{ ids: null }` 代表全部 | `204` |
| POST | `/notifications/quick` | `{ targets: slot[], message, important? }` | `200 { count, names }`（`names` 最多 30 個） |

📣 **快速通知**（`POST /notifications/quick`，需要 `notify.quick`，預設只有系統管理員，可以在 🔑 功能權限依層級或指定人員給）：直接發通知給選的人、整個單位、某個職稱或所有人（`targets` 跟流程的「誰可以申請」同一種格式）。
- `message` 必填，最多 300 字；`important: true` 會加「【重要】」。
- 不會發給自己；沒有符合的人回 `422`。通知內容「📣 發的人：內容」，`quick: true`、`fromId`。
- 有 `notify.quick` 的人可以讀 `GET /users`（要選人）。

#### 即時更新

前端在網頁開著的時候，每 `LIVE_POLL_MS`（預設 15 秒）重新讀取一次：
- `/auth/me`
- `/workflows`
- `/records`
- `/notifications`

使用者切回分頁時也會立即讀一次。比對出新通知後，前端會跳出提示、播放提示音，視窗在背景時跳出系統通知（透過 service worker `src/sw.js` 的 `showNotification`；手機一定要這樣，而且要 https，見 `docs/security.md`）。後端不需要額外實作即時更新。

**之後可以升級為即時推送（選用）：**
1. 後端提供 Server-Sent Events：`GET /api/events`，回應 `text/event-stream`。只要有和此使用者相關的資料變動，就送出一行 `data: changed`。
2. 前端改 `src/data/api/api-data-source.js` 的 `realtime.subscribe`，註解裡已附寫法。

### 帳號

| 方法 | 路徑 | Body | 回應 | 規則 |
|---|---|---|---|---|
| GET | `/users` | — | `200 User[]`（照組織圖排的順序） | 需要 `user.manage` 或 `workflow.manage`（設定通知人時要選人） |
| PUT | `/users/order` | `{ ids: string[] }` | `200 { count }` | 需要 `user.manage`。組織圖拖曳改人員順序：照 `ids` 排，沒列到的照原本順序排在後面；有不存在的人 404 |
| POST | `/users` | `{ name, account, password, role, title?, unitId?, ext?, temporary?, tempDays? }` | `201 User` | 需要 `user.manage`。帳號重複回 409；密碼雜湊後才寫入 |
| POST | `/users/import` | `{ rows: [{ line?, name, unit?, title?, ext? }], dryRun?, tempDays? }` | `200 { rows: [{ line, name, account, unitName, title, ext, status, error, tempPassword? }], counts, newUnits, newTitles: [{ unit, title }], expiresAt? }` | 需要 `user.manage`；要建新單位／職稱還要 `unit.manage`。`dryRun: true` 只檢查（status：`new`／`skip` 同單位同姓名已經有了／`error`），不寫入；正式送出時建立單位、職稱，再建帳號，每人一組暫時密碼（同 `temporary: true`，`tempDays` 預設 7），回傳 status `created` 和 `tempPassword`（只回這一次）。只讀姓名、單位、職稱：帳號一律系統給（`u001…`，暫時的），角色一律一般人員，新職稱的層級先跟別的單位同名職稱一樣、沒有就最低層（管理員之後在組織圖、人員清單設定）；匯入的人有 `mustChangeAccount: true`：`PATCH /auth/me` 要帶不一樣的 `account`（否則 422），換好就拿掉。可以分批送，已建立的會變 `skip`。☎ 分機（`ext`，選填，最多 20 字）：新的人一起存；已經有的人（同單位同姓名）分機不一樣時 status `ext`，正式送出只更新分機（status `updated`，`counts.updated`），不重建帳號 |
| POST | `/users/temp-passwords` | `{ ids: string[], tempDays? }` | `200 { expiresAt, rows: [{ id, name, account, unitName, title, ext, mustChangeAccount, tempPassword }], skipped: [{ id, name, reason }], urls }` | 需要 `user.manage`。🔑 匯出暫時帳密：還沒登入設定的人（`mustChangePassword`）重新產生一組暫時密碼（只存雜湊、讀不回舊的，所以一定是新的；舊的那組立刻失效、用舊的登入中的會被登出）。一次最多 20 人。`urls`＝給同事的網址（伺服器加的：只開有線就是有線的位址） |
| PATCH | `/users/:id` | `{ name?, title?, unitId?, ext?, role?, active?, password?, temporary?, tempDays? }` | `200 User` | 需要 `user.manage`。不能改自己的角色或停用自己（403）；至少保留一位啟用中的 admin（409）；已刪除的人回 404 |
| DELETE | `/users/:id` | — | `200 { pending }` | 需要 `user.manage`。不能刪除自己（403）；最後一位系統管理員不能刪（409） |

**刪除人員（軟刪除）：** 畫面上以「刪除」取代「停用」。
- 寫入 `deleted = true, active = false, deleted_at`；帳號改成 `<原帳號>#deleted-<時間>`，原帳號名稱釋出可重用。
- 從 `GET /users`、組織圖、選人清單消失；不能登入。歷程、單據上的姓名是快照，照樣保留。
- 同一交易內：從各單位的 `supervisors` 移除；進行中單據的 `unit_supervisors`、`warehouse_managers` 移除此人（沒人可處理的關卡會變成需要代理處理）。
- 回傳 `pending`：刪除前輪到他處理的進行中單據數，畫面提示管理員。

### 角色權限（需要 `user.manage`）

| 方法 | 路徑 | Body | 回應 |
|---|---|---|---|
| GET | `/roles/permissions` | — | `200 { staff: [...], approver: [...], maintenance: [...], admin: [...] }` |
| PUT | `/roles/permissions` | 同上 | `200`，回傳正規化後的表 |

後端要移除未知的權限代碼，`admin` 一律回傳全部權限（參考 `normalizeRolePermissions`）。

### 資料庫管理（需要 `data.manage`）

| 方法 | 路徑 | Body／Query | 回應 | 說明 |
|---|---|---|---|---|
| GET | `/admin/stats` | — | `200 { records, active, completed, rejected, archived, expired, history, notifications, unreadNotifications, users, workflows, archiveTargets, storageBytes, storageLimitBytes, server? }` | 總覽數字；後端多一個 `server: { dataDir, backupDir, source, dbBytes, lastBackup?, lastBackupAt?, freeBytes?, host }`（資料放在哪裡） |
| GET | `/admin/tables/:table` | `?keyword=&sort=&dir=asc｜desc&page=&pageSize=` | `200 Page` | 見下方說明 |
| POST | `/admin/records/:id/amend` | `{ data?, archiveTargetId?, reason }` | `200 WorkflowRecord` | 規則見 `src/core/amend.js` |
| GET | `/admin/backup` | — | `200 { app, schema, exportedAt, tables }` | 完整備份 |
| POST | `/admin/restore` | 備份內容 | `204` | 整份覆蓋。也接受資料檔本身（舊版 `db.json`、自動備份 `db-….json`：`{ "srv.users": "[…]", … }`） |
| GET | `/admin/backups` | — | `200 { folder, items: [{ name, time, reason, size }] }` | 伺服器 `backups/` 裡的自動備份，新的在前（`data.manage`） |
| POST | `/admin/backups/restore` | `{ name }` | `204` | 直接用某一份自動備份還原（`name` 必須是上面列出的檔名，否則 404）；跟 `/admin/restore` 一樣先備份現在的資料、所有人重新登入 |
| POST | `/admin/notifications/purge` | `{ olderThanDays }` | `200 { removed }` | 只刪已讀 |

**`/admin/tables/:table`**：
- `table` 可用的值：`records`、`history`、`users`、`workflows`、`notifications`、`announcements`、`archive_targets`、`units`、`quota_exceptions`、`inventory_items`、`stock_movements`、`rotations`、`sequences`。
- `users` 不可回傳 `password_hash`。

**`/admin/records/:id/amend`**：
- 必須填修正原因，沒有任何變更時回 422。
- 未結案的單不能改歸檔目標，回 409。
- 修正會新增一筆 `AMEND` 歷程，記錄「欄位：舊 → 新｜原因」。

**`/admin/backup`**：備份內容含帳號資料；每次下載都記在稽核紀錄（誰、什麼時候）。

**`/admin/restore`**：
- 先驗證格式、版本，以及是否有管理員。
- 在同一交易內整份覆蓋。
- 覆蓋前伺服器先自動備份目前的資料；**備份不了就不還原**（503 `STORAGE_ERROR`）。
- 畫面上要先看到備份的時間、筆數，再打「還原」兩個字才會送出。

**正式環境的建議：**
- 資料庫本身另外用 `pg_dump` 做排程備份。
- 這裡的備份還原，主要給原型或小型部署使用。

### 協助請求

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| POST | `/support/requests` | `{ topic: 'help'｜'restock', message?, page?, warehouseId?, item?, qty? }` | `201 { sentTo: string[] }` | 已登入 |

- `help`：`message` 必填（最多 300 字），通知所有啟用中的系統管理員。
- `restock`：`warehouseId` 必填，通知該倉庫的管理人員＋系統管理員；通知帶 `link: { view: 'inventory', warehouseId }`，點了直接打開那個倉庫。
- 不會通知送出者自己。

### 用詞設定

畫面與通知上的名稱。只存「改過的」，沒有的 key 用預設（見 `src/domain/terms.js` 的 `TERM_DEFS`）。

| 方法 | 路徑 | Body | 回應 | 權限 |
|---|---|---|---|---|
| GET | `/settings/terms` | — | `200 { [key]: string }` | 已登入（每個人的畫面都要用） |
| PUT | `/settings/terms` | `{ [key]: string }`（整份覆蓋） | `200 { [key]: string }`（整理後） | `settings.manage` |

```jsonc
// 可用的 key：stock.available 剩餘可領、stock.onHand 倉庫實際數量、stock.reserved 已申請未領、stock.minimum 最低庫存、
//             stock.status.ok 充足、stock.status.low 低於最低庫存、stock.status.empty 已無可領、stock.status.short 申請量超過庫存
{ "stock.available": "還可以領", "stock.minimum": "安全存量" }
```

- 後端存之前要整理（同 `normalizeTerms`）：只留已知 key、去頭尾空白、最多 12 字、空白或等於預設的不存。
- 低庫存通知的文字在**產生通知當下**依當時用詞組成；改用詞不會回頭改舊通知。

### 📊 報表（規則見 `src/core/reports.js`）

| 方法 | 路徑 | 回應 | 說明 |
|---|---|---|---|
| GET | `/reports/available` | `200 { all, any }` | `all`：有 `report.view`；`any`：看得到任何一部分（倉庫、自己管的單位、看得到全部單據的業務） |
| GET | `/reports?from=&to=&warehouseId=&unitId=` | `200 { scope, consumption, stock, records }` | 日期 YYYY-MM-DD（含當天）；`unitId=-`＝沒有單位。什麼都看不到 → 403 |

- `consumption`：實際出庫（`OUT`）× 申請單的單位：`{ byUnit[{ unitId, unitName, records, items[{ name, qty, times… }] }], byItem[…], records, lines }`
- `stock`（看得到倉庫才有，不然 `null`）：`{ rows[{ name, warehouseName, stock, reserved, available, safety, status, out90, perMonth, daysLeft, lastIn, onOrder, orderIds, suggest }], counts }`
  - `onOrder`：進行中的 🛒 補貨單上、還沒入庫的數量；`suggest`：建議補多少
- `records`（看得到全部單據的業務才有）：`{ rows[{ workflowId, name, total, PENDING…RETURNED, avgDays }], byUnit, total }`
- 沒有 `report.view` 的人：只算看得到的倉庫的品項、自己管的單位的單

### 🛒 補貨業務（`inventory.direction: "in"`）

流程設定的 `inventory` 多一個 `direction`：`"out"`（預設，領用＝扣庫存）／`"in"`（補貨＝入庫）。
- 掛的那一步（`deduct_task_id`）完成時，每一行寫一筆 `IN` 進出紀錄（帶 `recordId`），單據記 `stockOut: { …, in: true }`。
- 不算已申請未領（`reserved`）、不做單位額度（`quota` 一律關）、送單不檢查剩餘可領；`/quota/check` 的 `stock` 帶 `restock: true`、`blocked: false`。
- 品項不存在或停用：處理步驟擋下；審核／確認步驟不擋，多一步「⚠ 補入庫」給倉庫管理人員。

### 📜 操作紀錄（需要 `audit.view`）

| 方法 | 路徑 | 回應 | 說明 |
|---|---|---|---|
| GET | `/audit?from=&to=` | `200 { items, names, truncated }` | `audit.log` 由新到舊（最多 5000 筆）；`names`：紀錄裡的人、單號、品項、單位…的名稱 |
| GET | `/audit/context?ids=[…]` | `200 { id: 名稱 }` | 只有 `audit.view` 能查 |

每一筆：`{ time, ip, user, method, path, status, detail?, ref? }`；`detail` 只記改了哪些欄位（單位、職稱、角色、啟用、審核決定…），不記密碼與申請內容。白話說明見 `src/core/audit-describe.js`。

### 系統

| 方法 | 路徑 | 回應 | 說明 |
|---|---|---|---|
| POST | `/system/reset` | `204` | 需要 `system.reset`。**只在測試環境開放**，正式環境請回 404。重置前先自動備份，備份不了回 503；畫面上要打「重置」兩個字 |

### 📒 登記表（規則見 `src/domain/registers.js`）

自己設計欄位的紀錄表。登記表：`{ id, name, icon, desc, fields: [{ key, label, type: text|textarea|number|date|time|person|unit|phone|select|check|file|calc, required, options?, hint?, formula?, decimals?, suffix?, agg? }], add_by, view_by, managers, edit_by, own_edit, active, conflict? }`；一列：`{ id, registerId, data, createdBy, createdByName, createdAt, updatedAt?, source?: { recordId, workflowName }, conflict?: true }`。
- ⏱️ `conflict`：時間規則・排班表，格式同流程的 `conflict`（含 📏 `rules`；`same` 可以放 `@by`＝登記的人，不放 `@applicant`；`cross` 的 `source` 不能是自己）。登記、整列修改、直接改一格（改到 `conflict` 用到的欄位時）跟其他列照規則比：「擋下來」的不符合 → 422，`details.fields[date欄位]`＝「⏱️ 時間跟已經有的重疊」或「⚠ 不符合時間規則」，`message` 每一條一行、寫跟哪一列撞；「只提醒」的照樣存，回應多 `warnings: string[]`。匯入時不符合「擋下來」規則的列（跟已經有的、同一批前面的）略過，算在 `conflict`。設定之前就有的、流程歸檔帶進來的、別的表後來才撞到的列不擋，`GET /registers/:id` 在那些列給 `issues: [{ key, type, mode, text, from, ids }]`（有時間重疊的另外標 `conflict: true`；表格、排班表標紅黃，「⚠ 不符合規則 N 筆」只看那些）；有「每天至少幾筆」時多一個 `dayCounts: { "YYYY-MM-DD": n }`（用全部的列算，給排班表標缺人）。↩ 復原（10 分鐘內同一個人把剛搬的列搬回去）只擋時間重疊、而且原本就重疊的那幾列不算，其他規則變成 `warnings`。`GET /registers`、`GET /registers/options` 每個登記表也帶 `conflict`。
- 🧮 `type: "calc"`：`formula`／`decimals`／`suffix` 同流程的計算欄位（只能用排在前面的 `number`、`calc` 欄位；不對 → 422），`required` 一律 false。值由後端算：登記、修改、匯入、流程歸檔時存起來；`GET /registers/:id` 的列一律照現在的公式重算（改公式後舊的列也對）。送來的值忽略。
- 📊 `agg: "sum"｜"avg"｜"none"`（`number`、`calc` 才有；預設 `sum`，存的時候 `sum` 不寫）：表格最下面那一列的統計（`regTotals`）。匯出（`registerSheet`）多一個 `footer` 列：第一個不是數字的欄寫「合計（共 N 筆）」、數字欄是總和（數字）或「平均 X」；`importPlan` 遇到含「合計（共 N 筆）」的列會略過。

`register.manage` 可以新增登記表、管理全部；`managers` 管這一個；`add_by` 可以登記（預設所有人）；`view_by` 看全部的列（自己登記的一定看得到）；`edit_by` 可以修改全部的列（也看得到全部；刪除別人的列還是只有管理的人）；`own_edit`（預設 true）登記的人可以改、刪自己登記的，false＝登記後只有管理的人和 `edit_by` 能改。

| 方法 | 路徑 | 回應 | 說明 |
|---|---|---|---|
| GET | `/registers` | `{ canCreate, registers: [{ …, canManage, canEditAll, canEditOwn, canViewAll, canAdd, count, missing, lastAt }] }` | 看得到的登記表；`?all=1` 含已停用 |
| GET | `/registers/options` | `[{ id, name, icon, active, fields }]` | 需要 `workflow.manage`（流程設定 → 🗄️ 歸檔選用） |
| GET | `/registers/:id` | `{ register, rows, usedBy, files? }` | 列：新的在上面，`mine`、`canEdit`、`canRemove`（這個人能不能改、刪這一列）、`missing`（待補的必填）；管理的人另外拿到 `add_by／view_by／managers／edit_by／own_edit`、哪些流程歸檔時會登記；`files: { folder, sep, error, pending }`＝💽 存成檔案打開時電子檔的資料夾（檔案在 `登記表/<名稱>.xlsx`） |
| POST | `/registers` | 登記表 | 需要 `register.manage`；`places: [地點…]`＝紙本放哪（空的＝💾 只做電子），最多 5 個、每個 40 字；`sort: { key: 欄位key｜@createdAt｜@by, dir: asc｜desc }`＝預設排序（null＝新登記的在上面），存成的 Excel 也照這個排 |
| PUT | `/registers/:id` | 登記表 | 管理這個登記表的人；欄位的 `key` 不變，改名不影響舊資料 |
| DELETE | `/registers/:id` | `{ id, name, usedBy }` | 放到已刪除（保留天數內可以恢復）；流程歸檔時就不再登記 |
| GET | `/registers/deleted` · POST `/registers/:id/restore` · POST `/registers/:id/purge` | | 需要 `register.manage`；永久刪除連同每一列 |
| POST | `/registers/:id/import` | `{ added: [id…], dup, bad, conflict }` | ⬆ 匯入：`{ rows: [{ 欄位key: 值 }…], fileName }`，一次最多 2000 筆；有問題的、和已經有的一模一樣的、⏱️ 時間重疊的略過（畫面上先用 `importPlan` 預覽） |
| POST | `/registers/:id/rows/remove` | `{ removed }` | `{ ids }` 一次刪好幾列（匯入後 ↩ 復原）；自己登記的（`own_edit` 關掉時只有 10 分鐘內的），管理者可以刪任何一列 |
| POST | `/registers/:id/rows` | 那一列 | `{ 欄位key: 值 }`；必填、數字、日期（YYYY-MM-DD）、時間（HH:MM）、選項不對 → 422，`details.fields` 標出哪一格 |
| PUT | `/register-rows/:id` | 那一列 | 整列一起改：管理者、`edit_by`、登記的人（`own_edit` 打開時） |
| PATCH | `/register-rows/:id` | 那一列＋`before`、`key`（用 `set` 的是 `before: { 欄位: 舊值 }`、`keys`） | ✏️ 直接改一格 `{ key, value, allowEmpty? }`，或一次改好幾格 `{ set: { 欄位: 值… }, allowEmpty? }`（🗓️ 排班表拖到別格：日期＋結束日期＋值班人員一起改、一起檢查重疊）：權限同上；只檢查這幾格（其他格照舊，待補的列也能先改）；附件、計算欄位 422；日期要是真的有的那天（2026-02-30 → 422）；`allowEmpty`＝↩ 復原時可以改回空白。⏱️ 改到時間的欄位、改之前就跟別的列重疊：同一個人 10 分鐘內 `allowEmpty` 改回原本的值時，跟那幾列的重疊不擋（復原回原狀；只記在記憶體） |
| DELETE | `/register-rows/:id` · POST `/register-rows/:id/restore` | | 刪除（↩ 復原）：管理者、登記的人（`own_edit` 打開時）；過了保留天數自動永久刪除 |

**流程歸檔時同時登記**：流程的 `archive.register_id`、`archive.register_map: { 登記表欄位key: 來源 }`；來源是流程欄位的 key，或 `@id`（單號）`@workflow` `@applicant` `@unit` `@createdAt` `@archivedAt` `@archiveNo` `@status` `@note`（最後的處理備註）`@handler`（最後處理的人）；沒設定的欄位照名稱自動對應。單據歸檔的同一個交易裡寫入一列（`source.recordId`＝單號），必填沒帶到也照樣登記並標「待補」。

### 📎 附件（規則見 `src/domain/attachments.js`）

| 方法 | 路徑 | 內容 | 說明 |
|---|---|---|---|
| POST | `/files` | 檔案本身（`Content-Type: application/octet-stream`；`X-File-Name`＝URL 編碼的檔名、`X-File-Type`＝MIME） | 登入即可；每個最多 10 MB；回傳 `{ id, name, size, type }`（`id`＝`fl_` + 24 個 16 進位字） |
| GET | `/files/:id` | | 上傳的人、看得到含這個附件的單據或登記表列的人；一般圖片和 PDF `inline`，其他一律 `attachment` + `application/octet-stream` |

附件欄位（流程 `type: "file"`、`maxFiles` 1–5、`fill_at` 空白＝申請時附，或某一步附；畫面上在 🗄️ 歸檔設定；登記表 `type: "file"`；`register_map` 的附件欄位可以填單據的附件欄位 key，或 `@files`＝全部附件，沒設定時自動用 `@files`）的值＝`[{ id, name, size, type }]`。送單、途中填、資料修正、登記／修改一列時，**新加的 id 必須是自己上傳的**（原本就在這筆資料裡的可以留著），檔名、大小以上傳時記錄的為準。匯入登記表不帶附件。檔案存在 `DATA_DIR/files/<id>`，資料（`files` 表：`uploaderId`、檔名、大小）在一般備份裡。

### 🔀 條件分支（寫在箭頭上）、⏰ 逾時、🧮 自動計算

- 箭頭的條件：`stage.when`（進到這個階段的箭頭）、`task.when`（同一階段分岔到這一步的箭頭），格式 `[{ field, op, value }]`，全部符合才走。
  - **或**：`when` 裡的一項可以是 `{ any: [規則, 規則…] }`＝其中一個符合就算（只有一層，`any` 裡不能再有 `any`，至少 2 條；存檔時只剩 1 條的攤平），跟其他項「而且」。`leafRules(when)` 攤平成一條一條、`mapRules` 逐條改。
  - **跟別的東西比**：`{ field, op, ref, add? }`，`ref`＝欄位 key｜`'@today'`（今天；時間欄位＝現在幾點）｜`'@applicant'`（申請人的名字，人員欄位用）；`add`＝日期加幾天（可以負）／數字加多少。比的那一欄沒填＝不符合。例：`{ field: 'end', op: 'before', ref: 'start' }`、`{ field: 'start', op: 'before', ref: '@today', add: 3 }`（要提前 3 天申請）。`ref` 跟 `value` 只能有一個。
  - `field`＝欄位 key、`_unit`（申請人的單位，`value`＝單位 id）、`@task:<步驟代碼>`（前面階段某一步的結果），或：
    - `_who`（`op: 'is'|'not'`，`value`＝對象 slot 清單：`user:<id>`、`title:<職稱>`、`unit:<id>`…，同審核人的寫法）＝申請人是誰；建立單據時算好記在 `record.whoHits[whoSig(rule)]`（之後改組織圖不影響這張單）。
    - `_now`＝走到箭頭時的時間：`op: 'weekday'`（`value: [0..6]`，0＝日）、`'before'|'after'`（`value: 'HH:MM'`）。
  - 🚦 送出時檢查：
    - `@time:<type>`（`op: "hit"`，參數寫在條件上）：`overlap`（`n` 同一時間最多幾筆）、`count`（`n`、`per: day|week|month`，預設 month）、`hours`（`n`、`per`，預設 week；要有 `start`、`end`）、`rest`（`n` 小時；要有 `start`）、`streak`（`n` 天）、`cross`（`source: "reg:<id>"｜"wf:<id>"`，不能是自己；存檔時另存 `name`＝那個表的名字，給看不到那個表的人顯示）。要先開 `conflict`（`enabled`＋`date`），否則 422。範圍同登記表的 `rules`。
    - `@quota`（`op: "over"`）＝超過單位上限；要先開 `quota.enabled`，否則 422。
    - `@dup`（`op: "hit"`）＝🧾 重複：`{ keys: [欄位 key…], source: ''｜'reg:<id>'｜'wf:<id>' }`。`keys` 全部一樣才算（例如車牌＋日期；文字去空白、不分大小寫），有一欄沒填就不算。`''`＝這個業務自己的單；`reg:`＝登記表的列；`wf:`＝別的流程的單，別的表照**欄位名稱**對欄位（對不到 → 不比）。只算 `PENDING`／`IN_PROGRESS`／`COMPLETED`／`RETURNED`（駁回、撤回、作廢的不算），補正重送不跟自己比。`keys` 最多 4 個，只能是文字、下拉、日期、時間、人員、單位、電話、數字欄位（`DUP_TYPES`），不能是途中才填的（422）；`source` 寫自己＝`''`，存檔時另存 `name`（那個表的名字）；送出時那個表不見了＝不比。
    - `@sum`（`op: "hit"`）＝➕ 累計超過：`{ key: 數字欄位（申請時填的，不能是品項清單）, n: 上限（≥ 0）, per: 'day'|'week'|'month'|'year'（預設 month）, same: '@applicant'|'@unit'|''（預設 @applicant） }`；這一期（今天／這週一起（週一開始）／這個月／今年）同一個人（單位、全部）還有效的單加上這一張，`> n` 才算。
    - 送出時算一次：`record.timeHits = { [checkSig(rule)]: "說明" }`（時間規則＝`"<type>:<n>:<per>:<source>"`（`timeSig`）、重複＝`"dup:<keys+>:<source>"`、累計＝`"sum:<key>:<n>:<per>:<same>"`），`record.quota.over`；條件照這兩個判斷。`record.ruleWarnings`＝`timeHits` 的說明（沒有駁回、照樣送出的，給審核的人看）。
  - 🚫 `REJECT` 步驟 `{ id, type: "REJECT", label, reject_notify? }`：沒有負責的人；一定要有條件（`stage.when` 或 `task.when`），不然 422「駁回前面要有條件…」。只有 `REJECT` 的階段、或分岔都是 `REJECT` 的，不符合就直接往下走（不用 `else`）。
    - 走到時：`tasks[id].status = 'rejected'`、`record.status = 'REJECTED'`、`record.autoRejected = { taskId, label, reason }`（`reason`＝`reject_notify`＋符合的條件；數字欄位寫成限制的說法 `limitReason`：「「天數」最多 14 天（這次 15 天）」；同一階段其他的駁回分岔也符合 → 原因接在後面，一次講完），歷程 `action: 'reject', auto: true`，通知申請人；`include_rejected` 時歸檔。
    - 在 `POST /records`（或補正重送）時就走到（前面只有通知、紀錄歸檔、駁回）＝**不建單**：422 `message: "🚫 不能送出：<原因>"`，`details: { autoReject: true, time?: true, [日期欄位]: 說明 }`（同一階段好幾條都符合時，每一條用到的欄位都標）。
    - 填單畫面先講（`sendLimits(stages, fields)`，`src/domain/conditions.js`）：送出時就會擋的、只看申請內容的數字條件 → `[{ key, text: '最多 14 天', when, cond }]`，欄位下面寫「📏 最多 14 天（不然送不出去）」，填超過當場用 `whenMet(when, { data })` 判斷、紅字提醒。時間規則、單位上限、步驟結果送出時才算，不列。
    - 時間重疊的開頭（`overlapHead(conflict)`，`src/domain/conflicts.js`）：`same` 只有 `@applicant`＝「⏱️ 跟自己已經申請的時間重疊」、只有 `@by`＝「⏱️ 跟自己已經登記的時間重疊」，其他「⏱️ 時間跟已經有的重疊」。
    - 💬 流程精靈選了好幾條「什麼情況不能送出」：放在同一個階段，一條一個 `REJECT` 分岔（`task.when`）；只有一條時照舊寫在箭頭上（`stage.when`）。
    - 駁回往哪裡走（`rejectExit(stages, si, taskId)`，`src/domain/conditions.js`）：後面有階段／步驟寫 `@task:<taskId> rejected`（或同一組的「否則」接得到駁回，`elseRoutesReject`）→ `{ si, task? }`；沒有 → `null`＝駁回就結束（`REJECTED`）。引擎的「駁回後還要不要繼續」（`laterRoutesReject`）和畫面上的「↳ 駁回 → ⛔ 流程結束／往第 N 階段」都用它。`endsOnReject(stages, si, task)`：`REJECT` 一定結束；`APPROVE` 沒人接駁回才結束。`groupOnlyReject(stages, group)`：這一組（`stageGroups`）都只有駁回 → 後面的箭頭標「↪ 沒被駁回」。
    - 畫面一律畫成「… → ⛔ 流程結束」（`UI.flowEnd(text)`），只有不符合／沒被駁回才接下一步；🌳 樹狀圖裡只有駁回的分岔不接回主線。
  - `op`：數字 `gt gte lt lte eq ne`；下拉／單位 `eq ne`；是／否 `on off`；文字 `has starts eq ne filled empty fmtbad`（`fmtbad`＝格式不對，`value`＝`digits`｜`mobile`｜`phone`｜`email`｜`twid`（身分證，驗檢查碼）｜`ban`（統編，驗檢查碼），`TEXT_FORMATS`；沒填不算）；人員 `self notself`＋文字的；日期 `before after same`（`value`＝日期或 `ref`）`weekday filled empty`；時間 `before after filled empty`；附件 `filled empty`；步驟結果：審核 `approved rejected timeout skipped`、確認 `ok problem timeout skipped`、處理 `done failed timeout skipped`（`failed`＝🚧 無法處理）、🧩 開另一張單 `done rejected skipped`、通知／紀錄歸檔 `done skipped`。
  - 不符合 → `tasks[id] = { status: 'done', skipped: true }`，歷程 `action: 'skip'`。
  - 有箭頭寫 `@task:X rejected`：X 駁回時 `tasks[X].result = 'rejected'`、`record.rejected = { taskId, label }`，流程繼續；沒寫 X 駁回的步驟都略過，走完 `status = 'REJECTED'`（`include_rejected` 時歸檔）。
  - 存檔時擋：只能用前面階段的結果、值不對、單位不在、條件欄位要到同一或之後的階段才填、扣庫存那一步前面的箭頭有條件。
- 💬 流程精靈每一步的「需要額外填寫資料？／只在某些情況才需要？／需要期限？」（`ans.extras`，規則見 `src/domain/workflow-wizard.js`；只在最後整個流程點進那一格時出現）：`{ appr|condWho|exec|confirm: { fill?: [{ label, type, required }], when?: { label, op, value? }, deadline?: { days, act } } }`（`appr`＝第一位審核、`condWho`＝多一關、`exec`＝處理、`confirm`＝確認；`EXTRA_KINDS`（`ask`＝白話問句）、`extraKinds(key, ans)`：多一關、沒有能當條件的欄位時沒有 `when`；確認的 `act` 只有 `remind`／`pass`，`extraDeadlineActs`）。
  - `buildWizardDraft` 套上去：`fill` → 新增欄位（`fill_at`＝那一步的 id；名字跟別的欄位一樣時接數字，`天數2`），申請人的表單不顯示；`when` → 那一步的階段 `when: [rule]`＋`else: 'skip'`；`deadline` → 那一步自己的 `timeout`（`days: 0`＝不設期限，蓋掉最後一題的處理期限）。步驟帶不列舉的 `wizKey`，點進那一格時用它找到是哪一步。
  - `pruneAnswers` 會拿掉欄位不見了的 `when`；書籤名字不能空、不能跟 `usedLabels(ans)` 重複。
- 💬 流程精靈最後的整個流程：🎯 點一格改那一格（`src/domain/workflow-wizard.js`）
  - `blockTarget(draft, si, ti, ans)`：那一步是哪一格（`wizKey`＝`appr`／`condWho`／`exec`／`confirm`／`rejects`／`quota`（超量審核）／`notify`（通知申請人結果）；模板的、在流程上加的＝`task:<id>`）；另外 `form`、`archive`。`blockAt`、`blockName` 找位置、名字。
  - 點了＝放大那一格：上面「從哪來」（前一格走完怎麼說；前一格是 🚫 不能送出／會被駁回的，用 `describeWhenNot`（`src/domain/conditions.js`：「「天數」沒有超過 14 天」「沒有 ⏱️ 同一個人時間重疊」「「假別」不是「病假」」）講哪些情況沒發生、所以沒擋下來；前一格有條件會跳過時多一條「或是」）、下面「下一步」是誰、駁回／跳過往哪裡；旁邊是那一步的「需要…？」。改完回到這一格（`focus` 留著），「↩ 回到整個流程」才回去、標「✓ 剛改好」；那一格不見了（改成不用）自動回整個流程。
  - `blockMenu(target, ans, draft, { warehouses, templates })` → `{ name, groups: [{ title, items: [{ label, act }] }] }`（不含「需要…？」：在那一格旁邊）；`act`：`{ edit: 題目 }`（回到那一題，改完回到這一格）、`{ rejects: true }`、`{ drop: target }`、`{ quotaReject: true }`、`{ open: 方塊種類, at? }`（`wizFinish('open', { kind, at })` 打開方塊後接著打開那一個），`mark`＝改完標哪一格。
  - `dropBlock(ans, target)`：把那一格的回答改成「不用」（審核、多一關、處理、確認、通知、不能送出），回傳說明；畫面上可以 ↩ 復原（還原整份回答）。
- 💬 聊天在流程上直接改（`src/domain/wizard-ops.js`）：方塊能做的，聊天都能做
  - 回答組出草稿（`buildWizardDraft`）後，依序套用 `ans.ops`（`applyOps(draft, ops, env)` → `{ ok: boolean[] }`，最後 `tidyDraft`：不符合時怎麼走沒決定的設成跳過、用了 ⏱️ 時間條件但沒設時間的猜一下、扣庫存的那一步不見了改掛最後一個沒條件的步驟、摘要欄位對不上的拿掉）。改前面的回答會重組再套；套不上的（那一步不見了）`ok[i] = false`，畫面提醒、可以拿掉。
  - 代碼固定：精靈組草稿時步驟代碼＝`w<salt><appr|condWho|exec|confirm|notify|rj0…>`、模板的步驟＝`w<salt>t<n>`、欄位 key＝`f<salt><名稱的雜湊>`（`ans.salt`），新加的步驟、欄位的代碼在開始問時就決定（`op.id`、`op.fk`），所以重組後 op 還找得到。`blockTarget` 沒有 `wizKey` 的步驟＝`task:<id>`。
  - op：`{ k, t: 步驟 id｜'form'｜'archive', id, fk, ...回答 }`。`OPS[k]` 有 `title`（選單上的字）、`next(d, x, env, at)`（還要問什麼：`{ key, type: 'choice'|'multi'|'people'|'text'|'number', ask, hint?, options?|groups?, special?, units?, min?, max?, unit?, suggest?, value?, none? }`，問完 `null`）、`apply`、`done`（改好怎麼說）。`opNext(draft, op, env)`、`opDone`、`opMenu(draft, t, env)`（那一格可以用聊天改的，依分類）。
  - 步驟：`who`、`mode`、`label`、`text`（各種按鈕和通知文字）、`note`（辦好一定要寫說明）、`fill`（加／拿掉這一步要填的）、`when`（好幾個「而且」；不符合 `skip`／改做別的＝「否則」／`reject`）、`branch`（同一階段加一條有條件的路；原本的變成「否則」或照常）、`add`（`where: after|before|parallel`，種類：審核、處理、確認、通知、登記、駁回、🧩 開單、📅 定時收單（問 `nper`、`nday`、`ntime`（`17:00`、`下午5點` 都可以，`parseClock`）、`npick: 'yes'|'no'`＝後面接「通知來領」））、`batch`（📅 改收單時間：`per`、`day`、`time`）、`who` 在收單步驟＝另外要收到總表的人（可以空）、`onReject`（後面加一個 `@task:<id> rejected` 的階段）、`rejectAfter`、`timeout`（好幾段、天／小時、`set_by`）、`move`、`drop`（連同這一步要填的欄位、用到它結果的條件）、`deduct`、`wait`、`problem`、`reply`（通知改成要回覆；「通知倉庫」→「倉庫回覆」）、`register`、`regMap`（登記表的欄 → 來源：`register_map[欄] = 欄位 key｜@申請人等｜'-' 不帶入`，`auto` 拿掉＝自動對應）、`ping`（`notify_assignee`）、`need`（同一階段 N 個完成就往下：`n`＝0 都完成／1 其中一個／2…）、`canFail`（🚧 無法處理：`how: 'end'|'task'|'off'`、`text`；`task`＝後面加一個 `when: [{ field: '@task:<id>', op: 'failed' }]`、`else: 'skip'` 的階段，接著問那一步）、`sub`（🧩：`wf`、`wait`、`m_<那邊的 key>`＝對應）、`insert`（📐 插入一整段：`src: 'tpl:<id>'|'wf:<id>'`，`where: after|before`；用 `insertTemplate`，新步驟代碼＝`<op.id>i<n>`、新欄位＝`<op.fk>i<n>`，原本的步驟物件留著；名稱一樣種類不同的欄位自動加 2、3…）。精靈開頭答了「處理期限」時草稿帶 `wizDeadline`（不會存），`add`／`branch`／`onReject` 新加的審核、處理一起套用。
  - 申請表：`fieldAdd`（任何種類；🧮 `askFormula` 照講的順序算，前面有加減、接著乘除時自動加括號）、`fieldEdit`、`fieldDrop`、`fieldMove`、`startBy`、`viewers`、`summary`、`meta`、`reject`（送出時就擋：好幾個條件同時符合）、`time`（`conflict`：日期、結束日期、幾點、跟誰比、👥 每天至少幾筆）、`stock`（領用／補貨、好幾個倉庫，沒有品項欄位幫你加）、`quota`。結案：`archive`（歸檔到哪裡、駁回的也歸檔、通知誰、同時登記到登記表）、`regMap`、`insert`（插在歸檔前面）。`env`：`units`、`warehouses`、`registers`（含 `fields`）、`archives`、`sources`、`templates`／`flows`（`{ v, name, label, sub, flow }`）、`unitName`、`who`。
  - 條件一題一題問：`askRules(d, x, ruleSources(d, si), env)`（`r0f` 看什麼 → `r0o` 怎樣 → `r0v` 值（`'='`＝跟別的比，再問 `r0ref`、`r0add`）；時間條件問 `r0n`、`r0per`、`r0src`；🧾 重複問 `r0keys`、`r0src`；➕ 累計問 `r0key`、`r0n`、`r0per`、`r0same`；🙋 申請人是誰問 `r0w`；`r0more: 'and'|'or'|'done'`，連續的 `or` 合成一組 `{ any }`）。題目 `input: 'date'|'time'` 時輸入框換成日期、時間。新加的步驟種類有 `SUBFLOW`（問開哪個流程、等不等、那邊必填的從哪裡帶）、`BATCH`（問多久一次、星期幾／幾號、幾點、要不要通知來領）。重放舊的回答時新加的題目略過（`_done`）。`ruleSources(d, si)`＝第 si 個階段之前就有的：前面階段步驟的結果、申請時（或前面階段）填的欄位、申請人的單位、⏱️ 時間、📊 上限。
  - 畫面：「要改哪裡？」的選單常用的直接列，其他收在「⚙️ 進階選項」；同一階段好幾步畫成一個框（🤝 同時進行／🔀 依情況走）；點進那一格旁邊的「需要…？」：精靈問過的審核、多一關、處理、確認用簡單的設定（`ans.extras`，有「⚙️ 更多」接到 op），其他步驟直接用 op。
- ↪ 否則（排外）：有條件的地方都要決定不符合時怎麼走，否則存檔（上線）422「…請設定不符合時怎麼走」；草稿可以存。
  - 階段：`stage.otherwise: true`＝接在有條件（或也是 otherwise）的階段後面，同一組（`branchStart` 往前找到第一個不是 otherwise 的階段）前面都沒走才走；自己也可以有 `when`（否則如果）。`stage.else: 'skip'`＝不符合就直接往下走（只在有 `when` 時保留）。
  - 同一階段的分岔：`task.otherwise: true`＝同一階段有條件（`task.when`）的步驟都沒走才做（不能自己再有 `when`）；`stage.branch_else: 'skip'`＝都不符合就都不做。
  - 「否則」沒走時略過，備註「上面的條件符合，不走「否則」這條，略過這一步」。
  - 同一組的條件寫了 `@task:X approved|ok|done` 時，X 駁回會走「否則」（和寫 `@task:X rejected` 一樣：`record.rejected`，走完 `REJECTED`）。
  - 扣庫存的步驟不能在「否則」的階段或步驟上。規則見 `src/domain/conditions.js`（`stageElse`、`taskElse`、`openElses`、`elseRoutesReject`）。
- 逾時：審核／處理／確認可以有 `timeout: { after, unit: 'hour'|'day', action: 'remind'|'notify'|'reassign'|'pass'|'reject', targets?, deputy? }`（`reject` 只有審核）。從那一步開始等的時間（`tasks[id].since`）算，到期處理一次（`tasks[id].timedOut = true`，歷程 `action: 'timeout'`；自動通過記成 approve／execute／confirm，`actorId: 'system'`）。每個請求順便檢查（最多一分鐘一次），伺服器另外每小時檢查。
  - `reassign`（轉給別人處理）：`deputy`（預設 `true`）＝先轉給現在負責的人正在代理期間的職務代理人；沒有就轉給 `targets`（同審核人的寫法）；`deputy` 和 `targets` 至少要有一個。結果記在 `tasks[id].override = [userId…]`：之後只有這些人（和他們的代理人、`record.proxy_act`）能處理，原本的人 403；歷程 `names`＝轉給誰；新的人收到通知，原本的人收到「已轉給某某」。都找不到人就改成提醒。有人核准後 `override` 清掉（依序審核輪到下一位時照原本排的）。
  - **好幾段**：`timeout.then = [{ after, unit, action, targets?, deputy? }, …]`＝第 2 段以後（最多共 5 段），每一段都從 `since` 算、要一段比一段晚（否則 422）。`pass`／`reject` 會結束這一步，只能放最後一段（422）。
    - 到期依序處理，每一段一次：`tasks[id].timeoutLevel`＝已經處理到第幾段（舊單據沒有這個欄位：`timedOut` 當 1）；`timedOut` 在第一段時就設 `true`（條件「逾時了」照舊）。伺服器停了一陣子、好幾段同時到期，也依序處理（前一段自動通過了，後面的就不做）。
    - 第 2 段以後的歷程 `level: N`，備註寫「7 天還沒審核 → …」。
    - `set_by` 定的是第 1 段；後面幾段挪一樣多（3／7／14 天，定 5 天 → 5／9／16 天；`off`＝都沒有）。規則見 `src/domain/conditions.js`（`timeoutPlan`、`timeoutDone`）。
  - `targets` 可以用 `assignee_supervisor`（只用在逾時）＝**負責這一步的人的主管**：依當時負責的人（含逾時轉過去的人）各自的單位找主管，他自己是主管就往上一個單位；不含負責的人自己。`notify` 一個人都找不到時，改成再提醒負責的人。
  - `timeout.set_by: <步驟代碼>`＝期限由前面階段那一步（審核／處理／確認）的人定，`after`／`unit` 是預設值；不是前面階段的這種步驟 → 存流程 422。那個人 `POST /records/:id/actions` 時可以帶 `deadlines: { <這一步代碼>: { after, unit } | { off: true } }`（範圍：小時 1–720、天 1–90，超過 422 `details: 'deadline:<代碼>'`）。記在 `record.deadlines[代碼] = { after, unit, byId, byName, time }`（或 `{ off: true, … }`＝不設期限），歷程那一筆有 `deadlines: [{ taskId, label, text }]`。沒帶就用預設值。
  - 每一段可以有 `text`（`remind`／`notify`／`reassign`，≤ 100 字 `TIMEOUT_TEXT_MAX`）＝自己寫的通知內容，可以放變數（同 `notify_text`，用錯的變數 422）；沒有就用預設的「…已經 N 天沒有處理」。
- **其中一個（N 個）完成就往下**：`stage.need: N`（1 ≤ N < 這一階段審核／處理／確認／🧩 的數目，`NEED_TYPES`；其他值存檔時拿掉＝都完成才往下，`needOf(stage)`）。完成（核准、辦好、確認、那張辦完；被條件略過的不算）的數到 N → 其他還在 `active` 的改成 `{ status: 'done', skipped: true, enough: true }`、歷程 `action: 'skip'`（note「「X」已經完成（這一關其中一個完成就好），不用做了」），事件 `skip`。駁回照駁回（`@task:X rejected` 有路就走，沒有就結束）。
- **👤 交給表單裡填的人**：對象 slot `field:<欄位 key>`（人員欄位），審核人、處理人、通知對象、`problem_notify`、逾時 `targets`、歸檔 `notify` 都可以用（`fieldSlotKeys(flow)`）。建立單據時（途中才填的：填好那一刻）照名字找系統裡的人記在 `record.fieldPeople[key] = userId`：找不到 422「要填系統裡的人」、同名好幾位 422「有好幾位叫…」（只在那個欄位被當成對象時才檢查）。途中才填的欄位只能給那一步之後的步驟用（422）。畫面上寫「👤「職務代理人」填的人」（`fieldNames(fields)`）。
- **🚧 無法處理**：處理（`EXECUTE`）步驟 `can_fail: true`、`fail_text?`（按鈕的字，≤ 10 字，預設「無法處理」）。`POST /records/:id/actions` 的 `decision: 'fail'`（`note` 必填，沒開 `can_fail` 422）：`tasks[id].result = 'failed'`、歷程 `action: 'fail'`（`failText`），通知申請人「「X」無法處理：原因」，事件 `fail`。
  - 後面有 `@task:<id> failed` 的路（或 `@task:<id> done` 的「否則」，`rejectExit(stages, si, id, 'failed')`）：這一步 `status: 'done'`、`result: 'failed'`，照條件往下走（`failed` 符合、`done` 不符合；沒條件的步驟照常），不設 `record.rejected`。
  - 沒有：`status = 'REJECTED'`、`record.failed = { taskId, label, text, note }`；`include_rejected` 時歸檔。
- **🧩 開另一張單**（`SUBFLOW`，規則見 `src/domain/subflow.js`）：`{ id, type: 'SUBFLOW', label, workflow_id, field_map: { 那邊的欄位 key: 這邊的欄位 key｜'@id'（單號）｜'@applicant'（申請人名字） }, wait: true|false }`。沒有負責的人。
  - 存檔時 422：沒選流程、選自己、流程不在；`field_map` 只留那邊能帶的欄位（不是計算、不是途中才填，`subflowTargets`）和這邊申請時填的欄位；那邊必填的欄位沒對到（`subflowMissing`）。
  - 走到時引擎發事件 `{ type: 'spawn', recordId, taskId, workflowId, data, label }`，`tasks[id].spawning = true`；資料層用申請人的名義 `submitRecord(…, { parent: { id, taskId, name } })` 開單（照那個流程的規則：必填、上限、🚦 送出時檢查都算；不檢查「誰可以申請」），再 `engine.childSpawned(rec, taskId, child, error)`：
    - 開好：`tasks[id].child = { id, workflowId, name }`、歷程 `action: 'spawn'`（note「開了一張「X」ID，等它辦完」、`child`）；`wait: false` 直接完成往下。
    - 開不成（必填沒帶、被 🚫 擋下來…）：歷程 `spawn`（note「沒辦法開單：原因」），這一步算被駁回（`result: 'rejected'`）。
  - 開出來的單 `record.parent = { id, taskId, name }`（補正重送照留）；那張結束（`COMPLETED`／`REJECTED`／`WITHDRAWN`／`VOIDED`，`SUBFLOW_ENDED`）時資料層呼叫 `engine.childDone(parentRec, child)`：完成 → 這一步完成往下（歷程 `subdone`）；其他 → 歷程 `subfail`，這一步 `result: 'rejected'`（有 `@task:<id> rejected` 的路就走，沒有就整張 `REJECTED`）。
  - 防止繞圈：往上的 `parent` 超過 5 層、或同一個流程已經在上面 → 開不成。條件 op：`done`（開好了／辦完了）`rejected` `skipped`。
- **📅 定時收單**（`BATCH`，規則見 `src/domain/batch.js`）：`{ id, type: 'BATCH', label, schedule: { per: 'day'|'week'|'month', day?, time: 'HH:MM' }, notify: slot[] }`。`week` 的 `day`＝星期幾（0＝日）；`month` 的 `day`＝1–31（那個月沒有就用最後一天）。沒有負責的人（`access` 不算任何人的待辦）。`notify`：另外要收到這批總表的人（人、職稱、單位、有庫存連動時 `warehouse_managers`；不能用主管、申請人、欄位）。
  - 存檔時 422：`per` 不對、`time` 不是 `HH:MM`、`day` 超出範圍（`cleanSchedule`）。預設 `{ per: 'week', day: 2, time: '17:00' }`。
  - 走到時引擎設 `tasks[id].cutoff`＝`nextCutoff(schedule, now)`（之後的第一個，ISO）、`tasks[id].batch`＝`<taskId>@<cutoff>`（這一批的代碼），歷程 `wait`（note「📅 等收單：…」），事件 `wait`。不用 `waitUntil`。
  - 收單：`sweepTimeouts` 裡的 `sweepBatches`（每個請求最多一分鐘一次；伺服器的 `tick` 回傳 `nextAt`＝下一次收單時間，`server.py` 到時候多等 5 秒就再叫一次，最少 30 秒、最多 `WF_TICK_SECONDS`）。同一個流程、同一步、同一個 `cutoff`＝同一批，資料層 `releaseGroup` 一張一張呼叫 `engine.releaseBatch(rec, taskId, { count, early })`：這一步 `done`、`released`、`count`，歷程 `action: 'batch'`，`advance`。
  - 通知合併：引擎的通知帶 `step`（步驟名，存之前拿掉）；申請人自己的單照舊；其他人同一批有 2 則以上合成一則 `{ recordId: '', link: { view: 'batch', workflowId, key }, cat?: 'todo', text: '【流程】📅 12/22（二）17:00 收單，這一批 N 張：輪到你「發放」N 張｜品項合計：…（點這裡看這一批的總表）' }`；`notify` 的人另外一則（已經收到的不重複）。
  - 條件 op：`done` `skipped`。不能是扣庫存的步驟。
- 🧮 自動計算欄位：`{ key, label, type: 'calc', formula: string[], decimals: 0–4, suffix? }`，`formula` 是一串 token：`'{欄位key}'`、`+ - * / ( )`、數字。只能用排在前面的 `stepper`、`itemlist`（總數量）、`calc` 欄位；公式不完整、用到不存在或後面的欄位 → 存流程 422。沒有 `required`、`fill_at`。
  - 值由後端算（`applyCalcs`，送單、補正重送、途中填寫之後都重算），送來的值一律忽略；缺值或除以 0＝不存（空白）。四捨五入到 `decimals` 位。
  - 條件裡當數字用（`gt gte lt lte eq ne`）。條件欄位是計算欄位時，以它用到的欄位裡最晚填的那個判斷「要到同一或之後的階段才填」。
  - 規則見 `src/domain/calc.js`。
- 規則見 `src/domain/conditions.js`、`src/core/engine.js`（`checkTimeouts`）。

### 🔗 資料關聯（規則見 `src/domain/relations.js`）

| 方法 | 路徑 | 回應 | 說明 |
|---|---|---|---|
| GET | `/relations` | `{ canManage, groups, dismissed, warehouses, items, units, assets }` | 看得到的倉庫品項（含剩餘可領、實際數量、已申請未領、最低庫存、本月進出）和看得到的財產；都沒有 → 403 |
| POST | `/relations` | `{ group, groups }` | 需要 `link.manage`。`{ id?, kind: 'item'\|'asset', name?, members, restore? }`：品項的成員是品項 id，財產的成員是財產名稱；成員從別的組搬過來；少於 2 個成員的組自動拿掉；`restore`＝↩ 復原時用原本的 id 放回去 |
| DELETE | `/relations/:id` | 那一組 | 需要 `link.manage`；品項、財產本身不動 |
| POST | `/relations/dismiss` | `{ dismissed }` | 需要 `link.manage`。`{ pairs: ['a\|b'], undo? }`：系統建議「不是同一個」，之後不再建議 |

總表（一組一列、各倉庫並排、合計）在瀏覽器組，不另外開 API。

### 💽 存放位置（需要 `storage.manage`）

| 方法 | 路徑 | 回應 | 說明 |
|---|---|---|---|
| GET | `/system/storage` | `{ mode, archiveFiles, electronicCount, server? }` | `mode: 'local'`＝瀏覽器試用版（沒有資料夾）。後端另外回傳資料夾、NAS／外接／本機、連不連得到、剩餘空間、最近備份、電子歸檔寫了幾份／還差幾份 |
| PUT | `/system/archive-files` | `{ on, folder }` | 歸檔與申請紀錄存成檔案（以天分資料夾，每天一份清冊）；打開時伺服器先確認資料夾存在、寫得進去、不在資料庫或備份裡 |
| GET | `/system/storage/browse?path=` | `{ path, parent, dirs, roots, writable, kind, freeBytes, hasDb }` | 只列資料夾（不列檔案）；`path` 空白＝起點（磁碟、NAS、家目錄） |
| POST | `/system/storage/folder` | 同上（新資料夾） | `{ path, name }` |
| POST | `/system/storage/move` | `{ dataDir, backupDir }` | `{ target }`：不用關伺服器搬資料：備份 → 複製 → 比對 → 接上新位置 → 舊的標記「已搬走」；任何一步失敗就維持原本的。`--data`／`WF_DATA` 指定的位置不能從這裡改 |
| PUT | `/system/storage/backups` | `{ dataDir, backupDir }` | `{ folder }`；空白＝放回資料夾裡的 `backups/`；先備份一次確認寫得進去 |

`GET /records/search?archive=…` 在打開「歸檔與申請紀錄存成檔案」時多一個 `archiveFiles: { folder, sep, error, pending }`（畫面複製檔案路徑用）。

### 資料存放（後端）

資料（`db.sqlite`，SQLite：單據、電子歸檔、庫存、帳號…；一張 `kv(k, v)` 表，每個鍵一列，`meta` 表記 `app`、`rev`；舊的 `db.json` 啟動時自動轉換）可以放在 NAS 或別的磁碟，和程式分開；規則在 `server/storage.py`：

- 位置：`--data` → 環境變數 `WF_DATA` → `server/storage.json` 的 `data` → 預設 `server/data`；備份另外用 `--backups`／`WF_BACKUPS`／`backups` 指定（預設在資料夾裡的 `backups/`）。
- 找不到資料夾（NAS 沒連上）、資料檔不見但資料夾用過、資料檔讀不懂 → **不啟動**，不會另外建一份空的或假資料。
- 同一份資料只給一個伺服器寫：`server.lock`（主機、port、每 15 秒更新）；別台電腦開著也擋。
- 每次存檔：確認 `server.lock` 還是自己的、`db.sqlite` 沒被換掉、`meta.rev` 還是上次自己寫的 → 一個交易只寫改到的鍵、`rev + 1`（`journal_mode=DELETE`、`synchronous=FULL`；不用 WAL，放 NAS 才可靠）。失敗 → 503 `STORAGE_ERROR`，引擎重新載入檔案上的資料（那次動作不算）；讀取（GET）照常。
- 正式資料庫（PostgreSQL…）也是同樣原則：連不到就停、不要自己建空的；交易失敗整筆不算。

---

## 後端實作重點

1. **重用前端的核心邏輯。** `src/core/` 和 `src/domain/` 是純 JavaScript，不依賴 DOM 或儲存。Node.js 後端可以直接 `import`，前後端就不會有兩套規則：
   - `access.js`：權限
   - `engine.js`：流程推進
   - `validation.js`：表單與帳號驗證
   - `workflow-rules.js`：流程配方驗證
   - `domain/assignees.js`：對象（人員 / 職稱 / 申請人）的比對與展開
   - `query.js`：搜尋、排序、分頁
   - `amend.js`：資料修正
   - `quota.js`：單位上限檢查與用量計算
   - `inventory.js`：庫存驗證、待出庫、總覽、進出紀錄篩選
   - `domain/archives.js`：歸檔編號與保存期限
2. **流程推進要在同一個交易內完成。** `engine.create()` 和 `engine.act()` 會回傳 `{ record, notifications, events }`。後端在同一個資料庫交易內依序完成：
   - 更新 `records`
   - 新增 `record_history`
   - 新增 `notifications`
   - 新增 `record_watchers`（`record.watchers` 中新增的人）
   - UPSERT `assignment_rotations`（引擎回傳的 `rotations`）
   - UPSERT `archive_sequences`（引擎回傳的 `sequences`），並寫入 `records.archive_*`
   - 更新 `inventory_items.stock` 並新增 `stock_movements`（引擎回傳的 `stock`）
3. **防止兩個人同時處理同一關卡。** 處理關卡時用 `SELECT … FOR UPDATE` 鎖住單據，或用樂觀鎖 `UPDATE records … WHERE id = $1 AND current_step = $2`。更新 0 筆就回 409。
4. **單號用流水號表產生。** 單號由 `record_sequences` 產生，在同一交易內取號。
5. **密碼。** 用 bcrypt 或 argon2 雜湊。登入失敗要做次數限制。
6. **成員隱私。**
   - 一般成員的 API 回應不應該包含完整成員名單。
   - 單據只帶 `applicantName`。
   - 歷程只帶 `actorName`。
   - `/users` 只開放給有 `user.manage` 的人。
7. **CSV 匯出。** 目前在前端產生。資料量變大後，可以改成新增 `GET /records/export.csv`，在後端產生，同樣檢查 `report.export`。
