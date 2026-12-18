/**
 * ============================================================================
 *  資料來源介面（DataSource）— UI 與資料庫之間唯一的接口
 * ============================================================================
 *
 *  UI 只呼叫這裡定義的方法，完全不知道資料來自 localStorage 還是後端資料庫。
 *  目前有兩個實作：
 *    - data/local/local-data-source.js ：localStorage 假後端（原型使用）
 *    - data/api/api-data-source.js     ：呼叫 REST API（規格見 docs/api.md）
 *
 *  規則：
 *    1. 所有方法都回傳 Promise。
 *    2. 失敗時丟出 AppError（shared/errors.js），帶 status：
 *       401 未登入、403 無權限、404 找不到、409 衝突、422 資料驗證失敗。
 *    3. 權限一律由「資料來源端」把關（local 模擬、api 由後端），UI 只負責顯示。
 *
 *  每個方法旁標註對應的 REST 端點；資料表見 db/schema.sql。
 * ============================================================================
 */

/**
 * @typedef {'staff'|'manager'|'admin'} Role   權限等級（誰審核 / 處理由流程指定人員或職稱，與角色無關）
 *
 * @typedef {string} Slot                     對象：'user:<id>' | 'title:<職稱>' | 'applicant' | 'unit_supervisor' | 'everyone'（見 domain/assignees.js）
 *
 * @typedef {Object} User                     資料表 users（不含 password_hash）
 * @property {string}  id
 * @property {string}  account
 * @property {string}  name
 * @property {string}  title                  職稱（顯示在姓名後面，例如「陳美玲 組長」；也可用來指派）
 * @property {string}  unitId                 所屬單位（空字串 = 未設定，不受領用上限限制）
 * @property {string}  [unitName]             Session 中附上的單位名稱
 * @property {Role}    role
 * @property {string}  avatar                  頭像文字（通常是姓名第一個字）
 * @property {boolean} active
 * @property {boolean} [mustChangePassword]   用暫時密碼登入：要先設定新密碼（其他 API 回 403 PASSWORD_CHANGE_REQUIRED）
 * @property {boolean} [mustChangeAccount]    匯入的人：帳號也是暫時的（u001…），第一次登入設定新密碼時要一併換成自己的帳號
 * @property {string}  [tempPasswordExpiresAt] 暫時密碼的到期時間（發出後一天）
 *
 * @typedef {Object} Session
 * @property {User}     user
 * @property {string[]} permissions           此使用者擁有的權限：層級給的＋臨時開啟還沒到期的（見 domain/permissions.js）
 *
 * @typedef {Object} MyAccess                 我的職權（只算自己的）
 * @property {boolean}  isAdmin
 * @property {string[]} permissions
 * @property {{id, name, icon}[]} canStart    可以申請的業務
 * @property {{id, name, icon}[]} viewAll     可以查看全部單據的業務
 * @property {{id, name, icon, active, manage: boolean, view: boolean}[]} warehouses 看得到的倉庫（manage = 可以管理）
 * @property {{id, name}[]} supervisorOf      是哪些單位的主管
 * @property {{workflowId, workflowName, icon, taskId, label, type}[]} steps 流程裡可能輪到自己的審核／處理步驟
 * @property {Record<string, {until: string, reason: string, grantedByName: string, unitName?: string}>} temporary 另外開給自己的權限（層級本來就有的不列；until '' = 永久；unitName＝開給整個單位的）
 * @property {string[]} assigned              👤 指定給他的權限（不是看層級）
 * @property {Record<string, string>} rankOf  🪜 層級給的權限 → 從哪一層開始有（層級名稱）
 * @property {{id, name, icon, startBy: string[]}[]} cannotStart 不能申請的業務＋「誰可以申請」
 *
 * @typedef {Object} PermissionGrant          資料表 permission_grants（另外開給某個人、或整個單位的權限）
 * @property {string}   id
 * @property {string}   [userId]              開給這個人（userId、unitId 二選一）
 * @property {string}   [unitId]              開給整個單位：現在和以後在這個單位的人都有
 * @property {string}   userName              開給誰（整個單位＝「整個○○」）
 * @property {string}   [unitName]
 * @property {string[]} perms                 開啟的權限
 * @property {string}   from
 * @property {string}   until                 到什麼時候；'' = 永久（直到收回）
 * @property {string}   reason                原因（選填）
 * @property {string}   grantedBy
 * @property {string}   grantedByName
 * @property {string}   grantedAt
 * @property {string}   [revokedAt]
 * @property {string}   [revokedByName]
 * @property {'active'|'expired'|'revoked'} status
 *
 * @typedef {Object} HistoryEntry             資料表 record_history
 * @property {number} stageIndex              -1 = 建立單據
 * @property {string} taskId                  'form' / 步驟 id / 'archive'
 * @property {'FORM'|'NOTIFY'|'APPROVE'|'EXECUTE'|'CONFIRM'|'ARCHIVE'} type
 * @property {string} label
 * @property {'submit'|'notify'|'assign'|'approve'|'reject'|'execute'|'confirm'|'problem'|'remind'|'archive'} action
 * @property {string} actorId                 系統動作為 'system'
 * @property {string} actorName               當下姓名快照
 * @property {string} time                    ISO 8601
 * @property {string} note
 * @property {string} [progress]              依序審核：'1/2'
 *
 * @typedef {Object} WorkflowTask             流程中的一個步驟
 * @property {string}  id
 * @property {'NOTIFY'|'APPROVE'|'EXECUTE'|'CONFIRM'} type
 * @property {string}  label
 * @property {Slot[]}  [targets]              NOTIFY：通知誰
 * @property {Slot[]}  [assignees]            APPROVE / EXECUTE：審核人 / 處理人（依序審核時順序有意義）
 * @property {'sequential'|'any'|'round_robin'} [mode]  APPROVE：三種皆可；EXECUTE：any / round_robin
 * @property {boolean} [notify_assignee]      輪到時通知負責人
 * @property {string}  [action_text]          EXECUTE / CONFIRM：按鈕文字（CONFIRM 例：已領到）
 * @property {boolean} [require_note]         EXECUTE：是否必填備註
 * @property {Slot[]}  [problem_notify]       CONFIRM：回報有問題時另外通知誰（前一步實際經手的人一定會通知）
 *
 * @typedef {Object} WorkflowStage            同一階段的步驟同時進行，全部完成才進下一階段
 * @property {WorkflowTask[]} tasks
 *
 * @typedef {Object} WorkflowField
 * @property {string}  key
 * @property {string}  label
 * @property {'select'|'stepper'|'textarea'} type
 * @property {boolean} required
 * @property {string[]} [options]             select
 * @property {number}  [min] @property {number} [max] @property {number} [default]   stepper
 * @property {number}  [maxLength] @property {string} [placeholder]                   textarea
 *
 * @typedef {Object} Workflow                 資料表 workflows（流程配方）
 * @property {string}  id
 * @property {string}  name
 * @property {string}  icon
 * @property {string}  prefix                 單號前綴（建立後不可改）
 * @property {string}  desc
 * @property {boolean} active                 停用後不能再發起
 * @property {number}  version                每次儲存 +1
 * @property {Slot[]}  start_by               誰可以發起（['everyone'] = 所有人；系統管理員一律可以）
 * @property {string[]} summary_fields        卡片摘要顯示哪些欄位
 * @property {WorkflowField[]} fields
 * @property {WorkflowStage[]} stages         全部完成後自動歸檔
 *
 * @typedef {Object} Announcement           資料表 announcements
 * @property {string} id
 * @property {'general'|'important'|'new_service'|'update'} type
 * @property {string} title @property {string} body
 * @property {string} workflowId              連結的申請業務（可空白）
 * @property {boolean} pinned                 置頂
 * @property {string} publishAt @property {string} expiresAt（YYYY-MM-DD，空白 = 一直顯示）
 * @property {boolean} active                 上架中
 * @property {string} authorId @property {string} authorName @property {string} createdAt @property {string} updatedAt
 *
 * @typedef {Object} TaskState                單據上某步驟的進度
 * @property {'active'|'done'|'rejected'|'cancelled'} status
 * @property {Slot[]}  slots                  實際負責人（輪流分派時為選定的那一位）
 * @property {number}  pointer                依序審核：目前輪到第幾位
 * @property {{userId: string, name: string, time: string, note: string}[]} approvals
 * @property {boolean} [unassigned]           沒有符合的人員（需代理處理）
 *
 * @typedef {Object} WorkflowRecord           資料表 records + record_history + record_watchers
 * @property {string}  id                     例：WR-20261201-001
 * @property {string}  workflowId
 * @property {Object}  snapshot               建立當下的流程快照 { name, icon, prefix, version, fields, stages, summary_fields, people }
 * @property {string}  applicantId
 * @property {string}  applicantName          申請人顯示名稱（後端帶出，UI 不需要成員名單）
 * @property {Object}  data                   依 fields 的表單內容
 * @property {'PENDING'|'IN_PROGRESS'|'COMPLETED'|'REJECTED'|'WITHDRAWN'|'RETURNED'|'VOIDED'} status  WITHDRAWN = 申請人撤回；RETURNED = 退回補正（申請人修改後 resubmit，從第一關重跑）；VOIDED = 作廢（record.void）
 * @property {number}  stageIndex             目前在第幾個階段
 * @property {Record<string, TaskState>} tasks 已啟動步驟的進度
 * @property {string[]} watchers              被通知或被指派過的人（可檢視此單據）
 * @property {Record<string, string>} people  單據上出現過的人員顯示名稱
 * @property {ArchiveInfo|null} [archive]     歸檔後才有
 * @property {string|null} unitId             申請當下申請人的單位
 * @property {string[]} unitSupervisors       該單位的主管（「申請人的單位主管」依此決定；主管異動時同步更新）
 * @property {string}  unitName
 * @property {QuotaInfo} [quota]              有啟用數量管控且申請人有單位時才有
 * @property {{itemId: string, itemName: string, unit: string, qty: number, balanceAfter: number, time: string}} [stockOut] 已出庫時才有
 *
 * @typedef {Object} InventoryItem            資料表 inventory_items
 * @property {string} id @property {string} name（= 流程品項選項，建立後不可改） @property {string} unit
 * @property {string} warehouseId             所屬倉庫（同名品項可以在不同倉庫）
 * @property {number} stock                   倉庫實際數量（含已申請未領） @property {number} safety_stock 最低庫存（與「剩餘可領」比較）
 * @property {string} image                   圖片網址或 data URL（上傳前已縮小）
 * @property {string} note @property {boolean} active
 *
 * @typedef {Object} StockMovement            資料表 stock_movements（只新增不修改）
 * @property {string} id @property {string} itemId @property {string} itemName
 * @property {'IN'|'OUT'|'ADJUST'} type       進貨 / 領用出庫 / 盤點調整
 * @property {number} qty                     IN、OUT 為正數；ADJUST 為差額（可負）
 * @property {number} balanceAfter            結存
 * @property {string} date @property {string} supplier @property {string} note @property {string} recordId（OUT 時的單號）
 * @property {string} [receiptNo]             IN 時的進貨單號（IN-20261201-001），同一張進貨單的各品項相同
 * @property {string} actorId @property {string} actorName @property {string} createdAt
 *
 * @typedef {Object} QuotaInfo                領用上限檢查結果（超量時另含需求說明與主管決定，永久保留）
 * @property {string} unitId @property {string} unitName @property {string} item @property {number} qty
 * @property {number|null} perRequest @property {number|null} monthly @property {number} usedBefore
 * @property {boolean} over @property {number} overBy @property {string[]} reasons
 * @property {string} [reason]                額外需求說明（超量時必填）
 * @property {'pending'|'approved'|'rejected'} [decision]
 * @property {string} [decidedBy] @property {string} [decidedAt] @property {string} [decisionNote]
 *
 * @typedef {Object} Unit                     資料表 units（+ unit_supervisors、unit_quotas）
 * @property {string} id @property {string} name @property {string} note @property {boolean} active
 * @property {string[]} supervisors           單位主管（人員 id）：超量時由他審核
 * @property {{workflow_id: string, item: string, per_request: number|null, monthly: number|null}[]} quotas
 *
 * @typedef {Object} ArchiveTarget            資料表 archive_targets（歸檔目標）
 * @property {string}  id
 * @property {string}  code                   歸檔編號代碼（建立後不可改）
 * @property {string}  name
 * @property {string}  location               存放位置
 * @property {number}  retention_years        保存年限（0 = 永久）
 * @property {string}  note
 * @property {boolean} active
 *
 * @typedef {Object} ArchiveInfo              單據的歸檔資訊
 * @property {string} targetId
 * @property {string} targetName
 * @property {string} location
 * @property {string} archiveNo               例：WH-2026-0003
 * @property {string} archivedAt
 * @property {string|null} retainUntil        保存至（null = 永久）
 *
 * @typedef {Object} Page                     分頁結果
 * @property {Object[]} items
 * @property {number} total
 * @property {number} page
 * @property {number} pageSize
 * @property {number} pages
 * @property {string}  createdAt
 * @property {string}  updatedAt
 * @property {HistoryEntry[]} history
 *
 * @typedef {Object} Notification             資料表 notifications
 * @property {string}  id
 * @property {string}  recordId
 * @property {string}  text
 * @property {string}  time
 * @property {boolean} read
 *
 * @typedef {Object} EngineEvent              流程推進時產生的事件（UI 用來顯示提示）
 * @property {'notify'|'archive'|'reject'} type
 * @property {string} recordId
 * @property {string} label
 * @property {string} [names]                 notify：被通知的人
 *
 * @typedef {Object} MutationResult
 * @property {WorkflowRecord} record
 * @property {EngineEvent[]}  events
 *
 * @typedef {Record<Role, string[]>} RolePermissions
 *
 * RecordQuery：見 core/query.js（workflowId、status、keyword、person、from、to、archive、fields、sort、page、pageSize）
 */

/**
 * @typedef {Object} DataSource
 *
 * @property {Object} auth
 * @property {(account: string, password: string) => Promise<Session>} auth.login   POST /api/auth/login
 * @property {() => Promise<void>}                                     auth.logout  POST /api/auth/logout
 * @property {() => Promise<Session|null>}                             auth.me      GET  /api/auth/me（未登入回傳 null；user.mustChangePassword = 用暫時密碼登入，要先改密碼）
 * @property {(i: {currentPassword?: string, account?: string, password?: string, ext?: string}) => Promise<Session>} auth.updateMe PATCH /api/auth/me（改自己的帳號、密碼；只送 { ext } ＝改自己的分機，不用密碼）
 * @property {(i: {who: string, note?: string}) => Promise<{ok: true}>} auth.forgotPassword POST /api/auth/forgot-password（不用登入；通知系統管理員）
 * @property {() => Promise<{units: {id, name, titles: string[]}[]}>}   auth.signupOptions GET /api/auth/signup-options（不用登入；申請帳號可以選的單位、最低層職稱）
 * @property {(i: {name, unitId, title?, ext?, account, password, note?}) => Promise<{ok: true}>} auth.requestAccount POST /api/auth/signup（不用登入；通知系統管理員審核）
 * @property {() => Promise<MyAccess>}                                 auth.myAccess GET /api/auth/me/access（我的職權）
 *
 * @property {Object} passwordResets（需 user.manage）
 * @property {() => Promise<Object[]>}                                 passwordResets.list    GET  /api/password-resets
 * @property {(id: string, o: {userId?: string}) => Promise<{userId, name, account, tempPassword, expiresAt}>} passwordResets.approve POST /api/password-resets/:id/approve（發一天有效的暫時密碼）
 * @property {(id: string) => Promise<{ok: true}>}                     passwordResets.reject  POST /api/password-resets/:id/reject
 *
 * @property {Object} workflows
 * @property {() => Promise<Workflow[]>}                               workflows.list  GET  /api/workflows（含停用的）
 * @property {(def: Workflow, opts?: {announce?: {enabled: boolean, message?: string}}) => Promise<Workflow>} workflows.save POST /api/workflows（新增）／PUT /api/workflows/:id（修改）；需 workflow.manage；announce 時同時發布「新業務 / 業務異動」公告；viewers 只有 access.manage 能改
 * @property {(id: string, viewers: string[]) => Promise<Workflow>}    workflows.setViewers PUT /api/workflows/:id/viewers（🔐 資料權限：誰可以查看此業務的全部單據；需 access.manage）
 * @property {(id: string, startBy: string[]) => Promise<Workflow>}    workflows.setStartBy PUT /api/workflows/:id/start-by（🔐 資料權限：誰可以申請；['everyone'] = 所有人；需 access.manage 或 workflow.manage）
 *
 * @property {Object} workflowTemplates                                📐 流程模板（流程的樣子：欄位、階段與步驟、歸檔、數量管控、庫存連動）；都需要 workflow.manage
 * @property {() => Promise<Object[]>}                                 workflowTemplates.list    GET  /api/workflow-templates（內建的在前，builtIn: true，不能改、不能刪）
 * @property {(t: {id?: string, name: string, icon?: string, desc?: string, flow?: Object}) => Promise<Object>} workflowTemplates.save POST /api/workflow-templates／PUT /api/workflow-templates/:id（修改時沒給的欄位沿用原本的：沒給 flow = 只改名稱、圖示、說明；只給 { id, flow } = 只換內容）
 *                                                                     workflowTemplates.remove／deleted／restore：同下面「刪除與恢復」
 *
 * @property {Object} org                                             層級與各單位職稱
 * @property {() => Promise<{ranks: {id, name}[], units: {id, name, active, titles: {title, rankId}[]}[]}>} org.get GET /api/org（所有人；層級由低到高）
 * @property {(o: {ranks: {id?, name}[], units: {id, titles}[], unitOrder?: string[]}) => Promise<Object>} org.save PUT /api/org（需 unit.manage；層級表與職稱一起儲存；titles 順序＝格子裡由上到下，unitOrder＝單位由左到右）
 *
 * @property {Object} support
 * @property {(r: {topic?: 'help'|'restock', message?: string, page?: string, warehouseId?: string, item?: string, qty?: number}) => Promise<{sentTo: string[]}>} support.request POST /api/support/requests（送通知給系統管理員；restock 另送該倉庫的管理人員）
 *
 * @property {Object} warehouses
 * @property {() => Promise<Object[]>}                                 warehouses.list GET /api/warehouses（看得到的倉庫，附 canView、canManage、managerNames；warehouse.manage / access.manage 另含 managers、viewers）
 * @property {(wh: Object, opts?: {createWorkflow?: boolean}) => Promise<{warehouse: Object, workflow: Object|null}>} warehouses.save POST /api/warehouses／PUT /api/warehouses/:id（基本資料需 warehouse.manage；managers、viewers 需 access.manage；createWorkflow 需 workflow.manage）
 * @property {(id: string, opts?: {withWorkflows?: boolean}) => Promise<{id, name, workflows: string[]}>} warehouses.remove DELETE /api/warehouses/:id?withWorkflows=1（warehouse.manage；還有業務從這裡領要帶 withWorkflows（另需 workflow.manage）一起刪；恢復倉庫時一起回來）
 *
 * @property {Object} settings
 * @property {() => Promise<Record<string,string>>}                   settings.terms      GET /api/settings/terms（所有人；只回傳改過的用詞，見 domain/terms.js）
 * @property {(map: Record<string,string>) => Promise<Record<string,string>>} settings.saveTerms PUT /api/settings/terms（需 settings.manage）
 * @property {() => Promise<{pending: boolean, people?: number, warehouses?: number, items?: number}>} settings.setup GET /api/settings/setup（🚀 剛架好的系統：管理員要先匯入人員、領物）
 * @property {() => Promise<{pending: false}>} settings.finishSetup POST /api/settings/setup/finish（需要 user.manage）
 * @property {() => Promise<{maxDays: number, options: number[]}>}   settings.announce   GET /api/settings/announce（⏳ 公告最長顯示幾天；0 = 不限制）
 * @property {(b: {maxDays: number}) => Promise<{maxDays: number, options: number[]}>} settings.saveAnnounce PUT /api/settings/announce（需 announcement.policy）
 * @property {() => Promise<{title: string, defaultTitle: string}>}    settings.stocktake  GET /api/settings/stocktake（📋 盤存表的標題）
 * @property {(b: {title: string}) => Promise<{title: string, defaultTitle: string}>} settings.saveStocktake PUT /api/settings/stocktake（能管理任何一個倉庫）
 *
 * @property {Object} announcements
 * @property {(q?: {all?: boolean}) => Promise<Announcement[]>}      announcements.list   GET    /api/announcements（all=1 含下架與過期，需 announcement.manage）
 * @property {(a: Announcement) => Promise<Announcement>}              announcements.save   POST   /api/announcements／PUT /api/announcements/:id
 * @property {(id: string) => Promise<void>}                           announcements.remove DELETE /api/announcements/:id
 *
 * @property {Object} archives
 * @property {() => Promise<ArchiveTarget[]>}                          archives.list  GET  /api/archive-targets
 * @property {(t: ArchiveTarget) => Promise<ArchiveTarget>}            archives.save  POST /api/archive-targets／PUT /api/archive-targets/:id；需 archive.manage 或 data.manage（預設的電子歸檔改成紙本、停用要帶 unlock: true，之後就解開）
 * @property {() => Promise<{targets: (ArchiveTarget & {filed: number, expired: number})[], locations: string[], workflows: {id, name, icon, active, category, targetId, includeRejected, notify: number}[], canTargets: boolean, canWorkflows: boolean}>} archives.board GET /api/archive-board（🗄️ 歸檔設定；archive.manage、data.manage 或 workflow.manage）
 * @property {(b: {workflowIds: string[], targetId: string, includeRejected?: boolean}) => Promise<{target: {id, name}, moved: {id, name, from}[]}>} archives.assign POST /api/archive-board/assign（申請業務改歸檔到哪；目標要啟用中）
 * @property {(b: {targetIds: string[], kind: 'electronic'|'paper', location?: string, from?: string, copy?: boolean, places?: string[], unlock?: boolean}) => Promise<{kind, location, moved: {id, name, from, before: string[], after: string[]}[]}>} archives.place POST /api/archive-board/place（要不要紙本、紙本放哪；紙本可以放好幾個地點：from＝只搬那一份、copy＝多放一份、places＝直接指定全部（復原用）；預設的電子歸檔改成紙本要帶 unlock: true，不然 409 code BUILTIN）
 * @property {(b: {name: string, from?: string}) => Promise<{name, from?, moved: number}>} archives.saveLocation POST／PUT /api/archive-locations（紙本存放地點：新增／改名）
 * @property {(b: {name: string}) => Promise<{name}>}                 archives.removeLocation POST /api/archive-locations/remove（還放著歸檔目標就不能刪，409）
 *
 * @property {Object} records
 * @property {(query?: Object) => Promise<Page>}                      records.search  GET  /api/records/search（篩選＋排序＋分頁，只含有權限檢視的）
 * @property {(query?: Object) => Promise<WorkflowRecord[]>}          records.list    GET  /api/records（只回傳有權限檢視的）
 * @property {(id: string) => Promise<WorkflowRecord>}                 records.get     GET  /api/records/:id
 * @property {(workflowId: string, data: Object, extra?: {quotaReason?: string}) => Promise<MutationResult>} records.create POST /api/records（超量時 quotaReason 必填）
 * @property {(id: string, action: {taskId: string, decision: 'approve'|'reject'|'execute'|'confirm'|'problem'|'return', note?: string}) => Promise<MutationResult>} records.act POST /api/records/:id/actions（return＝退回補正，note 必填；已出庫不能退回）
 *   核准的結果多一個 undo: true＝10 分鐘內可以收回（沒扣庫存、沒登記歸檔、流程還沒結束）
 * @property {(id: string) => Promise<MutationResult>} records.undo POST /api/records/:id/undo（收回自己剛剛的核准；之後有人動過、超過 10 分鐘 → 409）
 * @property {(id: string, data: Object, extra?: {quotaReason?: string}) => Promise<MutationResult>} records.resubmit POST /api/records/:id/resubmit（只有申請人；RETURNED 才行；同單號從第一關重跑）
 * @property {(id: string, action: {taskId: string, note?: string}) => Promise<MutationResult>} records.remind POST /api/records/:id/remind（提醒還沒確認的人；10 分鐘一次）
 * @property {(id: string, taskId: string) => Promise<{id, name, unitName}[]>} records.signerOptions GET /api/records/:id/signers?taskId=（臨時加簽／會簽可以請誰）
 * @property {(id: string, action: {taskId, userId, kind: 'cosign'|'after', note?}) => Promise<MutationResult>} records.addSigner POST /api/records/:id/signers（臨時加簽／會簽）
 * @property {(id: string, action: {taskId, userId}) => Promise<MutationResult>} records.removeSigner POST /api/records/:id/signers/remove（取消還沒簽的）
 *
 * @property {Object} quota
 * @property {(workflowId: string, data: Object) => Promise<Object>} quota.check   POST /api/quota/check（填單時即時檢查本單位上限）
 * @property {(workflowId: string) => Promise<Object>} quota.items   GET /api/quota/items（填單「詳細資料」：每一樣的剩餘可領、本單位上限）
 * @property {Object} reports                 📊 報表（report.view 看全部；不然只看得到自己看得到的倉庫、管的單位、看得到全部單據的業務）
 * @property {() => Promise<{all: boolean, any: boolean}>} reports.available   GET /api/reports/available
 * @property {(q?: {from?: string, to?: string, warehouseId?: string, unitId?: string}) => Promise<Object>} reports.get   GET /api/reports（領用統計、庫存概況、申請統計）
 * @property {Object} audit                   📜 操作紀錄（audit.view）
 * @property {(q?: {from?: string, to?: string}) => Promise<{items: Object[], names: Object, local?: boolean, truncated?: boolean}>} audit.list   GET /api/audit（server.py 讀 audit.log）
 * @property {(ids: string[]) => Promise<Object>} audit.context   GET /api/audit/context（代號 → 名稱；server.py 內部用）
 *
 * @property {Object} locations                                     📍 倉庫依地點分類（地點＝倉庫的 location；見 core/locations.js）
 * @property {() => Promise<{locations: string[], canManage: boolean, warehouses: {id, name, icon, location, active, itemCount}[]}>} locations.list GET /api/locations（所有人；warehouses 只給能管理地點的人）
 * @property {(b: {name: string, from?: string}) => Promise<{name, from?, moved: number}>} locations.save POST /api/locations（新增）／PUT /api/locations（from = 原名稱：改名，裡面的倉庫一起改）；需 location.manage 或 warehouse.manage
 * @property {(b: {name: string}) => Promise<{name, moved: number}>} locations.remove POST /api/locations/remove（裡面的倉庫變成未指定地點）
 * @property {(b: {warehouseIds: string[], location: string}) => Promise<{location, moved: {id, name, from}[]}>} locations.move POST /api/locations/move（整個倉庫搬到某個地點；'' = 未指定；新地點自動新增）
 * @property {Object} inventory
 * @property {() => Promise<{id: string, name: string, unit: string, image: string, warehouseId: string}[]>} inventory.catalog GET /api/inventory/catalog（所有人，填單看圖選品項）
 * @property {(q: {warehouseId: string}) => Promise<{warehouseId: string, items: Object[], linkedWorkflows: Object[]}>} inventory.summary GET /api/warehouses/:id/summary（能查看此倉庫；available = 剩餘可領）
 * @property {(q: Object) => Promise<Page>}                            inventory.movements GET  /api/warehouses/:id/movements?itemId=&type=&from=&to=&keyword=&page=&pageSize=
 * @property {(item: InventoryItem) => Promise<InventoryItem>}         inventory.saveItem  POST /api/inventory/items（帶 warehouseId）／PUT /api/inventory/items/:id（能管理該倉庫）
 * @property {(r: {warehouseId: string, date?: string, supplier?: string, note?: string, lines: Array<{itemId: string, qty: number}|{newName: string, unit: string, qty: number}>}) => Promise<{receiptNo: string, date: string, supplier: string, note: string, movements: StockMovement[], createdItems: InventoryItem[]}>} inventory.receive POST /api/inventory/receipts（進貨單；新品項最低庫存 0、無圖片，直接建立）
 * @property {(a: {itemId: string, counted: number, reason: string}) => Promise<StockMovement>} inventory.adjust POST /api/inventory/adjustments
 * @property {(t: {fromWarehouseId: string, toWarehouseId: string, note?: string, lines: {itemId: string, qty: number}[]}) => Promise<{transferNo, from, to, lines, movements: StockMovement[], createdItems: InventoryItem[]}>} inventory.transfer POST /api/inventory/transfers（倉庫之間移轉；需要兩邊的管理權限）
 * @property {(q: {warehouseId: string, month?: string}) => Promise<{warehouseId, warehouseName, label, title, month, monthText, asOf, canEdit, rows: {no, itemId, name, unit, opening, in, out, closing, note, itemNote}[], totals}>} inventory.stocktake GET /api/warehouses/:id/stocktake?month=YYYY-MM（📋 盤存表；能查看此倉庫）
 * @property {(i: {warehouseId: string, rows: {line, name, unit, count, note}[], fileName?, title?, label?, month?, apply?: boolean}) => Promise<{create, change, same, missing, errors, warnings, monthNotice, applied}>} inventory.importStocktake POST /api/warehouses/:id/stocktake（📥 匯入盤存表；能管理此倉庫；apply=false 只比對）
 * @property {(i: {warehouseId: string, changes: {itemId, count?, was?, unit?, note?}[]}) => Promise<{warehouseId, warehouseName, changes, adjusted, updated, warnings}>} inventory.editStocktake PUT /api/warehouses/:id/stocktake（✏️ 直接改本月的盤存表；跟匯入同權限：能管理此倉庫）
 *
 * @property {Object} units
 * @property {() => Promise<Unit[]>}                                   units.list     GET  /api/units
 * @property {(u: Unit) => Promise<Unit>}                              units.save     POST /api/units／PUT /api/units/:id；需 unit.manage
 * @property {(id: string) => Promise<Object>}                        units.remove   DELETE /api/units/:id；需 unit.manage（還有人員或設定用到時 409）
 * @property {(q?: {month?: string}) => Promise<{month: string, rows: Object[]}>} units.usage GET /api/units/usage；需 unit.manage
 *
 * @property {Object} notifications
 * @property {() => Promise<Notification[]>}                           notifications.list      GET  /api/notifications
 * @property {(ids?: string[]|null) => Promise<void>}                  notifications.markRead  POST /api/notifications/read（null = 全部）
 * @property {(b: {targets: string[], message: string, important?: boolean}) => Promise<{count: number, names: string[]}>} notifications.quick POST /api/notifications/quick（📣 快速通知，需 notify.quick）
 *
 * @property {Object} realtime
 * @property {(onChange: () => void) => (() => void)}                  realtime.subscribe  資料可能有變動時呼叫 onChange；回傳取消訂閱函式
 *                                                                     （local：其他分頁寫入；api：輪詢 GET /api/notifications，或日後改 SSE GET /api/events）
 *
 * @property {Object} users                                            需要 user.manage（list 也接受 workflow.manage）
 * @property {() => Promise<User[]>}                                   users.list    GET   /api/users
 * @property {(id: string) => Promise<MyAccess>}                       users.access  GET   /api/users/:id/access（人員視窗的「🧾 他能做什麼」）
 * @property {(ids: string[]) => Promise<{count: number}>}            users.reorder PUT   /api/users/order（需 user.manage；組織圖拖曳改人員順序）
 * @property {(input: {name: string, account: string, password: string, role: Role, ext?: string}) => Promise<User>} users.create POST /api/users
 * @property {(input: {ids: string[], tempDays?: number}) => Promise<{expiresAt: string, rows: Object[], skipped: Object[], urls?: string[]}>} users.reissueTemp POST /api/users/temp-passwords（還沒登入設定的人重新產生暫時密碼，一次最多 20 人）
 * @property {(id: string, patch: {name?: string, title?: string, ext?: string, unitId?: string, role?: Role, active?: boolean, password?: string}) => Promise<User>} users.update PATCH /api/users/:id
 * @property {(id: string) => Promise<{pending: number}>}             users.remove  DELETE /api/users/:id（不能刪自己、要留一位系統管理員；以前的單據保留姓名）
 *
 * @property {Object} permissions                                     權限綁層級：{ 權限: 層級 id }（'' = 只有系統管理員）
 * @property {() => Promise<Object>}                                   permissions.get   GET /api/permissions（需 user.manage / access.manage / unit.manage）
 * @property {(map: Object) => Promise<Object>}                        permissions.save  PUT /api/permissions（需 user.manage）
 *
 * @property {Object} delegations                                     職務代理人：請假時，輪到他審核、處理的單由代理人處理（紀錄標「代 某某」）
 * @property {() => Promise<{mine: Object[], covering: Object[], candidates: Object[]}>} delegations.mine GET /api/delegations/mine（所有人；candidates＝自己設定時可以選的人）
 * @property {(q?: {userId?: string, status?: 'active'|'current'}) => Promise<Object[]>} delegations.list GET /api/delegations（需 delegation.manage／user.manage／unit.manage／access.manage／permission.grant）
 * @property {(d: {userId?: string, delegateId: string, from?: string, until: string, reason?: string}) => Promise<Object>} delegations.create POST /api/delegations（自己的：所有人；別人的：delegation.manage；最長 366 天）
 * @property {(id: string) => Promise<Object>}                        delegations.cancel POST /api/delegations/:id/cancel（本人、代理人、設定的人、delegation.manage）
 *
 * @property {Object} todos                                            📌 我的待辦：每個人自己記的事情（只有自己看得到；規則見 domain/todos.js）
 * @property {() => Promise<Object[]>}                                 todos.list    GET    /api/todos
 * @property {(t: {text: string, due?: string, time?: string, done?: boolean}) => Promise<Object>} todos.add POST /api/todos
 * @property {(id: string, patch: {text?: string, due?: string, time?: string, done?: boolean}) => Promise<Object>} todos.update PATCH /api/todos/:id
 * @property {(id: string) => Promise<Object>}                         todos.remove  DELETE /api/todos/:id（回傳刪掉的那件，↩ 復原時再 add）
 *
 * @property {Object} data                                             資料庫管理，需要 data.manage
 * @property {() => Promise<Object>}                                   data.stats     GET  /api/admin/stats
 * @property {(table: string, query?: Object) => Promise<Page>}        data.browse    GET  /api/admin/tables/:table?keyword=&sort=&dir=&page=&pageSize=
 * @property {(id: string, patch: {data?: Object, archiveTargetId?: string, reason: string}) => Promise<WorkflowRecord>} data.amendRecord POST /api/admin/records/:id/amend
 * @property {() => Promise<Object>}                                   data.backup    GET  /api/admin/backup
 * @property {(dump: Object) => Promise<void>}                         data.restore   POST /api/admin/restore（下載的備份檔，或資料檔 db.json／自動備份 db-….json）
 * @property {() => Promise<{folder: string, items: {name: string, time: string, reason: string, size: number}[]}>} data.autoBackups GET /api/admin/backups（伺服器 backups/ 裡的自動備份，新的在前）
 * @property {(name: string) => Promise<void>}                         data.restoreAutoBackup POST /api/admin/backups/restore（直接用某一份自動備份還原）
 * @property {(opts: {olderThanDays: number}) => Promise<{removed: number}>} data.purgeNotifications POST /api/admin/notifications/purge
 *
 * @property {Object} system
 * @property {() => Promise<void>}                                     system.reset  POST /api/system/reset（需 system.reset；僅測試環境）
 * @property {() => Promise<{on, status, url, error, installed}>}      system.publicLink    GET /api/system/public（🌐 公開網址，需 public.manage）
 * @property {(on: boolean) => Promise<{on, status, url, error}>}     system.setPublicLink PUT /api/system/public（開／關 Cloudflare 臨時通道）
 * @property {() => Promise<{autostart, startedAt, host, port, urls, background, here, log, platform, local?}>} system.serverInfo GET /api/system/server（🖥️ 系統開關，需 server.manage；backup＝最近一次自動備份；https＝{port, urls, ca, until, daysLeft} 或 null）
 * @property {() => Promise<{port: number|null, ca: boolean, secure: boolean}>} system.httpsInfo GET /api/https（不用登入）：這台有沒有另外開 https（手機改用 https、下載根憑證 /ca.crt）
 * @property {(on: boolean) => Promise<object>}                         system.setAutostart  PUT /api/system/server（開機自動開啟）
 * @property {(action: 'shutdown'|'restart') => Promise<{ok, restart, backup, backupProblem}>} system.serverPower   POST /api/system/server/shutdown｜restart（回應後才關）
 */

/**
 * 刪除與恢復（每一種資料都一樣）：
 *   remove(id)    DELETE /…/:id          軟刪除：從清單、選項消失，資料保留；有東西擋著時回 409 並說明是什麼
 *   deleted()     GET    /…/deleted       已刪除的清單：{ id, name, icon, deletedAt, deletedByName, … }
 *   restore(id)   POST   /…/:id/restore   恢復原狀；名稱已經被新的佔用時回 409
 * 品項：inventory.removeItem / deletedItems({ warehouseId }) / restoreItem；人員恢復可帶 { account }（原帳號被用走時）
 */
/** 介面方法清單：用於啟動時檢查實作是否完整 */
export const DATA_SOURCE_CONTRACT = {
  auth: ['login', 'logout', 'me', 'updateMe', 'forgotPassword', 'signupOptions', 'requestAccount', 'myAccess'],
  signups: ['list', 'approve', 'reject'],
  passwordResets: ['list', 'approve', 'reject'],
  workflows: ['list', 'save', 'setViewers', 'setStartBy', 'remove', 'deleted', 'restore', 'purge'],
  workflowTemplates: ['list', 'save', 'remove', 'deleted', 'restore', 'purge'],
  warehouses: ['list', 'save', 'remove', 'deleted', 'restore', 'purge'],
  announcements: ['list', 'save', 'remove', 'deleted', 'restore', 'purge'],
  settings: ['terms', 'saveTerms', 'trash', 'saveTrash', 'announce', 'saveAnnounce', 'stocktake', 'saveStocktake'],
  support: ['request'],
  org: ['get', 'save'],
  archives: ['list', 'save', 'remove', 'deleted', 'restore', 'purge', 'board', 'assign', 'place', 'saveLocation', 'removeLocation'],
  audit: ['context', 'list'],
  reports: ['available', 'get'],
  quota: ['check', 'items'],
  locations: ['list', 'save', 'remove', 'move'],
  inventory: ['catalog', 'summary', 'movements', 'saveTypes', 'saveItem', 'receive', 'adjust', 'transfer', 'stocktake', 'importStocktake', 'editStocktake', 'removeItem', 'deletedItems', 'restoreItem', 'purgeItem'],
  units: ['list', 'save', 'remove', 'deleted', 'restore', 'purge', 'usage', 'quotaItems'],
  assets: ['summary', 'list', 'get', 'nextNo', 'save', 'transfer', 'respond', 'cancelTransfer', 'setStatus', 'report', 'resolveReport', 'history', 'checks', 'checkItems', 'startCheck', 'confirm', 'closeCheck', 'remove', 'deleted', 'restore', 'purge', 'categories', 'saveCategory', 'removeCategory', 'deletedCategories', 'restoreCategory', 'purgeCategory'],
  // schedule(workflowId)：🗓️ 流程的排班表 { workflow, rows }（有開 ⏱️ 時間規則的業務）
  records: ['search', 'list', 'schedule', 'batch', 'batches', 'releaseBatch', 'get', 'create', 'act', 'undo', 'withdraw', 'void', 'remind', 'signerOptions', 'addSigner', 'removeSigner', 'resubmit'],
  notifications: ['list', 'markRead', 'quick'],
  realtime: ['subscribe'],
  users: ['list', 'access', 'reorder', 'create', 'importMany', 'reissueTemp', 'update', 'remove', 'deleted', 'restore', 'purge'],
  permissions: ['get', 'save'],
  grants: ['list', 'forUser', 'create', 'revoke'],
  delegations: ['mine', 'list', 'create', 'cancel'],
  data: ['stats', 'browse', 'amendRecord', 'backup', 'restore', 'autoBackups', 'restoreAutoBackup', 'purgeNotifications'],
  relations: ['overview', 'save', 'remove', 'dismiss'],
  // updateCell(rowId, { key, value, allowEmpty? } 或 { set: { 欄位: 值… }, allowEmpty? })：set＝🗓️ 排班表拖曳一次改好幾格
  registers: ['list', 'options', 'get', 'save', 'remove', 'deleted', 'restore', 'purge', 'addRow', 'importRows', 'removeRows', 'updateRow', 'updateCell', 'removeRow', 'restoreRow'],
  // 📎 附件：upload(File) → { id, name, size, type }；src(id) → 下載／顯示用的網址（同步）
  files: ['upload', 'src'],
  system: ['reset', 'storage', 'setArchiveFiles', 'browseFolders', 'createFolder', 'moveData', 'setBackupFolder'],
};

/**
 * 確認資料來源實作了所有方法，缺少時在啟動時就報錯（而不是點到某個按鈕才壞）
 * @returns {DataSource}
 */
export function assertDataSource(ds) {
  const missing = [];
  for (const [ns, methods] of Object.entries(DATA_SOURCE_CONTRACT)) {
    for (const m of methods) if (typeof ds?.[ns]?.[m] !== 'function') missing.push(`${ns}.${m}`);
  }
  if (missing.length) throw new Error(`DataSource 缺少方法：${missing.join(', ')}`);
  return ds;
}
