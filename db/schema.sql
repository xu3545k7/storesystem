-- =============================================================================
--  行政管理系統 — 資料庫結構
--  目標：PostgreSQL 14+
--
--  與前端的對應：
--    資料形狀  → src/data/contracts.js（JSDoc typedef）
--    API 規格  → docs/api.md
--    流程配方  → workflows 資料表，由管理員在「流程設定」畫面編輯；
--               預設配方見 src/domain/workflows.js（DEFAULT_WORKFLOWS），首次部署時匯入。
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 單位（後台設定有哪些單位、單位主管、各品項領用上限）
-- ---------------------------------------------------------------------------
CREATE TABLE units (
  id          VARCHAR(40)  PRIMARY KEY,
  name        VARCHAR(20)  NOT NULL,                     -- 例：一堂、保健組（不重複，見 units_name_uq）
  phone       VARCHAR(60)  NOT NULL DEFAULT '',          -- 電話／分機，例：(03)365-1285 分機 260、256
  location    VARCHAR(20)  NOT NULL DEFAULT '',          -- 位置，例：行政大樓一樓
  note        VARCHAR(60)  NOT NULL DEFAULT '',
  active      BOOLEAN      NOT NULL DEFAULT TRUE,
  sort_order  INTEGER      NOT NULL DEFAULT 0,            -- 顯示順序（組織圖由左到右；PUT /org 的 unitOrder）
  deleted     BOOLEAN      NOT NULL DEFAULT FALSE,     -- 刪除（軟刪除）：還有人或還被設定用到時不能刪；可以恢復
  deleted_at  TIMESTAMPTZ,
  deleted_by  VARCHAR(32),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX units_name_uq ON units (name) WHERE NOT deleted;  -- 刪除的單位名稱可以再用

-- 位階（全系統一份，position 由低到高；改名稱或順序不影響以 id 記錄的設定）
CREATE TABLE ranks (
  id        VARCHAR(20)  PRIMARY KEY,                  -- 例：rk_lead
  name      VARCHAR(10)  NOT NULL UNIQUE,              -- 例：組長
  position  SMALLINT     NOT NULL UNIQUE               -- 1 = 最低
);

-- 各單位的職稱：同一個位階（高度）的職稱可以比較，例如照服員、同仁都是「基層人員」
CREATE TABLE unit_titles (
  unit_id  VARCHAR(40)  NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  title    VARCHAR(10)  NOT NULL,
  rank_id  VARCHAR(20)  NOT NULL REFERENCES ranks(id),
  PRIMARY KEY (unit_id, title)
);
-- 人員的位階 = unit_titles(unit_id = users.unit_id, title = users.title).rank_id

-- ---------------------------------------------------------------------------
-- 帳號
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id            VARCHAR(32)  PRIMARY KEY,
  account       VARCHAR(40)  NOT NULL,                 -- 畫面上限 20 字；刪除時會加上 #deleted-… 後綴
  password_hash TEXT         NOT NULL,                 -- bcrypt / argon2，切勿存明碼
  name          VARCHAR(20)  NOT NULL,
  title         VARCHAR(10)  NOT NULL DEFAULT '',        -- 職稱（顯示在姓名後面，也可用來指派審核 / 處理）
  unit_id       VARCHAR(40)  REFERENCES units(id),       -- 所屬單位；NULL = 不受領用上限限制
  sort_order    INTEGER      NOT NULL DEFAULT 0,       -- 顯示順序（組織圖同一個職稱裡由上到下；PUT /users/order）
  role          VARCHAR(20)  NOT NULL                    -- 權限等級（誰審核由流程指定，與角色無關）
                CHECK (role IN ('staff', 'manager', 'admin')),
  avatar        VARCHAR(4),                            -- 頭像文字（姓名第一個字）
  active        BOOLEAN      NOT NULL DEFAULT TRUE,
  deleted       BOOLEAN      NOT NULL DEFAULT FALSE,   -- 刪除（軟刪除）：保留歷程關聯；account 改成 <原帳號>#deleted-<時間> 釋出名稱
  deleted_at    TIMESTAMPTZ,
  deleted_by    VARCHAR(32),
  restore_info  JSONB,                                  -- 恢復用：{ account: 原本的帳號, supervisorOf: [當主管的單位] }
  must_change_password     BOOLEAN NOT NULL DEFAULT FALSE, -- 用暫時密碼登入後要先設定新密碼
  temp_password_expires_at TIMESTAMPTZ,                    -- 暫時密碼到期時間（發出後 24 小時）
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 財產類別：由有 asset.category 權限的人管理（可以下放給任何層級）
CREATE TABLE asset_categories (
  code        VARCHAR(6)   PRIMARY KEY,                    -- 用在財產編號（BED-0001）；建立後不能改、用過的不能再用
  name        VARCHAR(10)  NOT NULL,
  icon        VARCHAR(16)  NOT NULL DEFAULT '📦',
  active      BOOLEAN      NOT NULL DEFAULT TRUE,          -- 停用：新登錄不能選，已登錄的不受影響
  deleted     BOOLEAN      NOT NULL DEFAULT FALSE,         -- 沒有財產用到才能刪；可以恢復
  deleted_at  TIMESTAMPTZ,
  deleted_by  VARCHAR(32)  REFERENCES users(id)
);
CREATE UNIQUE INDEX asset_categories_name_uq ON asset_categories (name) WHERE NOT deleted;
INSERT INTO asset_categories (code, name, icon) VALUES
  ('MED', '醫療設備', '🩺'), ('IT', '資訊設備', '💻'), ('ELE', '機電設備', '⚡'), ('FUR', '家具', '🪑'), ('OTH', '其他', '📦');

-- 🏷️ 財產：一件一件登記，每件有保管人（任何單位的任何人；保管單位跟著保管人）
CREATE TABLE assets (
  id            VARCHAR(40)  PRIMARY KEY,
  no            VARCHAR(20)  NOT NULL UNIQUE,              -- 財產編號：類別代碼-流水號（MED-0001）；已刪除的也不能重複
  name          VARCHAR(30)  NOT NULL,
  category      VARCHAR(6)   NOT NULL REFERENCES asset_categories(code),
  spec          VARCHAR(60)  NOT NULL DEFAULT '',
  location      VARCHAR(30)  NOT NULL DEFAULT '',
  custodian_id  VARCHAR(32)  NOT NULL REFERENCES users(id),
  unit_id       VARCHAR(40)  REFERENCES units(id),         -- 保管單位（= 保管人的單位，移交時跟著換）
  acquired_at   DATE,
  cost          NUMERIC(12)  NOT NULL DEFAULT 0,
  life_years    SMALLINT     NOT NULL DEFAULT 0,           -- 使用年限；0 = 不設定
  status        VARCHAR(10)  NOT NULL DEFAULT 'IN_USE' CHECK (status IN ('IN_USE', 'REPAIR', 'IDLE', 'SCRAPPED')),
  note          VARCHAR(200) NOT NULL DEFAULT '',
  pending       JSONB,                                     -- 移交中：{ toUserId, location, note, by, at }，新保管人確認後清掉
  open_report   JSONB,                                     -- 保管人回報（待處理）：{ kind, note, by, at }
  last_check    JSONB,                                     -- 最後一次盤點結果
  deleted       BOOLEAN      NOT NULL DEFAULT FALSE,       -- 登錄錯誤才刪除（可以恢復）；不再使用請用 status = 'SCRAPPED'
  deleted_at    TIMESTAMPTZ,
  deleted_by    VARCHAR(32)  REFERENCES users(id)
);
CREATE INDEX assets_custodian_idx ON assets (custodian_id) WHERE NOT deleted;
CREATE INDEX assets_unit_idx ON assets (unit_id) WHERE NOT deleted;

-- 財產異動紀錄：登錄、修改、移交、狀態、回報、盤點、恢復（只新增、不修改）
CREATE TABLE asset_history (
  id         BIGSERIAL    PRIMARY KEY,
  asset_id   VARCHAR(40)  NOT NULL REFERENCES assets(id),
  at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  by_id      VARCHAR(32)  REFERENCES users(id),
  by_name    VARCHAR(40)  NOT NULL,
  action     VARCHAR(20)  NOT NULL,                        -- create / edit / transfer_start / transfer / transfer_declined / transfer_cancel / status / report / report_done / check / restore
  note       VARCHAR(300) NOT NULL DEFAULT '',
  from_value VARCHAR(40),
  to_value   VARCHAR(40)
);
CREATE INDEX asset_history_asset_idx ON asset_history (asset_id, at DESC);

-- 盤點：一次一輪；results = { assetId: { result: ok｜damaged｜missing, note, at, by } }
CREATE TABLE asset_checks (
  id          VARCHAR(40)  PRIMARY KEY,
  title       VARCHAR(30)  NOT NULL,
  status      VARCHAR(8)   NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  started_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  closed_at   TIMESTAMPTZ,
  started_by  VARCHAR(32)  REFERENCES users(id),
  asset_ids   VARCHAR(40)[] NOT NULL,
  results     JSONB        NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX asset_checks_one_open ON asset_checks ((status)) WHERE status = 'open';  -- 同時只能有一次盤點

-- 忘記密碼的申請（不用登入就能送；系統管理員確認是本人後同意 → 發暫時密碼）
CREATE TABLE password_resets (
  id          VARCHAR(40)  PRIMARY KEY,
  who         VARCHAR(30)  NOT NULL,                     -- 申請時填的帳號或姓名
  note        VARCHAR(100) NOT NULL DEFAULT '',          -- 怎麼聯絡
  candidates  VARCHAR(32)[] NOT NULL DEFAULT '{}',       -- 符合的人（帳號或姓名相同）
  status      VARCHAR(10)  NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  user_id     VARCHAR(32)  REFERENCES users(id),         -- 同意時確認的是哪一位
  handled_by  VARCHAR(32)  REFERENCES users(id),
  handled_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX password_resets_pending_idx ON password_resets (created_at DESC) WHERE status = 'PENDING';
CREATE UNIQUE INDEX users_account_uq ON users (lower(account));
CREATE INDEX users_title_idx ON users (title) WHERE active;
CREATE INDEX users_unit_idx  ON users (unit_id);

-- 單位主管：超量申請由主管審核（可多位；申請人本人不能審自己的超量）
CREATE TABLE unit_supervisors (
  unit_id  VARCHAR(40)  NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  user_id  VARCHAR(32)  NOT NULL REFERENCES users(id),
  PRIMARY KEY (unit_id, user_id)
);

-- 單位領用上限：某流程某品項的單次上限與每月上限（NULL = 不限）
CREATE TABLE unit_quotas (
  unit_id      VARCHAR(40)  NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  workflow_id  VARCHAR(40)  NOT NULL,                     -- 需為啟用數量管控的流程
  item         VARCHAR(30)  NOT NULL,                     -- 品項欄位的選項值
  per_request  INTEGER      CHECK (per_request >= 0),
  monthly      INTEGER      CHECK (monthly >= 0),
  PRIMARY KEY (unit_id, workflow_id, item),
  CHECK (per_request IS NOT NULL OR monthly IS NOT NULL)
);

-- ---------------------------------------------------------------------------
-- 角色權限（RBAC）：一列 = 某角色擁有某權限
-- 權限代碼見 src/domain/permissions.js（PERMISSION_DEFS）
-- admin 固定擁有全部權限，由後端程式保證，不必存在此表
-- ---------------------------------------------------------------------------
-- 權限綁位階：每個權限從哪個位階以上開始有（沒有列出 = 只有系統管理員；users.role = 'admin' 一律全部）
-- 舊的 role_permissions（staff／manager）只在升級時讀取並換算
CREATE TABLE rank_permissions (
  permission  VARCHAR(64)  PRIMARY KEY,
  rank_id     VARCHAR(20)  NOT NULL                     -- 參照 ranks(id)（ranks 在下面建立）
);

-- 臨時開給某個人的權限（位階原本沒有的）：到期或收回就失效，紀錄保留
CREATE TABLE permission_grants (
  id               VARCHAR(20)  PRIMARY KEY,
  user_id          VARCHAR(20)  REFERENCES users(id),   -- 開給這個人（user_id、unit_id 二選一）
  unit_id          VARCHAR(20)  REFERENCES units(id),   -- 開給整個單位：現在和以後在這個單位的人都有
  perms            TEXT         NOT NULL,               -- JSON 陣列：['inventory.manage', ...]
  starts_at        TIMESTAMP    NOT NULL,
  until            TIMESTAMP,                           -- NULL = 永久（直到收回）
  reason           VARCHAR(100) NOT NULL DEFAULT '',
  granted_by       VARCHAR(20)  NOT NULL REFERENCES users(id),
  granted_at       TIMESTAMP    NOT NULL,
  revoked_at       TIMESTAMP,
  revoked_by       VARCHAR(20)  REFERENCES users(id)
);
CREATE INDEX idx_permission_grants_user ON permission_grants (user_id, revoked_at, until);
CREATE INDEX idx_permission_grants_unit ON permission_grants (unit_id, revoked_at, until);

-- 職務代理人：這段期間輪到 user_id 審核、處理的步驟，delegate_id 也可以處理（歷程記「代 某某」）
CREATE TABLE delegations (
  id                VARCHAR(20)  PRIMARY KEY,
  user_id           VARCHAR(20)  NOT NULL REFERENCES users(id),   -- 被代理人（請假的人）
  delegate_id       VARCHAR(20)  NOT NULL REFERENCES users(id),   -- 代理人
  starts_at         TIMESTAMP    NOT NULL,
  until             TIMESTAMP    NOT NULL,                        -- 一次最長 366 天
  reason            VARCHAR(100) NOT NULL DEFAULT '',
  created_by        VARCHAR(20)  NOT NULL REFERENCES users(id),
  created_at        TIMESTAMP    NOT NULL,
  cancelled_at      TIMESTAMP,
  cancelled_by      VARCHAR(20)  REFERENCES users(id),
  CHECK (user_id <> delegate_id),
  CHECK (until > starts_at)
);
CREATE INDEX idx_delegations_delegate ON delegations (delegate_id, cancelled_at, until);
CREATE INDEX idx_delegations_user ON delegations (user_id, cancelled_at, until);

-- ---------------------------------------------------------------------------
-- 登入 session（存在 httpOnly cookie 的隨機 token）
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
  id          VARCHAR(64)  PRIMARY KEY,                -- 至少 32 bytes 隨機值（可存其雜湊）
  user_id     VARCHAR(32)  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ  NOT NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- ---------------------------------------------------------------------------
-- 歸檔目標：單據結案後歸到哪裡（資料庫管理畫面維護）
-- ---------------------------------------------------------------------------
CREATE TABLE archive_targets (
  id               VARCHAR(40)  PRIMARY KEY,
  code             VARCHAR(4)   NOT NULL UNIQUE,         -- 歸檔編號代碼，建立後不可改（例：WH）
  name             VARCHAR(20)  NOT NULL UNIQUE,         -- 例：倉儲領用紀錄
  kind             VARCHAR(12)  NOT NULL DEFAULT 'paper' CHECK (kind IN ('electronic', 'paper')), -- electronic = 只做電子歸檔；paper = 紙本＋電子
  location         VARCHAR(40)  NOT NULL DEFAULT '',     -- 紙本存放位置（kind = paper 時必填；electronic 一律空白）
  builtin          BOOLEAN      NOT NULL DEFAULT FALSE,  -- 內建的「電子歸檔」（at_ea）：不能停用、kind 固定 electronic
  retention_years  SMALLINT     NOT NULL DEFAULT 3 CHECK (retention_years BETWEEN 0 AND 100), -- 0 = 永久
  note             VARCHAR(60)  NOT NULL DEFAULT '',
  active           BOOLEAN      NOT NULL DEFAULT TRUE,
  deleted          BOOLEAN      NOT NULL DEFAULT FALSE,  -- 軟刪除：從清單、選項消失，可以恢復（見 docs/api.md「刪除與恢復」）
  deleted_at       TIMESTAMPTZ,
  deleted_by       VARCHAR(32)  REFERENCES users(id),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 歸檔流水號：每個目標每年從 1 開始（WH-2026-0001）
CREATE TABLE archive_sequences (
  target_id  VARCHAR(40)  NOT NULL REFERENCES archive_targets(id),
  year       SMALLINT     NOT NULL,
  last_seq   INTEGER      NOT NULL,
  PRIMARY KEY (target_id, year)
);

-- ---------------------------------------------------------------------------
-- 流程配方（管理員在「流程設定」畫面編輯）
-- ---------------------------------------------------------------------------
CREATE TABLE workflows (
  id              VARCHAR(40)  PRIMARY KEY,
  name            VARCHAR(20)  NOT NULL UNIQUE,
  icon            VARCHAR(8)   NOT NULL DEFAULT '📋',
  prefix          VARCHAR(4)   NOT NULL UNIQUE,         -- 單號前綴，建立後不可修改
  description     VARCHAR(60)  NOT NULL DEFAULT '',
  category        VARCHAR(10)  NOT NULL DEFAULT '',     -- 申請頁分類（空白 = 其他）
  active          BOOLEAN      NOT NULL DEFAULT TRUE,   -- 停用後不能再發起
  deleted          BOOLEAN      NOT NULL DEFAULT FALSE,  -- 軟刪除：從清單、選項消失，可以恢復（見 docs/api.md「刪除與恢復」）
  deleted_at       TIMESTAMPTZ,
  deleted_by       VARCHAR(32)  REFERENCES users(id),
  active_before    BOOLEAN,                               -- 刪除前是不是啟用（恢復時回到原本的樣子）
  deleted_with_warehouse VARCHAR(40),                     -- 跟著這個倉庫一起刪除的（恢復倉庫時一起回來）
  version         INTEGER      NOT NULL DEFAULT 1,      -- 每次儲存 +1
  start_by        TEXT[]       NOT NULL,                -- 誰可以發起：'everyone' / 'user:<id>' / 'title:<職稱>'（admin 一律可以）
  viewers         TEXT[]       NOT NULL DEFAULT '{}',   -- 🔐 資料權限：誰可以查看此業務的「全部」單據（同上格式）
  summary_fields  TEXT[]       NOT NULL DEFAULT '{}',
  fields          JSONB        NOT NULL,                -- WorkflowField[]
  archive         JSONB        NOT NULL,                -- { target_id, notify: 對象[], include_rejected }
  quota           JSONB        NOT NULL DEFAULT '{"enabled":false}', -- 數量管控 { enabled, item_field, qty_field }
  inventory       JSONB        NOT NULL DEFAULT '{"enabled":false}', -- 庫存連動 { enabled, warehouse_ids[], warehouse_id（＝第一個）, item_field, qty_field, deduct_task_id }
  incomplete      JSONB        NOT NULL DEFAULT '[]',   -- 草稿還沒設定好的項目（有內容時一定 active = false）
  stages          JSONB        NOT NULL,                -- WorkflowStage[]：同一階段的步驟同時進行
                                                        --   步驟含 assignees / targets（對象字串）與 mode（sequential / any / round_robin）
  updated_by      VARCHAR(32)  REFERENCES users(id),
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),  -- 上線時間（14 天內在申請頁標 NEW）
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 📐 流程模板（自己存的；內建的寫在程式裡 src/domain/workflow-templates.js）
-- ---------------------------------------------------------------------------
CREATE TABLE workflow_templates (
  id               VARCHAR(40)  PRIMARY KEY,
  name             VARCHAR(20)  NOT NULL,                -- 不和內建模板、其他沒刪除的模板同名（應用層檢查）
  icon             VARCHAR(8)   NOT NULL DEFAULT '📐',
  description      VARCHAR(80)  NOT NULL DEFAULT '',
  flow             JSONB        NOT NULL,                -- 流程的樣子：icon, desc, category, fields, stages, summary_fields, start_by, archive, quota, inventory
  created_by       VARCHAR(32)  REFERENCES users(id),
  updated_by       VARCHAR(32)  REFERENCES users(id),
  deleted          BOOLEAN      NOT NULL DEFAULT FALSE,  -- 軟刪除，可以恢復
  deleted_at       TIMESTAMPTZ,
  deleted_by       VARCHAR(32)  REFERENCES users(id),
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CHECK (octet_length(flow::text) <= 240000)
);
CREATE UNIQUE INDEX workflow_templates_name_live ON workflow_templates (name) WHERE NOT deleted;

-- ---------------------------------------------------------------------------
-- 首頁公告
-- ---------------------------------------------------------------------------
CREATE TABLE announcements (
  id           VARCHAR(40)   PRIMARY KEY,
  type         VARCHAR(12)   NOT NULL CHECK (type IN ('general', 'important', 'new_service', 'update')),
  title        VARCHAR(40)   NOT NULL,
  body         VARCHAR(1000) NOT NULL DEFAULT '',
  workflow_id  VARCHAR(40)   REFERENCES workflows(id),   -- 連結的申請業務（公告會出現「立即申請」）
  pinned       BOOLEAN       NOT NULL DEFAULT FALSE,
  publish_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  expires_at   DATE,                                     -- 顯示到；NULL = 一直顯示
  active       BOOLEAN       NOT NULL DEFAULT TRUE,      -- 下架 = FALSE
  deleted          BOOLEAN      NOT NULL DEFAULT FALSE,  -- 軟刪除：從清單、選項消失，可以恢復（見 docs/api.md「刪除與恢復」）
  deleted_at       TIMESTAMPTZ,
  deleted_by       VARCHAR(32)  REFERENCES users(id),
  author_id    VARCHAR(32)   REFERENCES users(id),
  author_name  VARCHAR(40)   NOT NULL,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);
-- 首頁查詢：WHERE active AND publish_at <= now() AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
--          ORDER BY pinned DESC, publish_at DESC
CREATE INDEX announcements_visible_idx ON announcements (pinned DESC, publish_at DESC) WHERE active;
-- fields / stages 的格式與驗證規則見 src/core/workflow-rules.js（validateWorkflow）
-- 對象字串格式見 src/domain/assignees.js

-- 倉庫：每個倉庫各自的品項；誰能管理／查看用 slot 陣列（同流程：'user:u2'、'title:水電師傅'、'everyone'）
-- 位階權限 inventory.view（查看庫存，預設主管以上）/ inventory.manage（管理庫存）代表「全部倉庫」
CREATE TABLE warehouses (
  id          VARCHAR(40)  PRIMARY KEY,
  name        VARCHAR(12)  NOT NULL UNIQUE,
  icon        VARCHAR(16)  NOT NULL DEFAULT '📦',
  location    VARCHAR(30)  NOT NULL DEFAULT '',
  note        VARCHAR(60)  NOT NULL DEFAULT '',
  managers    JSONB        NOT NULL DEFAULT '[]',     -- 可以管理：進貨、盤點、品項、扣帳；低庫存通知；流程中的「倉庫管理人員」
  viewers     JSONB        NOT NULL DEFAULT '[]',     -- 可以查看：數量、進出紀錄
  active      BOOLEAN      NOT NULL DEFAULT TRUE,
  deleted          BOOLEAN      NOT NULL DEFAULT FALSE,  -- 軟刪除：從清單、選項消失，可以恢復（見 docs/api.md「刪除與恢復」）
  deleted_at       TIMESTAMPTZ,
  deleted_by       VARCHAR(32)  REFERENCES users(id),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 單據
-- ---------------------------------------------------------------------------
CREATE TABLE records (
  id                 VARCHAR(20)  PRIMARY KEY,          -- 例：WR-20261201-001
  workflow_id        VARCHAR(40)  NOT NULL REFERENCES workflows(id),
  workflow_snapshot  JSONB        NOT NULL,             -- 建立當下的流程快照（含指定人員的顯示名稱 people）
  applicant_id       VARCHAR(32)  NOT NULL REFERENCES users(id),
  unit_id            VARCHAR(40)  REFERENCES units(id),  -- 申請當下申請人的單位（之後換單位不影響）
  unit_name          VARCHAR(20)  NOT NULL DEFAULT '',
  unit_supervisors   VARCHAR(32)[] NOT NULL DEFAULT '{}', -- 「申請人的單位主管」：關卡啟動時依 unit_supervisors 表決定；主管異動時同步更新進行中的單
  warehouse_id       VARCHAR(40)  REFERENCES warehouses(id), -- 有庫存連動時：從哪個倉庫領
  warehouse_name     VARCHAR(12)  NOT NULL DEFAULT '',
  warehouse_managers VARCHAR(32)[] NOT NULL DEFAULT '{}', -- 「倉庫管理人員」：建立時依倉庫 managers 展開；倉庫管理人員異動時同步更新進行中的單
  quota              JSONB,                            -- 上限檢查結果（有啟用數量管控且有單位時）
  stock_out          JSONB,                            -- 已出庫時：{ itemId, itemName, unit, qty, balanceAfter, time }
  data               JSONB        NOT NULL,             -- 依快照 fields 的動態欄位
  status             VARCHAR(16)  NOT NULL
                     CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'WITHDRAWN', 'RETURNED')),  -- WITHDRAWN = 申請人撤回（還沒出庫才可以）；RETURNED = 退回補正
  stage_index        SMALLINT     NOT NULL DEFAULT 0,   -- 目前在快照 stages 的第幾個階段
  task_states        JSONB        NOT NULL DEFAULT '{}', -- 各步驟進度 { taskId: { status, slots, pointer, approvals[], problem?, remindedAt? } }（problem：確認時回報、還沒解決的問題）
  people             JSONB        NOT NULL DEFAULT '{}', -- 單據上出現過的人員顯示名稱 { userId: '陳美玲 組長' }
  -- 歸檔資訊（歸檔後才有值）
  archive_target_id  VARCHAR(40)  REFERENCES archive_targets(id),
  archive_no         VARCHAR(20)  UNIQUE,              -- 例：WH-2026-0003
  archive_kind       VARCHAR(12),                      -- 歸檔當下的存放方式快照（electronic / paper）
  archive_location   VARCHAR(40),                      -- 歸檔當下的紙本存放位置快照（電子歸檔為空）
  archived_at        TIMESTAMPTZ,
  retain_until       TIMESTAMPTZ,                      -- 保存至；NULL = 永久
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX records_workflow_status_idx ON records (workflow_id, status);
CREATE INDEX records_applicant_idx       ON records (applicant_id);
CREATE INDEX records_created_idx         ON records (created_at DESC);
CREATE INDEX records_archive_idx         ON records (archive_target_id, retain_until);
-- 每月用量統計：同單位、同流程、當月、未駁回
CREATE INDEX records_unit_month_idx      ON records (unit_id, workflow_id, created_at) WHERE status <> 'REJECTED';
-- 歷史搜尋：表單欄位條件（data @> '{"item":"醫療手套(盒)"}'）
CREATE INDEX records_data_gin            ON records USING gin (data jsonb_path_ops);
-- 歷史搜尋：關鍵字模糊比對（需 CREATE EXTENSION pg_trgm;）
-- CREATE INDEX records_search_trgm ON records USING gin ((id || ' ' || data::text) gin_trgm_ops);

-- 單號流水號（每個前綴每天一組，避免併發時重號）
CREATE TABLE record_sequences (
  prefix    VARCHAR(8)  NOT NULL,                       -- WR / UR …
  day       CHAR(8)     NOT NULL,                       -- 20261201
  last_seq  INTEGER     NOT NULL,
  PRIMARY KEY (prefix, day)
);
-- 取號（在建立單據的同一個交易內）：
--   INSERT INTO record_sequences (prefix, day, last_seq) VALUES ($1, $2, 1)
--   ON CONFLICT (prefix, day) DO UPDATE SET last_seq = record_sequences.last_seq + 1
--   RETURNING last_seq;

-- ---------------------------------------------------------------------------
-- 單據處理歷程（時間軸）：只新增、不修改，作為稽核紀錄
-- ---------------------------------------------------------------------------
CREATE TABLE record_history (
  id          BIGSERIAL    PRIMARY KEY,
  record_id   VARCHAR(20)  NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  stage_index SMALLINT     NOT NULL,                    -- -1 = 建立單據（FORM）；-2 = 資料修正（AMEND）
  task_id     VARCHAR(40)  NOT NULL,                    -- 'form' / 步驟 id / 'archive'
  step_type   VARCHAR(16)  NOT NULL
              CHECK (step_type IN ('FORM', 'NOTIFY', 'APPROVE', 'EXECUTE', 'CONFIRM', 'ARCHIVE', 'AMEND', 'WITHDRAW')),
  label       VARCHAR(50)  NOT NULL,
  action      VARCHAR(16)  NOT NULL
              CHECK (action IN ('submit', 'notify', 'assign', 'approve', 'reject', 'execute', 'confirm', 'problem', 'remind', 'archive', 'amend', 'withdraw', 'return', 'resubmit')),
  actor_id    VARCHAR(32)  REFERENCES users(id),        -- 系統動作為 NULL（API 回傳 'system'）
  actor_name  VARCHAR(60)  NOT NULL,                    -- 當下姓名快照（含「（代理）」「（代 王小明）」）
  on_behalf_of VARCHAR(20) REFERENCES users(id),        -- 職務代理：代誰處理
  note        TEXT         NOT NULL DEFAULT '',
  progress    VARCHAR(10),                              -- 依序審核進度，例如 '1/2'
  names       VARCHAR(200),                             -- 確認：回報問題／提醒時通知了誰
  resolved    BOOLEAN      NOT NULL DEFAULT FALSE,      -- 確認：之前回報過問題、這次確認沒問題了
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX record_history_record_idx ON record_history (record_id, id);
CREATE INDEX record_history_actor_idx  ON record_history (actor_id);
CREATE INDEX record_history_time_idx   ON record_history (created_at DESC);   -- 稽核紀錄瀏覽

-- ---------------------------------------------------------------------------
-- 單據關注者：被通知或被指派過的人，之後可以檢視這張單據
-- ---------------------------------------------------------------------------
CREATE TABLE record_watchers (
  record_id  VARCHAR(20)  NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  user_id    VARCHAR(32)  NOT NULL REFERENCES users(id),
  PRIMARY KEY (record_id, user_id)
);
CREATE INDEX record_watchers_user_idx ON record_watchers (user_id);

-- ---------------------------------------------------------------------------
-- 庫存品項（名稱在同一個倉庫內不可重複，建立後不可改；有庫存連動的流程，品項選項＝倉庫的啟用中品項）
-- ---------------------------------------------------------------------------
CREATE TABLE inventory_items (
  id            VARCHAR(40)  PRIMARY KEY,
  warehouse_id  VARCHAR(40)  NOT NULL REFERENCES warehouses(id),
  name          VARCHAR(30)  NOT NULL,
  unit          VARCHAR(4)   NOT NULL,                  -- 箱、盒、串、桶…
  stock         INTEGER      NOT NULL DEFAULT 0 CHECK (stock >= 0),   -- 目前庫存（與進出紀錄同一交易更新）
  safety_stock  INTEGER      NOT NULL DEFAULT 0 CHECK (safety_stock >= 0), -- 畫面顯示為「最低庫存」：剩餘可領低於此數就提醒補貨
  note          VARCHAR(60)  NOT NULL DEFAULT '',
  image_url     TEXT         NOT NULL DEFAULT '',       -- 品項圖片（前端上傳 data URL，後端存到檔案儲存後填網址）
  active        BOOLEAN      NOT NULL DEFAULT TRUE,
  deleted          BOOLEAN      NOT NULL DEFAULT FALSE,  -- 軟刪除：從清單、選項消失，可以恢復（見 docs/api.md「刪除與恢復」）
  deleted_at       TIMESTAMPTZ,
  deleted_by       VARCHAR(32)  REFERENCES users(id),
  active_before    BOOLEAN,                               -- 刪除前是不是啟用（恢復時回到原本的樣子）
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, name)
);

-- 庫存進出紀錄：只新增不修改；每筆記下結存，可完整追溯
CREATE TABLE stock_movements (
  id             BIGSERIAL    PRIMARY KEY,
  item_id        VARCHAR(40)  NOT NULL REFERENCES inventory_items(id),
  item_name      VARCHAR(30)  NOT NULL,
  type           VARCHAR(12)  NOT NULL CHECK (type IN ('IN', 'OUT', 'ADJUST', 'TRANSFER_OUT', 'TRANSFER_IN')),  -- 進貨 / 領用出庫 / 盤點調整 / 移轉出 / 移轉入
  qty            INTEGER      NOT NULL,                 -- IN、OUT、TRANSFER_IN 為正數；ADJUST 為差額（可負）；TRANSFER_OUT 為負數
  balance_after  INTEGER      NOT NULL CHECK (balance_after >= 0),
  occurred_on    DATE,                                  -- 進貨日期
  supplier       VARCHAR(30)  NOT NULL DEFAULT '',
  note           VARCHAR(200) NOT NULL DEFAULT '',      -- 盤點時含「系統 → 實際｜原因」
  record_id      VARCHAR(20)  REFERENCES records(id),   -- OUT：哪張單據
  receipt_no     VARCHAR(20),                           -- IN：進貨單號（IN-20261201-001），同一張進貨單的各行相同
  transfer_no    VARCHAR(20),                           -- 移轉單號（TR-20261202-001）：移出、移入兩邊相同
  counterpart_warehouse_id VARCHAR(40) REFERENCES warehouses(id), -- 移轉：對方倉庫（移出 → 移到哪；移入 → 從哪來）
  counterpart_name VARCHAR(20),                         -- 對方倉庫當時的名稱
  actor_id       VARCHAR(32)  REFERENCES users(id),
  actor_name     VARCHAR(40)  NOT NULL,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CHECK (type <> 'OUT' OR record_id IS NOT NULL),
  CHECK (type IN ('ADJUST', 'TRANSFER_OUT') OR qty > 0),
  CHECK (type <> 'TRANSFER_OUT' OR qty < 0),
  CHECK (type NOT LIKE 'TRANSFER_%' OR (transfer_no IS NOT NULL AND counterpart_warehouse_id IS NOT NULL))
);
CREATE INDEX stock_movements_transfer_idx ON stock_movements (transfer_no) WHERE transfer_no IS NOT NULL;
CREATE INDEX stock_movements_item_idx ON stock_movements (item_id, created_at DESC);
CREATE INDEX stock_movements_record_idx ON stock_movements (record_id) WHERE record_id IS NOT NULL;
CREATE INDEX stock_movements_receipt_idx ON stock_movements (receipt_no) WHERE receipt_no IS NOT NULL;
-- 進貨單：新品項 INSERT inventory_items、每行 INSERT stock_movements、UPDATE stock，整張同一個交易。
-- 扣庫存時：SELECT stock FROM inventory_items WHERE id = $1 FOR UPDATE，不足就回 409，
-- 足夠則 UPDATE stock 並 INSERT stock_movements，與單據狀態更新在同一個交易內完成。

-- ---------------------------------------------------------------------------
-- 超量紀錄：超過單位上限的申請（含需求說明與主管決定；核准、駁回都永久保留，只新增不刪除）
-- ---------------------------------------------------------------------------
CREATE TABLE quota_exceptions (
  record_id       VARCHAR(20)  PRIMARY KEY REFERENCES records(id),
  unit_id         VARCHAR(40)  NOT NULL REFERENCES units(id),
  unit_name       VARCHAR(20)  NOT NULL,
  workflow_id     VARCHAR(40)  NOT NULL,
  applicant_id    VARCHAR(32)  NOT NULL REFERENCES users(id),
  item            VARCHAR(30)  NOT NULL,
  qty             INTEGER      NOT NULL,
  per_request     INTEGER,                              -- 申請當下的上限（快照）
  monthly         INTEGER,
  used_before     INTEGER      NOT NULL,                -- 申請當下本月已領
  over_by         INTEGER      NOT NULL,
  reasons         TEXT         NOT NULL,                -- 超出原因（系統產生）
  request_reason  TEXT         NOT NULL,                -- 申請人的額外需求說明（必填）
  decision        VARCHAR(10)  NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'approved', 'rejected')),
  decided_by      VARCHAR(32)  REFERENCES users(id),
  decided_by_name VARCHAR(40),                          -- 含「（代理）」
  decided_at      TIMESTAMPTZ,
  decision_note   TEXT         NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX quota_exceptions_unit_idx ON quota_exceptions (unit_id, created_at DESC);
CREATE INDEX quota_exceptions_pending_idx ON quota_exceptions (decision) WHERE decision = 'pending';

-- ---------------------------------------------------------------------------
-- 輪流分派進度：每個流程步驟上一次分派給誰
-- ---------------------------------------------------------------------------
CREATE TABLE assignment_rotations (
  rotation_key  VARCHAR(90)  PRIMARY KEY,               -- '<workflow_id>:<task_id>'
  last_user_id  VARCHAR(32)  NOT NULL REFERENCES users(id),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
-- 在建立 / 處理單據的同一個交易內 UPSERT，並用 SELECT … FOR UPDATE 避免兩張單同時分到同一人

-- ---------------------------------------------------------------------------
-- 站內通知
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
  id          BIGSERIAL    PRIMARY KEY,
  user_id     VARCHAR(32)  NOT NULL REFERENCES users(id),
  record_id   VARCHAR(20)  REFERENCES records(id) ON DELETE CASCADE,
  text        TEXT         NOT NULL,
  read_at     TIMESTAMPTZ,                              -- NULL = 未讀
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx   ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

-- ---------------------------------------------------------------------------
-- 系統設定（key/value）：terms（用詞設定，JSON 物件，只存改過的用詞）；
--   trash（{ "days": 3 }：已刪除的資料保留幾天，過了自動 DELETE（永久刪除）；0 = 不自動；沒有這筆 = 3 天）
-- ---------------------------------------------------------------------------
CREATE TABLE settings (
  key         VARCHAR(40)  PRIMARY KEY,                -- 'terms'、'trash'
  value       JSONB        NOT NULL DEFAULT '{}',
  updated_by  VARCHAR(20)  REFERENCES users(id),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 預設位階權限（與 src/domain/permissions.js 的 DEFAULT_RANK_PERMISSIONS 一致）
-- ---------------------------------------------------------------------------
-- 「誰可以發起 / 誰審核 / 通知誰」記在 workflows，不在此表
-- 看得到哪個倉庫、哪個業務的全部單據，改在 warehouses.managers/viewers、workflows.viewers 個別設定（🔐 資料權限）
INSERT INTO rank_permissions (permission, rank_id) VALUES
  ('report.export', 'rk_lead'),
  ('announcement.manage', 'rk_lead'),
  ('inventory.view', 'rk_head');      -- 查看庫存：主管以上

-- 第一個管理員帳號請用後端腳本建立（密碼需先雜湊），例如：
--   INSERT INTO users (id, account, password_hash, name, role, avatar)
--   VALUES ('u4', 'admin', '<bcrypt hash>', '系統管理員', 'admin', '管');
--
-- 預設歸檔目標與流程請由後端腳本匯入：
--   src/domain/archives.js 的 DEFAULT_ARCHIVE_TARGETS → archive_targets
--   src/domain/units.js    的 DEFAULT_UNITS           → units、unit_supervisors、unit_quotas
--   src/domain/warehouses.js 的 DEFAULT_WAREHOUSES   → warehouses（先於品項匯入）
--   src/domain/inventory.js 的 DEFAULT_ITEMS          → inventory_items（期初庫存請用進貨單建立）
--   src/domain/workflows.js 的 DEFAULT_WORKFLOWS      → workflows
