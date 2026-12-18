/**
 * App 控制器：畫面狀態、路由、使用者動作、即時更新
 *
 * 只透過 DataSource（data/contracts.js）存取資料，不直接碰 localStorage 或 fetch。
 */
import { $, esc } from '../shared/html.js';
import { nowISO, ymd, fmtTime, toDateInput, relTime } from '../shared/time.js';
import { displayName, titleLabel, isActive, actText } from '../domain/constants.js';
import { findTask, summaryOf, deductTaskOf, stockOutText, isRestockFlow, returnTargets, flowOf, activeTasks, waitingSince, addQuotaGate, daysLink, spanDays } from '../domain/workflows.js';
import { EVERYONE, orgSlot, slotLabel, setPersonIn, userSlot, namesOf, slotMatches, ASSIGNEE_SUPERVISOR, APPLICANT } from '../domain/assignees.js';
import { PERMISSION_DEFS, PERMISSION_KEYS, grantUntil } from '../domain/permissions.js';
import { grantsSection, grantUntilText } from './views/grants.js';
import { ADV_OPTS } from './views/page-help.js';
import { userDelegationsSection } from './views/delegations.js';
import { createAccess } from '../core/access.js';
import { validateFormData, validateNewUser, validatePassword, validateTitle, validateExt } from '../core/validation.js';
import { validateWorkflow, validateArchiveTarget, validateUnit, newId, newFieldKey, ITEM_TYPES } from '../core/workflow-rules.js';
import { templateFromFlow, templateFromSelection, insertTemplate, applyTemplateAsBase, templateStats, BUILTIN_TEMPLATES } from '../domain/workflow-templates.js';
import { buildArchiveIndex } from '../core/query.js';
import { UI } from './components.js';
import { scrollSnapshot, scrollRestore } from './keep-scroll.js';
import { createNotifier } from './notifier.js';
import { blankWorkflow, toDraft, defaultField, defaultTask, getPath, setPath, dropDanglingRefs } from './workflow-draft.js';
import { headerView, mobileMenuSheet, visibleMenu, RECORDS_MENU } from './views/header.js';
import { finderModal, finderList, finderSearch } from './views/finder.js';
import { helpPanel, helpLog, helpText, HELP_QUICK } from './views/helpdesk.js';
import { HELP_TOPICS, HELP_FAQ, RECORD_ID_RE, CONTACT_RE, isGreet, isThanks, normalizeAsk, helpMatch, matchWorkflows, matchItems, matchUnits, matchEntries } from '../domain/helpdesk.js';
import { supervisorChain, nearestSupervisors } from '../domain/units.js';
import { wizardView, opAnswerText, slotsText } from './views/workflow-wizard.js';
import { applyOps, opNext, opDone, findTask as wizFindTask } from '../domain/wizard-ops.js';
import { buildWizardDraft, currentStep, prevStep, splitList, guessFieldType, pruneAnswers, fieldSuggestions, rejectChoices, rejectText, rejectUnfinished, sameReject, usedLabels, condChoices as wizCondChoices, extraDeadlineActs, blockMenu, dropBlock, blockAt } from '../domain/workflow-wizard.js';
import { SYSTEM_MENU } from './views/panels.js';
import { loginView } from './views/login.js';
import { homeView, batchBarHtml } from './views/home.js';
import { changeAccessNode, setAccessNode, accessPicked } from './access-tree.js';
import { recalcOutputs, formModal, stepFillModal, readDeadlines, readFormInput, readFormWarehouse, showFieldErrors, quotaBoxHtml, linesSumHtml, LINE_ON, LINE_OFF, pickInfoHtml, pickGroups, pickGrid } from './views/form.js';
import { recordLines, toMultiItem, fieldText } from '../domain/item-lines.js';
import { searchWords } from '../shared/search.js';
import { warehouseIdsOf } from '../domain/warehouses.js';
import { unitsView, unitModal } from './views/units.js';
import { inventoryView, ledgerView, stockResults, itemsResults, emptyInvList, receiveModal, receiptLineHtml, NEW_ITEM, OTHER_UNIT, readUnitPick, adjustModal, itemModal, autoLabel, imagePreviewModal, warehouseModal, transferModal, transferLineHtml } from './views/inventory.js';
import { slotChips } from './views/access-picker.js';
import { dataAccessView, warehouseAccessModal, workflowViewersModal, dataAccessPeopleFilters, dataAccessPeopleBody, dataAccessPersonModal, dataAccessUnitModal } from './views/data-access.js';
import { orgView } from './views/org.js';
import { orgTabs, orgModeSwitch } from './views/org-tabs.js';
import { permissionsView, permissionModal, PERM_GROUP_STYLE, permPeopleFilters, permPeopleBody, permPersonModal, permUnitModal, unitGrantsOf } from './views/permissions.js';
import { createOrg, orgNames } from '../domain/org.js';
import { readOrgPick } from './views/org-picker.js';
import { VIEW_LABELS, returnBanner, PERM_DEST, destLabel } from './views/links.js';
import { defaultArchiveTargetId, DEFAULT_ARCHIVE_TARGET_ID, placesOf } from '../domain/archives.js';
import { resizeImage } from './image.js';
import { setTerms, getTerms, t } from './terms.js';
import { termsView, termsPreview } from './views/terms.js';
import { TERM_DEFS, normalizeTerms } from '../domain/terms.js';
import { applyView, serviceList, serviceInfoModal } from './views/apply.js';
import { archiveView, archiveResults, printRegister, folderTitle } from './views/archive.js';
import { announcementsAdminView, announcementModal, allAnnouncementsModal, quickNotifyModal } from './views/announcements.js';
import { validateAnnouncement, categoryOf } from '../core/announcements.js';
import { addDaysDate } from '../domain/announcements.js';
import { validateItem, validateReceipt, validateAdjustment, validateTransfer } from '../core/inventory.js';
import { monthOptions, readTables, guessWarehouse, cleanTitle, STOCKTAKE_DEFAULT_TITLE } from '../core/stocktake.js';
import { stocktakeOds, stocktakeCsv, stocktakeFileName } from '../core/stocktake-file.js';
import { readSpreadsheet } from '../shared/spreadsheet.js';
import { tempExportPickModal, tempExportResultModal, tempMessage } from './views/temp-export.js';
import { storeDump } from '../data/local/storage-service.js';
import { stocktakeModal, stocktakePreview, stocktakeEditBar, stocktakeImportBody, stocktakeTemplateSheets } from './views/stocktake.js';
import { locationsModal, locationsBody } from './views/locations.js';
import { archiveSetupView, archiveSetupBody, archiveWfModal, archivePlaceOptions, archivePickTargetModal } from './views/archive-setup.js';
import { monthKey } from '../domain/units.js';
import { MOVEMENT_TYPES } from '../domain/inventory.js';
import { defaultSortDir } from '../domain/item-query.js';
import { purgeAtOf, TRASH_DEFAULT_DAYS } from '../domain/trash.js';
import { setTrashContext, trashView, TRASH_KINDS } from './views/trash.js';
import { detailDrawer } from './views/detail.js';
import { signerModal, waitingFor } from './views/records.js';
import { batchModal, batchListModal, batchSheets } from './views/batch.js';
import { DEFAULT_BATCH_SCHEDULE, pickupVar } from '../domain/batch.js';
import { groupPicker, peopleGroups } from './views/group-picker.js';
import { historyView, historyResults, buildCsv, toCsv } from './views/history.js';
import { storageView, folderPicker } from './views/storage.js';
import { publicLinkView } from './views/public-link.js';
import { serverControlView, serverStoppedView } from './views/server-control.js';
import { relationsView, relationModel, relationSheet, sheetOptions, RELATION_FIELDS, DEFAULT_FIELDS } from './views/relations.js';
import { suggestGroups, pairKey, nameKey, RELATION_KINDS } from '../domain/relations.js';
import { notifyCategory } from '../domain/notifications.js';
import { databaseView, browseView, archiveTargetModal, archiveLocRow, amendModal, jsonModal, DB_TABLES, cellText } from './views/database.js';
import { workflowListView, workflowEditorView, workflowCanvasView, canvasBlockModal, canvasBlockBody, DEDUCT_WHEN, setPreviewUnits, condTarget, ADV_OPEN, advKey, advSecKey, notifyPreviewHtml } from './views/workflow-editor.js';
import { NOTIFY_TEXT_MAX, NOTIFY_TEXT_KEYS, varNames } from '../domain/notify-vars.js';
import { condFields, COND_OPS, TIMEOUT_TYPES, TIMEOUT_MAX_LEVELS, timeoutLevels, nextLevelAfter, deadlineTargets, cleanDeadline, fixElses, stageGroups, setSourceNamer, newTimeCond, isTimeRule, timeTypeOf, QUOTA_FIELD, TIME_COND_LABEL, flowChecksText, timeCondText, sendLimits, whenMet, leafRules, dropRules, isAny, DUP_FIELD, SUM_FIELD, WHO_FIELD, NOW_FIELD, TODAY, REF_OPS, opsOfKind, condKind, newCondRule, ruleOpChanged, MAX_RULES, rejectExit } from '../domain/conditions.js';
import { autoMapSubflow } from '../domain/subflow.js';
import { setFileSrc, fileChips, readFiles } from './views/attachments-ui.js';
import { FILE_LIMITS, sizeText } from '../domain/attachments.js';
import { templateSidebar, templateModal, templatePanelBody, saveTemplateForm, editTemplateForm, flowPickForm } from './views/workflow-templates.js';
import { adminView, userFormModal, userEditModal, titleOptions, rankHint, tempPasswordModal, signupApproveModal, setRankVisible } from './views/admin.js';
import { accountView, myAccessItems, personAccessSection, jumpConfirmModal, forcePasswordView, forgotPasswordModal, signupModal } from './views/account.js';
import { ASSET_STATUS, CHECK_RESULTS, usedYears } from '../domain/assets.js';
import { assetsView, assetCategoryModal, assetFormModal, assetTransferModal, assetStatusModal, assetReportModal, assetDetailModal, assetTodoCard } from './views/assets.js';
import { accountMenu, notificationsPanel } from './views/panels.js';
import { httpsGuide, httpsBanner } from './views/https-guide.js';
import { todoSection, todoHomeCard } from './views/todos.js';
import { auditView } from './views/audit.js';
import { reportsView, reportRange, reportSheets, restockModal } from './views/reports.js';
import { tablesOds, tablesCsv, tablesXlsx } from '../core/table-file.js';
import { previewModal, previewTable, printSheet } from './views/preview.js';
import { importRowsFromBook, importTemplateSheets, importStartModal, importPreview, importResultSheet } from './views/user-import.js';
import { setupView } from './views/setup.js';
import { guessCategory, splitWords, OTHER_GROUP, TYPE_NAME_MAX } from '../domain/item-groups.js';
import { blankRegister, nextFieldKey, cellText as regCellText, registerSheet, rowMatches, rowFilterMatch, activeFilters, sortRows, cleanSort, sortType, sortLabel, dirLabel, DEFAULT_SORT, importPlan, findHeader, registerTemplate, REG_LIMITS } from '../domain/registers.js';
import { registersView, rowModal, registerEditModal, importModal, cellEditor } from './views/registers.js';
import { regViewSwitch, recordScheduleView } from './views/register-schedule.js';
import { splitOptions } from './views/options-editor.js';
import { guessConflict, conflictOn, rulesOf, newRule, RULE_TYPES, RULE_MAX, scopeText } from '../domain/conflicts.js';
import { schedStep, moveSet } from '../domain/schedule.js';
import { itemTypesModal, typeOfItem } from './views/item-types.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const BOM = '\uFEFF'; // CSV 開頭加 BOM：Excel 開啟中文不亂碼
const REMEMBER_KEY = 'wf.rememberLogin'; // 這台裝置上次有沒有勾「保持登入」（下次登入照著勾）
/** 拖曳經過可以放的格子：變藍（搬過來）或變綠（複製）；用主題的 CSS 變數，深色模式自動對應（ui/theme.js） */
const DROP_HI = {
  move: { background: 'rgb(var(--b-blue-50))', borderColor: 'rgb(var(--l-blue-600))' },
  copy: { background: 'rgb(var(--b-green-50))', borderColor: 'rgb(var(--l-green-600))' },
};
const emptyFilters = () => ({
  wf: '', status: '', kw: '', person: '', mine: '', from: '', to: '', range: '', archive: '', quota: '', unitId: '',
  sort: 'newest', page: 1, fields: {},
});
const emptyDb = () => ({ tab: 'overview', table: 'records', keyword: '', sort: '', dir: 'desc', page: 1 });
const emptyInv = () => ({ tab: 'stock', warehouseId: '', query: { itemId: '', type: '', from: '', to: '', keyword: '', page: 1 }, list: emptyInvList() });
const emptyApply = () => ({ q: '', category: '' });
const emptyArc = () => ({ targetId: '', year: '', q: '', expired: false, page: 1 });
const emptyAssets = () => ({
  tab: 'list', filters: { keyword: '', category: '', status: '', unitId: '', flag: '', hkeyword: '', action: '' }, page: 1, hpage: 1,
  ck: { checkId: '', result: '', unitId: '', category: '', keyword: '' }, cpage: 1, // 🔍 盤點明細的篩選、頁數
});
const freshState = () => ({ view: 'home', filters: emptyFilters(), openRecordId: null, db: emptyDb(), inv: emptyInv(), apply: emptyApply(), arc: emptyArc(), assets: emptyAssets() });

/**
 * @param {import('../data/contracts.js').DataSource} ds
 * @param {typeof import('../config.js').CONFIG} config
 */
export function createApp(ds, config) {
  setFileSrc((id) => ds.files.src(id)); // 📎 附件的網址
  const App = {
    state: freshState(),
    /** @type {import('../data/contracts.js').Session|null} */
    session: null,
    access: createAccess(() => []),
    workflows: [],
    records: [],
    admin: { users: [], rolePermissions: {} },
    editor: { draft: null, users: [], errors: [], archives: [] },
    archives: [],
    units: [],
    invSummary: { items: [], missing: [] },
    catalog: [], // 品項目錄（名稱、單位、圖片），填單看圖選用
    _itemImage: '',
    announcements: [],
    expandedAnnouncements: new Set(),
    _seen: null, // 已看過的公告與申請業務 id（判斷「新上線」提示用）
    navOpen: null, // 目前展開的導覽下拉（'records' / 'biz' / 'stock' / 'org' / null）
    /** 首頁待辦的排序（記在這台裝置上） */
    todoSort: (() => { try { return localStorage.getItem('wfproto.todoSort') || 'wait'; } catch { return 'wait'; } })(),
    proxyOpen: false, // 首頁「🤝 可代理的」有沒有展開
    returnTo: null, // 「前往… ↗」跳過去之前的畫面 { view, label, unsaved, inv }（見 jumpTo / returnBack）
    _headerArgs: null,
    _invSeq: 0,
    _arcSeq: 0,
    _quota: null,
    _quotaSeq: 0,
    dbResult: null,
    _historySeq: 0,
    _dbSeq: 0,
    _searchTimer: null,
    notifier: null,
    _live: { busy: false, pending: false },

    user() { return this.session?.user ?? null; },
    ctx() { return { user: this.user(), access: this.access }; },
    subtitle() { return config.DATA_SOURCE === 'local' ? '互動原型・假資料模式' : ''; },
    findWorkflow(id) { return this.workflows.find((w) => w.id === id) || null; },

    /* ================= 啟動 ================= */
    async init() {
      this.registerServiceWorker();
      setSourceNamer((src) => this._srcName(src)); // 🔀 條件「撞到「值班表」」的名字
      this.notifier = createNotifier({
        onOpenRecord: (n) => this.openNotification(n.id, n.recordId, n.link?.view, n.link?.warehouseId),
        onOpenList: () => this.openNotifications(),
      });
      // 點選單以外的地方就收起導覽下拉
      document.addEventListener('click', (e) => {
        if (this.navOpen && !e.target.closest('[data-nav-menu]')) this.closeNav();
      });
      document.addEventListener('keydown', (e) => this.onKey(e));
      this._installBatchHold();
      this._watchHeader();
      // 🧮 計算欄位：表單裡的數字一改就重算（打字、按 ＋／−、選品項都算）
      const recalc = () => { if (document.querySelector('output[data-calc]')) setTimeout(() => recalcOutputs(), 0); }; // 等按鈕的處理先改好數字
      ['input', 'change', 'click'].forEach((ev) => document.addEventListener(ev, recalc, true));
      new MutationObserver(recalc).observe(document.body, { childList: true, subtree: true }); // 表單剛打開：先算一次
      // 即時更新：別人（或別的分頁）改了資料 → 重新整理畫面並提醒新通知
      ds.realtime.subscribe(() => this.onLiveChange());
      // 🆕 系統更新過（重新啟動成新版）：提醒重新整理一次（正在填的東西先送出再按）
      window.addEventListener('storesystem:updated', () => {
        this._serverUpdated = true;
        if (!this.session) return location.reload(); // 在登入頁：沒有填到一半的東西，直接換新版
        if (this._updateToast || this._serverStopped) return;
        this._updateToast = true;
        UI.toast('🆕 系統更新了：重新整理一下就是新版（正在填的先送出或存草稿）', 'notify', { duration: 30 * 60_000, action: { label: '🔄 重新整理', onClick: () => location.reload() } });
      });
      await this.render();
    },

    /** 全畫面的按鍵：Esc 關掉選單／視窗／明細；🧩 方塊選好的按 Delete／Backspace 刪除 */
    onKey(e) {
      // 🔍 找功能：/ 或 Ctrl／⌘＋K（在輸入框裡打字不算）
      const typing = e.target?.closest?.('input, select, textarea, [contenteditable]');
      if (this.session?.user && !UI.isModalOpen() && ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))) {
        e.preventDefault();
        this.openFinder();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.state.view === 'workflow-edit' && this.editor.mode !== 'detail'
        && !UI.isModalOpen() && !e.target?.closest?.('input, select, textarea, [contenteditable]') && this._selCount()) {
        e.preventDefault(); // 在輸入框裡打字不算
        this.wfDeleteSel();
        return;
      }
      if (e.key !== 'Escape') return;
      if (this.navOpen) { this.closeNav(true); return; }
      if (UI.isModalOpen()) UI.closeModal();
      else if (this.state.openRecordId) this.closeDetail();
    },

    /**
     * 手機跳出通知要透過 service worker（src/sw.js）；加到主畫面用 src/manifest.webmanifest（index.html 已經連好）
     * 只有安全連線（https、或這台電腦的 127.0.0.1）才能註冊；點了通知回來時打開那一則
     */
    registerServiceWorker() {
      if (!('serviceWorker' in navigator) || !window.isSecureContext || location.protocol === 'file:') return;
      navigator.serviceWorker.register('src/sw.js').catch(() => { /* 註冊不了就用一般的桌面通知 */ });
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data?.type !== 'open-notification' || !this.session) return;
        const n = e.data.n || {};
        this.openNotification(n.id || '', n.recordId || '', n.view || '', n.warehouseId || '');
      });
    },
    /** 從通知點開新視窗（#n=…&r=…）：登入後打開那一則，網址還原 */
    _openNotificationFromUrl() {
      if (!location.hash.startsWith('#n=')) return;
      const q = new URLSearchParams(location.hash.slice(1));
      history.replaceState(null, '', location.pathname + location.search);
      if (q.get('n') || q.get('r')) this.openNotification(q.get('n') || '', q.get('r') || '', q.get('v') || '', q.get('w') || '');
    },

    /** 即時更新（同時間只跑一次，期間又有變動就結束後再跑一次） */
    async onLiveChange() {
      if (!this.session || this._serverStopped) return; // 🖥️ 系統關掉了：不要一直去問
      // 拖曳中不要重畫：重畫會把拖著的東西換掉，半透明的影子卡在畫面上、放不下去 → 放開後再更新
      if (this.dragPreview?.active() || this.touchDrag?.active()) {
        this._live.dragWait ||= Date.now();
        if (Date.now() - this._live.dragWait < 30000) {
          clearTimeout(this._live.later);
          this._live.later = setTimeout(() => this.onLiveChange(), 700);
          return;
        }
        this.dragPreview?.cleanup(); // 等太久（拖曳的狀態沒清掉）：收掉，照常更新
      }
      this._live.dragWait = 0;
      // ✏️ 正在表格上直接改一格：重畫會把輸入框換掉 → 改完（存好或不改）再更新
      if (document.querySelector('[data-cell-input]:focus')) { this._live.afterEdit = true; return; }
      if (this._live.busy) { this._live.pending = true; return; }
      this._live.busy = true;
      try {
        do {
          this._live.pending = false;
          await this._render({ live: true });
        } while (this._live.pending);
      } catch (err) {
        console.error(err);
      } finally {
        this._live.busy = false;
      }
    },

    /* ================= 錯誤處理 ================= */
    handleError(err) {
      console.error(err);
      if (err?.status === 401 && this._serverUpdated) return location.reload(); // 🆕 系統更新後被登出：直接載入新版的登入頁
      if (err?.status === 401 && this.session) {
        this.session = null;
        UI.toast('⚠ 登入已失效，請重新登入', 'warn');
        this.render();
        return;
      }
      if (err?.code === 'PASSWORD_CHANGE_REQUIRED') {
        UI.toast('🔒 請先設定新密碼', 'warn');
        this.render();
        return;
      }
      // 沒權限：至少可以請系統管理員協助（右上角頭像 →「🙋 請系統管理員協助」）
      // 存不進去（NAS 斷線、資料檔被別的程式改過…）：那次的動作沒有算，訊息比較長，留久一點
      if (err?.code === 'STORAGE_ERROR') { UI.toast(`💾 ${err.message}`, 'error', { duration: 15000 }); return; }
      const hint = err?.status === 403 && this.user()?.role !== 'admin' ? '。需要的話，可以從右上角頭像 →「🙋 請系統管理員協助」' : '';
      UI.toast(`⚠ ${err?.message || '發生未預期的錯誤'}${hint}`, 'error', hint ? { duration: 8000 } : undefined);
    },

    async run(task) {
      try { return await task(); }
      catch (err) { this.handleError(err); return undefined; }
    },

    showEvents(events = []) {
      // 一次處理好幾張（一起核准）：一樣的提示合成一則，後面寫幾張
      const out = [];
      const toast = (msg, kind, opts) => { const o = out.find((x) => x.msg === msg); if (o) o.n++; else out.push({ msg, kind, opts, n: 1 }); };
      // 📣 同一步通知不同的人（每張單的申請人）：合成「→ 甲、乙、丙」
      const told = new Map();
      events.filter((ev) => ev.type === 'notify').forEach((ev) => {
        const g = told.get(ev.label) || { n: 0, names: [] };
        g.n++;
        String(ev.names || '').split('、').filter(Boolean).forEach((x) => { if (!g.names.includes(x)) g.names.push(x); });
        told.set(ev.label, g);
      });
      told.forEach((g, label) => {
        const who = g.names.length > 4 ? `${g.names.slice(0, 3).join('、')} 等 ${g.names.length} 人` : g.names.join('、');
        out.push({ msg: `📣 ${label} → ${who}${g.n > 1 && g.names.length === 1 ? `（${g.n} 張）` : ''}`, kind: 'notify', n: 1 });
      });
      for (const ev of events) {
        if (ev.type === 'repeat') toast(`👤 ${ev.note.replace(/，這一關自動通過$/, '')}，「${ev.label}」${ev.partial ? '這一位也一起通過了，接著輪下一位' : '也一起通過了'}`, 'info', { duration: 6000 });
        if (ev.type === 'wait') toast(`${String(ev.note).startsWith('📅') ? '' : '⏳ '}${ev.note}`, 'info', { duration: 6000 });
        if (ev.type === 'nosup') toast(`⏭「${ev.label}」跳過：${ev.note.replace(/，這一關跳過$/, '')}`, 'info', { duration: 6000 });
        if (ev.type === 'register' && ev.register) toast(`📒 已登記到「${ev.register.name}」（${ev.label}）`, 'success');
        if (ev.type === 'archive') toast(`🗄️ ${ev.recordId} 已歸檔${ev.archiveNo ? `：${ev.targetName}・${ev.archiveNo}` : ''}`, 'success');
        if (ev.type === 'reject') toast(`✖ ${ev.recordId} 已駁回，流程結束`, 'error');
        if (ev.type === 'return') toast(ev.to ? `↩ ${ev.recordId} 已退回「${ev.to}」重新處理` : `↩ ${ev.recordId} 已退回申請人補正，改好會重新送出`, 'success', { duration: 6000 });
        if (ev.type === 'problem') toast(`⚠️ 已回報「${ev.label}」有問題${ev.names ? `，已通知 ${ev.names}` : ''}`, 'warn', { duration: 6000 });
        if (ev.type === 'remind') toast(`🔔 已提醒 ${ev.names} ${actText('', '確認', ev.label)}`, 'notify');
        if (ev.type === 'stockout') toast(`📦 已自動扣庫存：${ev.label}`, 'success');
        if (ev.type === 'stockin') toast(`📥 已入庫：${ev.label}`, 'success');
        if (ev.type === 'stockfix') toast(ev.restock ? `📥 倉庫裡沒有這個品項，已交給倉庫管理人員補入庫（${ev.label}）` : `📦 帳上庫存不夠扣，已交給倉庫管理人員補扣帳（${ev.label}）`, 'warn', { duration: 8000 });
        // 看不到該倉庫的人拿不到數字（names 為空）
        if (ev.type === 'lowstock') toast(ev.names ? `📦 ${ev.label} ${t('stock.available')} ${ev.names}，已通知庫存管理人員補貨` : `📦 ${ev.label} 庫存偏低，已通知倉庫管理人員補貨`, 'warn', { duration: 6000 });
      }
      out.forEach((o) => UI.toast(o.n > 1 ? `${o.msg}（${o.n} 張）` : o.msg, o.kind, o.opts));
    },

    /* ================= 渲染 ================= */
    render() { return this.run(() => this._render()); },

    /**
     * @param {{ live?: boolean }} opts live = 即時更新觸發：不打斷正在輸入的畫面（歷史篩選、流程編輯器）
     */
    async _render({ live = false } = {}) {
      this.session = await ds.auth.me();
      const user = this.user();
      if (!user && this._serverUpdated) return location.reload(); // 🆕 系統更新後被登出：直接載入新版的登入頁
      if (!user) return this.renderLogin();
      if (user.mustChangePassword) return this.renderForcePassword({ live });

      const [workflows, records, notifications, archives] = await Promise.all([
        ds.workflows.list(), ds.records.list(), ds.notifications.list(), ds.archives.list(),
      ]);
      this.units = await ds.units.list();
      setPreviewUnits(this.units); // 流程預覽上的條件：「申請人的單位 是 一堂」
      this.announcements = await ds.announcements.list();
      this.drafts = await ds.drafts.list().catch(() => []); // 📝 填到一半的申請單
      this.todos = await ds.todos.list().catch(() => []); // 📌 自己記的待辦
      this.catalog = await ds.inventory.catalog();
      this.warehouses = await ds.warehouses.list(); // 看得到的倉庫（附 canView / canManage）
      this.assetSummary = await ds.assets.summary(); // 🏷️ 財產：我保管幾件、要處理幾件
      this.orgData = await ds.org.get(); // 層級與各單位職稱
      this.org = createOrg(this.orgData);
      setTerms(await ds.settings.terms());
      this.trashDays = (await ds.settings.trash()).days; // 已刪除的資料保留幾天（刪除時提醒用）
      this.announceMax = (await ds.settings.announce().catch(() => ({ maxDays: 0 }))).maxDays; // ⏳ 公告最長顯示幾天
      this.setup = await ds.settings.setup().catch(() => ({ pending: false })); // 🚀 剛架好的系統：管理員先匯入人員、領物
      this.workflows = workflows;
      this.archives = archives;
      this.records = records;
      const { permissions } = this.session;
      // 職務代理：我現在代理誰（後端在 session 給），輪到他的步驟也算我的
      this.access = createAccess((u) => (u?.id === user.id ? permissions : []), (id) => this.findWorkflow(id), this.org,
        { delegatorsOf: (u) => (u?.id === user.id ? this.session.delegators || [] : []) });

      const can = (p) => this.access.can(user, p);
      setTrashContext({ days: this.trashDays, canSet: can('trash.manage') });
      setRankVisible(user.role === 'admin'); // 🪜 人的層級只給系統管理員看
      const allowed = {
        home: true, history: true, apply: true, archive: true, account: true, registers: true,
        trash: can('trash.manage'),
        audit: can('audit.view'),
        // 📊 報表：看全部報表的權限；或看得到的倉庫、自己管的單位、看得到全部單據的業務（後端照同樣的規則篩）
        reports: can('report.view') || this.warehouses.some((w) => w.canView)
          || this.units.some((x) => x.active !== false && (x.supervisors || []).includes(user.id))
          || workflows.some((w) => this.access.canViewAllOf(user, w.id)),
        announcements: can('announcement.manage'),
        settings: can('workflow.manage'),
        // 🗄️ 歸檔設定：管歸檔目標的人；設定流程的人也可以（把業務拖到別的目標）
        'archive-setup': can('archive.manage') || can('data.manage') || can('workflow.manage'),
        'workflow-edit': can('workflow.manage') && !!this.editor.draft,
        access: can('user.manage'),
        database: can('data.manage'),
        units: can('unit.manage'),
        org: can('unit.manage') || can('permission.grant') || can('delegation.manage'), // 只有「臨時開權限」「設定職務代理人」：組織圖只看、點人名設定
        inventory: this.warehouses.some((w) => w.canView) || can('warehouse.manage') || can('location.manage'),
        terms: can('settings.manage'),
        storage: can('storage.manage'),
        public: can('public.manage'),
        server: can('server.manage'),
        relations: false, // 下面算：看得到倉庫或財產
        // 🏷️ 財產：有權限看全部、自己有保管或等接收的、單位主管
        assets: (() => { const a = this.assetSummary || {}; return !!(a.canViewAll || a.canManage || a.canCategories || a.mine || a.receive || a.supervisor); })(),
        'data-access': can('access.manage'),
        permissions: can('user.manage') || can('unit.manage') || can('access.manage'),
      };
      allowed.relations = allowed.inventory || allowed.assets;
      this._allowed = allowed; // 「前往…」之前先確認看得到那一頁
      if (!allowed[this.state.view]) this.state.view = can('workflow.manage') && this.state.view === 'workflow-edit' ? 'settings' : 'home';

      // 待辦分兩種：承辦（自己負責的，數字顯示在選單上）、代理（有代理權限才有，另外列）
      const todo = records.filter((r) => this.access.ownTasks(user, r).length);
      const proxyTodo = records.filter((r) => !this.access.ownTasks(user, r).length && this.access.proxyTasks(user, r).length);
      const toFix = records.filter((r) => r.applicantId === user.id && r.status === 'RETURNED'); // ↩ 被退回、等自己補正
      this._sysTodo = this._systemTodos({ todo, toFix });
      this._headerArgs = {
        user, access: this.access, view: this.state.view, todoCount: todo.length + toFix.length,
        unread: notifications.filter((n) => !n.read).length, subtitle: this.subtitle(),
        warehouses: this.warehouses.filter((w) => w.canView), canAddWarehouse: can('warehouse.manage'), canReports: allowed.reports, canRelations: allowed.relations,
        assetNav: allowed.assets ? {
          show: true,
          label: this.assetSummary.canViewAll || this.assetSummary.canManage ? '🏷️ 財產清冊'
            : this.assetSummary.mine || this.assetSummary.receive || this.assetSummary.supervisor ? '🏷️ 我保管的財產' : '🏷️ 財產類別',
          badge: (this.assetSummary.receive || 0) + (this.assetSummary.check || 0) + (this.assetSummary.reports || 0),
        } : null,
      };
      this.renderHeader();
      this.notifier.process(notifications);
      if (!this._urlNotifDone) { this._urlNotifDone = true; setTimeout(() => this._openNotificationFromUrl(), 0); }
      this.announceNewThings(user);

      const main = $('#app-main');
      if (this.state.view !== 'workflow-edit') main.classList.remove('lg:max-w-7xl'); // 編輯流程開著模板時放寬的畫面
      // 同一頁重畫（勾選、展開、別人改了資料）：左右捲動的表格等留在原本的位置
      const keep = this._lastView === this.state.view ? scrollSnapshot(main) : {};
      this._lastView = this.state.view;
      const ctx = this.ctx();
      switch (this.state.view) {
        case 'history':
          if (!live || !$('#history-results')) main.innerHTML = historyView(this.state.filters, ctx, workflows, archives, this.units, { filtersOpen: !!this.filtersOpen });
          await this.renderHistoryList();
          break;
        case 'settings': {
          const [users, deleted] = await Promise.all([ds.users.list(), ds.workflows.deleted()]);
          main.innerHTML = workflowListView({ workflows, users, archives, warehouses: this.warehouses, org: this.org, deleted, justSaved: this._wfJustSaved || '' });
          // ✨ 剛存好的流程：捲到那一張（新的排在最後面，不捲會以為不見了）
          if (this._wfJustSaved) {
            const card = main.querySelector(`[data-wf-card="${CSS.escape(this._wfJustSaved)}"]`);
            this._wfJustSaved = '';
            if (card) setTimeout(() => card.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80); // 等精靈視窗關掉、畫面排好
          }
          break;
        }
        case 'database': {
          const { tab } = this.state.db;
          const stats = tab === 'overview' ? await ds.data.stats() : null;
          const deletedArchives = tab === 'archives' ? await ds.archives.deleted() : [];
          // ♻️ 伺服器上的自動備份（伺服器版才有）
          const autoBackups = tab === 'overview' && config.DATA_SOURCE === 'api' ? await ds.data.autoBackups().catch(() => null) : null;
          if (!(live && tab === 'browse' && $('#db-browse'))) main.innerHTML = databaseView({ tab, stats, archives, deletedArchives, autoBackups });
          if (tab === 'browse') await this.renderDbBrowse();
          break;
        }
        case 'workflow-edit':
          if (!live || !$('#wf-editor')) this.renderEditor();
          break;
        case 'access': {
          const [users, resets, deleted, signups] = await Promise.all([ds.users.list(), ds.passwordResets.list(), ds.users.deleted(), ds.signups.list().catch(() => [])]);
          this.admin = { users, resets, signups };
          main.innerHTML = orgTabs('access', can) + adminView({ me: user, users, units: this.units, org: this.org, resets, deleted, signups });
          break;
        }
        case 'account': {
          // 正在輸入帳號密碼時，即時更新不要把輸入的內容洗掉
          if (live && $('#me-form')) break;
          // 正在設定職務代理人（選了人、改了時間）時，即時更新也不要洗掉
          if (live && $('#dl-new')?.open) break;
          const [my, delegations] = await Promise.all([ds.auth.myAccess(), ds.delegations.mine().catch(() => null)]);
          my.assets = this.assetSummary;
          this.myItems = myAccessItems(my);
          this._myTap = null;
          main.innerHTML = accountView({ session: this.session, my, items: this.myItems, delegations, canRename: this.access.can(this.user(), 'user.manage') });
          break;
        }
        case 'permissions': {
          // 👤 依人員正在打字搜尋：先不要重畫（改權限的視窗不在這一頁裡，不受影響）
          if (live && document.activeElement?.id === 'pp-q') break;
          // 🪜 依層級（預設）／🗺️ 組織圖／👤 依人員：記住上次的選擇
          const savedMode = localStorage.getItem('wfproto.permMode');
          const mode = ['people', 'org'].includes(savedMode) ? savedMode : 'level';
          const [users, rankPermissions, grants] = await Promise.all([
            ds.users.list(), ds.permissions.get(), ds.grants.list({ status: 'active' }).catch(() => []),
          ]);
          this.rankPermissions = rankPermissions;
          this.ppF ||= { q: '', unitId: '', group: '', all: false };
          this.permF ||= { keys: [], match: 'all', only: false }; // 🔍 找有某些權限的人（三種檢視共用）
          const showDefault = localStorage.getItem('wfproto.permShowDefault') === '1';
          const focusRank = this._permFocusRank || '';
          this._permFocusRank = '';
          this._pp = { rankPermissions, org: this.org, users, grants, units: this.units, canGrant: can('permission.grant'), canEdit: can('user.manage'), me: user, myPerms: user.role === 'admin' ? [...PERMISSION_KEYS] : (this.session?.permissions || []), filter: this.permF };
          main.innerHTML = orgTabs('permissions', can) + permissionsView({
            rankPermissions, org: this.org, users, grants, units: this.units, canEdit: can('user.manage'), canEditOrg: can('unit.manage'), sel: this.permSel || '',
            mode, people: { ...this._pp, f: this.ppF }, f: this.permF, showDefault, focusRank,
          });
          // 從層級名稱「🗺️ 看這層的人」過來：捲到那一層
          if (focusRank) {
            setTimeout(() => [...document.querySelectorAll(`[data-perm-rank="${CSS.escape(focusRank)}"]`)].find((el) => el.offsetParent)?.scrollIntoView({ block: 'center' }), 0);
          }
          // 從 🔐 資料權限「看他的功能權限 ↗」過來：直接打開這個人
          if (mode === 'people' && this._ppOpen) { const id = this._ppOpen; this._ppOpen = ''; setTimeout(() => this.ppPerson(id), 0); }
          break;
        }
        case 'inventory': {
          // 只列出看得到的倉庫；記住上次選的倉庫
          const visible = this.warehouses.filter((w) => w.canView);
          const current = visible.find((w) => w.id === this.state.inv.warehouseId) || visible.find((w) => w.active) || visible[0] || null;
          this.state.inv.warehouseId = current?.id || '';
          this.currentWarehouse = current;
          this.invSummary = current ? await ds.inventory.summary({ warehouseId: current.id }) : null;
          const { tab } = this.state.inv;
          const deletedItems = tab === 'items' && current?.canManage ? await ds.inventory.deletedItems({ warehouseId: current.id }) : [];
          const deletedWarehouses = can('warehouse.manage') ? await ds.warehouses.deleted() : [];
          const locs = await ds.locations.list(); // 📍 倉庫依地點分組
          this.locations = locs.locations;
          // 即時更新：正在打字搜尋品項時不重畫（不打斷輸入）
          const typing = document.activeElement?.id === 'inv-q';
          if (!(live && ((tab === 'ledger' && $('#inv-ledger')) || typing))) {
            main.innerHTML = inventoryView({
              tab, summary: this.invSummary, warehouses: visible, current, canManage: !!current?.canManage,
              canEditWarehouse: can('warehouse.manage'), canEditAccess: can('access.manage'),
              canCreateWorkflow: can('warehouse.manage') && can('workflow.manage'), canEditWorkflows: can('workflow.manage'),
              deletedItems, deletedWarehouses, joinable: this._joinableWorkflows(), list: this._invList(),
              locations: locs.locations, canLocations: locs.canManage,
            });
          }
          if (tab === 'ledger' && current) await this.renderLedger();
          break;
        }
        case 'assets': {
          const st = this.state.assets;
          const summary = this.assetSummary;
          // 只有「管理財產類別」權限、自己沒有保管財產的人：直接看類別
          if (st.tab === 'list' && summary.canCategories && !summary.canViewAll && !summary.canManage && !summary.mine && !summary.receive && !summary.supervisor) st.tab = 'categories';
          const [list, checks, deleted, categories, deletedCategories] = await Promise.all([
            ds.assets.list({ ...st.filters, page: st.page }),
            ds.assets.checks(),
            summary.canManage && st.tab === 'list' ? ds.assets.deleted() : Promise.resolve([]),
            ds.assets.categories(),
            summary.canCategories && st.tab === 'categories' ? ds.assets.deletedCategories() : Promise.resolve([]),
          ]);
          this.assetCategories = categories;
          const history = st.tab === 'history' ? await ds.assets.history({ keyword: st.filters.hkeyword, action: st.filters.action, page: st.hpage }) : null;
          const checkItems = st.tab === 'check' && (summary.canViewAll || summary.canManage) ? await this._loadCheckItems(checks) : null;
          this.assetList = list.items;
          const typing = ['as-kw', 'ck-kw'].includes(document.activeElement?.id);
          if (!(live && typing)) {
            main.innerHTML = assetsView({ tab: st.tab, summary, list, filters: st.filters, units: this.units, history, checks, deleted, categories, deletedCategories, checkItems, checkFilters: st.ck });
          }
          break;
        }
        case 'data-access': {
          if (live && document.activeElement?.id === 'da-q') break; // 正在打字搜尋：先不要重畫
          // 📦 依資料（設定）／👤 依人員（每個人看得到什麼）：記住上次的選擇
          const mode = localStorage.getItem('wfproto.daMode') === 'people' ? 'people' : 'data';
          const [users, rankPermissions, grants] = await Promise.all([ds.users.list(), ds.permissions.get(), ds.grants.list({ status: 'active' })]);
          this.daF ||= { q: '', unitId: '', show: 'all', all: false };
          this._da = { warehouses: this.warehouses, workflows, users, rankPermissions, org: this.org, grants, units: this.units };
          const y = live ? window.scrollY : null;
          main.innerHTML = orgTabs('data-access', can) + dataAccessView({
            ...this._da, mode, f: this.daF,
            caps: { addWarehouse: can('warehouse.manage'), editWorkflows: can('workflow.manage'), editUsers: can('user.manage') },
          });
          if (y !== null) window.scrollTo({ top: y });
          // 從人員視窗「🔐 改他看得到的資料 ↗」過來：直接打開這個人
          if (mode === 'people' && this._daOpen) { const id = this._daOpen; this._daOpen = ''; setTimeout(() => this.daPerson(id), 0); }
          break;
        }
        case 'apply':
          this.renderApply();
          break;
        case 'org':
          // 拖曳編輯中、還沒儲存時，即時更新不要蓋掉
          if (!(live && this.orgEdit?.dirty && $('#org-view'))) await this.loadOrg();
          break;
        case 'terms':
          if (!live || !$('#terms-form')) this.renderTerms();
          break;
        case 'trash':
          await this.renderTrash();
          break;
        case 'registers':
          // 開著視窗、正在搜尋時，別人改了資料先不要重畫
          if (!(live && (UI.isModalOpen() || document.activeElement?.id === 'reg-q'))) await this.renderRegisters();
          break;
        case 'relations':
          if (!(live && (this._relDrag || UI.isModalOpen() || document.activeElement?.id === 'rel-q'))) await this.renderRelations();
          break;
        case 'storage':
          if (!(live && UI.isModalOpen() && $('#folder-picker'))) await this.renderStorage();
          break;
        case 'public':
          await this.renderPublicLink();
          break;
        case 'server':
          if (!this._serverStopped) await this.renderServerControl();
          break;
        case 'audit':
          if (!(live && document.activeElement?.id === 'au-q')) await this.renderAudit({ live }); // 正在打字搜尋時不重畫
          break;
        case 'reports':
          await this.renderReports({ live });
          break;
        case 'archive-setup':
          await this.renderArchiveSetup({ live });
          break;
        case 'archive':
          if (!live || !$('#arc-results')) main.innerHTML = archiveView({ index: buildArchiveIndex(records, archives), state: this.state.arc, canSetup: !!allowed['archive-setup'] });
          await this.renderArchiveList();
          break;
        case 'announcements': {
          const [list, deleted] = await Promise.all([ds.announcements.list({ all: true }), ds.announcements.deleted()]);
          this._annList = list;
          this.announceMax = (await ds.settings.announce().catch(() => ({ maxDays: this.announceMax }))).maxDays;
          main.innerHTML = announcementsAdminView({ list, workflows, canEditWorkflows: can('workflow.manage'), deleted, maxDays: this.announceMax, canPolicy: can('announcement.policy') });
          break;
        }
        case 'units': {
          const [users, usage, deleted, quotaItems] = await Promise.all([ds.users.list(), ds.units.usage(), ds.units.deleted(), ds.units.quotaItems().catch(() => null)]);
          this.admin.users = users;
          this._quotaItems = quotaItems;
          main.innerHTML = orgTabs('units', can) + orgModeSwitch('units', can) + unitsView({ units: this.units, users, workflows, usage, canEditWorkflows: can('workflow.manage'), canEditUsers: can('user.manage'), deleted, quotaItems });
          break;
        }
        default:
          if (this.setup?.pending && !this._setupLater) { main.innerHTML = setupView(this.setup, user, { canRestore: this.access.can(user, 'data.manage') }); break; }
          main.innerHTML = homeView({
            ...ctx, records, todo, proxyTodo, toFix, delegators: this.session.delegators || [], todoSort: this.todoSort, proxyOpen: !!this.proxyOpen,
            workflows, announcements: this.announcements, expandedIds: this.expandedAnnouncements, annSeen: this._annSeen(this.announcements),
            showNotifyBanner: this.notifier.desktopStatus() === 'default' && !this.notifier.prefs.bannerDismissed,
            extraBanner: this._httpsBannerOn() ? httpsBanner() : '',
            assetCard: todoHomeCard(this.todos) + assetTodoCard(this.assetSummary),
            ...this._batchCtx(todo),
          });
      }

      scrollRestore(main, keep);

      // 從別的畫面跳過來（例如流程編輯器的「前往… ↗」）：上方顯示「↩ 回到…」
      $('#return-banner')?.remove();
      if (this.returnTo && this.state.view !== this.returnTo.view && this.state.view !== 'workflow-edit') {
        main.insertAdjacentHTML('afterbegin', returnBanner(this.returnTo));
      }

      if (this.state.openRecordId) await this.renderDetail(false);
    },

    /** 手機：歷史紀錄的篩選條件收合 */
    toggleFilters() {
      this.filtersOpen = !this.filtersOpen;
      const panel = $('#flt-panel');
      if (panel) { panel.classList.toggle('hidden', !this.filtersOpen); panel.classList.toggle('grid', this.filtersOpen); }
      this.render();
    },

    /** 手機「☰ 更多」：全部功能 */
    openMobileMenu() {
      if (!this._headerArgs) return;
      UI.openModal(mobileMenuSheet({ ...this._headerArgs, view: this.state.view, warehouseId: this.state.inv.warehouseId }), { label: '全部功能' });
    },

    /** 只重畫頁首（開關下拉選單時不必重畫整頁） */
    renderHeader() {
      if (!this._headerArgs) return;
      $('#app-header').innerHTML = headerView({ ...this._headerArgs, view: this.state.view, navOpen: this.navOpen, warehouseId: this.state.inv.warehouseId });
    },

    toggleNav(id) {
      this.navOpen = this.navOpen === id ? null : id;
      this.renderHeader();
      if (this.navOpen) setTimeout(() => $(`#nav-${id}-menu [role="menuitem"]`)?.focus(), 0);
    },

    closeNav(focusButton = false) {
      const id = this.navOpen;
      this.navOpen = null;
      this.renderHeader();
      if (focusButton && id) $(`#nav-${id} button[aria-haspopup]`)?.focus();
    },

    /** 導覽列與下拉選單的項目；「📦 庫存」下拉直接選倉庫 */
    navTo(view, warehouseId = '') {
      this.navOpen = null;
      if (UI.isModalOpen()) UI.closeModal(); // 從手機「☰ 更多」點進來
      if (warehouseId && warehouseId !== this.state.inv.warehouseId) this.state.inv = { ...emptyInv(), warehouseId };
      this.go(view);
    },

    /** 🗺️ 組織圖：圖／清單（📊 單位與上限）切換，記在這台裝置 */
    orgMode(view) {
      try { localStorage.setItem('wfproto.orgMode', view); } catch { /* 記不住就每次從圖開始 */ }
      this.go(view);
    },
    go(view) {
      // 點「🗺️ 組織圖」：上次用清單看的，直接打開清單
      if (view === 'org' && this.state.view !== 'units' && this.access.can(this.user(), 'unit.manage')) {
        try { if (localStorage.getItem('wfproto.orgMode') === 'units') view = 'units'; } catch { /* 沒有記錄 */ }
      }
      const leavingEditor = this.state.view === 'workflow-edit' && view !== 'workflow-edit';
      if (leavingEditor && !confirm('離開流程編輯？尚未儲存的修改會遺失。')) return;
      // 「前往… ↗」跳出去的流程草稿：在其他頁面間切換時保留，直到按「↩ 回到編輯」或「放棄修改」
      if (leavingEditor || (view !== 'workflow-edit' && !this.returnTo?.unsaved)) {
        this.editor = { draft: null, users: [], errors: [], archives: [] };
        if (leavingEditor) this.returnTo = null;
      }
      if (this.returnTo && view === this.returnTo.view && !this.returnTo.unsaved) this.returnTo = null;
      if (view !== this.state.view) this.permSel = '';
      this.navOpen = null;
      this.state.view = view;
      this.render();
      window.scrollTo({ top: 0 });
    },

    /* ================= 功能之間的連結 ================= */
    /**
     * 跳到別的頁面設定，之後可以回來（頁面上方會出現「↩ 回到…」）
     * 從流程編輯器跳走時，未儲存的草稿會保留
     * @param {string} view
     * @param {{ warehouseId?: string, tab?: string }} [opts] 跳到庫存時指定倉庫與分頁
     */
    jumpTo(view, { warehouseId = '', tab = '', wf = '' } = {}) {
      const from = this.state.view;
      const wizard = !!this._wiz && UI.isModalOpen() && !!$('#wiz'); // 💬 新增流程答到一半跳出去：回來時接著問
      if (from !== view && !this.returnTo?.unsaved) {
        this.returnTo = from === 'workflow-edit'
          ? { view: from, label: this.editor.draft?.id ? `流程「${this.editor.draft.name}」還在編輯中` : '新增中的流程', unsaved: true }
          : wizard ? { view: from, label: '💬 新增流程：答好的都留著', unsaved: false, wizard: true }
            : { view: from, label: `從「${VIEW_LABELS[from] || '原本的畫面'}」過來`, unsaved: false, inv: from === 'inventory' ? { ...this.state.inv } : null };
      }
      if (view === 'inventory' && warehouseId) this.state.inv = { ...emptyInv(), warehouseId, tab: tab || 'stock' };
      if (view === 'history' && wf) this.state.filters = { ...emptyFilters(), wf };
      if (view === 'database' && tab) this.state.db = { ...this.state.db, tab };
      if (view === 'relations' && tab) this.state.rel = { ...(this.state.rel || { mode: localStorage.getItem('wfproto.relMode') === 'list' ? 'list' : 'graph', q: '' }), tab, sel: [] };
      if (UI.isModalOpen()) UI.closeModal();
      if (this.state.openRecordId) this.closeDetail();
      this.navOpen = null;
      this.state.view = view;
      this.render();
      window.scrollTo({ top: 0 });
    },

    /** 回到跳出去之前的畫面（流程編輯器：草稿原封不動，人員清單重新載入） */
    returnBack() {
      return this.run(async () => {
        const r = this.returnTo;
        if (!r) return;
        this.returnTo = null;
        if (r.inv) this.state.inv = r.inv;
        if (r.view === 'workflow-edit') this.editor.users = await ds.users.list();
        this.state.view = r.view;
        await this._render();
        window.scrollTo({ top: 0 });
        if (r.wizard) await this.openWorkflowWizard();
      });
    },

    dismissReturn() {
      const r = this.returnTo;
      if (!r) return;
      if (r.unsaved && !confirm('放棄這個流程的修改？')) return;
      if (r.unsaved) this.editor = { draft: null, users: [], errors: [], archives: [] };
      this.returnTo = null;
      $('#return-banner')?.remove();
    },

    /* ---------- 流程編輯器裡的「＋ 新增」：原地新增，完成後自動選好 ---------- */
    wfNewWarehouse() {
      return this.openWarehouseForm(null, { inEditor: true, onSaved: (wh) => { this.wfToggleWarehouse(wh.id, true, false); } });
    },
    wfWarehouseAccess(id = '') {
      const whId = id || warehouseIdsOf(this.editor.draft?.inventory)[0];
      return whId ? this.openWarehouseAccess(whId) : undefined;
    },
    /** 庫存連動：勾／取消一個倉庫（可以好幾個，依勾的順序；warehouse_id 跟著＝第一個） */
    wfToggleWarehouse(id, on, rerender = true) {
      const inv = this.editor.draft.inventory;
      const ids = warehouseIdsOf(inv).filter((x) => x !== id);
      if (on) ids.push(id);
      inv.warehouse_ids = ids;
      inv.warehouse_id = ids[0] || '';
      if (rerender) this.renderEditor();
    },
    wfNewArchiveTarget() {
      this.openArchiveTargetForm(null, { onSaved: (t) => { this.editor.draft.archive.target_id = t.id; } });
    },
    /** 📒 歸檔時登記到登記表：某個欄位從單據的哪裡帶入（'' ＝自動） */
    wfRegMap(path, key, value) {
      const a = getPath(this.editor.draft, path);
      if (!a) return;
      a.register_map = { ...(a.register_map || {}) };
      if (value) a.register_map[key] = value; else delete a.register_map[key];
      this.renderEditor();
    },
    /** 在流程編輯器裡新增登記表：建好就選上（path：'archive' 或某個 📒 紀錄歸檔步驟） */
    wfNewRegister(path = 'archive') {
      const block = this.editor.block;
      this.regEdit('', {
        onSaved: async (r) => {
          this.editor.registers = await ds.registers.options().catch(() => this.editor.registers || []);
          const o = getPath(this.editor.draft, path);
          if (o) { o.register_id = r.id; o.register_map = {}; }
          if (block) this.wfOpenBlock(block.kind, block.a, block.b); // 回到原本的方塊設定
          else this.renderEditor();
        },
      });
    },
    /** 步驟設定裡「＋ 這一步要填的欄位」：新增一個途中才填的欄位，打開讓他取名字 */
    wfAddStepField(taskId, type) {
      const d = this.editor.draft;
      const names = { text: '處理結果', textarea: '說明', date: '完成日期', time: '完成時間', person: '經手人', stepper: '數量', check: '已完成', select: '結果', file: '附件' };
      let label = names[type] || '欄位';
      for (let n = 2; d.fields.some((f) => f.label === label); n++) label = `${names[type] || '欄位'}${n}`;
      d.fields.push({ ...defaultField(type), label, required: !['check', 'file'].includes(type), fill_at: taskId });
      this.wfOpenBlock('field', d.fields.length - 1);
      setTimeout(() => { const el = $('#wf-modal-body input'); el?.focus(); el?.select(); }, 40);
    },
    /** 💬 通知文字打字：存進草稿、只換掉下面那行預覽（不重畫，游標不跳） */
    wfNotifyInput(el, path) {
      this.wfSet(path, el.value);
      const taskPath = path.slice(0, path.lastIndexOf('.'));
      const t = getPath(this.editor.draft, taskPath);
      const pv = document.getElementById(`${el.id}-pv`);
      if (t && pv) pv.outerHTML = notifyPreviewHtml({ ...t, _path: taskPath }, path.slice(path.lastIndexOf('.') + 1), el.value, el.id);
    },
    /** ＋ 插入變數：插在游標的位置（沒點過就接在最後） */
    wfInsertVar(inputId, path, token) {
      const el = document.getElementById(inputId);
      if (!el) return;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      const v = `${el.value.slice(0, start)}${token}${el.value.slice(end)}`;
      if (v.length > NOTIFY_TEXT_MAX) { UI.toast(`通知內容最多 ${NOTIFY_TEXT_MAX} 字`, 'error'); return; }
      el.value = v;
      const at = start + token.length;
      if (!window.matchMedia?.('(pointer: coarse)').matches) el.focus(); // 手機不要跳出鍵盤蓋住選單
      el.setSelectionRange?.(at, at);
      this.wfNotifyInput(el, path);
    },
    /**
     * 📝 通知步驟改成「要對方回填」：例如通知倉庫備貨 → 倉庫按「已回覆」時填「可提供時間」
     *   同一階段通知申請人的步驟移到下一個階段（等填好才通知），通知內容帶上 {可提供時間}
     */
    wfNotifyToReply(si, ti) {
      const d = this.editor.draft;
      const stage = d.stages?.[si];
      const t = stage?.tasks?.[ti];
      if (!t || t.type !== 'NOTIFY') return;
      const before = JSON.parse(JSON.stringify(d));
      let fieldLabel = '可提供時間';
      for (let n = 2; d.fields.some((f) => f.label === fieldLabel); n++) fieldLabel = `可提供時間${n}`;
      const label = String(t.label || '').replace(/^通知/, '') || t.label || '回覆';
      const notifyText = `${t.notify_text || t.label}，請回覆${fieldLabel}`.slice(0, NOTIFY_TEXT_MAX);
      Object.assign(t, { type: 'EXECUTE', label, assignees: [...(t.targets || [])], mode: 'any', action_text: '已回覆', require_note: false, notify_assignee: true, notify_text: notifyText });
      delete t.targets;
      d.fields.push({ ...defaultField('text'), label: fieldLabel, required: true, fill_at: t.id, placeholder: '例：12/23（三）下午 2 點' });
      // 同一階段要通知申請人的：移到後面（等回填好才通知），帶上這個時間；有條件分岔的階段不動，請他自己拖
      const plain = !stage.when?.length && !stage.otherwise && !stage.tasks.some((x) => x.when?.length || x.otherwise);
      const toApplicant = stage.tasks.filter((x) => x !== t && x.type === 'NOTIFY' && (x.targets || []).includes(APPLICANT));
      let moved = '';
      if (plain && toApplicant.length) {
        stage.tasks = stage.tasks.filter((x) => !toApplicant.includes(x));
        toApplicant.forEach((x) => {
          if (!varNames(x.notify_text).includes(fieldLabel)) x.notify_text = `${x.notify_text || x.label}，時間：{${fieldLabel}}`.slice(0, NOTIFY_TEXT_MAX);
        });
        d.stages.splice(si + 1, 0, { tasks: toApplicant });
        moved = `；「${toApplicant.map((x) => x.label).join('、')}」移到後面，會帶上這個時間`;
      } else if (toApplicant.length) {
        moved = `；「${toApplicant.map((x) => x.label).join('、')}」跟它同時進行，要帶上時間請拖到它後面`;
      }
      if (this.editor.block?.kind === 'task') this.editor.block = { kind: 'task', a: si, b: stage.tasks.indexOf(t) }; // 開著的設定視窗跟著這一步（位置可能變了）
      this.renderEditor();
      this._draftUndoToast(before, `📝「${label}」改成要回填：按「已回覆」時填「${fieldLabel}」${moved}`);
    },
    wfNewUser() {
      this.openUserForm({ onSaved: async () => { this.editor.users = await ds.users.list(); } });
    },

    /* ================= 登入 / 登出 ================= */
    /**
     * 開著畫面時，有新公告或新的可申請業務 → 跳出提示
     * （第一次載入只記下目前有哪些，不提示）
     */
    announceNewThings(user) {
      const services = this.workflows.filter((w) => this.access.canStart(user, w.id));
      const annIds = new Set(this.announcements.map((a) => a.id));
      const svcIds = new Set(services.map((w) => w.id));
      if (this._seen && this._seen.userId === user.id) {
        this.announcements.filter((a) => !this._seen.ann.has(a.id)).slice(0, 3).forEach((a) => {
          UI.toast(`📢 新公告：${a.title}`, 'notify', { duration: 8000, action: { label: '查看', onClick: () => { this.state.view = 'home'; this.expandedAnnouncements.add(a.id); this.render(); window.scrollTo({ top: 0 }); } } });
        });
        services.filter((w) => !this._seen.svc.has(w.id)).slice(0, 3).forEach((w) => {
          UI.toast(`🆕 新的申請業務：${w.name}`, 'notify', { duration: 8000, action: { label: '去申請', onClick: () => this.openForm(w.id) } });
        });
      }
      this._seen = { userId: user.id, ann: annIds, svc: svcIds };
    },

    renderLogin() {
      this._seen = null;
      this._headerArgs = null;
      this.navOpen = null;
      this.closeDetail();
      if (UI.isModalOpen()) UI.closeModal();
      this.records = [];
      this.notifier.reset();
      $('#app-header').innerHTML = headerView({ subtitle: this.subtitle() });
      $('#app-main').innerHTML = loginView({
        demoAccounts: config.DEMO_MODE ? config.DEMO_ACCOUNTS : [],
        demoPassword: config.DEMO_PASSWORD,
        remember: (() => { try { return localStorage.getItem(REMEMBER_KEY) === '1'; } catch { return false; } })(),
      });
      this.bindLogin();
    },

    bindLogin() {
      $('#login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const account = $('#login-account').value;
        const password = $('#login-password').value;
        const fail = (msg) => {
          const err = $('#login-err');
          err.textContent = `⚠ ${msg}`;
          err.classList.remove('hidden');
          $('#login-password').value = '';
          $(account.trim() ? '#login-password' : '#login-account').focus();
        };
        if (!account.trim() || !password) return fail('請輸入帳號與密碼');

        let session;
        const remember = !!$('#login-remember')?.checked;
        try { localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0'); } catch { /* 無痕模式 */ }
        try { session = await ds.auth.login(account, password, { remember }); }
        catch (ex) { return fail(ex.message); }

        this.state = freshState();
        this.notifier.reset();
        if (session.user.mustChangePassword) { await this.render(); return; } // 暫時密碼：先設定新密碼
        await this.run(async () => {
          await this._render();
          const unread = (await ds.notifications.list()).filter((n) => !n.read).length;
          UI.toast(`👋 歡迎，${session.user.name}${unread ? `・您有 ${unread} 則未讀通知` : ''}`);
        });
      });
      setTimeout(() => $('#login-account')?.focus(), 30);
    },

    togglePassword() {
      const el = $('#login-password');
      const btn = $('#pw-toggle');
      const show = el.type === 'password';
      el.type = show ? 'text' : 'password';
      btn.textContent = show ? '隱藏' : '顯示';
      btn.setAttribute('aria-pressed', String(show));
    },

    fillDemo(account) {
      $('#login-account').value = account;
      $('#login-password').value = config.DEMO_PASSWORD;
      $('#login-form button[type="submit"]').focus();
    },

    async logout() {
      await this.run(() => ds.auth.logout());
      UI.closeModal();
      this.closeDetail();
      this.state = freshState();
      this.editor = { draft: null, users: [], errors: [], archives: [] };
      this.returnTo = null;
      this.session = null;
      this._help = null; // 💬 客服的對話是這個人的，換人登入要清掉
      $('#help-panel')?.remove();
      await this.render();
      UI.toast('已登出');
    },

    /* ================= 🔑 忘記密碼、🔒 暫時密碼登入後設定新密碼 ================= */
    openForgotPassword() {
      UI.openModal(forgotPasswordModal(), { label: '忘記密碼' });
      setTimeout(() => $('#fg-who')?.focus(), 30);
    },
    async submitForgotPassword() {
      const who = $('#fg-who')?.value.trim() || '';
      const note = $('#fg-note')?.value.trim() || '';
      const showErr = (msg) => {
        const el = $('#fg-err');
        if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } else UI.toast(`⚠ ${msg}`, 'error');
      };
      if (!who) return showErr('請輸入帳號或姓名');
      try { await ds.auth.forgotPassword({ who, note }); }
      catch (ex) { return showErr(ex.message); }
      UI.openModal(forgotPasswordModal({ sent: true }), { label: '已通知系統管理員' });
    },

    /* ================= 📝 申請帳號（登入頁） ================= */
    async openSignup() {
      let units = [];
      try { ({ units } = await ds.auth.signupOptions()); } catch (ex) { UI.toast(`⚠ ${ex.message}`, 'error'); return; }
      this._signupUnits = units;
      UI.openModal(signupModal({ units }), { label: '申請帳號' });
      setTimeout(() => $('#sg-name')?.focus(), 30);
    },
    /** 選了單位 → 職稱只列那個單位最低層的（新帳號層級一律最低） */
    signupUnitChange() {
      const u = (this._signupUnits || []).find((x) => x.id === $('#sg-unit')?.value);
      const sel = $('#sg-title');
      if (!sel) return;
      const titles = u?.titles || [];
      sel.disabled = !titles.length;
      sel.innerHTML = !u ? '<option value="">先選單位</option>'
        : titles.length ? titles.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('') : '<option value="">（由系統管理員之後設定）</option>';
    },
    async submitSignup() {
      const v = (id) => $(`#${id}`)?.value ?? '';
      const showErr = (msg) => {
        const el = $('#sg-err');
        if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } else UI.toast(`⚠ ${msg}`, 'error');
      };
      const input = { name: v('sg-name').trim(), unitId: v('sg-unit'), title: v('sg-title'), ext: v('sg-ext').trim(), account: v('sg-account').trim(), password: v('sg-password'), note: v('sg-note').trim() };
      if (!input.name) return showErr('請輸入姓名');
      if (!input.unitId) return showErr('請選擇單位');
      if (!input.account) return showErr('請輸入想用的帳號');
      if (!input.password) return showErr('請設定密碼');
      if (input.password !== v('sg-password2')) return showErr('兩次輸入的密碼不一樣');
      try { await ds.auth.requestAccount(input); }
      catch (ex) { return showErr(ex.message); }
      UI.openModal(signupModal({ sent: true }), { label: '已送出申請' });
    },
    /* 人員清單：同意／不同意帳號申請 */
    /** 同意帳號申請：先打開視窗，可以改姓名、單位、職稱、分機、帳號、密碼，再建立 */
    approveSignup(id) {
      const r = (this.admin?.signups || []).find((x) => x.id === id);
      if (!r) return;
      UI.openModal(signupApproveModal(r, this.units, { org: this.org, canEditOrg: this.access.can(this.user(), 'unit.manage') }), { label: '同意帳號申請' });
      this.refreshTitleHint('sa');
    },
    async submitApproveSignup(id) {
      const v = (k) => $(`#sa-${k}`)?.value ?? '';
      const show = (msg) => { const el = $('#sa-err'); if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } };
      const edits = { name: v('name').trim(), unitId: v('unit'), title: v('title').trim(), ext: v('ext').trim(), account: v('account').trim(), password: v('password') };
      try {
        const u = await ds.signups.approve(id, edits);
        UI.closeModal();
        UI.toast(`✅ 已建立 ${displayName(u)} 的帳號（${u.account}）；${u.newPassword ? '請把你填的暫時密碼告訴本人，' : '本人用申請時設的密碼登入，'}第一次登入會要他改密碼`, 'success', { duration: 7000 });
        await this._render();
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
    },
    async rejectSignup(id) {
      const r = (this.admin?.signups || []).find((x) => x.id === id);
      if (!confirm(`不同意${r ? ` ${r.name}` : ''}的帳號申請？`)) return;
      await this.run(async () => {
        await ds.signups.reject(id);
        UI.toast('已標記為不同意', 'success');
        await this._render();
      });
    },

    /** 用暫時密碼登入：只顯示「設定新密碼」，其他功能都要等改完 */
    renderForcePassword({ live = false } = {}) {
      if (live && $('#force-pw-form')) return; // 正在輸入，不要洗掉
      this._headerArgs = null;
      if (UI.isModalOpen()) UI.closeModal();
      $('#app-header').innerHTML = headerView({ subtitle: this.subtitle() });
      $('#app-main').innerHTML = forcePasswordView(this.user());
      setTimeout(() => $('#fp-password')?.focus(), 30);
    },
    async submitForcedPassword() {
      const account = $('#fp-account')?.value.trim() || this.user().account;
      const password = $('#fp-password')?.value || '';
      const again = $('#fp-password2')?.value || '';
      const showErr = (msg) => {
        const el = $('#fp-err');
        if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } else UI.toast(`⚠ ${msg}`, 'error');
      };
      const before = this.user().account;
      if (this.user().mustChangeAccount && (!$('#fp-account')?.value.trim() || account.toLowerCase() === before.toLowerCase())) return showErr(`請設定自己的帳號（「${before}」是暫時的）`);
      if (!password) return showErr('請設定新密碼');
      if (password !== again) return showErr('兩次輸入的新密碼不一樣');
      try { this.session = await ds.auth.updateMe({ account, password }); }
      catch (ex) { return showErr(ex.message); }
      this.state = freshState();
      await this.render();
      UI.toast(`✅ 新密碼設定好了${account !== before ? `，帳號改成「${account}」` : ''}。下次請用新密碼登入`, 'success', { duration: 8000 });
    },

    /* ================= 👤 我的帳號 ================= */
    /** 自己的分機：不用輸入密碼 */
    async saveMyExt() {
      const ext = $('#me-ext')?.value.trim() || '';
      const msg = validateExt(ext);
      if (msg) return UI.toast(`⚠ ${msg}`, 'error');
      try { this.session = await ds.auth.updateMe({ ext }); }
      catch (ex) { if (ex?.status === 401) return this.handleError(ex); return UI.toast(`⚠ ${ex.message}`, 'error'); }
      UI.toast(ext ? `✅ 分機改成 ${ext}` : '✅ 已清除分機', 'success');
      await this.render();
    },
    /** 👥 人員清單：找人（姓名、職稱、分機、帳號）；只留有符合的人的單位 */
    filterPeople(q) {
      const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
      let any = false;
      document.querySelectorAll('[data-group]').forEach((g) => {
        let n = 0;
        g.querySelectorAll('[data-person]').forEach((li) => {
          const hit = words.every((w) => li.dataset.person.includes(w));
          li.classList.toggle('hidden', !hit);
          if (hit) n += 1;
        });
        g.classList.toggle('hidden', !n);
        if (words.length && n) g.open = true;
        const c = g.querySelector('[data-count]');
        if (c) c.textContent = words.length ? `${n}／${g.querySelectorAll('[data-person]').length} 人` : `${g.querySelectorAll('[data-person]').length} 人`;
        any = any || n > 0;
      });
      $('#people-none')?.classList.toggle('hidden', any);
    },
    async saveMyAccount() {
      const account = $('#me-account')?.value.trim() || '';
      const password = $('#me-password')?.value || '';
      const again = $('#me-password2')?.value || '';
      const currentPassword = $('#me-current')?.value || '';
      const showErr = (msg) => {
        const el = $('#me-err');
        if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } else UI.toast(`⚠ ${msg}`, 'error');
      };
      if (password && password !== again) return showErr('兩次輸入的新密碼不一樣');
      if (!currentPassword) return showErr('請輸入目前的密碼，確認是本人');
      const before = this.user().account;
      try { this.session = await ds.auth.updateMe({ currentPassword, account, ...(password ? { password } : {}) }); }
      catch (ex) { return showErr(ex.message); }
      const changed = [account !== before ? `帳號改成「${account}」` : '', password ? '密碼已更新' : ''].filter(Boolean).join('、');
      UI.toast(`✅ ${changed}`, 'success');
      await this.render();
    },

    /**
     * 我的職權：雙擊（手機連點兩下；或點一下選好、再點一次）→ 跳出確認 → 前往
     * 第一下只是選取並提示「再點一次前往」，避免不小心點到就跳走
     */
    myItemTap(i) {
      const item = this.myItems?.[i];
      if (!item) return;
      const t = this._myTap;
      if (t && t.i === i) { this._myTap = null; this._myJump = item; UI.openModal(jumpConfirmModal(item), { label: '前往' }); return; }
      this._myTap = { i, at: Date.now() };
      document.querySelectorAll('[data-my-item]').forEach((el) => {
        const on = Number(el.dataset.myItem) === i;
        el.classList.toggle('ring-4', on);
        el.classList.toggle('ring-blue-300', on);
        el.classList.toggle('border-blue-500', on);
        el.querySelector('[data-tap-hint]')?.classList.toggle('hidden', !on);
      });
    },
    doMyJump() {
      const item = this._myJump;
      this._myJump = null;
      UI.closeModal();
      if (!item) return;
      const d = item.dest;
      if (d.action === 'reset') { this.resetData(); return; }
      if (d.action === 'quicknotify') { this.openQuickNotify(); return; }
      if (d.form) { this.jumpTo('apply'); this.openForm(d.form); return; }
      this.jumpTo(d.view, { warehouseId: d.warehouseId || '', wf: d.wf || '' });
    },

    /* ================= 🔑 忘記密碼的申請（人員清單） ================= */
    async approveReset(id) {
      const req = (this.admin?.resets || []).find((r) => r.id === id);
      if (!req) return;
      const picked = $(`#pr-user-${id}`)?.value || '';
      const userId = req.people.length === 1 ? req.people[0].id : picked;
      if (!userId) { UI.toast('⚠ 請先選是哪一位', 'warn'); return; }
      const who = req.people.find((p) => p.id === userId)?.name || (this.admin.users || []).find((u) => u.id === userId)?.name || '';
      if (!confirm(`已經跟 ${who} 本人確認過了嗎？\n\n同意後會產生一組一天內有效的暫時密碼，原本的密碼就不能用了。`)) return;
      await this.run(async () => {
        const result = await ds.passwordResets.approve(id, { userId });
        await this._render();
        UI.openModal(tempPasswordModal(result), { label: '暫時密碼' });
      });
    },
    async rejectReset(id) {
      if (!confirm('不同意這個申請？（例如不是本人申請的）')) return;
      await this.run(async () => {
        await ds.passwordResets.reject(id);
        UI.toast('已標記為不同意', 'success');
        await this._render();
      });
    },

    /** 首頁待辦排序 */
    setTodoSort(sort) {
      this.todoSort = sort;
      try { localStorage.setItem('wfproto.todoSort', sort); } catch { /* 無法儲存就只在這次有效 */ }
      this.render();
    },
    /** 記住「🤝 可代理的」展開或收起（即時更新重畫時不要又收起來） */
    setProxyOpen(open) { this.proxyOpen = !!open; },

    openAccountMenu() {
      const user = this.user();
      UI.openModal(accountMenu({
        session: this.session,
        startable: this.workflows.filter((w) => this.access.canStart(user, w.id)),
        notify: { sound: this.notifier.prefs.sound, desktop: this.notifier.desktopStatus() },
        theme: window.Theme?.get() || 'system',
      }), { label: '我的帳號' });
    },

    /* ================= 🎨 外觀（淺色／深色，見 ui/theme.js） ================= */
    /** 頁首的 🌙／☀️ */
    /* ================= 🔍 找功能 ================= */
    /** 這個人找得到的：要做的事、頁面、功能（權限說明也搜得到）、可以申請的業務、流程設定、人 */
    _finderEntries() {
      const user = this.user();
      if (!user) return [];
      const can = (p) => this.access.can(user, p);
      const out = [];
      const add = (e) => out.push(e);
      // 要做的事
      if (can('notify.quick')) add({ kind: 'action', label: '📣 快速通知', sub: '直接通知選的人、單位、職稱', keys: '通知 訊息 廣播 告訴', suggest: true, run: () => this.openQuickNotify() });
      if (can('announcement.manage')) add({ kind: 'action', label: '＋ 發布公告', sub: '首頁公告', keys: '公告 新增 發布 布告', suggest: true, run: () => this.openAnnouncementForm() });
      if (can('workflow.manage')) add({ kind: 'action', label: '＋ 新增流程（申請業務）', sub: '⚙️ 流程設定', keys: '流程 新增 業務 表單 聊天 精靈', suggest: true, run: () => this.openWorkflowWizard() });
      if (can('user.manage')) add({ kind: 'action', label: '👑 設定系統管理員、刪除人員', sub: '👥 人員清單 › 點那個人的「編輯」› ⚙️ 進階選項', keys: '系統管理員 管理員 admin 刪除人員 刪人 離職 移除帳號', run: () => { this.go('access'); UI.toast('👥 點那個人的「編輯」→ 打開「⚙️ 進階選項」：系統管理員、刪除這個人', 'info'); } });
      if (can('user.manage')) add({ kind: 'action', label: '＋ 新增人員', sub: '👥 人員清單', keys: '人員 帳號 新增 員工', suggest: true, run: () => { this.go('access'); setTimeout(() => this.openUserForm(), 300); } });
      if (can('user.manage')) add({ kind: 'action', label: '📥 從 Excel 匯入人員', sub: '👥 人員清單：下載範本（姓名、單位、職稱、分機）→ 選檔案 → 👀 預覽', keys: '匯入 excel 人員 名單 員工 帳號 大量 試算表 xlsx', run: () => this.openUserImport() });
      if (this._canImportStock()) add({ kind: 'action', label: '📥 從 Excel 匯入庫存', sub: '📦 庫存：倉庫、品項、數量（原本的盤存表、自己的 Excel 清單都可以）', keys: '匯入 excel 庫存 品項 盤存表 盤點 數量 試算表 倉庫 xlsx ods 匯入庫存表 匯入盤存表 匯入盤點表 庫存表 盤點表 上傳 建庫存 匯入品項', run: () => { this.navTo('inventory'); setTimeout(() => this.openStocktake('import'), 300); } });
      if ((this.warehouses || []).some((w) => w.canManage)) add({ kind: 'action', label: '✏️ 直接改盤存表', sub: '📦 庫存 › 📋 盤存表：本月的盤存、餘存、單位、備考點格子就改（數量記成盤點調整）', keys: '盤存表 盤點表 庫存表 修改盤存表 盤存表修改 改盤存表 修改盤點表 盤點表修改 改盤點表 修改庫存表 庫存表修改 改庫存表 直接改 修改 編輯 更正 修正 改錯 '
        + '改數量 修改數量 數量修改 數量不對 數量錯 更正數量 實際數量 改庫存 修改庫存 庫存修改 編輯庫存 修正庫存 庫存數量 庫存不對 '
        + '盤點 改盤點 盤點調整 盤存 改盤存 餘存 改餘存 本月餘存 結存 改單位 修改單位 改備考 修改備考 備註', run: () => { this.navTo('inventory'); setTimeout(() => this.openStocktake('export'), 300); } });
      if ((this.warehouses || []).some((w) => w.canView)) add({ kind: 'action', label: '📋 匯出盤存表', sub: '📦 庫存 › 📋 盤存表：選月份、倉庫，下載 .ods／.csv（跟原本的試算表一樣）', keys: '盤存表 盤點表 庫存表 匯出 下載 列印 印出 每月 月份 上個月 盤存 餘存 結存 進庫 領用 ods csv excel 試算表 匯出盤存表 下載盤存表 匯出庫存表 下載庫存表 匯出盤點表 列印盤存表 印盤存表 上個月盤存表 上個月的盤存表 以前的盤存表 月底盤存表', run: () => { this.navTo('inventory'); setTimeout(() => this.openStocktake('export'), 300); } });
      if (this._allowed?.registers !== false) add({ kind: 'action', label: '✏️ 直接改登記表的資料', sub: '📒 登記表：點格子就改（Enter 存、Esc 不改、↩ 復原）', keys: '登記表 修改登記表 登記表修改 改登記表 修改登記 登記修改 改登記 編輯登記 編輯 修改 直接改 點格子 改資料 修改資料 資料修改 更正 修正 '
        + '登記錯了 登記錯 改錯 填錯 打錯 寫錯 登記簿 紀錄表 記錄表 改不了 不能改 怎麼改', run: () => { this.navTo('registers'); UI.toast('📒 打開登記表 → 點格子就能直接改', 'info'); } });
      if (can('register.manage')) add({ kind: 'action', label: '📝 設定誰可以修改登記表', sub: '📒 登記表 › ⚙️ 設定欄位 › 👥 誰可以用：誰可以修改全部的列、登記的人能不能改自己的', keys: '登記表 權限 登記表權限 誰可以改 誰能改 誰可以修改 修改權限 編輯權限 改的權限 不能改 改不了 鎖定 鎖住 唯讀 只能看 '
        + '登記後不能改 改自己 自己登記的 登記的人 修改全部 改全部 誰可以用', run: () => { this.navTo('registers'); UI.toast('📒 打開登記表 →「⚙️ 設定欄位」→「👥 誰可以用」', 'info'); } });
      if (can('workflow.manage')) add({ kind: 'action', label: '💬 通知內容放日期、領物時間', sub: '⚙️ 流程設定 › 點步驟 › 通知內容：{下週三}、{明天}、{申請人}、欄位名稱（＋ 插入變數、即時預覽）', keys: '通知內容 通知文字 自訂通知 改通知 通知 通知時間 通知日期 通知加日期 領物時間 領取時間 領貨時間 什麼時候領 日期 時間 固定時間 下週 下禮拜 下個禮拜 下星期 星期幾 禮拜幾 週幾 明天 後天 幾天後 '
        + '變數 插入變數 申請人 品項 申請物 通知申請人 通知倉庫 通知領取 備貨', run: () => { this.navTo('settings'); UI.toast('💬 點要改的流程 → 點步驟 →「通知內容」下面的「＋ 插入變數」（{下週三}、{申請人}、欄位…）', 'info'); } });
      if (can('workflow.manage')) add({ kind: 'action', label: '📝 通知完要對方回填（倉庫填可提供時間）', sub: '⚙️ 流程設定 › 點「通知倉庫備貨」› 📝 通知完要對方回填？→ 改成要回填的步驟', keys: '回填 回覆 可提供時間 可領取時間 倉庫填時間 倉庫回覆 填時間 回覆時間 備貨 通知倉庫 倉庫備貨 約時間 安排時間 領物時間 領取時間 '
        + '通知完 要回覆 要填 改成處理', run: () => { this.navTo('settings'); UI.toast('📝 點要改的流程 → 點「通知倉庫備貨」→「📝 通知完要對方回填？」→「改成要回填的步驟」', 'info'); } });
      if (can('register.manage') || can('workflow.manage')) add({ kind: 'action', label: '🗓️ 時間・排班表（值班表、借用、請假）', sub: '📒 登記表 › ⚙️ 設定欄位 › 🗓️ 時間・排班表；流程：⚙️ 流程設定 › ④ 其他 › 🗓️ 時間・排班表', keys: '時間衝突 時間重疊 衝突 重疊 撞期 同時段 同一時間 重複登記 重複借 重複請假 重複排班 值班 值班表 排班 班表 輪班 夜班 跨夜 '
        + '會議室重疊 公務車重疊 借用重疊 同時借 預約衝突 請假重疊 時段 擋下來 不能重疊 資料衝突 時間不能重疊 時間規則', run: () => { if (can('register.manage')) { this.navTo('registers'); UI.toast('🗓️ 打開登記表 →「⚙️ 設定欄位」→「🗓️ 時間・排班表」打開；流程在 ⚙️ 流程設定 → ④ 其他', 'info'); } else { this.navTo('settings'); UI.toast('🗓️ 點要改的流程 → ④ 其他 →「🗓️ 時間・排班表」（打開就會在申請後面加「時間重疊 → 🚫 駁回」）', 'info', { duration: 8000 }); } } });
      if (can('register.manage') || can('workflow.manage')) add({ kind: 'action', label: '🔀 條件 → 🚫 駁回：時間衝突、次數、時數、休息、連續、超過上限', sub: '流程：把 🔀 條件拖到箭頭上 › 🚦 送出時檢查 › 接「🚫 駁回」或多一關審核；登記表：🗓️ 時間・排班表 › 🔀 條件 › 擋下來／只提醒', keys: '規則 拘束 約束 限制 上限 次數上限 時數上限 工時 每週最多 每月最多 最多幾次 最多幾小時 休息 中間休息 至少隔 夜班休息 連續 連續上班 最多連續 '
        + '缺人 人力不足 每天至少 至少幾人 跟別的表 跟值班表 請假撞值班 值班撞請假 不能跟 只提醒 提醒就好 擋下來 同時最多 同時幾間 駁回 自動駁回 馬上駁回 直接駁回 不能送出 擋住 條件駁回 送出時檢查 超過上限 超量 超量審核 申請後面',
        run: () => { if (can('workflow.manage')) { this.navTo('settings'); UI.toast('🔀 點要改的流程 → ③ 上面「🚫 駁回」點一下＝加在申請後面，再選條件（🚦 送出時檢查：時間重疊、次數超過、超過單位上限…）', 'info', { duration: 9000 }); } else { this.navTo('registers'); UI.toast('🔀 打開登記表 →「⚙️ 設定欄位」→「🗓️ 時間・排班表」→「＋ 加條件」', 'info', { duration: 8000 }); } } });
      if (can('workflow.manage')) {
        const tip = (t) => () => { this.navTo('settings'); UI.toast(t, 'info', { duration: 9000 }); };
        add({ kind: 'action', label: '🔀 條件：重複、累計、格式、比日期、申請人是誰、或', sub: '⚙️ 流程設定 › 🔀 條件拖到箭頭上（或 🚫 駁回）› 選要看什麼（分類收起來）；「或…」＝其中一個符合就好', keys: '重複 不能重複 單號重複 發票重複 發票號碼 車牌 重複申請 唯一 累計 加起來 每月累計 每人每月 額度 總共超過 格式 格式不對 手機格式 email 身分證 統編 統一編號 檢查碼 '
          + '日期比較 提前申請 提前幾天 比今天 結束比開始早 欄位互比 跟別的欄位比 星期幾 週末 申請人是誰 某個職稱 特定的人 送出時間 幾點送出 下班後 或 或者 其中一個符合 任一條件 條件或',
          run: tip('🔀 點要改的流程 → 把 🔀 條件拖到箭頭上（或點 🚫 駁回）→ 選要看什麼：🚦 送出時檢查（🧾 重複、➕ 累計）、📝 欄位（格式不對、跟今天或別的欄位比）、🙋 申請人；旁邊「或…」＝其中一個符合就好') });
        add({ kind: 'action', label: '🤝 同時好幾步：其中一個（N 個）完成就往下', sub: '⚙️ 流程設定 › 同一欄上面「都完成才往下／其中一個完成就往下」', keys: '其中一個完成 其中一個核准 任一個完成 一個就好 幾個完成 不用等全部 先到先審 會簽 同時審核 兩個完成',
          run: tip('🤝 點要改的流程 → 同一欄有好幾個審核／處理／確認時，上面選「其中一個完成就往下」') });
        add({ kind: 'action', label: '👤 交給表單裡填的人（例如職務代理人審）', sub: '⚙️ 流程設定 › 點步驟 › 選人：最上面「👤「欄位」填的人」', keys: '表單裡填的人 表單裡選的人 填的人 職務代理人審 代理人確認 申請人選的 自己選審核人 指定處理人 選維修人員',
          run: tip('👤 申請表要有「👤 人員」欄位 → 點步驟 → 選人的地方最上面「👤「職務代理人」填的人」') });
        add({ kind: 'action', label: '🚧 處理可以按「無法處理」（修不好改走別的路）', sub: '⚙️ 流程設定 › 點 🛠️ 處理步驟 › 🚧 可以按「無法處理」；箭頭寫「這一步 無法處理」＝改走那條', keys: '無法處理 修不好 辦不到 做不到 處理失敗 請外包 改走別的 沒辦法處理 失敗',
          run: tip('🚧 點要改的流程 → 點 🛠️ 處理步驟 → 打開「🚧 可以按「無法處理」」；要改走別的路，在後面的箭頭寫「這一步 無法處理」') });
        add({ kind: 'action', label: '🧩 開另一張單（子流程：採購核准後開請款）', sub: '⚙️ 流程設定 › 工具列「🧩 開另一張單」拖進流程 › 選流程、欄位怎麼帶、等不等它辦完', keys: '開另一張單 子流程 自動開單 接著開 連動開單 另一個流程 請款 採購後 開單 帶欄位',
          run: tip('🧩 點要改的流程 → 工具列「🧩 開另一張單」拖進流程 → 選要開哪個流程、欄位從哪裡帶、等不等它辦完') });
        add({ kind: 'action', label: '📅 定時收單（每週二收單、週三領物，一起通知）', sub: '⚙️ 流程設定 › 工具列「📅 定時收單」拖到審核／發放前面 › 每天／每週／每月、星期幾、幾點', keys: '定時收單 收單 每週收單 固定時間收單 集中收單 一起送 一批 批次 整合通知 合併通知 一起通知 週二截止 截止時間 領物日 固定領物 每週領 備貨 備貨總表 品項合計',
          run: tip('📅 點要改的流程 → 工具列「📅 定時收單」拖到要一起處理的那一步前面 → 選每週幾、幾點收單；要告訴申請人來領，按「＋ 幫我接在後面」') });
      }
      add({ kind: 'action', label: '📅 這一批的總表（定時收單：品項合計、一次核准、提早收單）', sub: '列出最近的幾批；點一批看品項合計、各單位要多少、這一批的單', keys: '這一批 收單總表 批次總表 備貨總表 品項合計 這週領物 本週領物 一次核准 提早收單 現在收單 等收單',
        run: () => this.openBatches() });
      if (can('workflow.manage')) add({ kind: 'action', label: '🎯 聊天新增流程：點不滿意的那一格改（加一步、同時、分岔、駁回改走、條件、期限、欄位、換人）', sub: '＋ 新增流程（💬）› 最後整個流程：點那一格 → 選要改什麼，一題一題回答（方塊能做的聊天都做得到）', keys: '同時 平行 分岔 好幾條路 駁回改走 複審 而且 好幾個條件 多段期限 自動駁回 自動計算 輪流 登記表 加一步 前面加 後面加 插入一段 從模板插入 插入模板 欄位對應 輪到時不通知 書籤 每一步 這一格 哪一格 不滿意 點一格 改某一步 改這一步 這一步 途中填寫 中途填寫 要填的資料 處理結果 核定 填寫欄位 加欄位 步驟條件 什麼時候才要 跳過這一步 步驟期限 這一步期限 聊天 精靈 一題一題',
        run: () => this.openWorkflowWizard() });
      if (can('workflow.manage')) add({ kind: 'action', label: '⏳ 確認等日期過了再請他按（請假結束後才確認銷假）', sub: '⚙️ 流程設定 › 點確認步驟 › 什麼時候請他確認', keys: '銷假 已銷假 確認銷假 什麼時候確認 等日期 等到 結束日期 結束後 假放完 回來後 還車後 晚點確認 延後確認 不要馬上確認',
        run: () => { this.navTo('settings'); UI.toast('⏳ 點要改的流程 → 點「👍 確認」那一步 →「什麼時候請他確認」選「等「結束日期」過了」', 'info', { duration: 9000 }); } });
      if (can('workflow.manage')) add({ kind: 'action', label: '⚠ 主管那一關找不到人（主管的主管、上級單位）', sub: '⚙️ 流程設定：方塊上的 ⚠；🗺️ 組織圖 › 單位 › 主管、⬆ 上級單位', keys: '主管的主管 往上 上級單位 找不到主管 沒有主管 跳過 自動通過 一路往上簽 組織圖要補',
        run: () => { this.navTo(can('unit.manage') ? 'units' : 'settings'); UI.toast('⚠ 主管那一關沿著組織圖的主管、「⬆ 上級單位」找；設好就找得到人', 'info', { duration: 8000 }); } });
      add({ kind: 'action', label: '🗓️ 排班表：誰哪天值班、請假，哪裡衝突', sub: '📒 登記表、📋 紀錄選一個流程（有開 🗓️ 時間・排班表的）› 🗓️ 排班表：週／月，不符合條件標紅、黃，缺人標出來', keys: '排班表 班表 值班表 排班 值班 輪班 誰值班 哪天值班 這週誰值班 看衝突 看重疊 哪裡重疊 直接看衝突 換班 調班 換人 換天 複製班 '
        + '週表 月表 一週 整個月 月曆 行事曆 日曆 會議室 公務車 借用 預約 時段表 誰請假 請假表 哪天有空 有空 缺人', run: () => this.run(async () => {
        const regs = this._allowed?.registers !== false ? (await ds.registers.list({})).registers.filter((r) => conflictOn(r.conflict)) : [];
        const wfs = (this.workflows || []).filter((w) => conflictOn(w.conflict));
        if (regs.length + wfs.length === 1) { if (regs.length) this.regJump(regs[0].id); else this.recSchedOpen(wfs[0].id); return; }
        if (!regs.length && wfs.length) { this.goHistory({}); UI.toast(`🗓️ 上面「流程類型」選（${wfs.map((w) => w.name).join('、')}），下面就是排班表`, 'info', { duration: 8000 }); return; }
        this.navTo('registers');
        UI.toast(regs.length ? `🗓️ 點有開「🗓️ 時間・排班表」的登記表（${regs.map((r) => r.name).join('、')}），上面切「🗓️ 排班表」${wfs.length ? `；流程（${wfs.map((w) => w.name).join('、')}）在 📋 紀錄選那個流程` : ''}` : '🗓️ 登記表或流程要先打開「🗓️ 時間・排班表」才有排班表', 'info', { duration: 9000 });
      }) });
      if (can('register.manage') || can('workflow.manage')) add({ kind: 'action', label: '🔽 下拉選單的選項', sub: '加「🔽 下拉選單」欄位 › 選項：打一個按 Enter、一次貼好幾個、✏️ 一次修改排順序', keys: '下拉選單 下拉 選單 選項 加選項 改選項 設定選項 選項在哪 可以選的 選單內容 選項順序 刪選項', run: () => { this.navTo(can('workflow.manage') ? 'settings' : 'registers'); UI.toast('🔽 加或點「🔽 下拉選單」欄位 → 下面「選項」直接打、按 Enter', 'info'); } });
      if (can('workflow.manage')) add({ kind: 'action', label: '⏰ 逾時：放太久沒人處理', sub: '⚙️ 流程設定 › 點步驟 › ⚙️ 進階：提醒、轉給代理人、通知主管（💬 可以自己寫通知的話）；要分好幾段或讓前面的人定期限，在逾時裡的「⚙️ 進階選項」', keys: '逾時 期限 提醒 催 太久 沒人處理 轉人 代理人 升級 分段 好幾段 第二段 通知主管 自動通過 逾時通知 提醒內容 自己寫通知 催的話', run: () => { this.navTo('settings'); UI.toast('⏰ 點要改的流程 → 點步驟 → ⚙️ 進階 →「＋ 設定逾時」；要分好幾段（例如 3 天提醒 → 7 天轉人 → 14 天通知主管）打開逾時裡的「⚙️ 進階選項」', 'info'); } });
      add({ kind: 'action', label: '📌 我的待辦（自己記的事、到期提醒）', sub: '🔔 通知中心最上面：系統的待辦＋自己記的，打一件事按 Enter、📅 選日期、打勾＝做完', keys: '待辦 待辦事項 待辦清單 代辦 我的待辦 自己記 備忘 備忘錄 記事 便條 提醒 提醒我 到期 記下來 記一件事 todo 打勾 要做的事', suggest: true, run: () => this.openTodos() });
      add({ kind: 'action', label: '🔒 手機改用 https（才收得到通知）', sub: '每支手機裝一次根憑證，再用 https 網址打開；系統管理員先在架系統的電腦雙擊 https.command', keys: 'https http 安全連線 不安全 憑證 根憑證 描述檔 加密 ssl tls 手機通知 手機收不到通知 收不到通知 跳通知 沒有跳出來 加入主畫面 主畫面 推播 不是私人連線 連線不安全 https.command', run: () => this.openHttpsGuide() });
      add({ kind: 'action', label: '💬 客服小幫手', sub: '問問題、查我的單到哪了、各單位電話、找真人', keys: '客服 幫忙 問題 問 協助 小幫手 聊天 電話 進度', suggest: true, run: () => this.openHelp() });
      add({ kind: 'action', label: '🌙 深色／淺色模式', sub: '切換畫面顏色', keys: '深色 淺色 夜間 主題 顏色', run: () => this.toggleTheme() });
      add({ kind: 'action', label: '🔑 改密碼、改帳號', sub: '👤 我的帳號', keys: '密碼 帳號 登入', run: () => this.jumpTo('account') });
      if (user.role !== 'admin') add({ kind: 'action', label: '🙋 請系統管理員協助', sub: '寫下需要什麼，系統管理員會收到通知', keys: '協助 幫忙 權限 申請權限', run: () => this.requestHelp() });
      // 頁面（照上方選單，含看得到的倉庫）
      const menu = [{ label: '', sections: [{ items: [{ view: 'home', label: '🏠 首頁' }, { view: 'apply', label: '📝 申請' }, { view: 'account', label: '👤 我的帳號與我的職權' }] }] },
        { label: '📋 紀錄', sections: RECORDS_MENU }, ...visibleMenu(user, this.access, { ...(this._headerArgs || {}) })];
      menu.forEach((top) => top.sections.forEach((sec) => sec.items.forEach((i) => {
        if (i.view !== 'inventory' && i.view !== 'assets' && this._allowed && this._allowed[i.view] === false) return;
        add({ kind: 'page', label: i.label, sub: top.label ? `${top.label} › ${i.label}` : '', keys: VIEW_LABELS[i.view] || '', suggest: ['home', 'apply', 'history'].includes(i.view), run: () => this.navTo(i.view, i.warehouseId || '') });
      })));
      if (can('unit.manage')) add({ kind: 'page', label: '📊 單位與上限', sub: '🏢 組織 › 🗺️ 組織圖的清單：主管、上級單位、領用上限', keys: `${VIEW_LABELS.units || ''} 主管 上限 單位`, run: () => this.navTo('units') });
      SYSTEM_MENU.filter((i) => can(i.perm)).forEach((i) => add({ kind: 'page', label: i.label, sub: `🛠️ 系統管理：${i.desc}`, run: () => this.navTo(i.view) }));
      // 功能（權限的說明也搜得到，例如打「過期」找到「公告期限規則」）
      PERMISSION_DEFS.filter((p) => can(p.key)).forEach((p) => {
        const dest = this._permDest(p.key);
        if (dest) add({ kind: 'perm', label: `${PERM_GROUP_STYLE[p.group]?.icon || '🔑'} ${p.short}`, sub: `${destLabel(dest)}：${p.label}`, keys: p.group, run: () => { this._myJump = { icon: '', title: p.short, desc: p.label, dest }; this.doMyJump(); } });
      });
      // 📝 還沒送出的草稿（填到一半的）
      (this.drafts || []).forEach((d) => add({ kind: 'apply', label: `📝 ${d.workflowName}（草稿）`, sub: `🗂️ 我的申請・填到一半${d.onBehalfName ? `・🤝 代 ${d.onBehalfName}` : ''}`, keys: '草稿 暫存 沒填完 填到一半 繼續', suggest: true, run: () => { this.jumpTo('apply'); this.openDraft(d.workflowId); } }));
      // 可以申請的業務、流程設定
      this.startableServices().forEach((w) => add({ kind: 'apply', label: `${w.icon} ${w.name}`, sub: `📝 申請${w.category ? `・${w.category}` : ''}`, keys: `申請 ${w.description || ''}`, run: () => { this.jumpTo('apply'); this.openForm(w.id); } }));
      if (can('workflow.manage')) (this.workflows || []).forEach((w) => add({ kind: 'flow', label: `⚙️ ${w.name}`, sub: '改流程：欄位、誰審、通知、歸檔', keys: '流程 設定 修改', run: () => this.openWorkflowEditor(w.id) }));
      // 人（看得到成員名單的人）
      const unitName = (id) => (this.units || []).find((x) => x.id === id)?.name || '';
      (this.admin?.users || []).filter((u) => u.active !== false && !u.deleted).forEach((u) => add({
        kind: 'person', label: `👤 ${u.name}`, sub: [titleLabel(u), unitName(u.unitId)].filter(Boolean).join('・'), keys: `${u.account || ''} ${u.title || ''}`, run: () => this.openPerson(u.id),
      }));
      return out;
    },
    async openFinder() {
      if (!this.user()) return;
      this._finder = { entries: this._finderEntries(), q: '', sel: 0, results: [] };
      UI.openModal(finderModal(), { label: '找功能' });
      this.finderInput('');
      setTimeout(() => $('#finder-q')?.focus(), 30);
      // 看得到成員名單：也可以找人（第一次才載入）
      const canPeople = ['user.manage', 'unit.manage', 'access.manage', 'permission.grant', 'delegation.manage'].some((p) => this.access.can(this.user(), p));
      if (canPeople && !this.admin?.users) {
        try {
          this.admin = { ...(this.admin || {}), users: await ds.users.list() };
          if (!$('#finder-q')) return;
          this._finder.entries = this._finderEntries();
          this.finderInput($('#finder-q').value);
        } catch { /* 找不到人也沒關係 */ }
      }
    },
    finderInput(q) {
      const f = this._finder;
      if (!f) return;
      f.q = q;
      f.sel = 0;
      f.results = finderSearch(f.entries, q);
      const box = $('#finder-list');
      if (box) box.innerHTML = finderList(f.results, 0, q);
    },
    finderHover(n) {
      const f = this._finder;
      if (!f || f.sel === n) return;
      f.sel = n;
      $('#finder-list').innerHTML = finderList(f.results, n, f.q);
    },
    finderKey(e) {
      const f = this._finder;
      if (!f) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = f.results.length;
        if (!n) return;
        f.sel = (f.sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        $('#finder-list').innerHTML = finderList(f.results, f.sel, f.q);
        document.querySelector(`#finder-list [aria-selected="true"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const r = f.results[f.sel];
        if (r) this.finderGo(r.i);
      }
    },
    finderGo(i) {
      const e = this._finder?.entries[i];
      if (!e) return;
      this._finder = null;
      UI.closeModal();
      e.run();
    },

    /* ================= 💬 客服小幫手（首頁右下角「💬 客服」） =================
     * 照關鍵字回答，不是真人也不是 AI（規則在 domain/helpdesk.js）；查得到自己的單、待辦、可以申請的、品項、各單位電話
     * 電腦：右下角小視窗，開著也能繼續操作；手機：整個畫面，去別頁時先收起來（單據、申請表照樣疊在上面）
     */
    openHelp() {
      if (!this.user()) return;
      if (!this._help) this._help = { log: [] };
      if (!$('#help-panel')) document.body.insertAdjacentHTML('beforeend', helpPanel());
      $('#help-panel').classList.remove('hidden');
      if (!this._help.log.length) this._help.log.push(this._helpGreet());
      this._helpPaint();
      if (window.matchMedia?.('(hover: hover)').matches) setTimeout(() => $('#help-q')?.focus(), 30);
    },
    closeHelp() {
      $('#help-panel')?.classList.add('hidden');
      $('#help-fab')?.focus();
    },
    helpRestart() {
      this._help = { log: [this._helpGreet()] };
      this._helpPaint();
    },
    _helpPaint() {
      const box = $('#help-log');
      if (!box || !this._help) return;
      box.innerHTML = helpLog(this._help.log);
      // 新的回答比視窗高：從回答的開頭看起；不然捲到最下面
      const last = box.lastElementChild;
      box.scrollTop = last && last.offsetHeight > box.clientHeight - 16 ? last.offsetTop - box.offsetTop - 8 : box.scrollHeight;
    },
    /** 使用者說了一句（打字或按按鈕）→「…」→ 回答（可以回好幾則） */
    _helpAsk(text, answer) {
      const h = this._help;
      if (!h) return;
      h.log = h.log.filter((m) => m.who !== 'typing');
      h.log.push({ who: 'me', text }, { who: 'typing' });
      this._helpPaint();
      const wait = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 450;
      setTimeout(async () => {
        let msg;
        try { msg = await answer(); } catch (ex) { msg = { html: `⚠ ${esc(ex?.message || '查不到，請再試一次')}` }; }
        if (this._help !== h) return; // 已經重來或登出
        const i = h.log.findIndex((m) => m.who === 'typing');
        const list = (Array.isArray(msg) ? msg : [msg]).filter(Boolean).map((m) => ({ who: 'bot', ...m }));
        if (i >= 0) h.log.splice(i, 1, ...list); else h.log.push(...list);
        this._helpPaint();
      }, wait);
    },
    helpSubmit(e) {
      e.preventDefault();
      const input = $('#help-q');
      const text = (input?.value || '').trim();
      if (!text) return;
      input.value = '';
      this._helpAsk(text, () => this._helpReply(text));
    },
    helpQuick(key) {
      const label = HELP_QUICK.find(([k]) => k === key)?.[1] || key;
      this._helpAsk(label, () => this._helpTopic(key));
    },
    helpAct(m, r, i) {
      const msg = this._help?.log[m];
      const act = r < 0 ? msg?.acts?.[i] : msg?.rows?.[r]?.acts?.[i];
      act?.run?.();
    },
    /** 按鈕：接著聊（按了等於問了這一句） */
    _helpSay(label, answer) { return { label, chip: true, run: () => this._helpAsk(label, answer) }; },
    /** 按鈕：去別頁（手機先把客服收起來） */
    _helpGo(label, run, primary = false) {
      return { label, primary, run: () => { if (!window.matchMedia?.('(min-width: 640px)').matches) this.closeHelp(); run(); } };
    },
    _helpData() {
      const user = this.user();
      const recs = this.records || [];
      const mine = recs.filter((r) => r.applicantId === user.id || r.filedBy?.id === user.id);
      return {
        user,
        mine,
        active: mine.filter((r) => isActive(r) || r.status === 'RETURNED'),
        toFix: mine.filter((r) => r.applicantId === user.id && r.status === 'RETURNED'),
        todo: recs.filter((r) => this.access.ownTasks(user, r).length),
      };
    },
    _helpGreet() {
      const d = this._helpData();
      const lines = [];
      const acts = [];
      if (d.toFix.length) lines.push(`↩ 有 <b>${d.toFix.length}</b> 張被退回，等你修改`);
      if (d.todo.length) {
        lines.push(`📥 有 <b>${d.todo.length}</b> 張等你處理`);
        acts.push(this._helpSay('📥 看要處理的', () => this._helpTodo()));
      }
      if (d.active.length) {
        lines.push(`🕒 你有 <b>${d.active.length}</b> 張申請還在跑`);
        acts.push(this._helpSay('🔎 我的單到哪了', () => this._helpTrack()));
      }
      return {
        who: 'bot',
        html: `您好，<b>${esc(displayName(d.user))}</b> 👋<br>我是客服小幫手（自動回答）。直接打字問，例如「我的單到哪了」「怎麼撤回」「手套怎麼領」「人事的電話」，或點下面的按鈕。${lines.length ? `<ul class="mt-2 space-y-1">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}`,
        acts,
      };
    },
    _helpTopic(key) {
      if (key === 'track') return this._helpTrack();
      if (key === 'todo') return this._helpTodo();
      if (key === 'apply') return this._helpApply();
      if (key === 'faq') return this._helpFaqTopics();
      if (key === 'human') return this._helpHuman();
      return this._helpUnits();
    },
    /** 一張單：現在等誰、等多久，和要按的按鈕 */
    _helpRecRow(r) {
      const user = this.user();
      const w = flowOf(r);
      const mineTasks = isActive(r) ? this.access.ownTasks(user, r) : [];
      let state;
      if (r.status === 'RETURNED') state = '<span class="font-semibold text-orange-900">↩ 被退回，等申請人修改後重新送出</span>';
      else if (isActive(r)) {
        const list = activeTasks(r);
        state = mineTasks.length
          ? `<span class="font-semibold text-blue-900">👉 輪到你：${esc(mineTasks.map(({ def }) => def.label).join('、'))}</span>`
          : list.map(({ def, state: st }) => `⏳ ${esc(def.label)}：等 ${esc(waitingFor(r, def, st))}${def.type === 'CONFIRM' ? ' 確認' : ''}`).join('<br>');
        const since = waitingSince(r, list);
        if (since) state += `<span class="block text-sm text-slate-600">⏳ 從 ${esc(relTime(since))}開始等</span>`;
      } else state = UI.statusBadge(r.status);
      const acts = [{ label: '查看', run: () => this.openDetail(r.id) }];
      if (r.status === 'RETURNED' && r.applicantId === user.id) acts.unshift({ label: '✏️ 修改後重新送出', primary: true, run: () => this.resubmitRecord(r.id) });
      else if (mineTasks.length) acts[0] = { label: '👉 去處理', primary: true, run: () => this.openDetail(r.id) };
      return {
        html: `<b>${esc(w.icon)} ${esc(w.name)}</b> <span class="font-mono text-sm text-slate-600">${esc(r.id)}</span>
          <span class="block">${esc(summaryOf(r))}</span>
          ${r.applicantId !== user.id ? `<span class="block text-sm text-slate-600">申請人：${esc(r.applicantName)}</span>` : ''}
          <span class="block mt-1">${state}</span>`,
        acts,
      };
    },
    /** 🔎 我的單到哪了：被退回的先、再來等最久的 */
    _helpTrack() {
      const d = this._helpData();
      const all = this._helpGo('🙋 看全部我申請的', () => this.goHistory({ mine: '1' }));
      if (!d.active.length) {
        const recent = [...d.mine].sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))).slice(0, 3);
        if (!recent.length) return { html: '你還沒有送過申請。', acts: [this._helpSay('📝 我要申請', () => this._helpApply())] };
        return { html: '你現在沒有還在跑的申請 👍 最近的：', rows: recent.map((r) => this._helpRecRow(r)), acts: [all] };
      }
      const since = (r) => (r.status === 'RETURNED' ? '' : String(waitingSince(r) || ''));
      const list = [...d.active].sort((a, b) => since(a).localeCompare(since(b)));
      const shown = list.slice(0, 5);
      return { html: `你有 <b>${list.length}</b> 張還在跑${list.length > shown.length ? `（先列等最久的 ${shown.length} 張）` : ''}：`, rows: shown.map((r) => this._helpRecRow(r)), acts: [all] };
    },
    /** 📥 我要處理的：等最久的先 */
    _helpTodo() {
      const d = this._helpData();
      const mine = (this.todos || []).filter((t) => !t.done).length;
      const pin = this._helpGo(`📌 我自己記的待辦${mine ? `（${mine} 件）` : ''}`, () => this.openTodos());
      if (!d.todo.length) return { html: '目前沒有等你處理的單 🎉', acts: [pin] };
      const user = this.user();
      const since = (r) => String(waitingSince(r, this.access.ownTasks(user, r)) || '');
      const list = [...d.todo].sort((a, b) => since(a).localeCompare(since(b)));
      const shown = list.slice(0, 5);
      const batch = d.todo.filter((r) => this._batchTasks(r).length).length;
      return {
        html: `有 <b>${list.length}</b> 張等你處理（等最久的在前面）：${batch > 1 ? '<span class="block text-sm text-slate-600">☑ 好幾張要核准：首頁卡片右上角勾起來，按「✔ 一起核准」。</span>' : ''}`,
        rows: shown.map((r) => this._helpRecRow(r)),
        acts: [this._helpGo('🏠 到首頁處理', () => { this.go('home'); setTimeout(() => $('#h-todo')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300); }), pin],
      };
    },
    /** 📝 我要申請：草稿、可以申請的（多的先選分類） */
    _helpApply() {
      const services = this.startableServices();
      const drafts = (this.drafts || []).filter((x) => x.canStart !== false);
      if (!services.length && !drafts.length) {
        return { html: '你目前沒有可以申請的業務。需要的話可以請系統管理員開放。', acts: [this._helpSay('🙋 找真人', () => this._helpHuman())] };
      }
      const out = [];
      if (drafts.length) {
        out.push({ html: `📝 你有 <b>${drafts.length}</b> 張草稿還沒送出：`, acts: drafts.slice(0, 4).map((x) => ({ label: `✏️ 繼續填「${x.workflowName}」`, primary: true, run: () => this.openDraft(x.workflowId) })) });
      }
      const btn = (w) => ({ label: `${w.icon} ${w.name}${w.onlyBehalf ? '（代別人）' : ''}`, run: () => this.openForm(w.id) });
      const cats = [...new Set(services.map((w) => w.category || '其他'))];
      if (services.length <= 6 || cats.length < 2) {
        if (services.length) out.push({ html: '可以申請這些，點了就打開申請表：', acts: services.map(btn) });
      } else {
        out.push({
          html: `可以申請的有 <b>${services.length}</b> 種，先選分類：`,
          acts: cats.map((c) => this._helpSay(c, () => ({ html: `「${esc(c)}」可以申請：`, acts: services.filter((w) => (w.category || '其他') === c).map(btn) }))),
        });
      }
      return out;
    },
    /** 打的字對到品項、業務：直接給申請按鈕（品項會先選好倉庫） */
    _helpApplyFor(wfs, items, services) {
      const rows = [];
      const used = new Set();
      const usable = (it) => services.filter((w) => w.inventory?.enabled && w.inventory.direction !== 'in' && warehouseIdsOf(w.inventory).includes(it.warehouseId));
      // 也對到業務（「水龍頭壞了」→ 水電報修）時，領不到的品項就不列了
      items.filter((it) => !wfs.length || usable(it).length).slice(0, 3).forEach((it) => {
        const ws = usable(it);
        ws.forEach((w) => used.add(w.id));
        rows.push({
          html: `<b>${esc(it.name)}</b><span class="block text-sm text-slate-600">${esc(it.warehouseIcon || '📦')} ${esc(it.warehouseName || '')}${ws.length ? '' : '・你目前沒有可以領這個倉庫的申請'}</span>`,
          acts: ws.map((w) => ({ label: `${w.icon} 用「${w.name}」申請`, primary: true, run: () => this.openForm(w.id, { warehouseId: it.warehouseId }) })),
        });
      });
      const others = wfs.filter((w) => !used.has(w.id));
      if (!rows.length && !others.length) return null;
      return {
        html: rows.length ? '找到這些品項：' : '可以用這個申請，點了就打開申請表：',
        rows,
        acts: others.map((w) => ({ label: `${w.icon} ${w.name}`, primary: !rows.length, run: () => this.openForm(w.id) })),
      };
    },
    _helpFaqTopics() {
      return { html: '想問哪一類？', acts: HELP_TOPICS.map((t) => this._helpSay(t.label, () => this._helpFaqList(t.id))) };
    },
    _helpFaqList(topic) {
      return { html: '想問哪一個？', acts: HELP_FAQ.filter((f) => f.topic === topic).map((f) => this._helpSay(f.q, () => this._helpFaq(f))) };
    },
    /** 常見問題的回答＋相關的按鈕；沒有寫回答的（例如「我的單到哪了」）直接查 */
    _helpFaq(f, related = []) {
      if (!f.a) {
        const g = (f.go || [])[0];
        return g === '@todo' ? this._helpTodo() : g === '@units' ? this._helpUnits() : g === '@human' ? this._helpHuman() : this._helpTrack();
      }
      const acts = (f.go || []).map((g) => this._helpGoAct(g)).filter(Boolean);
      related.forEach((x) => acts.push(this._helpSay(`❓ ${x.q}`, () => this._helpFaq(x))));
      return { html: `<b>${esc(f.q)}</b><br>${helpText(f.a)}`, acts };
    },
    /** 常見問題下面的按鈕（看不到的頁面、用不到的功能不顯示） */
    _helpGoAct(g) {
      const allowed = this._allowed || {};
      const scrollHome = (sel) => () => { this.go('home'); setTimeout(() => $(sel)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300); };
      switch (g) {
        case '@track': return this._helpSay('🔎 我的單到哪了', () => this._helpTrack());
        case '@todo': return this._helpSay('📥 我要處理的', () => this._helpTodo());
        case '@apply': return this._helpSay('📝 我要申請', () => this._helpApply());
        case '@human': return this._helpSay('🙋 找真人', () => this._helpHuman());
        case '@units': return this._helpSay('📞 各單位電話', () => this._helpUnits());
        case 'drafts': return (this.drafts || []).length ? this._helpSay('📝 我的草稿', () => this._helpApply()) : null;
        case 'todos': return this._helpGo('📌 打開我的待辦', () => this.openTodos(), true);
        case 'history-mine': return this._helpGo('🙋 我申請的單', () => this.goHistory({ mine: '1' }));
        case 'history': return this._helpGo('📋 紀錄', () => this.go('history'));
        case 'account': return this._helpGo('👤 我的帳號', () => this.jumpTo('account'));
        case 'delegate': return this._helpGo('🧑‍🤝‍🧑 設定職務代理人', () => this.jumpTo('account'), true);
        case 'notify': return this.notifier.desktopStatus() === 'default' ? { label: '🔔 開啟系統通知', primary: true, run: () => this.enableDesktopNotify() }
          : this.notifier.desktopStatus() === 'insecure' ? { label: '🔒 手機改用 https', primary: true, run: () => this.openHttpsGuide() } : null;
        case 'https': return { label: '🔒 手機改用 https', primary: true, run: () => this.openHttpsGuide() };
        case 'theme': return { label: '🌙 切換深色／淺色', run: () => this.toggleTheme() };
        case 'finder': return { label: '🔍 找功能', run: () => this.openFinder() };
        case 'inventory': return allowed.inventory ? this._helpGo('📦 庫存', () => this.go('inventory')) : null;
        case 'ann': return this._helpGo('📢 看公告', scrollHome('#h-ann'));
        case 'server': return allowed.server ? this._helpGo('🖥️ 系統開關', () => this.navTo('server')) : null;
        case 'stock-import': return this._canImportStock() ? this._helpGo('📥 從 Excel 匯入庫存', () => { this.navTo('inventory'); setTimeout(() => this.openStocktake('import'), 300); }, true) : null;
        case 'stock-template': return this._canImportStock() ? { label: '⬇ 下載空白範本', run: () => this.stTemplate() } : null;
        case 'stocktake-edit': return (this.warehouses || []).some((w) => w.canManage) ? this._helpGo('✏️ 打開盤存表直接改', () => { this.navTo('inventory'); setTimeout(() => this.openStocktake('export'), 300); }, true) : null;
        case 'registers': return allowed.registers !== false ? this._helpGo('📒 登記表', () => this.navTo('registers')) : null;
        case 'workflows': return this.access.can(this.user(), 'workflow.manage') ? this._helpGo('⚙️ 流程設定', () => this.navTo('settings'), true) : null;
        case 'user-import': return this.access.can(this.user(), 'user.manage') ? this._helpGo('📥 從 Excel 匯入人員', () => this.openUserImport(), true) : null;
        default: return null;
      }
    },
    /** 能不能匯入庫存：能管理某個倉庫，或能新增倉庫（剛架好、還沒有倉庫） */
    _canImportStock() {
      return (this.warehouses || []).some((w) => w.canManage) || this.access.can(this.user(), 'warehouse.manage');
    },
    /** 🙋 找真人：自己的單位主管（自己是主管就往上找）、請系統管理員協助、各單位電話 */
    _helpHuman() {
      const user = this.user();
      const units = (this.units || []).filter((u) => u.active !== false);
      const names = Object.assign({}, ...units.map((u) => u.supervisorPeople || {}));
      const findUnit = (id) => units.find((u) => u.id === id) || null;
      const boss = nearestSupervisors(supervisorChain(findUnit, (id) => !!names[id], user.unitId, user.id));
      const rows = [];
      if (boss.length) {
        const from = units.find((u) => (u.supervisors || []).includes(boss[0]));
        const upper = from && from.id !== user.unitId;
        rows.push({ html: `👤 ${upper ? '上級' : '你的單位'}主管：<b>${esc(boss.map((id) => names[id]).join('、'))}</b>${from ? `<span class="block text-sm text-slate-600">🏢 ${esc(from.name)}${from.phone ? `・📞 ${esc(from.phone)}` : ''}${from.location ? `・📍 ${esc(from.location)}` : ''}</span>` : ''}` });
      }
      if (user.role === 'admin') rows.push({ html: '🛠️ 你是系統管理員：權限、帳號、流程都可以自己改。' });
      else rows.push({ html: '🛠️ 系統、權限、帳號的問題：寫下需要什麼，系統管理員會收到通知。', acts: [{ label: '🙋 請系統管理員協助', primary: true, run: () => this.requestHelp('💬 客服') }] });
      return { html: '需要真人協助的話：', rows, acts: [this._helpSay('📞 各單位電話', () => this._helpUnits())] };
    },
    /** 📞 各單位的電話、位置（有登記的才列） */
    _helpUnits(only = null) {
      const list = (only || this.units || []).filter((u) => u.active !== false && (u.phone || u.location || !!only));
      if (!list.length) return { html: '各單位還沒有登記電話、位置。' };
      return {
        html: only ? '' : '各單位的電話、位置：',
        rows: list.map((u) => {
          const boss = Object.values(u.supervisorPeople || {});
          return { html: `<b>🏢 ${esc(u.name)}</b>${u.phone ? `<span class="block">📞 ${esc(u.phone)}</span>` : ''}${u.location ? `<span class="block">📍 ${esc(u.location)}</span>` : ''}${boss.length ? `<span class="block text-sm text-slate-600">主管：${esc(boss.join('、'))}</span>` : ''}${!u.phone && !u.location ? '<span class="block text-sm text-slate-600">還沒有登記電話、位置</span>' : ''}` };
        }),
      };
    },
    /** 打字問的：單號 → 單位 → 常見問題／查資料 → 品項、業務 → 🔍 找功能 → 聽不懂 */
    async _helpReply(text) {
      if (isGreet(text)) return { html: '您好 👋 想問什麼呢？可以直接打字，或點下面的按鈕。' };
      if (isThanks(text)) return { html: '不客氣 🙂 還有什麼可以幫忙的嗎？' };
      const idm = text.match(RECORD_ID_RE);
      if (idm) {
        const id = idm[1].toUpperCase();
        let rec = (this.records || []).find((r) => r.id === id);
        if (!rec) rec = await ds.records.get(id).catch(() => null);
        if (rec) return { html: `<b>${esc(id)}</b> 的狀況：`, rows: [this._helpRecRow(rec)] };
        return { html: `找不到 <b>${esc(id)}</b>，或你沒有權限看這張單。`, acts: [this._helpGo('📋 到紀錄搜尋', () => this.go('history'))] };
      }
      const units = matchUnits(text, (this.units || []).filter((u) => u.active !== false));
      if (units.length && (CONTACT_RE.test(text) || normalizeAsk(text).length <= 4)) return this._helpUnits(units);
      const ranked = helpMatch(text);
      const top = ranked[0];
      const related = ranked.filter((x) => x !== top && x.kind === 'faq' && x.score >= 2).slice(0, 2).map((x) => x.item);
      const services = this.startableServices();
      const goods = this._helpApplyFor(matchWorkflows(text, services), matchItems(text, this.catalog || []), services);
      // 說了東西、業務名稱 → 直接給申請；但明確在問「怎麼…」的常見問題優先
      if (goods && !(top?.kind === 'faq' && top.score >= 5)) {
        if (top?.kind === 'faq') goods.acts.push(this._helpSay(`❓ ${top.item.q}`, () => this._helpFaq(top.item)));
        return goods;
      }
      if (top) {
        const msg = top.kind === 'ask' ? this._helpTopic(top.item.id) : this._helpFaq(top.item, related);
        return goods ? [].concat(msg, goods) : msg;
      }
      if (units.length) return this._helpUnits(units);
      const hits = matchEntries(text, this._finderEntries());
      if (hits.length) return { html: '你要找的可能是這些：', acts: hits.map(({ e }) => this._helpGo(e.label, () => e.run())) };
      return {
        html: `抱歉，我還聽不懂「${esc(text)}」😅<br>可以換個說法（例如「我的單到哪了」「怎麼改密碼」），或看看常見問題；也可以找真人。`,
        acts: [this._helpSay('❓ 常見問題', () => this._helpFaqTopics()), this._helpSay('🙋 找真人', () => this._helpHuman())],
      };
    },

    toggleTheme() {
      window.Theme?.toggle();
      UI.toast(window.Theme?.isDark() ? '🌙 已換成深色模式' : '☀️ 已換成淺色模式');
    },
    /** 我的帳號 → 🎨 外觀 */
    setTheme(mode) {
      window.Theme?.set(mode);
      if (UI.isModalOpen() && this._headerArgs) this.openAccountMenu();
    },

    async resetData() {
      // 危險動作：打字確認（不是按一下就執行）；後端會先自動備份，備份不了就不執行
      const typed = await UI.prompt({
        title: '↺ 重置成示範用的假資料',
        desc: `目前所有資料（單據、庫存、流程、帳號與權限設定）會整份換成示範用的假資料。${config.DATA_SOURCE === 'api' ? '伺服器會先自動備份一份。' : '建議先到「資料庫管理」下載完整備份。'}`,
        label: '確定要重置，請輸入「重置」', required: true, match: '重置', rows: 1,
        confirmText: '重置全部資料', confirmClass: 'bg-red-700 hover:bg-red-800 text-white',
      });
      if (typed === null) return;
      await this.run(async () => {
        await ds.system.reset();
        UI.closeModal();
        this.closeDetail();
        this.state.filters = emptyFilters();
        this.editor = { draft: null, users: [], errors: [], archives: [] };
        this.notifier.reset();
        await this._render();
        UI.toast('↺ 假資料已重置', 'success');
      });
    },

    /* ================= 🔒 手機改用 https（server/https_cert.py） ================= */
    /** 手機用 http 連、這台有另外開 https：首頁提醒改用 https（第一次進首頁時問一次伺服器） */
    _httpsBannerOn() {
      if (config.DATA_SOURCE !== 'api' || window.isSecureContext || this.notifier.prefs.httpsBannerDismissed) return false;
      if (!window.matchMedia?.('(pointer: coarse)').matches) return false; // 電腦照常用 http
      if (this._https === undefined) {
        this._https = null;
        ds.system.httpsInfo().then((i) => { this._https = i || null; if (i?.port && this.state.view === 'home' && !this.state.openRecordId) this._render({ live: true }).catch(() => {}); }).catch(() => {});
      }
      return !!this._https?.port;
    },
    async openHttpsGuide() {
      if (location.protocol === 'https:') return UI.toast('🔒 現在已經是 https 連線了', 'success');
      const info = config.DATA_SOURCE === 'api' ? await ds.system.httpsInfo().catch(() => null) : null;
      if (info) this._https = info;
      const ua = navigator.userAgent;
      const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      UI.openModal(httpsGuide(info, { ios, android: /Android/i.test(ua), canServer: !!this._allowed?.server }), { label: '手機改用 https' });
    },
    dismissHttpsBanner() {
      this.notifier.setPref('httpsBannerDismissed', true);
      UI.toast('之後要改，在「👤 我的帳號 → 🔔 通知設定」', 'info');
      this.render();
    },

    /* ================= 通知設定 ================= */
    async enableDesktopNotify() {
      const result = await this.notifier.requestDesktop();
      if (result === 'granted') UI.toast('✓ 已開啟系統通知', 'success');
      else if (result === 'denied') UI.toast('通知已被瀏覽器封鎖，可到瀏覽器的網站設定開啟', 'warn');
      else if (result === 'insecure') UI.toast('現在不是 https 連線，瀏覽器不讓網頁跳通知', 'warn', { duration: 9000, action: { label: '🔒 怎麼改', onClick: () => this.openHttpsGuide() } });
      this.notifier.setPref('bannerDismissed', true);
      if (UI.isModalOpen()) this.openAccountMenu();
      await this.render();
    },

    async testNotify() {
      if (!(await this.notifier.test())) UI.toast('沒有跳出來：請確認瀏覽器和系統（手機的「設定 → 通知」）都允許這個網站通知', 'warn', { duration: 9000 });
    },

    dismissNotifyBanner() {
      this.notifier.setPref('bannerDismissed', true);
      this.render();
    },

    toggleSound() {
      const on = !this.notifier.prefs.sound;
      this.notifier.setPref('sound', on);
      UI.toast(on ? '🔔 提示音已開啟' : '🔕 提示音已關閉');
      this.openAccountMenu();
    },

    /* ================= 填單 ================= */
    /**
     * @param {{ values?: object, resubmit?: object }} [opts] values：預先帶入（「再申請一次」、補正）；
     *   resubmit：被退回的那張單 → 改好之後「重新送出」同一個單號
     */
    openForm(workflowId, { values = {}, resubmit = null, warehouseId = '', fresh = false } = {}) {
      const wf = this.findWorkflow(workflowId);
      const me = this.user();
      const canBehalf = this.access.can(me, 'record.on_behalf');
      // 📝 草稿：上次填到一半的（重新申請、補正、從別的地方帶值進來的不接）
      const draft = !resubmit && !fresh && !Object.keys(values).length ? (this.drafts || []).find((d) => d.workflowId === workflowId) : null;
      if (!wf || (!this.access.canStart(me, workflowId) && !(canBehalf && wf.active))) {
        UI.toast('⚠ 您沒有發起此流程的權限，或流程已停用', 'error');
        return;
      }
      if (draft) values = draft.data || {};
      this._resubmit = resubmit ? { id: resubmit.id } : null;
      const whIds = wf.inventory?.enabled ? warehouseIdsOf(wf.inventory) : [];
      const wh = this.warehouses.find((w) => whIds.includes(w.id) && w.canManage) || null;
      UI.openModal(formModal(wf, {
        unitInfo: this.myUnitInfo(), catalog: this.catalog, stockLink: wh ? { id: wh.id, name: wh.name } : null,
        applicant: { unitName: this.user()?.unitName || '' }, // 申請單位依帳號自動帶入
        values, resubmit: resubmit ? { id: resubmit.id, returned: resubmit.returned || {} } : null,
        warehouseId: warehouseId || resubmit?.warehouseId || '',
        view: localStorage.getItem('wfproto.pickView') || 'icons', // ▦ 圖示／☰ 詳細資料（記在這台裝置）
        group: localStorage.getItem('wfproto.pickGroup') === 'type' ? 'type' : 'wh', // 🏬 依倉庫／📂 依類型
        canTypes: this.warehouses.filter((w) => w.canManage).map((w) => w.id), // 📂 點了可以設定類型的倉庫
        me: this.user()?.name || '', unitNames: (this.units || []).filter((x) => x.active !== false).map((x) => x.name), // 姓名、單位欄位先帶入自己的
        draft: draft ? { when: fmtTime(draft.updatedAt) } : null,
        onBehalf: canBehalf && !resubmit ? { value: draft?.onBehalfOf || '', name: draft?.onBehalfName || '', selfOk: this.access.canStart(me, workflowId) } : null,
        // ⏱️ 時間規則：說明＋「🗓️ 看排班表」（先看哪天有空再填）
        sched: conflictOn(wf.conflict) ? { text: flowChecksText(wf.stages || [], { only: (r) => isTimeRule(r.field), scope: scopeText(wf.conflict, wf.fields) }) || '🗓️ 這個業務有排班表' } : null,
      }), { label: resubmit ? `補正 ${resubmit.id}` : `${wf.name}申請表`, wide: true, onClose: () => this._draftFlush() });
      const form = $('#wf-form');
      form.addEventListener('submit', (e) => { e.preventDefault(); this.submitForm(wf); });
      // 📝 自動存草稿：有動到才存（停下來 1 秒存一次；關掉時馬上存）
      this._draftCtx = resubmit ? null : { wf, dirty: false, saved: !!draft, initial: JSON.stringify(readFormInput(wf)) };
      if (this._draftCtx) ['input', 'change'].forEach((ev) => form.addEventListener(ev, (e) => { if (e.target.id !== 'wf-onbehalf' && !e.target.closest?.('[data-gp-panel]')) this._draftQueue(); }));
      if (canBehalf && !resubmit) this.loadOnBehalf(wf, draft?.onBehalfOf || '');
      if (wf.fields.some((f) => f.type === 'person')) this._fillPeople();
      this._linkDays(wf);
      this._linkLimits(wf, form);
      this._quota = null;
      if (wf.quota?.enabled || wf.inventory?.enabled) {
        // 品項或數量改變時，即時檢查庫存與單位上限（需求說明欄位本身不觸發）
        // 文字欄位（用途、需求說明）打字時不必重新檢查
        const onChange = (e) => { if (e.target.tagName !== 'TEXTAREA') this.refreshQuota(wf); };
        form.addEventListener('input', onChange);
        form.addEventListener('change', onChange);
        this.refreshQuota(wf);
        this._fillPickInfo(wf);
      }
    },

    /**
     * 🚫 送出時會擋下來的數字限制（「天數」最多 14 天）：欄位下面先寫；填超過當場紅字提醒，不用按送出才知道
     *   跟 _linkDays 共用欄位的錯誤那一行：各自只清掉自己寫的那句
     */
    _linkLimits(wf, form, prefix = 'f') {
      const byKey = new Map();
      sendLimits(wf.stages || [], wf.fields || []).forEach((l) => byKey.set(l.key, [...(byKey.get(l.key) || []), l]));
      byKey.forEach((list, key) => {
        const el = document.getElementById(`${prefix}-${key}`);
        const err = document.getElementById(`${prefix}-err-${key}`);
        if (!el || !err) return;
        const label = wf.fields.find((f) => f.key === key)?.label || '';
        const hint = document.createElement('p');
        hint.className = 'mt-1 text-sm font-semibold text-slate-600';
        hint.textContent = `📏 ${list.map((l) => `${l.cond}${l.text}`).join('；')}（不然送不出去）`;
        err.before(hint);
        const MARK = '這樣送不出去';
        const check = () => {
          const data = readFormInput(wf, prefix);
          const hit = list.find((l) => whenMet(l.when, { data }, wf.fields));
          if (hit) {
            err.textContent = `⚠ ${hit.cond}「${label}」${hit.text}，${MARK}`;
            err.classList.remove('hidden'); el.classList.add('border-red-600'); el.setAttribute('aria-invalid', 'true');
          } else if (err.textContent.includes(MARK)) {
            err.textContent = ''; err.classList.add('hidden'); el.classList.remove('border-red-600'); el.setAttribute('aria-invalid', 'false');
          }
        };
        ['input', 'change'].forEach((ev) => form.addEventListener(ev, check));
        check();
      });
    },

    /**
     * 📅「天數」跟著開始～結束日期算（含頭尾）：改日期就自動填；自己改過（扣掉假日）就不再蓋掉，下面寫日期共幾天
     *   改了開始日期、結束日期比它早：結束日期跟著改成同一天
     */
    _linkDays(wf, prefix = 'f') {
      const link = daysLink(wf);
      const el = (k) => document.getElementById(`${prefix}-${k}`);
      const days = link && el(link.days), from = link && el(link.from), to = link && el(link.to);
      if (!days || !from || !to) return;
      const hint = document.createElement('p');
      hint.className = 'mt-1 text-sm font-semibold';
      hint.setAttribute('aria-live', 'polite');
      days.parentElement.after(hint);
      const label = (k) => wf.fields.find((f) => f.key === k)?.label || '';
      let auto = !days.value || Number(days.value) === spanDays(from.value, to.value);
      let setting = false;
      const err = document.getElementById(`${prefix}-err-${link.days}`);
      const show = () => {
        const span = spanDays(from.value, to.value);
        const over = !!span && Number(days.value) > span;
        hint.className = 'mt-1 text-sm font-semibold text-slate-600';
        hint.textContent = span ? `📅 ${label(link.from)}～${label(link.to)}共 ${span} 天${auto ? '（自動算的；扣掉假日可以改小）' : ''}` : '';
        // 天數比日期多：直接寫在欄位的錯誤那一行（跟按送出時同一句，不會出現兩次）
        const msg = `⚠ 「${label(link.days)}」不能比「${label(link.from)}」～「${label(link.to)}」的 ${span} 天多`;
        if (err && over) { err.textContent = msg; err.classList.remove('hidden'); days.classList.add('border-red-600'); }
        else if (err && err.textContent.includes('不能比')) { err.textContent = ''; err.classList.add('hidden'); days.classList.remove('border-red-600'); }
      };
      const sync = (e) => {
        if (e?.target === from && to.value && from.value && to.value < from.value) { to.value = from.value; }
        const span = spanDays(from.value, to.value);
        if (auto && span && Number(days.value) !== span) {
          setting = true;
          days.value = Math.min(span, Number(days.dataset.max) || span);
          days.dispatchEvent(new Event('input', { bubbles: true })); // 條件、草稿跟著更新
          setting = false;
        }
        show();
      };
      ['input', 'change'].forEach((ev) => {
        from.addEventListener(ev, sync);
        to.addEventListener(ev, sync);
        days.addEventListener(ev, () => { if (!setting) auto = Number(days.value) === spanDays(from.value, to.value); show(); });
      });
      sync();
    },

    /**
     * 👤 姓名欄位可以選的人：同單位的同事、自己單位的主管、自己管的單位的人（跟設定職務代理人一樣，不會看到整個機構的名單）
     *   打開表單後再查，不擋開表單；同一個帳號查一次就記著
     */
    async _fillPeople() {
      const uid = this.user()?.id;
      if (this._people?.uid !== uid) {
        let list = [];
        try { list = (await ds.delegations.mine())?.candidates || []; } catch { /* 查不到就只能打字 */ }
        this._people = { uid, list };
      }
      const dl = document.getElementById('f-people');
      if (dl) dl.innerHTML = this._people.list.map((p) => `<option value="${esc(p.name)}" label="${esc([p.title, p.unitName].filter(Boolean).join('・'))}"></option>`).join('');
    },

    /** 「☰ 詳細資料」每一行：剩餘可領、本單位上限（打開表單後再查，不擋開表單） */
    async _fillPickInfo(wf) {
      let info;
      try { info = await ds.quota.items(wf.id); } catch { return; }
      const form = $('#wf-form');
      if (!form) return;
      const stock = new Map((info.stock || []).map((s) => [`${s.warehouseId}::${s.name}`, s]));
      const byName = new Map((info.stock || []).map((s) => [s.name, s]));
      const rules = new Map((info.quota?.items || []).map((r) => [r.item, r]));
      form.querySelectorAll('[data-pick-info]').forEach((el) => {
        const name = el.closest('[data-item]')?.dataset.item || '';
        const s = stock.get(`${el.dataset.pickInfo}::${name}`) || (el.dataset.pickInfo ? null : byName.get(name)) || null;
        el.innerHTML = pickInfoHtml(s, rules.get(name) || null, info.quota?.unitName || '', el.dataset.unit || '');
      });
    },

    /** 即時查詢本單位上限，更新提示並決定是否要填「額外需求說明」 */
    async refreshQuota(wf) {
      const seq = ++this._quotaSeq;
      let q;
      try { q = await ds.quota.check(wf.id, readFormInput(wf), { warehouseId: readFormWarehouse(wf), onBehalfOf: $('#wf-onbehalf')?.value || '' }); }
      catch { return; } // 表單還沒填完整時不必提示錯誤
      if (seq !== this._quotaSeq || !$('#quota-box')) return;
      this._quota = q;
      $('#quota-box').innerHTML = quotaBoxHtml(q);
      const rf = wf.quota?.enabled ? wf.quota.reason_field : '';
      // 超過上限時怎麼走看流程圖：超量審核＝要寫需求說明；🚫 駁回＝不能送出；照常走＝不用寫
      const review = !!q.over && (q.overAction || 'review') === 'review';
      if (rf) {
        // 超量：「用途」這類選填欄位變必填
        $(`#f-${rf}-optional`)?.classList.toggle('hidden', review);
        $(`#f-${rf}-over`)?.classList.toggle('hidden', !review);
        $(`#f-${rf}-over-hint`)?.classList.toggle('hidden', !review);
        $(`#f-${rf}`)?.classList.toggle('border-amber-500', review);
      } else {
        $('#quota-reason-wrap')?.classList.toggle('hidden', !review);
      }
      const overReject = !!q.over && q.overAction === 'reject';
      const blocked = !!q.stock?.blocked || overReject;
      // 不能送出時按鈕還是按得下去：按了捲到下面說哪一樣不夠（灰掉按不動會不知道為什麼）
      const sb = $('#wf-submit');
      sb.setAttribute('aria-disabled', String(blocked));
      sb.classList.toggle('opacity-60', blocked);
      sb.textContent = q.stock?.blocked ? '⛔ 庫存不夠・看哪一樣' : overReject ? '⛔ 超過上限・看哪一樣' : (review ? '送出超量申請（先給主管審核）' : this._resubmit ? '↩ 重新送出' : '送出申請');
      // 選好的卡片上直接標哪一樣庫存不夠（不用捲到最下面才知道）
      document.querySelectorAll('#wf-form [data-line-card]').forEach((card) => {
        const w = card.querySelector('[data-line-warn]');
        if (!w) return;
        const l = Number(card.dataset.qty) > 0 && (q.lines || []).find((x) => x.item === card.dataset.item && (!card.dataset.wh || x.warehouseId === card.dataset.wh));
        const s = l?.stock;
        const was = !w.classList.contains('hidden');
        if (s?.blocked) w.textContent = !s.found ? '⛔ 目前不能申請' : typeof s.available === 'number' ? `⛔ 庫存只剩 ${Math.max(s.available, 0)}` : '⛔ 庫存不夠';
        w.classList.toggle('hidden', !s?.blocked);
        if (s?.blocked && !was && card === this._lastPicked) this._revealAboveFooter(w); // 剛選的那一樣不夠：捲到看得到
      });
    },

    /** 看圖選品項：把選到的值（和是哪個倉庫的）寫進隱藏欄位，並觸發即時檢查 */
    pickOption(elementId, value, warehouseId = '') {
      const el = document.getElementById(elementId);
      if (!el) return;
      el.value = value;
      const wh = document.getElementById(`${elementId}-wh`);
      if (wh) wh.value = warehouseId;
      this._pickCounts(document.getElementById(`${elementId}-picks`));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    /** 品項的檢視方式：▦ 圖示／☰ 詳細資料（像檔案總管）；只換外框，選好的、搜尋、打開的倉庫都不變 */
    pickView(elementId, view) {
      const box = document.getElementById(`${elementId}-picks`);
      if (!box) return;
      box.dataset.view = view === 'list' ? 'list' : 'icons';
      document.querySelectorAll(`[data-pick-viewbtn][data-for="${CSS.escape(elementId)}"]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pickViewbtn === box.dataset.view)));
      localStorage.setItem('wfproto.pickView', box.dataset.view);
    },
    /**
     * 🏬 依倉庫／📂 依類型：把同一批卡片搬到新的分組（選好的、數量、搜尋都留著）
     * @param {string} elementId 欄位 id
     * @param {'wh'|'type'} mode
     */
    pickGroup(elementId, mode) {
      const box = document.getElementById(`${elementId}-picks`);
      if (!box || box.dataset.gm === mode) return;
      const els = [...box.querySelectorAll('[data-line-card], label[data-pick]')];
      const cards = els.map((el, i) => ({
        i, el, name: el.dataset.item, warehouseId: el.dataset.wh, warehouseName: el.dataset.whname, warehouseIcon: el.dataset.whicon,
        type: el.dataset.type, typeAt: el.dataset.typeat === '' ? undefined : Number(el.dataset.typeat),
      }));
      const picked = (c) => Number(c.el.dataset.qty) > 0 || !!c.el.querySelector('input[type=radio]:checked');
      box.innerHTML = pickGroups(cards, (list) => pickGrid(list.map((c) => `<i data-put="${c.i}"></i>`).join('')), picked, mode, this.warehouses.filter((w) => w.canManage).map((w) => w.id));
      box.querySelectorAll('i[data-put]').forEach((ph) => ph.replaceWith(cards[Number(ph.dataset.put)].el));
      box.dataset.gm = mode;
      document.querySelectorAll(`[data-pick-groupbtn][data-for="${CSS.escape(elementId)}"]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pickGroupbtn === mode)));
      localStorage.setItem('wfproto.pickGroup', mode);
      this._pickCounts(box);
      const find = document.getElementById(`${elementId}-find`);
      if (find?.value) { delete box.dataset.searching; this.filterPicks(elementId, find.value); }
    },
    /** 每個倉庫下拉的「已選 N」 */
    _pickCounts(box) {
      box?.querySelectorAll('[data-pick-group]').forEach((g) => {
        const n = [...g.querySelectorAll('[data-line-card]')].filter((c) => Number(c.dataset.qty) > 0).length
          + g.querySelectorAll('input[type=radio]:checked').length;
        const badge = g.querySelector('[data-pick-count]');
        if (!badge) return;
        badge.textContent = `已選 ${n}`;
        badge.classList.toggle('hidden', !n);
      });
    },
    /**
     * 品項很多時打字找：名稱有包含就顯示（不分大小寫）；整組都沒有就把那組藏起來
     *   倉庫下拉：打字時有符合的倉庫自動打開，清掉字就回到原本開／關的樣子
     */
    filterPicks(elementId, text) {
      const box = document.getElementById(`${elementId}-picks`);
      if (!box) return;
      const words = searchWords(text); // 全形半形、大小寫當成一樣
      const groups = [...box.querySelectorAll('details[data-pick-group]')];
      if (words.length && !box.dataset.searching) { box.dataset.searching = '1'; groups.forEach((g) => { g.dataset.wasOpen = g.open ? '1' : ''; }); }
      let shown = 0;
      box.querySelectorAll('[data-pick]').forEach((el) => {
        const hit = words.every((w) => el.dataset.pick.includes(w));
        el.classList.toggle('hidden', !hit);
        if (hit) shown++;
      });
      box.querySelectorAll('[data-pick-group]').forEach((g) => {
        const hits = !!g.querySelector('[data-pick]:not(.hidden)');
        g.classList.toggle('hidden', !hits);
        if (words.length && g.tagName === 'DETAILS') g.open = hits;
      });
      if (!words.length && box.dataset.searching) {
        delete box.dataset.searching;
        // 搜尋時選到東西的那組留著打開
        groups.forEach((g) => { g.open = g.dataset.wasOpen === '1' || g.querySelector('[data-pick-count]:not(.hidden)') !== null; });
      }
      document.getElementById(`${elementId}-none`)?.classList.toggle('hidden', shown > 0);
    },

    /* ---------- 品項清單：點卡片加入／取消，− ＋ 改數量 ---------- */
    lineToggle(btn) {
      const card = btn.closest('[data-line-card]');
      if (!card) return;
      const on = !(Number(card.dataset.qty) > 0);
      this._lineSet(card, on ? 1 : 0);
      this._lastPicked = on ? card : null;
      if (on) this._revealAboveFooter(card.querySelector('[data-line-step]') || card);
    },
    /** 剛選的品項：數量（− ＋）那一列被下面的「送出」列蓋住 → 捲上來一點，不用自己找 */
    _revealAboveFooter(el) {
      const form = el?.closest('form');
      if (!form) return;
      const foot = form.querySelector(':scope > .sticky.bottom-0');
      const over = el.getBoundingClientRect().bottom - ((foot ? foot.getBoundingClientRect().top : window.innerHeight) - 24);
      if (over <= 0) return;
      let sc = form.parentElement;
      while (sc && sc !== document.body && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement;
      // 直接跳（只差一點點）：平滑捲動跟後面「庫存不夠」那次會互相打斷，停在一半
      (sc && sc !== document.body ? sc : window).scrollBy({ top: over, behavior: 'auto' });
    },
    lineStep(btn, delta) {
      const card = btn.closest('[data-line-card]');
      if (card) this._lineSet(card, (Number(card.dataset.qty) || 0) + delta);
    },
    /** 直接打數字（打到一半是空的就先不動） */
    lineQty(input) {
      const card = input.closest('[data-line-card]');
      const n = parseInt(input.value, 10);
      if (card && Number.isFinite(n)) this._lineSet(card, n, { typing: true });
    },
    lineClear(id) {
      document.getElementById(`${id}-picks`)?.querySelectorAll('[data-line-card]').forEach((c) => this._lineSet(c, 0, { quiet: true }));
      this._syncLines(id);
    },
    _lineSet(card, qty, { typing = false, quiet = false } = {}) {
      const max = Number(card.dataset.max) || 99;
      const n = Math.min(max, Math.max(0, qty));
      card.dataset.qty = String(n);
      LINE_ON.forEach((c) => card.classList.toggle(c, n > 0));
      LINE_OFF.forEach((c) => card.classList.toggle(c, n === 0));
      card.querySelector('[data-line-step]')?.classList.toggle('hidden', n === 0);
      card.querySelector('button[aria-pressed]')?.setAttribute('aria-pressed', String(n > 0));
      const input = card.querySelector('[data-line-qty]');
      if (input && (!typing || String(n) !== input.value)) input.value = String(n || 1);
      if (!quiet) this._syncLines(card.closest('[data-line-box]')?.dataset.lineBox);
    },
    /** 選了哪些 → 隱藏欄位（JSON）＋上面的「已選 N 樣」，並觸發即時檢查 */
    _syncLines(id) {
      const hidden = id && document.getElementById(id);
      const box = id && document.getElementById(`${id}-picks`);
      if (!hidden || !box) return;
      const lines = [...box.querySelectorAll('[data-line-card]')].filter((c) => Number(c.dataset.qty) > 0)
        .map((c) => ({ item: c.dataset.item, qty: Number(c.dataset.qty), warehouseId: c.dataset.wh || '' }));
      hidden.value = JSON.stringify(lines);
      const sum = document.getElementById(`${id}-sum`);
      if (sum) sum.innerHTML = linesSumHtml(id, lines);
      this._pickCounts(box);
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    },

    /* ---------- 📎 附件：選了就上傳，值放在隱藏欄位（送出時一起讀） ---------- */
    async fileUpload(input, id) {
      const files = [...(input.files || [])];
      input.value = ''; // 同一個檔案可以再選一次
      await this._fileAdd(id, files);
    },
    fileDragOver(ev) {
      if (![...(ev.dataTransfer?.types || [])].includes('Files')) return;
      ev.preventDefault();
      ev.currentTarget.classList.add('ring-4', 'ring-blue-300');
    },
    fileDragLeave(ev) { ev.currentTarget.classList.remove('ring-4', 'ring-blue-300'); },
    async fileDrop(ev, id) {
      if (!ev.dataTransfer?.files?.length) return;
      ev.preventDefault();
      ev.currentTarget.classList.remove('ring-4', 'ring-blue-300');
      await this._fileAdd(id, [...ev.dataTransfer.files]);
    },
    async _fileAdd(id, files) {
      if (!files.length) return;
      const box = document.querySelector(`[data-file-box="${CSS.escape(id)}"]`);
      const max = Number(box?.dataset.max) || FILE_LIMITS.perField;
      const status = document.getElementById(`${id}-status`);
      let list = readFiles(id);
      const room = max - list.length;
      if (room <= 0) { UI.toast(`最多 ${max} 個檔案；要換的話先按 ✕ 拿掉一個`, 'warn'); return; }
      if (files.length > room) UI.toast(`最多 ${max} 個檔案：只上傳前 ${room} 個`, 'warn');
      const big = files.slice(0, room).filter((f) => f.size > FILE_LIMITS.bytes);
      if (big.length) UI.toast(`「${big.map((f) => f.name).join('、')}」超過 ${sizeText(FILE_LIMITS.bytes)}，沒有上傳；照片可以先縮小、PDF 可以分開`, 'warn');
      const todo = files.slice(0, room).filter((f) => f.size <= FILE_LIMITS.bytes && f.size > 0);
      for (const [i, f] of todo.entries()) {
        if (status) status.textContent = `上傳中…（${i + 1}／${todo.length}）${f.name}`;
        try {
          const meta = await ds.files.upload(f);
          list = [...readFiles(id), meta];
          const el = document.getElementById(id);
          if (!el) return; // 畫面換掉了
          el.value = JSON.stringify(list);
          document.getElementById(`${id}-list`).innerHTML = fileChips(list, id);
          document.getElementById(`${id}-list`).classList.add('mb-2');
        } catch (e) { UI.toast(`「${f.name}」上傳失敗：${e.message}`, 'error'); }
      }
      if (status) status.textContent = `已附 ${list.length} 個檔案（最多 ${max} 個）`;
    },
    fileRemove(id, fid) {
      const el = document.getElementById(id);
      if (!el) return;
      const list = readFiles(id).filter((m) => m.id !== fid);
      el.value = JSON.stringify(list);
      document.getElementById(`${id}-list`).innerHTML = fileChips(list, id);
      const status = document.getElementById(`${id}-status`);
      if (status) status.textContent = list.length ? `已附 ${list.length} 個檔案` : '已拿掉（還沒送出前都可以再加）';
    },

    stepQty(elementId, delta) {
      const el = document.getElementById(elementId);
      const min = Number(el.dataset.min);
      const max = Number(el.dataset.max);
      el.value = Math.min(max, Math.max(min, (parseInt(el.value, 10) || min) + delta));
      el.dispatchEvent(new Event('input', { bubbles: true })); // 讓上限檢查即時更新
    },

    /* ---------- 📝 申請單草稿 ---------- */
    _draftQueue() {
      const c = this._draftCtx;
      if (!c) return;
      c.dirty = true;
      clearTimeout(this._draftT);
      this._draftT = setTimeout(() => this._draftFlush(), 1000);
      const el = $('#wf-draft-status');
      if (el) el.textContent = '📝 草稿：等你停下來就存…';
    },
    /** 存草稿（視窗關掉前也會叫：要在畫面清掉之前讀好內容） */
    async _draftFlush() {
      const c = this._draftCtx;
      clearTimeout(this._draftT);
      if (!c || !c.dirty || !$('#wf-form')) return;
      c.dirty = false;
      const data = readFormInput(c.wf);
      const onBehalfOf = $('#wf-onbehalf')?.value || '';
      if (!c.saved && !onBehalfOf && JSON.stringify(data) === c.initial) return; // 跟剛打開一樣：不用存
      try {
        const d = await ds.drafts.save(c.wf.id, { data, onBehalfOf });
        c.saved = true;
        this.drafts = [d, ...(this.drafts || []).filter((x) => x.workflowId !== d.workflowId)];
        const el = $('#wf-draft-status');
        // 手機上只留前半句：按鈕列越矮，表單露出來的越多
        if (el && this._draftCtx === c) el.innerHTML = `💾 已自動存草稿（${esc(fmtTime(d.updatedAt).slice(-5))}）<span class="hidden sm:inline">：關掉也沒關係，下次接著填</span>`;
        if (!$('#wf-form') && this.state.view === 'apply') this.renderApply(); // 關掉了：「我的申請」多一張草稿
      } catch {
        const el = $('#wf-draft-status');
        if (el && this._draftCtx === c) el.textContent = '⚠ 草稿沒存到（網路不穩？），送出前別關掉';
      }
    },
    /** 🗑 清掉重填（表單裡）／「我的申請」的草稿刪掉 */
    async draftDiscard(workflowId) {
      clearTimeout(this._draftT);
      this._draftCtx = null;
      await this.run(async () => {
        await ds.drafts.remove(workflowId);
        this.drafts = (this.drafts || []).filter((d) => d.workflowId !== workflowId);
      });
      if ($('#wf-form')) this.openForm(workflowId, { fresh: true });
      else if (this.state.view === 'apply') this.renderApply();
    },
    async deleteDraft(workflowId) {
      const d = (this.drafts || []).find((x) => x.workflowId === workflowId);
      if (!d || !confirm(`刪掉「${d.workflowName}」的草稿？填到一半的內容會不見。`)) return;
      await this.draftDiscard(workflowId);
      UI.toast('🗑 草稿刪掉了', 'success');
    },
    openDraft(workflowId) {
      const d = (this.drafts || []).find((x) => x.workflowId === workflowId);
      if (d && !d.canStart) { UI.toast('⚠ 這個業務已經停用或刪除，草稿不能送出了；可以刪掉', 'error'); return; }
      this.openForm(workflowId);
    },

    /* ---------- 🤝 幫別人填單 ---------- */
    /** 代誰申請：可以選的人（依單位分組；能申請這個業務的人） */
    async loadOnBehalf(wf, selected = '') {
      let list = [];
      try { list = await ds.records.onBehalfOptions(wf.id); } catch { return; }
      const box = $('#wf-onbehalf-box');
      if (!box) return;
      this._onBehalfList = list;
      const me = this.user();
      const selfOk = this.access.canStart(me, wf.id);
      const gone = selected && !list.some((u) => u.id === selected);
      // 📂 依單位分組、先收起來（人多時可以打字找）
      UI._gp.delete('gp-onbehalf');
      box.innerHTML = groupPicker({
        id: 'onbehalf', full: true, label: '（請選要代誰申請）',
        top: selfOk ? [{ value: '', label: `🙋 我自己（${me.name}）` }] : [],
        groups: peopleGroups(list),
        input: { id: 'wf-onbehalf', value: gone ? '' : selected, onchange: 'App.onBehalfChange()' },
      });
      if (gone) UI.toast('⚠ 草稿裡代申請的人現在不能申請這個業務了，改回你自己', 'warn');
      if ($('#wf-onbehalf').value) this.onBehalfChange({ quiet: true });
    },
    /** 換了申請人：申請單位、審核主管改成他的；上限重新算 */
    onBehalfChange({ quiet = false } = {}) {
      const id = $('#wf-onbehalf')?.value || '';
      const who = (this._onBehalfList || []).find((u) => u.id === id) || null;
      const box = $('#wf-who');
      const wf = this._draftCtx?.wf || this.findWorkflow($('#wf-form')?.dataset.wf || '');
      if (box) {
        if (!box.dataset.mine) box.dataset.mine = box.innerHTML;
        box.innerHTML = who
          ? `<p class="rounded-xl border-2 border-violet-300 bg-white p-3">🏢 申請人：<b>${esc(who.name)}</b>${who.unitName ? `（${esc(who.unitName)}）` : '（沒有單位）'}<span class="block text-sm text-slate-600">審核主管、領用上限都照他的單位；進度會通知他，你也看得到這張單。</span></p>`
          : box.dataset.mine;
      }
      if (!quiet && this._draftCtx) this._draftQueue();
      if (wf && (wf.quota?.enabled || wf.inventory?.enabled)) this.refreshQuota(wf);
    },

    async submitForm(wf) {
      // 🤝 這個業務自己不能申請：一定要選代誰申請
      if ($('#wf-onbehalf') && !$('#wf-onbehalf').value && !this.access.canStart(this.user(), wf.id)) {
        UI.toast('⚠ 這個業務你自己不能申請：請在上面「🤝 代誰申請」選一個人', 'error');
        const pick = $('#gp-onbehalf');
        if (pick) { pick.open = true; pick.scrollIntoView({ block: 'nearest' }); pick.querySelector('summary')?.focus(); }
        return;
      }
      const { ok, data, errors } = validateFormData(wf, readFormInput(wf));
      showFieldErrors(wf, errors);
      if (!ok) return;
      const rf = wf.quota?.enabled ? wf.quota.reason_field : '';
      const reasonEl = rf ? $(`#f-${rf}`) : $('#quota-reason');
      const quotaReason = reasonEl?.value.trim() || '';
      // 捲到正中間再游標過去（直接 focus 常常停在下面「送出」列的後面）
      const goReason = () => { reasonEl?.scrollIntoView({ block: 'center', behavior: 'smooth' }); reasonEl?.focus({ preventScroll: true }); };
      const showReasonError = (msg) => {
        if (rf) { showFieldErrors(wf, { [rf]: msg }); goReason(); return; }
        const err = $('#quota-reason-err');
        $('#quota-reason-wrap')?.classList.remove('hidden');
        if (err) { err.textContent = `⚠ ${msg}`; err.classList.remove('hidden'); }
        goReason();
      };
      if (wf.quota?.enabled || wf.inventory?.enabled) {
        await this.refreshQuota(wf); // 送出前以最新數字再確認一次
        // 捲到下面的說明（哪一樣不夠、📣 通知補貨）；說明就是回應，不另外跳提示（會蓋住補貨按鈕）
        const showBox = (msg) => { const box = $('#quota-box'); if (box?.textContent.trim()) box.scrollIntoView({ block: 'center', behavior: 'smooth' }); else UI.toast(msg, 'error'); };
        if (this._quota?.stock?.blocked) { showBox('⛔ 庫存不夠，不能送出。可以減少數量，或通知倉庫管理人員補貨'); return undefined; }
        if (this._quota?.over && this._quota.overAction === 'reject') { showBox('⛔ 超過單位領用上限，這個業務不能送出：請減少數量'); return undefined; }
        if (this._quota?.over && (this._quota.overAction || 'review') === 'review' && !quotaReason) return showReasonError('超過單位領用上限，請說明額外需求');
      }
      try {
        const again = this._resubmit;
        const warehouseId = readFormWarehouse(wf); // 業務連好幾個倉庫：選的品項是哪個倉庫的
        const onBehalfOf = again ? '' : $('#wf-onbehalf')?.value || '';
        const { record, events } = again
          ? await ds.records.resubmit(again.id, data, { quotaReason, warehouseId })
          : await ds.records.create(wf.id, data, { quotaReason, warehouseId, onBehalfOf });
        this._resubmit = null;
        // 送出了：草稿伺服器已經刪掉，關視窗時不要再存
        clearTimeout(this._draftT);
        this._draftCtx = null;
        if (!again) this.drafts = (this.drafts || []).filter((d) => d.workflowId !== wf.id);
        UI.closeModal();
        UI.toast(again ? `↩ ${record.id} 已重新送出，從第 1 關重新審核` : `✅ 已送出 ${record.id}${record.filedBy ? `（代 ${record.applicantName} 申請）` : ''}`, 'success');
        this.showEvents(events);
        this._ruleWarn(record.ruleWarnings, '送出了，審核的人也會看到這個提醒');
        this.state.openRecordId = record.id;
        await this.render();
      } catch (err) {
        if (err?.details?.quota_reason || (rf && err?.details?.[rf])) return showReasonError(err.details?.[rf] || err.message);
        if (err?.details) showFieldErrors(wf, err.details);
        // ⏱️ 時間重疊這種長的說明已經寫在欄位下面：toast 只說一句
        if (err?.status === 422 && err.details && Object.values(err.details).includes(err.message) && err.message.length > 40) { UI.toast('⚠ 沒辦法送出，原因寫在欄位下面', 'warn'); return; }
        this.handleError(err);
      }
    },

    /* ================= 關卡動作 ================= */
    /**
     * 這一步有「途中才填」的欄位 → 跳出視窗填好再送出
     * @returns {boolean} true＝已經交給視窗處理（呼叫的地方不用再做）
     */
    _fillStep(id, taskId, decision, { verb, needNote = false, noteLabel, notice = '', toast }) {
      const rec = this.records.find((r) => r.id === id);
      const step = rec && findTask(rec, taskId);
      const fields = (rec?.snapshot.fields || []).filter((f) => f.fill_at === taskId);
      const dls = rec ? deadlineTargets(rec.snapshot, taskId) : [];
      if (!step || (!fields.length && !dls.length)) return false;
      const sub = { fields };
      UI.openModal(stepFillModal(rec, step, {
        fields, verb, needNote, noteLabel, notice,
        me: this.user()?.name || '', myUnit: this.user()?.unitName || '', unitNames: (this.units || []).filter((x) => x.active !== false).map((x) => x.name),
      }), { label: `${step.label}・${verb}` });
      setTimeout(() => $('#st-form input, #st-form select, #st-form textarea')?.focus(), 30);
      $('#st-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = readFormInput(sub, 'st');
        const { ok, errors } = validateFormData(rec.snapshot, data, { step: taskId });
        showFieldErrors(sub, errors, 'st');
        const note = $('#st-note').value.trim();
        const noteErr = $('#st-note-err');
        noteErr.classList.toggle('hidden', !(needNote && !note));
        noteErr.textContent = needNote && !note ? `⚠ 請填寫${noteLabel || '備註'}` : '';
        // ⏰ 定後面步驟的期限
        const deadlines = readDeadlines(rec, taskId);
        let dlBad = false;
        Object.entries(deadlines).forEach(([tid, d]) => {
          const { error } = cleanDeadline(d);
          const el = $(`#dl-${tid}-err`);
          if (el) { el.textContent = error ? `⚠ ${error}` : ''; el.classList.toggle('hidden', !error); }
          if (error && !dlBad) { dlBad = true; $(`#dl-${tid}-after`)?.focus(); }
        });
        if (!ok || dlBad) return;
        if (needNote && !note) { $('#st-note').focus(); return; }
        try {
          const res = await ds.records.act(id, { taskId, decision, note, data, ...(dls.length ? { deadlines } : {}) });
          UI.closeModal();
          if (res.undo) this._approveUndoToast(toast, [id]); else UI.toast(toast, 'success');
          this.showEvents(res.events);
          await this._render();
        } catch (ex) {
          if (ex?.status === 422 && ex.details && typeof ex.details === 'object') { showFieldErrors(sub, ex.details, 'st'); UI.toast(`⚠ ${ex.message}`, 'warn'); return; }
          this.handleError(ex);
        }
      });
      return true;
    },

    async approve(id, taskId) {
      const rec = this.records.find((r) => r.id === id) || (this.detail?.id === id ? this.detail : null);
      const word = (rec && findTask(rec, taskId)?.approve_text) || '核准'; // 按鈕文字可以自訂（例：准假）
      if (this._fillStep(id, taskId, 'approve', { verb: `✔ ${word}`, noteLabel: '意見（選填）', toast: `✔ ${word}：${id}` })) return;
      await this.run(async () => {
        const res = await ds.records.act(id, { taskId, decision: 'approve' });
        if (res.undo) this._approveUndoToast(`✔ ${word}：${id}`, [id]); else UI.toast(`✔ ${word}：${id}`, 'success');
        this.showEvents(res.events);
        this._batch?.delete(id);
        await this._render();
      });
    },

    /** ✔ 核准後的訊息帶「↩ 復原」：按錯了馬上收回（10 分鐘內、之後沒人動過；後端 records.undo 會再檢查） */
    _approveUndoToast(msg, ids) {
      UI.toast(msg, 'success', { duration: 10000, action: { label: '↩ 復原', onClick: () => this.undoApprove(ids) } });
    },
    async undoApprove(ids) {
      await this.run(async () => {
        const done = [];
        const fail = [];
        for (const id of ids) {
          try { await ds.records.undo(id); done.push(id); } catch (ex) { fail.push(`${id}：${ex?.message || '不能收回'}`); }
        }
        if (done.length) UI.toast(`↩ 已收回 ${done.length > 1 ? `${done.length} 張` : done[0]}的核准，回到等你審核`, 'success');
        if (fail.length) UI.toast(`⚠ ${fail.join('\n')}`, 'warn', { duration: 8000 });
        await this._render();
      });
    },

    /* ---------- ☑ 一次核准好幾張（首頁「我承辦的」：勾卡片右上角、Shift 點一段、手機長按卡片） ---------- */
    /** 這張單可以一起核准的步驟：我承辦的審核步驟，按下去不用另外填欄位、定期限 */
    _batchTasks(rec) {
      return this.access.ownTasks(this.user(), rec)
        .filter(({ def }) => def.type === 'APPROVE' && !(rec.snapshot?.fields || []).some((f) => f.fill_at === def.id) && !deadlineTargets(rec.snapshot, def.id).length);
    },
    /** 手機長按首頁的卡片（不是按在按鈕上）＝選起來／取消，一次核准好幾張；長按後的那一下點擊不算 */
    _installBatchHold() {
      let hold = null;
      const clear = () => { if (hold) clearTimeout(hold.t); hold = null; };
      document.addEventListener('touchstart', (e) => {
        const card = e.target.closest?.('[data-batch-card]');
        if (!card || e.touches.length > 1 || e.target.closest('button, a, input, label, select, textarea, summary')) return;
        const p = e.touches[0];
        hold = { x: p.clientX, y: p.clientY, t: setTimeout(() => { hold = null; this._holdFired = true; navigator.vibrate?.(15); this.batchToggle(null, card.dataset.batchCard); }, 500) };
      }, { passive: true });
      document.addEventListener('touchmove', (e) => { const p = e.touches[0]; if (hold && Math.hypot(p.clientX - hold.x, p.clientY - hold.y) > 10) clear(); }, { passive: true });
      document.addEventListener('touchend', clear);
      document.addEventListener('touchcancel', clear);
      document.addEventListener('click', (e) => {
        if (!this._holdFired) return;
        this._holdFired = false;
        if (e.target.closest?.('[data-batch-card]')) { e.preventDefault(); e.stopPropagation(); }
      }, true);
    },
    /**
     * 頂端選單（會黏在上面）有多高 → CSS 變數 --hdr-h：黏在它下面的東西（流程編輯器的方塊列）用
     *   方塊列黏住時加陰影（is-stuck），看得出來下面還有流程在捲
     */
    _watchHeader() {
      const hdr = $('#app-header');
      if (!hdr) return;
      const root = document.documentElement;
      const paint = () => {
        const p = document.querySelector('[data-palette]');
        if (p) p.classList.toggle('is-stuck', window.scrollY > 0 && Math.abs(p.getBoundingClientRect().top - hdr.offsetHeight) < 2);
      };
      const set = () => { root.style.setProperty('--hdr-h', `${hdr.offsetHeight}px`); paint(); };
      set();
      if ('ResizeObserver' in window) new ResizeObserver(set).observe(hdr);
      window.addEventListener('resize', set);
      window.addEventListener('scroll', paint, { passive: true }); // 只量一個方塊列的位置，很輕
    },
    /** 首頁要的：哪些卡片可以一起核准、選了哪些、按鈕叫什麼 */
    _batchCtx(todo) {
      const ids = new Set(todo.filter((r) => this._batchTasks(r).length).map((r) => r.id));
      this._batch = new Set([...(this._batch || [])].filter((id) => ids.has(id)));
      const words = [...new Set(todo.filter((r) => this._batch.has(r.id)).flatMap((r) => this._batchTasks(r).map(({ def }) => def.approve_text || '核准')))];
      return { batchIds: ids, batchSel: this._batch, batchWord: words.length === 1 ? words[0] : '核准' };
    },
    batchToggle(ev, id) {
      this._batch ||= new Set();
      const boxes = [...document.querySelectorAll('input[data-batch]')];
      const on = !this._batch.has(id);
      if (ev?.shiftKey && this._batchLast && this._batchLast !== id) {
        // Shift 點：從上一次點的到這一張，全部設成一樣
        const ids = boxes.map((b) => b.dataset.batch);
        const [a, b] = [ids.indexOf(this._batchLast), ids.indexOf(id)].sort((x, y) => x - y);
        if (a >= 0) ids.slice(a, b + 1).forEach((x) => (on ? this._batch.add(x) : this._batch.delete(x)));
      }
      if (on) this._batch.add(id); else this._batch.delete(id);
      this._batchLast = id;
      this._batchPaint();
    },
    batchAll(on) {
      this._batch = new Set(on ? [...document.querySelectorAll('input[data-batch]')].map((b) => b.dataset.batch) : []);
      this._batchPaint();
    },
    /** 勾選狀態畫到畫面上（不重畫整頁）：勾勾、卡片外框、下面的「已選 N 張」 */
    _batchPaint() {
      const boxes = [...document.querySelectorAll('input[data-batch]')];
      const sel = this._batch || new Set();
      [...sel].forEach((id) => { if (!boxes.some((b) => b.dataset.batch === id)) sel.delete(id); });
      boxes.forEach((b) => {
        b.checked = sel.has(b.dataset.batch);
        b.closest('[data-batch-card]')?.classList.toggle('batch-on', b.checked);
      });
      const bar = $('#batch-bar');
      if (!bar) return;
      const words = [...new Set([...sel].flatMap((id) => {
        const rec = this.records.find((r) => r.id === id);
        return rec ? this._batchTasks(rec).map(({ def }) => def.approve_text || '核准') : [];
      }))];
      bar.innerHTML = batchBarHtml(sel.size, boxes.length, words.length === 1 ? words[0] : '核准');
    },
    async batchApprove() {
      const ids = [...(this._batch || [])];
      if (!ids.length) return;
      await this.run(async () => {
        const ok = [];
        const undo = [];
        const fail = [];
        const events = [];
        for (const id of ids) {
          const rec = this.records.find((r) => r.id === id);
          const tasks = rec ? this._batchTasks(rec) : [];
          if (!tasks.length) { fail.push(`${id}：已經不用你審核了`); continue; }
          try {
            for (const { def } of tasks) {
              const res = await ds.records.act(id, { taskId: def.id, decision: 'approve' });
              events.push(...(res.events || []));
              if (res.undo) undo.push(id);
            }
            ok.push(id);
          } catch (ex) { fail.push(`${id}：${ex?.message || '沒有核准成功'}`); }
        }
        this._batch = new Set();
        if (ok.length) {
          const msg = `✔ 一次核准 ${ok.length} 張`;
          if (undo.length) this._approveUndoToast(msg, [...new Set(undo)]); else UI.toast(msg, 'success');
        }
        if (fail.length) UI.toast(`⚠ 有 ${fail.length} 張沒有核准：\n${fail.join('\n')}`, 'warn', { duration: 9000 });
        this.showEvents(events);
        await this._render();
      });
    },

    async reject(id, taskId) {
      const rec = this.records.find((r) => r.id === id) || (this.detail?.id === id ? this.detail : null);
      const word = (rec && findTask(rec, taskId)?.reject_text) || '駁回';
      const reason = await UI.prompt({
        title: `${word} ${id}`, desc: '按下去會通知申請人；流程沒有設定駁回後怎麼走的話，這張單就結束。',
        label: `${word}的原因`, placeholder: '例：本月庫存不足，請下週再申請',
        confirmText: `確認${word}`, confirmClass: 'bg-red-700 hover:bg-red-800 text-white',
      });
      if (reason === null) return;
      await this.run(async () => {
        const { events } = await ds.records.act(id, { taskId, decision: 'reject', note: reason });
        this.showEvents(events);
        await this._render();
      });
    },

    async execute(id, taskId) {
      const rec = this.records.find((r) => r.id === id);
      const step = rec && findTask(rec, taskId);
      if (!step) return;
      const notice = taskId === deductTaskOf(rec.snapshot) && !rec.stockOut ? await this._stockOutNotice(rec) : '';
      if (this._fillStep(id, taskId, 'execute', { verb: `🛠️ ${step.action_text || '完成'}`, needNote: !!step.require_note, noteLabel: step.require_note ? '處理備註' : '處理備註（選填）', notice, toast: `✔ ${step.action_text || '已完成'}：${id}` })) return;
      const note = await UI.prompt({
        title: step.action_text || step.label, desc: `單號 ${id}・${summaryOf(rec)}`,
        label: '處理備註', required: !!step.require_note,
        placeholder: step.require_note ? '例：已更換水龍頭墊片，測試無漏水' : '例：已完成',
        confirmText: notice ? `${step.action_text || '完成'}（自動扣庫存）` : (step.action_text || '完成執行'),
        notice,
      });
      if (note === null) return;
      await this.run(async () => {
        const { events } = await ds.records.act(id, { taskId, decision: 'execute', note });
        UI.toast(`✔ ${step.action_text || '已完成'}：${id}`, 'success');
        this.showEvents(events);
        await this._render();
      });
    },

    /* ---------- 👍 確認（例如確認已領到）---------- */
    async confirmTask(id, taskId) {
      const rec = this.records.find((r) => r.id === id);
      const step = rec && findTask(rec, taskId);
      if (!step) return;
      if (this._fillStep(id, taskId, 'confirm', { verb: `👍 ${step.action_text || '確認沒問題'}`, toast: `👍 ${step.action_text || '已確認'}：${id}` })) return;
      await this.run(async () => {
        const { events } = await ds.records.act(id, { taskId, decision: 'confirm' });
        UI.toast(`👍 ${step.action_text || '已確認'}：${id}`, 'success');
        this.showEvents(events);
        await this._render();
      });
    },

    /** 🚧 無法處理（要寫原因）：流程有「無法處理」的路就改走那裡，沒有就結束、告訴申請人 */
    async failTask(id, taskId) {
      const rec = this.records.find((r) => r.id === id) || (this.detail?.id === id ? this.detail : null);
      const step = rec && findTask(rec, taskId);
      if (!step) return;
      const route = rejectExit(rec.snapshot?.stages || [], step.stageIndex ?? (rec.snapshot?.stages || []).findIndex((st) => st.tasks.some((t) => t.id === taskId)), taskId, 'failed');
      const note = await UI.prompt({
        title: `「${step.label}」${step.fail_text || '無法處理'}`,
        desc: `單號 ${id}・${summaryOf(rec)}。${route ? '會照流程改走「無法處理」的路。' : '這張單會結束，申請人會收到你寫的原因。'}`,
        label: '為什麼沒辦法處理？', required: true, placeholder: '例：零件停產，建議改買新的',
        confirmText: `🚧 ${step.fail_text || '無法處理'}`, confirmClass: 'bg-red-700 hover:bg-red-800 text-white',
      });
      if (note === null) return;
      await this.run(async () => {
        const { events } = await ds.records.act(id, { taskId, decision: 'fail', note });
        UI.toast(`🚧 ${step.fail_text || '無法處理'}：${id}`, 'warn');
        this.showEvents(events);
        await this._render();
      });
    },
    /** 確認時發現有問題：不會結束這張單，通知前一步的經手人處理，處理好再確認 */
    async reportProblem(id, taskId) {
      const rec = this.records.find((r) => r.id === id);
      const step = rec && findTask(rec, taskId);
      if (!step) return;
      const note = await UI.prompt({
        title: `「${step.label}」${step.problem_text || '有問題'}`, desc: `單號 ${id}・${summaryOf(rec)}。這張單不會被取消：會通知經手的人處理，處理好之後你再按「${step.action_text || '確認沒問題'}」。`,
        label: '是什麼問題？', required: true, placeholder: '例：只拿到 8 串，少了 2 串',
        confirmText: '⚠️ 回報問題', confirmClass: 'bg-amber-600 hover:bg-amber-700 text-white',
      });
      if (note === null) return;
      await this.run(async () => {
        const { events } = await ds.records.act(id, { taskId, decision: 'problem', note });
        this.showEvents(events);
        await this._render();
      });
    },

    /* ---------- ➕ 臨時加簽／會簽 ---------- */
    async addSigner(id, taskId) {
      const rec = this.records.find((r) => r.id === id) || (this.detail?.id === id ? this.detail : null);
      const step = rec && findTask(rec, taskId);
      if (!step) return;
      await this.run(async () => {
        const people = await ds.records.signerOptions(id, taskId);
        UI.openModal(signerModal(rec, step, people), { label: '臨時加簽／會簽' });
        setTimeout(() => $('#gp-sg-q')?.focus(), 30);
      });
    },
    async submitSigner(id, taskId) {
      const userId = $('#sg-user')?.value || '';
      const kind = document.querySelector('input[name="sg-kind"]:checked')?.value || 'cosign';
      const note = $('#sg-note')?.value.trim() || '';
      const show = (msg) => { const el = $('#sg-err'); if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } };
      if (!userId) return show('請先選要請誰');
      try {
        const { events } = await ds.records.addSigner(id, { taskId, userId, kind, note });
        UI.closeModal();
        this.showEvents(events);
        UI.toast(kind === 'cosign' ? '➕ 已請他會簽（已通知）' : '➕ 已加簽：你核准之後會通知他', 'success');
        await this._render();
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
    },
    async removeSigner(id, taskId, userId) {
      if (!confirm('取消請他簽？（他還沒簽，會通知他不用簽了）')) return;
      await this.run(async () => {
        const { events } = await ds.records.removeSigner(id, { taskId, userId });
        this.showEvents(events);
        await this._render();
      });
    },

    /** 提醒還沒確認的人（例如東西發出去了，請他確認有沒有領到） */
    async remindConfirm(id, taskId) {
      const rec = this.records.find((r) => r.id === id);
      const step = rec && findTask(rec, taskId);
      if (!step) return;
      const note = await UI.prompt({
        title: `🔔 ${actText('提醒', '確認', step.label)}`, desc: `單號 ${id}・${summaryOf(rec)}`,
        label: '要跟對方說的話（選填）', required: false, placeholder: '例：東西放在 B1 倉庫門口，領到請按確認',
        confirmText: '🔔 送出提醒',
      });
      if (note === null) return;
      await this.run(async () => {
        const { events } = await ds.records.remind(id, { taskId, note });
        this.showEvents(events);
        await this._render();
      });
    },

    /** 扣庫存步驟的提醒：要扣什麼、扣多少、扣完剩多少（查不到數字時只提醒要扣什麼） */
    async _stockOutNotice(rec) {
      const lines = recordLines(rec);
      let numbers = '';
      try {
        const q = await ds.quota.check(rec.workflowId, rec.data, { warehouseId: rec.warehouseId || '' });
        // 一張單好幾樣：每一樣都列（前面加品名）
        const each = q.lines ? q.lines.map((l) => ({ name: l.item, qty: l.qty, s: l.stock })) : [{ name: '', qty: lines[0]?.qty || 0, s: q.stock }];
        numbers = each.filter(({ s }) => s?.found && !s.hidden).map(({ name, qty, s }) => {
          const who = name ? `${esc(name)}：` : '';
          if (rec.snapshot?.inventory?.direction === 'in') return `<p>${who}${esc(t('stock.onHand'))} ${s.onHand} ${esc(s.unit)} → 入庫後 <b>${s.onHand + qty}</b> ${esc(s.unit)}</p>`;
          return s.onHand >= qty
            ? `<p>${who}${esc(t('stock.onHand'))} ${s.onHand} ${esc(s.unit)} → 扣完 <b>${s.onHand - qty}</b> ${esc(s.unit)}</p>`
            : `<p class="font-bold text-red-800">⚠ ${who}${esc(t('stock.onHand'))}只有 ${s.onHand} ${esc(s.unit)}，不夠扣，系統會擋下來；請先登記進貨。</p>`;
        }).join('');
      } catch { /* 查不到數字就只顯示要扣什麼 */ }
      return `
        <div class="rounded-xl border-2 border-blue-500 bg-blue-50 p-3 text-blue-950" role="note">
          <p class="font-extrabold">${rec.snapshot?.inventory?.direction === 'in' ? '📥' : '📦'} 按下確認後，系統會自動${esc(stockOutText(rec))}</p>
          ${numbers}
          <p class="text-sm mt-1">${rec.snapshot?.inventory?.direction === 'in' ? '請先點收：東西到了、數量正確，再按確認（數量不對請先退回補正）。' : '請先確認東西已經交給申請人（或已經備好），再按確認。'}</p>
        </div>`;
    },

    /* ---------- 請人協助（沒權限改的東西，至少可以叫管理員改） ---------- */
    async requestHelp(page = '') {
      UI.closeModal();
      const message = await UI.prompt({
        title: '🙋 請系統管理員協助', desc: '系統管理員會收到通知。例如：需要開放某個倉庫、改流程、新增人員或單位。',
        label: '需要協助的事情', required: true, placeholder: '例：我需要看水電庫存的數量，請幫我開查看權限',
        confirmText: '送出',
      });
      if (message === null) return;
      await this.run(async () => {
        const { sentTo } = await ds.support.request({ topic: 'help', message, page: page || VIEW_LABELS[this.state.view] || '' });
        UI.toast(sentTo.length ? `✅ 已通知：${sentTo.join('、')}` : '⚠ 目前沒有可以通知的系統管理員', sentTo.length ? 'success' : 'warn');
      });
    },

    /** 庫存不夠或沒有品項：通知倉庫管理人員（與系統管理員）補貨 */
    async requestRestock(warehouseId, item = '', qty = 0) {
      if (!warehouseId) return;
      await this.run(async () => {
        const { sentTo } = await ds.support.request({ topic: 'restock', warehouseId, item, qty });
        UI.toast(sentTo.length ? `📣 已通知補貨：${sentTo.join('、')}` : '⚠ 這個倉庫還沒有管理人員，請洽系統管理員', sentTo.length ? 'success' : 'warn');
      });
    },

    /* ================= 單據詳情 ================= */
    async openDetail(id) {
      UI.closeModal();
      this.state.openRecordId = id;
      await this.renderDetail(true);
    },

    closeDetail() {
      this.state.openRecordId = null;
      $('#drawer-root').innerHTML = '';
    },

    async renderDetail(animate) {
      let rec;
      try { rec = await ds.records.get(this.state.openRecordId); }
      catch (err) { this.closeDetail(); this.handleError(err); return; }
      const scrollTop = $('#drawer-body')?.scrollTop || 0;
      $('#drawer-root').innerHTML = detailDrawer(rec, this.ctx(), animate);
      if (animate) setTimeout(() => $('#drawer-close')?.focus(), 30);
      else $('#drawer-body').scrollTop = scrollTop;
    },

    /* ================= 通知中心（最上面 📌 待辦） ================= */
    async openNotifications() {
      await this.run(async () => {
        const [list, todos] = await Promise.all([ds.notifications.list(), ds.todos.list().catch(() => this.todos || [])]);
        this._notifList = list;
        this.todos = todos;
        this._todoEditId = '';
        UI.openModal(this._notifHtml(), { label: '通知中心' });
      });
    },
    _notifHtml() {
      return notificationsPanel(this._notifList || [], this._notifCat || '', {
        todoHtml: todoSection({ sys: this._sysTodo || [], todos: this.todos || [], editId: this._todoEditId || '', open: !this._todoClosed, doneOpen: !!this._todoDoneOpen }),
      });
    },
    /** 重畫通知中心（捲動位置不動） */
    _notifPaint() {
      const box = $('#modal-root [role=dialog]');
      if (!box || !box.querySelector('[data-todo-box]')) return false;
      const top = box.scrollTop;
      box.innerHTML = this._notifHtml();
      box.scrollTop = top;
      return true;
    },

    /** 🔔 只看某一類（'' = 全部）；記住，下次打開還是這一類 */
    notifCat(cat) {
      this._notifCat = cat;
      this._notifPaint();
      document.querySelector('[data-notif-head]')?.scrollIntoView({ block: 'start' });
    },

    /* ---------- 📌 待辦（views/todos.js、domain/todos.js） ---------- */
    /**
     * 系統的待辦（做完自動消失）：輪到我處理的單、被退回等我補正、財產、倉庫要補貨
     * @returns {{ icon: string, text: string, go: string, tone?: string }[]}
     */
    _systemTodos({ todo = [], toFix = [] }) {
      const out = [];
      if (todo.length) out.push({ icon: '📥', text: `${todo.length} 張單輪到你處理`, go: "App.todoGo('home', 'h-todo')" });
      if (toFix.length) out.push({ icon: '↩', text: `${toFix.length} 張單被退回，等你補正`, go: "App.todoGo('home', 'h-fix')", tone: 'border-orange-400 bg-orange-50' });
      const a = this.assetSummary || {};
      const assets = [a.receive && `${a.receive} 件等你確認接收`, a.check && `${a.check} 件要盤點確認`, a.canManage && a.reports && `${a.reports} 件回報待處理`].filter(Boolean);
      if (assets.length) out.push({ icon: '🏷️', text: `財產：${assets.join('、')}`, go: "App.todoGo('assets')", tone: 'border-teal-400 bg-teal-50' });
      (this.warehouses || []).filter((w) => w.canManage && w.restockCount).forEach((w) => {
        out.push({ icon: '📦', text: `「${w.name}」${w.restockCount} 個品項需要補貨`, go: `App.todoGo('inventory', '', ${JSON.stringify(w.id).replace(/"/g, '&quot;')})`, tone: 'border-amber-400 bg-amber-50' });
      });
      return out;
    },
    /** 系統待辦的「前往 →」：關掉通知中心，到那一頁（首頁捲到那一區） */
    todoGo(view, anchor = '', warehouseId = '') {
      UI.closeModal();
      if (view === 'inventory') { this.jumpTo('inventory', { warehouseId }); return; }
      if (this.state.view === view) { if (anchor) $(`#${anchor}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
      this.navTo(view);
      if (anchor) setTimeout(() => $(`#${anchor}`)?.scrollIntoView({ block: 'start' }), 400);
    },
    /** 打開 🔔，捲到 📌 待辦、游標放在「記一件事」 */
    async openTodos() {
      this._todoClosed = false;
      await this.openNotifications();
      setTimeout(() => { $('#td-new-text')?.focus(); }, 60);
    },
    todoFold(open) { this._todoClosed = !open; },
    todoDoneFold(open) { this._todoDoneOpen = open; },
    /** 改了待辦：通知中心重畫；首頁的「📌 我的待辦」也跟著更新 */
    _todoChanged() {
      this._notifPaint();
      if (this.state.view === 'home' && !this.state.openRecordId) this._render({ live: true }).catch(() => {});
    },
    async todoAdd(form) {
      const text = form.text.value.trim();
      if (!text) { form.text.focus(); UI.toast('先打要做的事', 'warn'); return; }
      try {
        const t = await ds.todos.add({ text, due: form.due.value, time: form.time.value });
        this.todos = [...(this.todos || []), t];
        this._todoChanged();
        setTimeout(() => $('#td-new-text')?.focus(), 30); // 接著打下一件
      } catch (ex) { this.handleError(ex); }
    },
    _todoOf(id) { return (this.todos || []).find((t) => t.id === id) || null; },
    _todoPut(t) { this.todos = (this.todos || []).map((x) => (x.id === t.id ? t : x)); },
    /** 打勾＝做完（↩ 復原）；取消打勾＝還沒做完 */
    async todoToggle(id, done) {
      const before = this._todoOf(id);
      if (!before) return;
      try {
        this._todoPut(await ds.todos.update(id, { done }));
        this._todoChanged();
        UI.toast(done ? `✓ 做完了「${before.text}」` : `↩ 「${before.text}」改回還沒做`, 'success', {
          action: { label: '↩ 復原', onClick: () => this.run(async () => { this._todoPut(await ds.todos.update(id, { done: !done })); this._todoChanged(); }) },
        });
      } catch (ex) { this.handleError(ex); }
    },
    /** 點文字＝直接改（文字、日期、時間）；'' ＝不改了 */
    todoEdit(id) {
      this._todoEditId = id || '';
      this._notifPaint();
      if (id) setTimeout(() => { const el = $('#td-edit-text'); el?.focus(); el?.select(); }, 30);
    },
    async todoSave(form, id) {
      const before = this._todoOf(id);
      if (!before) return;
      const patch = { text: form.text.value, due: form.due.value, time: form.time.value };
      if (patch.text.trim() === before.text && patch.due === (before.due || '') && patch.time === (before.time || '')) { this.todoEdit(''); return; }
      try {
        this._todoPut(await ds.todos.update(id, patch));
        this._todoEditId = '';
        this._todoChanged();
        UI.toast('✓ 已修改', 'success', {
          action: { label: '↩ 復原', onClick: () => this.run(async () => { this._todoPut(await ds.todos.update(id, { text: before.text, due: before.due || '', time: before.time || '' })); this._todoChanged(); }) },
        });
      } catch (ex) { this.handleError(ex); }
    },
    /** ✕ 刪掉（↩ 復原＝再加回去） */
    async todoRemove(id) {
      try {
        const gone = await ds.todos.remove(id);
        this.todos = (this.todos || []).filter((t) => t.id !== id);
        if (this._todoEditId === id) this._todoEditId = '';
        this._todoChanged();
        UI.toast(`🗑 刪掉了「${gone.text}」`, 'success', {
          action: { label: '↩ 復原', onClick: () => this.run(async () => { const t = await ds.todos.add({ text: gone.text, due: gone.due || '', time: gone.time || '', done: !!gone.done }); this.todos = [...(this.todos || []), t]; this._todoChanged(); }) },
        });
      } catch (ex) { this.handleError(ex); }
    },

    /** 點通知：打開單據；沒有單據但有連結（例如補貨請求）就前往那個頁面 */
    async openNotification(notificationId, recordId, view = '', warehouseId = '') {
      await this.run(async () => {
        await ds.notifications.markRead([notificationId]);
        UI.closeModal();
        if (view === 'todos') { await this.openTodos(); return; } // 📌 待辦到期的提醒：打開 🔔 的待辦
        if (view === 'batch') { // 📅 一批合成一則的通知：打開這一批的總表（連結在通知本身，用 id 找）
          const n = (this._notifList || []).find((x) => x.id === notificationId) || (await ds.notifications.list()).find((x) => x.id === notificationId);
          if (n?.link?.key) { await this.openBatch(n.link.workflowId, n.link.key); return; }
        }
        this.state.openRecordId = null;
        if (!recordId && view) { this.jumpTo(view, { warehouseId }); return; }
        await this._render();
        if (recordId) await this.openDetail(recordId);
      });
    },

    /* ================= 📅 定時收單：這一批的總表 ================= */
    async openBatch(workflowId, key) {
      await this.run(async () => {
        const b = await ds.records.batch(workflowId, key);
        this._bt = { workflowId, key, b, ask: '' };
        UI.openModal(batchModal(b, this._bt), { label: '這一批的總表', wide: true });
      });
    },
    /** 重畫總表（捲動位置不動） */
    _btPaint() {
      const box = $('#modal-root [role=dialog]');
      if (!this._bt || !box || !box.querySelector('#batch-modal')) return;
      const top = box.scrollTop;
      box.innerHTML = batchModal(this._bt.b, this._bt);
      box.scrollTop = top;
    },
    async _btReload() {
      if (!this._bt) return;
      this._bt.b = await ds.records.batch(this._bt.workflowId, this._bt.key);
      this._bt.ask = '';
      this._btPaint();
    },
    batchAsk(k) {
      if (!this._bt) return;
      this._bt.ask = this._bt.ask === k ? '' : k;
      this._btPaint();
    },
    async batchOpenRecord(id) { await this.openDetail(id); },
    /** ✅ 這一批輪到自己的同一步：一張一張按（跟首頁「一次核准」一樣，做不了的列出來） */
    async batchBulk(taskId) {
      const x = this._bt?.b.bulk.find((y) => y.taskId === taskId);
      if (!x) return;
      const decision = { APPROVE: 'approve', EXECUTE: 'execute', CONFIRM: 'confirm' }[x.type];
      await this.run(async () => {
        const ok = [];
        const fail = [];
        const events = [];
        for (const id of x.ids) {
          try {
            const res = await ds.records.act(id, { taskId, decision });
            events.push(...(res.events || []).filter((e) => e.type !== 'wait'));
            ok.push(id);
          } catch (ex) { fail.push(`${id}：${ex?.message || `沒有${x.action}成功`}`); }
        }
        // 歸檔、登記一張一則太多：合成一句
        const many = (type) => events.filter((ev) => ev.type === type).length;
        const extra = [many('archive') ? `🗄️ ${many('archive')} 張已歸檔` : '', many('register') ? `📒 ${many('register')} 張已登記` : ''].filter(Boolean).join('、');
        if (ok.length) UI.toast(`✔ 這一批 ${ok.length} 張「${x.label}」都${x.action}了${extra ? `（${extra}）` : ''}`, 'success');
        if (fail.length) UI.toast(`⚠ 有 ${fail.length} 張沒有${x.action}：\n${fail.join('\n')}`, 'warn', { duration: 9000 });
        this.showEvents(events.filter((ev) => ev.type !== 'archive' && ev.type !== 'register'));
        await this._btReload();
        await this._render();
      });
    },
    /** ⏩ 提早收單（例：遇到放假） */
    async batchRelease() {
      if (!this._bt) return;
      await this.run(async () => {
        const { count, key } = await ds.records.releaseBatch(this._bt.workflowId, this._bt.key);
        if (key) this._bt.key = key; // 提早收：這一批換成真的收單時間（原本的時間留給之後才到的單）
        UI.toast(`📅 已收單：這一批 ${count} 張一起往下送了`, 'success');
        await this._btReload();
        await this._render();
      });
    },
    /** 🔍 找功能打開：最近的幾批 */
    async openBatches() {
      await this.run(async () => {
        UI.openModal(batchListModal(await ds.records.batches()), { label: '定時收單', wide: true });
      });
    },
    /** 👀 預覽：品項合計／這一批的單 兩張表，左邊切換；Excel 兩張都下載，列印兩張都印 */
    batchPreview(i = 0) {
      if (!this._bt) return;
      const sheets = batchSheets(this._bt.b);
      this._btTab = Math.min(i, sheets.length - 1);
      const side = sheets.length > 1 ? `<fieldset class="space-y-2"><legend class="font-bold mb-1">看哪一張</legend>${sheets.map((sh, k) => `
        <label class="flex items-center gap-2 min-h-[44px] px-3 rounded-xl border-2 ${k === this._btTab ? 'border-blue-700 bg-blue-50' : 'border-slate-200'} cursor-pointer">
          <input type="radio" name="bt-tab" ${k === this._btTab ? 'checked' : ''} onchange="App.batchPreview(${k})" class="w-5 h-5"> ${esc(sh.tab)}
        </label>`).join('')}<p class="text-sm text-slate-600">下載的 Excel 兩張都有；列印也兩張都印</p></fieldset>` : '';
      UI.openModal(previewModal({ sheet: sheets[this._btTab], side, label: '看哪一張', onExcel: 'App.batchExcel()', onPrint: 'App.batchPrint()' }), { label: '預覽這一批的總表', wide: 'xl', onClose: () => setTimeout(() => this._bt && !UI.isModalOpen() && UI.openModal(batchModal(this._bt.b, this._bt), { label: '這一批的總表', wide: true }), 0) });
    },
    batchExcel() {
      if (!this._bt) return;
      const b = this._bt.b;
      UI.download(`收單總表_${b.workflow.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_${ymd(b.cutoff)}.xlsx`, new Blob([tablesXlsx(batchSheets(b))], { type: XLSX_MIME }));
      UI.toast('⬇ 已下載這一批的總表（Excel）', 'success');
    },
    batchPrint() {
      if (!this._bt) return;
      const sheets = batchSheets(this._bt.b);
      UI.closeModal();
      $('#print-area').innerHTML = sheets.map((sh) => printSheet(sh, displayName(this.user()))).join('<div style="break-before:page"></div>');
      document.body.classList.add('printing');
      const done = () => { document.body.classList.remove('printing'); $('#print-area').innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      window.print();
    },

    /** 全部已讀；在某一類裡＝只有這一類 */
    async markAllRead(cat = '') {
      await this.run(async () => {
        if (cat && this._notifList) await ds.notifications.markRead(this._notifList.filter((n) => !n.read && notifyCategory(n) === cat).map((n) => n.id));
        else await ds.notifications.markRead();
        await this._render();
        await this.openNotifications();
      });
    },

    /* ================= 歷史紀錄搜尋 ================= */
    historyQuery(extra = {}) {
      const f = this.state.filters;
      return {
        workflowId: f.wf, status: f.status, keyword: f.kw, person: f.person, mine: f.mine ? '1' : '', from: f.from, to: f.to,
        archive: f.archive, quota: f.quota, unitId: f.unitId, fields: f.fields, sort: f.sort, page: f.page, pageSize: 20, ...extra,
      };
    },

    /** 只重新查詢並更新結果區（不重畫搜尋條件，避免打字中斷） */
    async renderHistoryList() {
      const seq = ++this._historySeq;
      // 🗓️ 選了有 ⏱️ 時間規則的流程：預設看排班表（切到清單會記在這台裝置）
      const f = this.state.filters;
      const wf = f.wf ? (this.workflows || []).find((w) => w.id === f.wf) : null;
      const sched = wf && conflictOn(wf.conflict) ? this._recViewOf(wf.id) : null;
      if (sched?.view === 'grid') {
        const data = await ds.records.schedule(wf.id);
        if (seq !== this._historySeq || !$('#history-results')) return;
        this._recSched = data;
        this._recPaint();
        return;
      }
      this._recSched = null;
      const result = await ds.records.search(this.historyQuery());
      if (seq !== this._historySeq || !$('#history-results')) return; // 已有更新的查詢
      const scope = this.access.can(this.user(), 'record.view_all') ? '（全部單據）' : '（您有權限檢視的單據）';
      const me = this.user();
      $('#history-results').innerHTML = (sched ? `<div class="mb-3">${regViewSwitch('list', 'recView')}</div>` : '') + historyResults(result, { scope, again: (r) => r.applicantId === me.id && ['COMPLETED', 'REJECTED', 'WITHDRAWN', 'VOIDED'].includes(r.status) && this.access.canStart(me, r.workflowId) });
    },

    /* ---- 🗓️ 流程的排班表（📋 紀錄選一個有 ⏱️ 時間規則的流程；畫面見 views/register-schedule.js） ---- */
    /** 這個流程看排班表還是清單、一次看一週還是一個月（記在這台裝置） */
    _recViewOf(wfId) {
      const S = this.state.recSched || (this.state.recSched = { at: '' });
      if (S.wf !== wfId) {
        let saved = {};
        try { saved = JSON.parse(localStorage.getItem(`wf.recView.${wfId}`) || '{}') || {}; } catch { saved = {}; }
        Object.assign(S, { wf: wfId, view: saved.view === 'list' ? 'list' : 'grid', span: saved.span === 'month' ? 'month' : 'week' });
      }
      return S;
    },
    _recViewSave() {
      const S = this.state.recSched;
      try { localStorage.setItem(`wf.recView.${S.wf}`, JSON.stringify({ view: S.view, span: S.span })); } catch { /* 無痕模式 */ }
    },
    /** 上面的篩選條件：排班表用得到的（我申請的、狀態、關鍵字、申請人、欄位） */
    _recSchedVisible(wf) {
      const f = this.state.filters;
      const me = this.user();
      const low = (v) => String(v ?? '').trim().toLowerCase();
      const kw = low(f.kw);
      const person = low(f.person);
      const text = (x, r) => low(fieldText(x, r.data?.[x.key]));
      const byField = Object.entries(f.fields || {}).filter(([, v]) => low(v)).map(([k, v]) => [wf.fields.find((x) => x.key === k), low(v)]).filter(([x]) => x);
      return (r) => (!f.mine || r.createdBy === me?.id)
        && (!f.status || r.status === f.status)
        && (!kw || low(r.id).includes(kw) || low(r.createdByName).includes(kw) || wf.fields.some((x) => text(x, r).includes(kw)))
        && (!person || low(r.createdByName).includes(person))
        && byField.every(([x, v]) => (['select', 'stepper'].includes(x.type) ? low(r.data?.[x.key]) === v || text(x, r) === v : text(x, r).includes(v)));
    },
    _recPaint() {
      const data = this._recSched;
      const box = $('#history-results');
      if (!data || !box) return;
      const f = this.state.filters;
      const ignored = [(f.from || f.to) && '申請日期', f.archive && '歸檔', f.quota && '超量申請', f.unitId && '申請單位'].filter(Boolean);
      box.innerHTML = recordScheduleView(data, this.state.recSched, this._recSchedVisible(data.workflow), { ignored, me: { id: this.user()?.id || '', name: this.user()?.name || '' } });
    },
    /** 🗓️ 排班表／📋 清單 */
    recView(view) {
      const S = this.state.recSched;
      if (!S) return;
      S.view = view === 'list' ? 'list' : 'grid';
      this._recViewSave();
      this.run(async () => {
        await this.renderHistoryList();
        if (S.view === 'grid') this._regSchedReveal(S.at || toDateInput(new Date()), 'rec');
      });
    },
    recSchedSpan(span) {
      const S = this.state.recSched;
      if (!S) return;
      S.span = span === 'month' ? 'month' : 'week';
      this._recViewSave();
      this._recPaint();
      this._regSchedReveal(S.at || toDateInput(new Date()), 'rec');
    },
    recSchedGo(dir) {
      const S = this.state.recSched;
      if (!S) return;
      const today = toDateInput(new Date());
      S.at = dir ? schedStep(S.span, S.at || today, dir) : today;
      this._recPaint();
      this._regSchedReveal(dir ? (S.span === 'month' ? S.at : '') : today, 'rec');
    },
    recSchedAt(day) {
      const S = this.state.recSched;
      if (!S) return;
      S.at = day;
      this._recPaint();
      this._regSchedReveal(day, 'rec');
      [...document.querySelectorAll(`[data-sched-cell="${CSS.escape(day)}"]`)].find((x) => x.offsetParent)?.scrollIntoView({ block: 'nearest' });
    },
    /** 空白格的 ＋：用那天申請（日期、那一組的欄位先填好，例如會議室）；上面的「＋ 申請」＝一般的申請 */
    recSchedAdd(day = '', values = '') {
      const wf = this._recSched?.workflow;
      const c = wf?.conflict;
      if (!c) return;
      let vals = {};
      try { vals = values ? JSON.parse(values) : {}; } catch { vals = {}; }
      const prefill = {};
      if (day) { prefill[c.date] = day; if (c.end_date) prefill[c.end_date] = day; }
      Object.entries(vals).forEach(([k, v]) => { if (!k.startsWith('@')) prefill[k] = v; });
      this.openForm(wf.id, { values: prefill });
    },
    /** 申請表上的「🗓️ 看排班表」：到 📋 紀錄、選這個流程、切到排班表 */
    recSchedOpen(wfId) {
      UI.closeModal();
      const S = this._recViewOf(wfId);
      S.view = 'grid';
      this._recViewSave();
      this.goHistory({ wf: wfId });
    },

    /** 重畫整個歷史頁（搜尋條件 + 結果） */
    async renderHistoryView() {
      $('#app-main').innerHTML = historyView(this.state.filters, this.ctx(), this.workflows, this.archives, this.units);
      await this.renderHistoryList();
    },

    _debounced(fn) {
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => this.run(fn), 300);
    },

    /**
     * @param {boolean} redraw   需要重畫搜尋條件（例如換流程類型時換欄位條件）
     * @param {boolean} debounce 文字輸入時延遲查詢
     */
    setFilter(key, value, redraw = false, debounce = false) {
      const f = this.state.filters;
      f[key] = value;
      f.page = 1;
      if (key === 'wf') f.fields = {};
      if (key === 'from' || key === 'to') f.range = '';
      const go = () => (redraw ? this.renderHistoryView() : this.renderHistoryList());
      if (debounce) this._debounced(go); else this.run(go);
    },

    setFieldFilter(key, value, debounce = false) {
      this.state.filters.fields = { ...this.state.filters.fields, [key]: value };
      this.state.filters.page = 1;
      if (debounce) this._debounced(() => this.renderHistoryList());
      else this.run(() => this.renderHistoryList());
    },

    /** 快速日期區間：today / 7d / month / year / all */
    setDateRange(range) {
      const f = this.state.filters;
      const today = new Date();
      const start = {
        today,
        '7d': new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6),
        month: new Date(today.getFullYear(), today.getMonth(), 1),
        year: new Date(today.getFullYear(), 0, 1),
      }[range];
      f.from = start ? toDateInput(start) : '';
      f.to = start ? toDateInput(today) : '';
      f.range = start ? range : '';
      f.page = 1;
      this.run(() => this.renderHistoryView());
    },

    goPage(page) {
      this.state.filters.page = page;
      this.run(async () => {
        await this.renderHistoryList();
        $('#history-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },

    clearFilters() {
      this.state.filters = emptyFilters();
      this.run(() => this.renderHistoryView());
    },

    /** 從其他畫面帶條件跳到歷史搜尋（例如資料庫總覽的「已逾保存期限」） */
    goHistory(filters = {}) {
      this.state.filters = { ...emptyFilters(), ...filters };
      this.closeDetail();
      this.go('history');
    },

    async exportCSV() {
      if (!this.access.can(this.user(), 'report.export')) { UI.toast('⚠ 您沒有匯出報表的權限', 'error'); return; }
      await this.run(async () => {
        const { items } = await ds.records.search(this.historyQuery({ page: 1, pageSize: 0 }));
        if (!items.length) { UI.toast('沒有可匯出的資料', 'warn'); return; }
        UI.download(`行政管理紀錄_${ymd(nowISO())}.csv`, new Blob([BOM + buildCsv(items)], { type: 'text/csv;charset=utf-8;' }));
        UI.toast(`⬇ 已匯出 ${items.length} 筆紀錄`, 'success');
      });
    },

    /* ================= 流程設定（編輯器） ================= */
    /**
     * @param {string|null} id
     * @param {{ draft?: object, announce?: boolean }} [opts] draft：💬 流程精靈組好的新流程草稿
     */
    async openWorkflowEditor(id = null, opts = {}) {
      if (this.returnTo?.unsaved && !confirm('還有一個流程在編輯中、尚未儲存，要放棄那些修改嗎？')) return;
      if (this.state.view === 'workflow-edit' && this.editor.draft && !confirm('離開目前的流程編輯？尚未儲存的修改會遺失。')) return;
      this.returnTo = null;
      await this.run(async () => {
        const wf = id ? this.findWorkflow(id) : null;
        if (id && !wf) throw new Error('找不到此流程');
        const [users, registers] = await Promise.all([ds.users.list(), ds.registers.options().catch(() => []), this._loadTemplates()]);
        const draft = wf ? toDraft(wf) : opts.draft || blankWorkflow();
        if (!wf && !draft.archive.target_id) draft.archive.target_id = defaultArchiveTargetId(this.archives); // 新流程預設：只做電子歸檔
        this.editor = {
          mode: localStorage.getItem('wfproto.editorMode') || 'blocks', // 🧩 方塊（先拉大概）／📝 詳細
          draft, users, errors: [], archives: this.archives, warehouses: this.warehouses, registers,
          categories: [...new Set(this.workflows.map(categoryOf))].filter((c) => c !== '其他'),
          announce: { enabled: !wf && opts.announce !== false, message: '' }, // 新流程預設發布公告
          // 📐 模板放在旁邊：新流程預設打開；修改時照上次的選擇
          tplOpen: opts.draft ? localStorage.getItem('wfproto.tplOpen') === '1' : !wf || localStorage.getItem('wfproto.tplOpen') === '1',
          initial: opts.draft ? '' : JSON.stringify(draft), // 用來判斷「還沒動過」（以此為基底時不用再問）；精靈組好的不算沒動過
        };
        this.closeDetail();
        this.state.view = 'workflow-edit';
        await this._render();
        window.scrollTo({ top: 0 });
      });
    },

    /* ================= 💬 流程精靈：聊天方式新增流程 ================= */
    _wizCtx() {
      return {
        users: this._wizUsers || [], org: this.org, units: this.units || [], templates: this.templates || [], workflows: this.workflows || [], fields: this._wiz?.draft?.fields || [],
        canEditUnits: this.access.can(this.user(), 'unit.manage'),
        warehouses: (this.warehouses || []).filter((w) => w.active !== false),
      };
    },
    /** 「＋ 新增流程」：聊天視窗一題一題問；答到一半關掉，下次打開接著問 */
    async openWorkflowWizard() {
      if (!this.access.can(this.user(), 'workflow.manage')) return;
      await this.run(async () => {
        const [users, deleted, regs] = await Promise.all([ds.users.list(), ds.workflows.deleted().catch(() => []), ds.registers.options().catch(() => []), this._loadTemplates()]);
        this._wizUsers = users;
        this._wizRegs = (regs || []).filter((r) => r.active !== false);
        this._wizUsedPrefixes = [...this.workflows.map((w) => w.prefix), ...deleted.map((r) => r.prefix)].filter(Boolean);
        if (!this._wiz) {
          let saved = null;
          try { saved = JSON.parse(localStorage.getItem('wfproto.wizard') || 'null'); } catch { saved = null; }
          this._wiz = {
            ans: saved?.ans && typeof saved.ans === 'object' ? saved.ans : {}, prefix: saved?.prefix || '', announce: saved?.announce !== false,
            fieldsDraft: Array.isArray(saved?.fieldsDraft) ? saved.fieldsDraft : null,
          };
        }
        this._wizRender({ open: true });
      });
    },
    _wizBuild() {
      const st = this._wiz;
      const users = this._wizUsers || [];
      // 代碼固定（同一個回答＝同一個代碼）：改前面的回答重組時，在流程上改的（ans.ops）還對得上
      const salt = (st.ans.salt ||= Math.random().toString(36).slice(2, 6));
      const hash = (s) => { let h = 5381; for (const c of String(s)) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
      let n = 0;
      const draft = buildWizardDraft(st.ans, {
        blank: blankWorkflow(), makeId: (hint) => (hint ? `w${salt}${hint}` : newId('t')), makeKey: (label) => (label ? `f${salt}${hash(label)}` : newFieldKey()),
        usedPrefixes: this._wizUsedPrefixes || [], templates: this.templates || [],
        fromTemplate: (base, tpl) => applyTemplateAsBase(base, tpl, blankWorkflow(), () => `w${salt}t${++n}`),
      });
      // 💬 在流程上直接改的（加一步、分岔、好幾個條件…）：照順序再套一次；套不上的記下來
      st.opsOk = applyOps(draft, st.ans.ops || [], this._wizOpEnv()).ok;
      if (st.prefix) draft.prefix = st.prefix;
      if (!draft.archive.target_id) draft.archive.target_id = defaultArchiveTargetId(this.archives);
      const check = validateWorkflow(draft, {
        others: this.workflows, userIds: users.map((u) => u.id),
        archiveTargetIds: this.archives.filter((t) => t.active).map((t) => t.id),
      });
      st.draft = draft;
      st.errors = check.ok ? [] : check.errors;
    },
    /** 「要改哪裡？」選單用的（畫面和按下去的都用這個，項目才對得上） */
    _wizMenuCtx() {
      const ctx = this._wizCtx();
      return { ...this._wizOpEnv(), warehouses: ctx.warehouses, templates: ctx.templates, units: ctx.units };
    },
    /** 在流程上改（domain/wizard-ops.js）要用的：單位、倉庫、登記表、歸檔、可以比的別的表、叫得出名字 */
    _wizOpEnv() {
      const ctx = this._wizCtx();
      const tplSub = (flow) => { const n = templateStats(flow); return `${n.tasks} 個步驟、${n.fields} 個欄位`; };
      const regs = this._wizRegs || [];
      const units = (this.org?.units || this.units || []).filter((u) => u.active !== false);
      return {
        units, warehouses: ctx.warehouses, registers: regs, archives: (this.archives || []).filter((a) => a.active !== false),
        sources: [...regs.map((r) => ({ v: `reg:${r.id}`, label: `${r.icon || '📒'} ${r.name}` })), ...(this.workflows || []).map((w) => ({ v: `wf:${w.id}`, label: `${w.icon || '📝'} ${w.name}` }))],
        // 📐 插入一整段：模板、別的流程（照它的樣子）
        tplList: (this.templates || []).filter((t) => t.flow).map((t) => ({ v: `tpl:${t.id}`, name: t.name, label: `${t.icon || t.flow.icon || '📐'} ${t.name}`, sub: tplSub(t.flow), flow: t.flow })),
        flowList: (this._wizFlows?.of === this.workflows ? this._wizFlows : (this._wizFlows = { of: this.workflows, list: (this.workflows || []).map((w) => { const flow = templateFromFlow(w); return { v: `wf:${w.id}`, name: w.name, label: `${w.icon || '📝'} ${w.name}`, sub: tplSub(flow), flow }; }) })).list,
        unitName: (id) => units.find((u) => u.id === id)?.name || id,
        who: (slots) => slotsText(slots, ctx),
      };
    },
    /** 💬 在流程上直接改：開始一題一題問（k＝哪一種改法、t＝哪一步的代碼｜'form'｜'archive'、preset＝已經知道的回答） */
    wizOp(k, t, preset = {}) {
      const st = this._wiz;
      if (!st?.draft) return;
      if (st.extra && !this._wizExtraOk()) return;
      Object.assign(st, { op: { k, t, ...preset, id: newId('t'), fk: newFieldKey() }, opLog: [], pick: null, err: '', extra: null, lastBlock: '' });
      if (!opNext(st.draft, st.op, this._wizOpEnv())) { this._wizOpFinish(); return; } // 不用問（例如 🗑 拿掉）
      this._wizRender();
    },
    /** 回答在流程上改的這一題 */
    wizOpAns(v) {
      const st = this._wiz;
      if (!st?.op) return;
      const env = this._wizOpEnv();
      const q = opNext(st.draft, st.op, env);
      if (!q) return;
      const fail = (m) => { st.err = m; this._wizRender({ focus: ['text', 'number'].includes(q.type) ? 'wiz-in' : '' }); };
      if (q.type === 'text') {
        v = String(v ?? '').trim();
        if (!v && !q.none) return fail('請打字');
        if (q.max && [...v].length > q.max) return fail(`最多 ${q.max} 個字`);
      }
      if (q.type === 'number') {
        if (String(v ?? '').trim() === '') { if (!q.none) return fail('請打一個數字'); v = ''; } else {
          const n = Number(v);
          if (!Number.isFinite(n) || n < (q.min ?? -Infinity) || n > (q.max ?? Infinity)) return fail(q.max < 1e8 ? `請打 ${q.min ?? 0}～${q.max} 的數字` : '請打一個數字');
          v = n;
        }
      }
      if ((q.type === 'people' || q.type === 'multi') && !(v || []).length && !q.none) return fail('至少選一個');
      st.op[q.key] = v;
      st.opLog.push({ key: q.key, ask: q.ask, text: opAnswerText(q, v, this._wizCtx()) });
      Object.assign(st, { pick: null, err: '' });
      if (!opNext(st.draft, st.op, env)) { this._wizOpFinish(); return; }
      this._wizRender();
    },
    wizOpText(form) { this.wizOpAns(form.elements.q.value); },
    /** 選好幾個（人、勾選）選好了 */
    wizOpPicked() {
      const st = this._wiz;
      if (!st?.op) return;
      const q = opNext(st.draft, st.op, this._wizOpEnv());
      if (q) this.wizOpAns(st.pick ?? q.value ?? []);
    },
    /** 選好幾個（勾選）：一開始是現在的設定 */
    wizOpToggle(v) {
      const st = this._wiz;
      if (!st?.op) return;
      const q = opNext(st.draft, st.op, this._wizOpEnv());
      const on = new Set(st.pick ?? q?.value ?? []);
      if (on.has(v)) on.delete(v); else on.add(v);
      st.pick = [...on];
      this._wizRender();
    },
    /** 點自己在這一段的回答＝從那一題重新回答 */
    wizOpBackTo(i) {
      const st = this._wiz;
      if (!st?.op || !st.opLog?.[i]) return;
      st.opLog.slice(i).forEach((e) => { delete st.op[e.key]; });
      Object.assign(st, { opLog: st.opLog.slice(0, i), pick: null, err: '' });
      this._wizRender();
    },
    wizOpCancel() { const st = this._wiz; if (!st) return; Object.assign(st, { op: null, opLog: [], pick: null, err: '' }); this._wizRender(); },
    /** 問完了：記下來（ans.ops）、重組流程；改不了就退回；可以 ↩ 復原 */
    _wizOpFinish() {
      const st = this._wiz;
      if (!st?.op) return;
      const env = this._wizOpEnv();
      const op = { ...st.op };
      const before = JSON.parse(JSON.stringify(st.ans));
      st.ans.ops = [...(st.ans.ops || []), op];
      // 聊天回答裡同一步的「只在…才需要」「期限」：改用這一個（不然兩個打架）
      const key = wizFindTask(st.draft, op.t)?.task.wizKey;
      const kind = { when: 'when', timeout: 'deadline' }[op.k];
      if (key && kind && st.ans.extras?.[key]?.[kind]) delete st.ans.extras[key][kind];
      Object.assign(st, { op: null, opLog: [], pick: null, err: '' });
      this._wizBuild();
      if (!st.opsOk?.[st.opsOk.length - 1]) {
        st.ans = before;
        this._wizRender();
        UI.toast('⚠ 這樣改不了（那一步可能已經不在了），沒有改', 'error');
        return;
      }
      const msg = opDone(st.draft, op, env);
      Object.assign(st, { focusTouched: !!st.focus, opMsg: msg });
      this._wizRender();
      UI.toast(`✓ ${msg}`, 'success', {
        duration: 10000,
        action: { label: '↩ 復原', onClick: () => { if (this._wiz !== st) return; Object.assign(st, { ans: before, op: null, opLog: [], opMsg: '' }); this._wizRender(); } },
      });
    },
    /** 聊天回答裡的書籤改了：同一步、同一種的「在流程上改」拿掉（用剛設的） */
    _wizDropOps(key, kind) {
      const st = this._wiz;
      const t = st?.draft && blockAt(st.draft, key, st.ans) ? st.draft.stages[blockAt(st.draft, key, st.ans)[0]].tasks[blockAt(st.draft, key, st.ans)[1]].id : '';
      const k = { when: 'when', deadline: 'timeout' }[kind];
      if (!t || !k || !st.ans.ops) return;
      st.ans.ops = st.ans.ops.filter((o) => !(o.t === t && o.k === k));
    },
    /** 套不上的（那一格不見了）拿掉 */
    wizOpsClean() {
      const st = this._wiz;
      if (!st?.ans.ops) return;
      st.ans.ops = st.ans.ops.filter((_, i) => st.opsOk?.[i] !== false);
      this._wizRender();
    },
    /** 答到一半的存起來（關掉再開接著問） */
    _wizSave() {
      const st = this._wiz;
      if (!st) return;
      try { localStorage.setItem('wfproto.wizard', JSON.stringify({ ans: st.ans, prefix: st.prefix || '', announce: st.announce !== false, fieldsDraft: st.fieldsDraft || st.fieldsKeep || null })); } catch { /* 存不了就算了 */ }
    },
    /** 畫聊天視窗；keepFocus＝留在原本的輸入框（例如正在改單號開頭）；focus＝要停在哪個輸入框 */
    _wizRender({ open = false, keepFocus = false, focus = '' } = {}) {
      const st = this._wiz;
      if (!st) return;
      const ctx = this._wizCtx();
      // 🚫 選填的小問題：打開了但沒加任何一條＝沒回答（不留泡泡）
      if (Array.isArray(st.ans.rejects) && !st.ans.rejects.length && !st.rejOpen && st.editing !== 'rejects') delete st.ans.rejects;
      const cur = currentStep(st.ans, ctx, st.editing);
      if (!cur) this._wizBuild();
      // 🎯 點進去的那一格不見了（例如改成「不用」）：回到整個流程
      if (!cur && st.focus && !['form', 'archive'].includes(st.focus) && !blockAt(st.draft, st.focus, st.ans)) Object.assign(st, { focus: '', focusTouched: false, extra: null });
      // 加欄位加到一半按了上一步：回到這題時接著加
      if (cur === 'fields' && !st.editing && !st.fieldsDraft && st.fieldsKeep) Object.assign(st, { fieldsDraft: st.fieldsKeep, fieldsKeep: null });
      const focusId = focus || (keepFocus ? document.activeElement?.id : '');
      // 💬 在流程上改：現在問哪一題（問什麼要看單位、倉庫、登記表…）
      st.registers = this._wizRegs || [];
      st.menuCtx = !cur && st.focus && st.draft ? this._wizMenuCtx() : null;
      st.opQ = !cur && st.op && st.draft ? opNext(st.draft, st.op, this._wizOpEnv()) : null;
      if (st.op && !st.opQ) Object.assign(st, { op: null, opLog: [] }); // 那一步不見了
      const html = wizardView(st, ctx);
      if (open || !$('#wiz')) UI.openModal(html, { label: '新增流程（聊天）', wide: true });
      else $('#wiz').outerHTML = html;
      this._wizSave();
      const log = $('#wiz-log');
      if (log) log.scrollTop = log.scrollHeight;
      // 🎯 改好回到整個流程：捲到剛改的那一格
      const changed = !cur && !st.focus && !st.extra && st.lastBlock && log?.querySelector(`[data-wiz-block="${CSS.escape(st.lastBlock)}"]`);
      if (changed) { const r = changed.getBoundingClientRect(); const l = log.getBoundingClientRect(); log.scrollTop += r.top - l.top - Math.max(0, (l.height - r.height) / 2); }
      setTimeout(() => {
        // 🎯 點進去的那一格：捲到放大的那一格最上面（「從哪來」看得到；手機下面的選項佔一半也一樣）
        const fz = log?.isConnected && $('#wiz-focus');
        if (fz) log.scrollTop += fz.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
        const el = (focusId && document.getElementById(focusId)) || $('#wiz-in') || $('#wiz-foot button, #wiz-foot select');
        if (!el) return;
        el.focus({ preventScroll: true });
        const foot = focus && $('#wiz-foot'); // 剛加的／要補名字的那一列：只捲下面輸入區，不捲整個視窗
        if (foot?.contains(el)) { const r = el.getBoundingClientRect(); const f = foot.getBoundingClientRect(); foot.scrollTop += r.top - f.top - (f.height - r.height) / 2; }
        if (focusId && el.setSelectionRange) { const n = el.value.length; el.setSelectionRange(n, n); }
      }, 30);
    },
    /** 回答一題（'' / false / [] ＝不用） */
    wizAnswer(step, value) {
      const st = this._wiz;
      if (!st) return;
      st.err = '';
      if (step === 'name') {
        const v = String(value || '').trim().slice(0, 20);
        if (!v) { st.err = '請打一個名字'; this._wizRender(); return; }
        if (this.workflows.some((w) => w.name === v)) { st.err = `已經有「${v}」了，換一個名字（要改原本的，到 ⚙️ 流程設定）`; this._wizRender(); return; }
        value = v;
      }
      if (step === 'action' || (step === 'confirm' && value !== '')) {
        const v = String(value || '').trim();
        if (!v) { st.err = '請打按鈕上的字'; this._wizRender(); return; }
        if (v.length > 10) { st.err = '按鈕文字最多 10 字'; this._wizRender(); return; }
        value = v;
      }
      // 🚫 不能送出：數字還沒填的要先填（或 ✕ 拿掉）
      const rjBad = (step === 'rejects' ? value : st.ans.rejects || []).find((r) => rejectUnfinished(r, st.ans));
      if (rjBad) { st.err = `${rejectText(rjBad, st.ans)}：請填數字（或按 ✕ 拿掉）`; this._wizRender(); return; }
      if (step === 'cond' && value !== st.ans.cond) { delete st.ans.condRule; delete st.ans.condKind; }
      if (step === 'cond' && !value) delete st.ans.condWho;
      st.ans[step] = value;
      if (step === 'fields') st.fieldsKeep = null;
      pruneAnswers(st.ans); // 欄位改了：用不到的條件拿掉，再問一次
      if (st.focus) st.focusTouched = true; // 從點進去的那一格來改的：改好回到那一格
      Object.assign(st, { editing: '', pick: null, pickUnits: false, fieldsDraft: null, showTpl: false, textsOpen: false, rejOpen: false });
      this._wizRender();
    },
    /* 🚫 什麼情況不能送出（選填的小問題：「誰可以申請」下面點開；最後確認畫面也可以加） */
    wizRejectOpen() { const st = this._wiz; if (!st) return; if (!Array.isArray(st.ans.rejects)) st.ans.rejects = []; st.rejOpen = true; this._wizRender(); },
    wizRejectClose() { const st = this._wiz; if (!st) return; st.rejOpen = false; this._wizRender(); },
    wizRejectEdit() { const st = this._wiz; if (!st) return; if (!Array.isArray(st.ans.rejects)) st.ans.rejects = []; this.wizEdit('rejects'); },
    wizRejectAdd(r) {
      const st = this._wiz;
      if (!st || !r) return;
      const { checks, fields } = rejectChoices(st.ans);
      const ok = [...checks, ...fields].find((x) => sameReject(x, r, st.ans) && (r.kind !== 'field' || x.op === r.op || x.value === r.value));
      if (!ok) return;
      st.ans.rejects ||= [];
      if (st.ans.rejects.some((x) => sameReject(x, r, st.ans))) return;
      st.ans.rejects.push(JSON.parse(JSON.stringify(ok)));
      st.err = '';
      const i = st.ans.rejects.length - 1;
      this._wizRender({ focus: rejectUnfinished(ok, st.ans) ? `wiz-rj-v-${i}` : '' }); // 數字的：游標停在要填的數字
    },
    wizRejectDel(i) { const st = this._wiz; if (!st?.ans.rejects?.[i]) return; st.ans.rejects.splice(i, 1); st.err = ''; this._wizRender(); },
    wizRejectSet(i, key, value) {
      const st = this._wiz;
      const r = st?.ans.rejects?.[i];
      if (!r) return;
      if (key === 'n') r.n = Math.min(999, Math.max(1, Math.round(Number(value)) || 1));
      else if (key === 'per') r.per = ['day', 'week', 'month'].includes(value) ? value : 'month';
      else if (key === 'op') r.op = ['gt', 'gte', 'lt', 'lte', 'eq'].includes(value) ? value : 'gt';
      else if (key === 'value') r.value = String(value).trim() === '' ? '' : Number(value);
      st.err = '';
      this._wizRender({ keepFocus: true });
    },
    wizRejectsOk() { const st = this._wiz; if (st) this.wizAnswer('rejects', st.ans.rejects || []); },
    /** 🔘 按鈕與通知文字：打開來改／填好送出（沒填的用預設） */
    wizTextsOpen() { if (this._wiz) { this._wiz.textsOpen = true; this._wizRender(); } },
    wizTexts(form) {
      const out = {};
      [...form.querySelectorAll('input[name]')].forEach((el) => { const v = el.value.trim(); if (v) out[el.name] = v.slice(0, Number(el.maxLength) || 60); });
      this.wizAnswer('texts', out);
    },
    /** 打字回答 */
    wizText(step, text) {
      const st = this._wiz;
      if (!st) return;
      if (step.startsWith('opt:')) {
        const list = splitList(text).map((x) => x.slice(0, 30));
        if (!list.length) { st.err = '至少打一個選項'; this._wizRender(); return; }
        this.wizAnswer(step, list.slice(0, 50));
        return;
      }
      this.wizAnswer(step, text);
    },
    /** 點自己的回答＝改那一題（step 空的＝不改了） */
    wizEdit(step) {
      const st = this._wiz;
      if (!st) return;
      if (!st.editing && st.fieldsDraft?.length && currentStep(st.ans, this._wizCtx()) === 'fields') st.fieldsKeep = st.fieldsDraft;
      Object.assign(st, { editing: step, err: '', pick: null, pickUnits: false, fieldsDraft: null, showTpl: false, rejOpen: false, extra: null, focus: step ? '' : st.focus, lastBlock: '', op: null, opLog: [], opMsg: '' });
      const v = st.ans[step];
      if (step === 'fields' && Array.isArray(v)) st.fieldsDraft = JSON.parse(JSON.stringify(v));
      if ((step === 'exec' || step.startsWith('tplwho:')) && Array.isArray(v)) st.pick = [...v];
      if (step === 'who' && Array.isArray(v) && !v.includes(EVERYONE) && v.length) Object.assign(st, { pickUnits: true, pick: [...v] });
      this._wizRender();
    },
    /** ← 上一步：改前一題（後面答過的留著，改完回到原本那題） */
    wizBack() {
      const st = this._wiz;
      if (!st) return;
      const step = prevStep(st.ans, this._wizCtx(), st.editing);
      if (step) this.wizEdit(step);
    },
    wizShowTpl() { if (this._wiz) { this._wiz.showTpl = true; this._wizRender(); } },
    /** 📐 從模板開始（'' ＝不用模板，一題一題問） */
    wizTpl(id) {
      const st = this._wiz;
      if (!st) return;
      if (id && id !== st.ans.tpl) st.ans = { tpl: id, ...(st.ans.name ? { name: st.ans.name } : {}) };
      else delete st.ans.tpl;
      Object.assign(st, { editing: '', showTpl: false, err: '' });
      this._wizRender();
    },
    /** 選人：審核一次一位；處理可以好幾位 */
    wizPick(step, slot) {
      const st = this._wiz;
      if (!st || !slot) return;
      if (step !== 'exec' && step !== 'op' && !step.startsWith('tplwho:')) { this.wizAnswer(step, slot); return; } // 審核一次問一位
      st.pick = [...new Set([...(st.pick || []), slot])];
      this._wizRender();
    },
    wizUnpick(slot) { const st = this._wiz; if (!st) return; st.pick = (st.pick || []).filter((s) => s !== slot); this._wizRender(); },
    wizPickUnits() { const st = this._wiz; if (!st) return; Object.assign(st, { pickUnits: true, pick: [] }); this._wizRender(); },
    wizToggle(slot) {
      const st = this._wiz;
      if (!st) return;
      const on = new Set(st.pick || []);
      if (on.has(slot)) on.delete(slot); else on.add(slot);
      st.pick = [...on];
      this._wizRender();
    },
    // 申請人要填什麼：＋ 加欄位、改名字、改種類、必填
    _wizRows() { const st = this._wiz; if (!st) return null; st.fieldsDraft ||= []; return st.fieldsDraft; },
    _wizNewRow(label, type) { return { label, type, required: type !== 'check' }; },
    wizFieldType(i, type) { const rows = this._wizRows(); if (rows?.[i]) { rows[i].type = type; this._wizRender(); } },
    wizFieldReq(i, on) { const rows = this._wizRows(); if (rows?.[i]) { rows[i].required = !!on; this._wizSave(); } },
    wizFieldDel(i) { const rows = this._wizRows(); if (rows) { rows.splice(i, 1); this._wiz.err = ''; this._wizRender(); } },
    /** 打名字：不重畫（才不會打斷輸入），只存起來 */
    wizFieldName(i, v) {
      const rows = this._wizRows();
      if (!rows?.[i]) return;
      rows[i].label = String(v || '').slice(0, 20);
      const el = document.getElementById(`wiz-fn-${i}`);
      if (el) { el.classList.toggle('border-amber-500', !rows[i].label.trim()); el.classList.toggle('border-slate-300', !!rows[i].label.trim()); }
      this._wizSave();
    },
    /** ＋ 建議的欄位（猜種類） */
    wizFieldAdd(label) {
      const rows = this._wizRows();
      if (!rows || rows.length >= 98 || rows.some((f) => f.label === label)) return;
      rows.push(this._wizNewRow(label, guessFieldType(label, { stock: !!this._wiz.ans.stock })));
      this._wiz.err = '';
      this._wizRender();
    },
    wizFieldAddAll() {
      const rows = this._wizRows();
      if (!rows) return;
      const stock = !!this._wiz.ans.stock;
      fieldSuggestions(this._wiz.ans, rows).forEach((x) => { if (rows.length < 98) rows.push(this._wizNewRow(x, guessFieldType(x, { stock }))); });
      this._wiz.err = '';
      this._wizRender();
    },
    /** ＋ 某種欄位：先加一列，游標停在名字 */
    wizFieldNew(type) {
      const rows = this._wizRows();
      if (!rows) return;
      if (rows.length >= 98) { this._wiz.err = '欄位最多 98 個'; this._wizRender(); return; }
      rows.push(this._wizNewRow('', type));
      this._wiz.err = '';
      this._wizRender({ focus: `wiz-fn-${rows.length - 1}` });
    },
    wizFieldsOk() {
      const st = this._wiz;
      const rows = this._wizRows();
      if (!rows) return;
      rows.forEach((f) => { f.label = String(f.label || '').trim(); });
      const empty = rows.findIndex((f) => !f.label);
      if (empty >= 0) { st.err = '有欄位還沒取名字（或按 ✕ 拿掉）'; this._wizRender({ focus: `wiz-fn-${empty}` }); return; }
      const seen = new Set(st.ans.stock ? ['領取品項'] : []);
      const dup = rows.findIndex((f) => seen.has(f.label) || !seen.add(f.label));
      if (dup >= 0) { st.err = `「${rows[dup].label}」重複了，換個名字`; this._wizRender({ focus: `wiz-fn-${dup}` }); return; }
      if (!rows.length && !st.ans.stock) { st.err = '至少加一個要填的欄位'; this._wizRender(); return; }
      this.wizAnswer('fields', rows.map((f) => ({ ...f })));
    },
    /* ---------- 🔖 每一步旁邊的書籤：✏️ 要填的資料／🔀 條件／⏰ 期限（在下面的回答區設定） ---------- */
    wizExtra(key, kind) {
      const st = this._wiz;
      if (!st) return;
      if (st.extra && !this._wizExtraOk()) return; // 正在設的還有沒取名字的：先講
      Object.assign(st, { extra: { key, kind }, err: '', lastBlock: '' }); // 點進去的那一格留著：設好回到那一格
      this._wizRender();
    },
    /** 現在打開的書籤那一步的設定（沒有就建一個） */
    _wizX() {
      const st = this._wiz;
      if (!st?.extra) return null;
      st.ans.extras ||= {};
      return (st.ans.extras[st.extra.key] ||= {});
    },
    /** 要填的資料：名字都取了、不重複 */
    _wizExtraOk() {
      const st = this._wiz;
      const x = this._wizX();
      if (!x || st.extra.kind !== 'fill') return true;
      const rows = x.fill || [];
      rows.forEach((f) => { f.label = String(f.label || '').trim(); });
      const empty = rows.findIndex((f) => !f.label);
      if (empty >= 0) { st.err = '有一欄還沒取名字（或按 ✕ 拿掉）'; this._wizRender({ focus: `wiz-xf-${empty}` }); return false; }
      const dup = rows.findIndex((f) => usedLabels(st.ans, f).includes(f.label));
      if (dup >= 0) { st.err = `「${rows[dup].label}」跟別的欄位同名了，換個名字`; this._wizRender({ focus: `wiz-xf-${dup}` }); return false; }
      return true;
    },
    /** 沒設東西的書籤收掉（不留空殼） */
    _wizExtraTidy() {
      const ex = this._wiz?.ans.extras;
      if (!ex) return;
      Object.entries(ex).forEach(([k, x]) => {
        if (x?.fill && !x.fill.length) delete x.fill;
        if (x?.when && !x.when.op) delete x.when;
        if (!x || !Object.keys(x).length) delete ex[k];
      });
      if (!Object.keys(ex).length) delete this._wiz.ans.extras;
    },
    wizExtraDone() {
      const st = this._wiz;
      if (!st || !this._wizExtraOk()) return;
      if (st.ans.extras?.[st.extra.key]?.[st.extra.kind]) this._wizDropOps(st.extra.key, st.extra.kind);
      Object.assign(st, { extra: null, err: '', focusTouched: !!st.focus });
      this._wizExtraTidy();
      this._wizRender();
    },
    wizExtraClear() {
      const st = this._wiz;
      const x = this._wizX();
      if (!x) return;
      delete x[st.extra.kind];
      this._wizDropOps(st.extra.key, st.extra.kind);
      Object.assign(st, { extra: null, err: '', focusTouched: !!st.focus });
      this._wizExtraTidy();
      this._wizRender();
    },
    // ✏️ 這一步要填的資料
    _wizXRows() { const x = this._wizX(); if (!x) return null; x.fill ||= []; return x.fill; },
    wizXFillAdd(label, type) {
      const rows = this._wizXRows();
      if (!rows || rows.length >= 20 || usedLabels(this._wiz.ans).includes(label)) return;
      rows.push({ label, type, required: !['check', 'file', 'textarea'].includes(type) });
      this._wiz.err = '';
      this._wizRender();
    },
    wizXFillNew(type) {
      const rows = this._wizXRows();
      if (!rows) return;
      if (rows.length >= 20) { this._wiz.err = '一步最多 20 欄'; this._wizRender(); return; }
      rows.push({ label: '', type, required: !['check', 'file'].includes(type) });
      this._wiz.err = '';
      this._wizRender({ focus: `wiz-xf-${rows.length - 1}` });
    },
    /** 打名字：不重畫（才不會打斷輸入），只存起來 */
    wizXFillName(i, v) {
      const rows = this._wizXRows();
      if (!rows?.[i]) return;
      rows[i].label = String(v || '').slice(0, 20);
      const el = document.getElementById(`wiz-xf-${i}`);
      if (el) { el.classList.toggle('border-amber-500', !rows[i].label.trim()); el.classList.toggle('border-slate-300', !!rows[i].label.trim()); }
      this._wizSave();
    },
    wizXFillType(i, type) { const rows = this._wizXRows(); if (rows?.[i]) { rows[i].type = type; this._wizRender(); } },
    wizXFillReq(i, on) { const rows = this._wizXRows(); if (rows?.[i]) { rows[i].required = !!on; this._wizSave(); } },
    wizXFillDel(i) { const rows = this._wizXRows(); if (rows?.[i]) { rows.splice(i, 1); this._wiz.err = ''; this._wizRender(); } },
    // 🔀 什麼時候才要這一步
    wizXWhenField(label) {
      const x = this._wizX();
      if (!x) return;
      if (x.when?.label !== label) x.when = { label };
      const c = wizCondChoices(this._wiz.ans).find((y) => y.label === label);
      this._wiz.err = '';
      this._wizRender({ focus: c?.kind === 'num' ? 'wiz-in' : '' });
    },
    wizXWhenRule(rule) {
      const x = this._wizX();
      if (!x?.when?.label) return;
      x.when = { label: x.when.label, op: rule.op, ...('value' in rule ? { value: rule.value } : {}) };
      this._wiz.err = '';
      this._wizRender();
    },
    wizXWhenNum(form) {
      const raw = String(form.v.value || '').trim();
      const n = Number(raw);
      if (!raw || !Number.isFinite(n)) { this._wiz.err = '請打一個數字'; this._wizRender({ focus: 'wiz-in' }); return; }
      this.wizXWhenRule({ op: form.op.value, value: n });
    },
    // ⏰ 這一步的期限（0 ＝這一步不設）
    wizXDeadline(days) {
      const st = this._wiz;
      const x = this._wizX();
      if (!x) return;
      const acts = extraDeadlineActs(st.extra.key);
      const act = [x.deadline?.act, st.ans.deadlineAct, 'remind'].find((a) => acts.includes(a));
      x.deadline = days ? { days: Number(days), act } : { days: 0 };
      this._wizRender();
    },
    wizXDeadlineAct(act) {
      const x = this._wizX();
      if (!x?.deadline?.days || !extraDeadlineActs(this._wiz.extra.key).includes(act)) return;
      x.deadline = { ...x.deadline, act };
      this._wizRender();
    },
    /** 條件是數字：大於多少… */
    wizCondNum(form) {
      const st = this._wiz;
      if (!st) return;
      const raw = String(form.v.value || '').trim();
      const n = Number(raw);
      if (!raw || !Number.isFinite(n)) { st.err = '請打一個數字'; this._wizRender(); return; }
      this.wizAnswer('condRule', { op: form.op.value, value: n });
    },
    wizPrefix(v) {
      const st = this._wiz;
      if (!st) return;
      st.prefix = String(v || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      clearTimeout(this._wizPrefixT);
      this._wizPrefixT = setTimeout(() => this._wizRender({ keepFocus: true }), 400);
    },
    wizAnnounce(on) { if (this._wiz) { this._wiz.announce = !!on; this._wizRender(); } },
    /** 🎯 點了整個流程裡的一格：放大那一格（從哪來、下一步是誰）＋問「這一格要改哪裡？」（再點一次、'' ＝回到整個流程，改過的標綠框） */
    wizBlock(target) {
      const st = this._wiz;
      if (!st) return;
      if (st.extra && !this._wizExtraOk()) return;
      const leaving = !!st.focus && (!target || target === st.focus);
      const lastBlock = leaving && st.focusTouched ? st.focus : '';
      Object.assign(st, { focus: leaving ? '' : target, focusTouched: false, extra: null, err: '', lastBlock, op: null, opLog: [], opMsg: '', pick: null });
      this._wizExtraTidy();
      this._wizRender();
    },
    /** 選了「要改哪裡」：回到那一題、打開書籤、拿掉（可以 ↩ 復原）或打開方塊 */
    wizBlockDo(gi, ii) {
      const st = this._wiz;
      if (!st?.focus || !st.draft) return;
      const target = st.focus;
      const act = blockMenu(target, st.ans, st.draft, this._wizMenuCtx()).groups[gi]?.items[ii]?.act;
      if (!act) return;
      // 回到那一題用聊天改；改好回到這一格（不是整個流程）
      if (act.edit) { this.wizEdit(act.edit); st.focus = target; return; }
      if (act.op) { this.wizOp(act.op, act.t, act.preset || {}); return; }
      if (act.extra) { this.wizExtra(...act.extra); return; }
      if (act.rejects) { this.wizRejectEdit(); st.focus = target; return; }
      if (act.open !== undefined) { this.wizFinish('open', act.open ? { kind: act.open, at: act.at || [] } : null); return; }
      const before = JSON.parse(JSON.stringify(st.ans));
      let text = '';
      if (act.drop) text = dropBlock(st.ans, act.drop);
      if (act.quotaReject && !(st.ans.rejects || []).some((r) => r.kind === 'quota')) { st.ans.rejects = [...(st.ans.rejects || []), { kind: 'quota' }]; text = '🚫 改成超過單位上限就不能送出'; }
      Object.assign(st, { focus: '', focusTouched: false, lastBlock: act.drop ? '' : act.mark || target, err: '' });
      this._wizRender();
      if (!text) return;
      UI.toast(text, 'success', {
        duration: 10000,
        action: { label: '↩ 復原', onClick: () => { if (this._wiz !== st) return; Object.assign(st, { ans: before, focus: '', editing: '', lastBlock: '' }); this._wizRender(); } },
      });
    },
    wizRestart() {
      if (!confirm('重新開始？答過的會清掉。')) return;
      this._wiz = { ans: {}, announce: true };
      try { localStorage.removeItem('wfproto.wizard'); } catch { /* 沒關係 */ }
      this._wizRender();
    },
    /** 不用聊天：直接打開空白的方塊畫面（答到一半的留著，下次「＋ 新增流程」接著問） */
    async wizSkip() {
      UI.closeModal();
      await this.openWorkflowEditor();
    },
    /** 建立：save＝直接上線；open＝打開 🧩 方塊再調整（block＝接著打開哪一個方塊 { kind, at: [a, b] }） */
    async wizFinish(mode, block = null) {
      const st = this._wiz;
      if (!st) return;
      this._wizBuild();
      const { draft } = st;
      UI.closeModal();
      // 從空白的方塊畫面按「💬 一題一題問我」來的：還沒動過就不用問要不要離開
      if (this.state.view === 'workflow-edit' && this.editor?.draft && !this.editor.draft.id && JSON.stringify(this.editor.draft) === this.editor.initial) this.editor.draft = null;
      await this.openWorkflowEditor(null, { draft, announce: st.announce !== false });
      if (this.state.view !== 'workflow-edit' || this.editor?.draft !== draft) return;
      this._wiz = null;
      try { localStorage.removeItem('wfproto.wizard'); } catch { /* 沒關係 */ }
      if (mode === 'save') await this.wfSave(false);
      else UI.toast('🧩 照你的回答拉好方塊了：點方塊可以再調整，好了按「儲存流程」', 'success');
      if (mode !== 'save' && block?.kind) this.wfOpenBlock(block.kind, ...(block.at || []));
    },

    /** 編輯器畫面需要的資料（兩種顯示方式、方塊視窗共用） */
    _editorCtx() {
      const can = (p) => this.access.can(this.user(), p);
      return {
        ...this.editor, archives: this.archives, warehouses: this.warehouses, org: this.org, units: this.units || [],
        // 編輯器裡可以用的「＋ 新增／前往」連結
        caps: {
          addWarehouse: can('warehouse.manage'), editAccess: can('access.manage'), addArchive: can('archive.manage') || can('data.manage'),
          archiveSetup: !!this._allowed?.['archive-setup'],
          addUser: can('user.manage'), editUnits: can('unit.manage'),
          addRegister: can('register.manage'), registers: true,
          cfSources: this._cfSources('wf'), // ⏱️ 時間規則的 🔗「不能跟別的表撞」可以選的表
          flows: (this.workflows || []).filter((w) => w.id !== this.editor.draft?.id && !w.deleted).map((w) => ({ id: w.id, name: w.name, icon: w.icon, fields: w.fields || [], active: w.active })), // 🧩 可以開的別的業務
        },
      };
    },

    renderEditor() {
      const y = window.scrollY;
      // 領用一律一張單可以領好幾樣：品項欄位還是下拉選單（舊的、剛選的）就改成品項清單，數量併進去
      if (this.editor.draft && toMultiItem(this.editor.draft)) UI.toast('🧺 領用的品項改成「品項清單」：一張單可以選好幾樣，每一樣各填數量', 'success');
      // 「否則」前面的條件拿掉了 → 那條路改成一定會走（可以按 ↩ 復原）
      if (this.editor.draft && !this._fixingElse) {
        const before = JSON.parse(JSON.stringify(this.editor.draft));
        if (fixElses(this.editor.draft.stages || [])) {
          this._fixingElse = true;
          setTimeout(() => { this._fixingElse = false; this._draftUndoToast(before, '↪ 前面沒有條件了：「否則」的步驟改成一定會走'); });
        }
      }
      const ctx = this._editorCtx();
      const main = $('#app-main');
      const view = this.editor.mode === 'detail' ? workflowEditorView(ctx) : workflowCanvasView({ ...ctx, mode: this.editor.mode === 'tree' ? 'tree' : 'blocks' });
      // 📐 模板放在旁邊（桌機；手機改用視窗）：畫面放寬一點
      const open = !!this.editor.tplOpen;
      main.classList.toggle('lg:max-w-7xl', open);
      const keep = scrollSnapshot(main); // 📐 面板捲到「現有的流程」再點方塊加進來：面板不要跳回最上面
      main.innerHTML = open
        ? `<div class="lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-4 lg:items-start"><div class="min-w-0 lg:col-start-1 lg:row-start-1">${view}</div>${templateSidebar(this._tplCtx())}</div>`
        : view;
      const tplBody = $('#wf-tpl-body'); // 手機的模板視窗開著：一起更新
      if (tplBody) tplBody.innerHTML = templatePanelBody({ ...this._tplCtx(), inModal: true });
      // 方塊的設定視窗開著：裡面也一起更新（例如換了審核方式）
      const body = $('#wf-modal-body');
      if (this.editor.block && body) body.innerHTML = canvasBlockBody(this.editor.block, ctx);
      else this.editor.block = null;
      scrollRestore(main, keep);
      window.scrollTo(0, y);
    },

    /* ---------- 🧩 方塊模式：先拉大概，再點進去設定 ---------- */
    wfSetMode(mode) {
      this.editor.mode = mode;
      localStorage.setItem('wfproto.editorMode', mode);
      this.renderEditor();
    },
    /** 點方塊：開設定視窗（kind：basic、field、task、archive、quota、inventory、announce） */
    /** 頁面說明「❔ 怎麼操作」打開／收起（每一頁各自記住） */
    helpToggle(key, open) {
      try { localStorage.setItem(`wfproto.help.${key}`, open ? '1' : '0'); } catch { /* 記不住就算了 */ }
    },
    /** 各處「⚙️ 進階選項」打開／收起（記住，重畫不會跳回去） */
    advToggle(key, open) {
      if (open) ADV_OPTS.add(key);
      else ADV_OPTS.delete(key);
      document.querySelectorAll(`details[data-adv="${CSS.escape(key)}"] > summary > [data-adv-ind]`).forEach((el) => { el.textContent = open ? '收起 ▴' : '展開 ▾'; });
    },
    /** 步驟設定的「⚙️ 進階」打開／收起（記住，重畫不會跳回去） */
    wfAdvToggle(key, open) {
      if (open) ADV_OPEN.add(key);
      else ADV_OPEN.delete(key);
      const sum = document.querySelector(`details[ontoggle*="'${CSS.escape(key)}'"] > summary > span:last-child`);
      if (sum) sum.textContent = open ? '收起 ▴' : '展開 ▾';
    },
    wfOpenBlock(kind, a = null, b = null) {
      const cur = this.editor.block;
      const same = !!cur && cur.kind === kind && cur.a === a && cur.b === b;
      // 在方塊設定裡打開另一個（例如步驟裡的「這一步要填的欄位」）：記住上一層，按「✓ 完成」回到那裡，不會直接跳回流程圖
      const nested = !!cur && !same && !!$('#wf-modal-body');
      if (nested) (this.editor.blockStack ||= []).push(this._blockRef(cur));
      else if (!same) this.editor.blockStack = [];
      this.editor.block = { kind, a, b };
      this._showBlock();
    },
    /** 記住上一層：步驟、欄位記 id（回去時位置變了也找得到） */
    _blockRef(bl) {
      const d = this.editor.draft;
      const id = bl.kind === 'task' ? d?.stages?.[bl.a]?.tasks?.[bl.b]?.id : bl.kind === 'field' ? d?.fields?.[bl.a]?.key : null;
      const name = bl.kind === 'task' ? `步驟「${d?.stages?.[bl.a]?.tasks?.[bl.b]?.label || '未命名'}」` : bl.kind === 'field' ? `欄位「${d?.fields?.[bl.a]?.label || '未命名'}」` : '';
      return { ...bl, id, name };
    },
    _showBlock() {
      const stack = this.editor.blockStack || [];
      UI.openModal(canvasBlockModal(this.editor.block, this._editorCtx(), stack[stack.length - 1] || null), { label: '方塊設定', wide: true });
    },
    /** 上一層的方塊（還在的話）；沒有＝null */
    _blockBack() {
      const stack = this.editor.blockStack || [];
      while (stack.length) {
        const bl = stack.pop();
        if (bl.kind === 'task' && bl.id) { const pos = this._wfTaskPos(bl.id); if (pos) return { kind: 'task', a: pos.si, b: pos.ti }; continue; }
        if (bl.kind === 'field' && bl.id) { const i = (this.editor.draft.fields || []).findIndex((f) => f.key === bl.id); if (i >= 0) return { kind: 'field', a: i, b: null }; continue; }
        return { kind: bl.kind, a: bl.a, b: bl.b };
      }
      return null;
    },
    /** ✓ 完成：從別的方塊打開的 → 回到那個方塊；不然關掉回流程圖 */
    wfCloseBlock() {
      const back = this._blockBack();
      if (back) {
        this.editor.block = back;
        this._showBlock();
        this.renderEditor();
        return;
      }
      this.editor.block = null;
      this.editor.blockStack = [];
      UI.closeModal();
      this.renderEditor();
    },
    wfPaletteDragStart(ev, kind, type) {
      this._wfDrag = { from: 'palette', kind, type };
      ev.dataTransfer.effectAllowed = 'copyMove';
      ev.dataTransfer.setData('text/plain', `${kind}:${type}`);
    },
    /** 拖步驟：拖的是選好的其中一個 → 選好的步驟一起拖 */
    wfTaskDragStart(ev, si, ti) {
      const id = this.editor.draft.stages[si]?.tasks[ti]?.id;
      const sel = this.editor.sel?.tasks || [];
      this._wfDrag = sel.includes(id) && sel.length > 1
        ? { from: 'multi', kind: 'task', tasks: [...sel] }
        : { from: 'task', kind: 'task', si, ti };
      ev.dataTransfer.effectAllowed = 'copyMove';
      ev.dataTransfer.setData('text/plain', `task:${si}:${ti}`);
    },
    /** 📦 扣庫存的小牌子：拖到某一步（審核／處理／確認）就改掛那一步 */
    wfDeductDragStart(ev) {
      ev.stopPropagation(); // 牌子在步驟方塊裡：不要變成拖整個步驟
      this._wfDrag = { from: 'deduct', kind: 'deduct' };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', 'deduct');
    },
    wfDeductDrop(ev, taskId) {
      if (this._wfDrag?.kind !== 'deduct') return; // 拖的是步驟：交給外面的階段處理
      ev.preventDefault();
      ev.stopPropagation();
      this.wfDragEnd();
      this.wfSetDeduct(taskId);
    },
    /** 步驟上放下小牌子：📦 扣庫存、🔀 條件、⏰ 逾時、📎 歸檔附件（拖的是步驟就交給外面的階段）；taskId 空白＝「填寫申請」 */
    wfTagDrop(ev, taskId) {
      const d = this._wfDrag;
      if (!d || !['deduct', 'cond', 'timeout', 'filefield', 'newfile'].includes(d.kind)) return;
      if (d.kind === 'deduct') return this.wfDeductDrop(ev, taskId);
      ev.preventDefault();
      ev.stopPropagation();
      this.wfDragEnd();
      const pos = taskId ? this._wfTaskPos(taskId) : null;
      if (d.kind === 'filefield') { this._wfFileFieldTo(d.key, taskId); return; }
      if (d.kind === 'newfile') { this._wfNewFileAt(taskId); return; }
      if (!pos) return;
      if (d.kind === 'timeout') { this.wfTimeoutSet(pos.si, pos.ti); return; }
      // 🔀 放在步驟上：那一階段只有這一步＝進到階段的箭頭；同時好幾步＝分岔到這一步的箭頭
      const target = this.editor.draft.stages[pos.si].tasks.length > 1 ? `t:${pos.si}:${pos.ti}` : `s:${pos.si}`;
      this._wfCondTo(target, d.target);
    },
    /** 箭頭上放下：🔀 條件寫在這條箭頭；其他（步驟、模板）照舊＝新的一個階段 */
    wfArrowDrop(ev, pos) {
      if (this._wfDrag?.kind !== 'cond') {
        if (this.editor.draft.stages[pos]?.otherwise) return this.wfDropStage(ev, pos); // 「否則」的入口：放進那一階段（不在一組中間插新階段）
        return this.wfDropNewStage(ev, pos);
      }
      ev.preventDefault();
      ev.stopPropagation();
      const from = this._wfDrag.target;
      this.wfDragEnd();
      if (!this.editor.draft.stages[pos]) return;
      this._wfCondTo(`s:${pos}`, from);
    },
    /** 🔀 條件：從工具列拖出來（target = null）或從某條箭頭上的小牌子拖 */
    wfCondDragStart(ev, target) {
      ev.stopPropagation(); // 牌子在步驟方塊裡：不要變成拖整個步驟
      this._wfDrag = { from: 'cond', kind: 'cond', target: target || null };
      ev.dataTransfer.effectAllowed = target ? 'move' : 'copy';
      ev.dataTransfer.setData('text/plain', 'cond');
    },
    wfCondHint() { UI.toast('🔀 把「條件」拖到流程圖的箭頭上（或步驟上）；也可以點步驟，在裡面設定前面箭頭的條件', 'info'); },
    _wfTaskPos(id) {
      const st = this.editor.draft?.stages || [];
      for (let si = 0; si < st.length; si++) { const ti = st[si].tasks.findIndex((t) => t.id === id); if (ti >= 0) return { si, ti, t: st[si].tasks[ti] }; }
      return null;
    },
    _wfCondLabel(target) {
      const [k, a, b] = String(target).split(':');
      const st = this.editor.draft.stages[Number(a)];
      return k === 's' ? `進到第 ${Number(a) + 1} 階段的箭頭` : `分岔到「${st?.tasks[Number(b)]?.label || '未命名'}」的箭頭`;
    },
    /** 條件放到某條箭頭：新的 → 加一條空的並打開設定；從別的箭頭拖來 → 搬過去（那裡原本有條件就互換） */
    _wfCondTo(target, fromTarget) {
      const d = this.editor.draft;
      const to = condTarget(d, target);
      if (!to || target === fromTarget) return;
      const before = JSON.parse(JSON.stringify(d));
      const src = fromTarget && condTarget(d, fromTarget);
      if (src) {
        const mine = to.when;
        to.when = src.when;
        if (mine?.length) src.when = mine; else delete src.when;
        this.renderEditor();
        this._draftUndoToast(before, `🔀 條件搬到${this._wfCondLabel(target)}${mine?.length ? '（兩邊的條件互換）' : ''}`);
        return;
      }
      if (!to.when?.length) to.when = [{ field: '', op: '', value: '' }];
      if (target.startsWith('t:')) delete to.otherwise; // 「否則」的步驟加了條件＝變成一般的分岔
      const [k, a, b] = target.split(':');
      if (k === 's') this.wfOpenBlock('arrow', Number(a)); else this.wfOpenBlock('task', Number(a), Number(b));
    },
    wfCondAdd(target) {
      const to = condTarget(this.editor.draft, target);
      if (!to) return;
      to.when = [...(to.when || []), { field: '', op: '', value: '' }];
      this.renderEditor();
    },
    /** 條件的位置：'i'＝第 i 個；'i.j'＝第 i 個「或」裡的第 j 個 → { list, k, r } */
    _condAt(target, path) {
      const when = condTarget(this.editor.draft, target)?.when;
      if (!when) return null;
      const [i, j] = String(path).split('.').map(Number);
      if (Number.isNaN(j)) return when[i] ? { list: when, k: i, r: when[i] } : null;
      const g = when[i];
      return isAny(g) && g.any[j] ? { list: g.any, k: j, r: g.any[j], group: g, gi: i, when } : null;
    },
    wfCondRemove(target, path) {
      const to = condTarget(this.editor.draft, target);
      const at = this._condAt(target, path);
      if (!at) return;
      at.list.splice(at.k, 1);
      if (at.group && at.group.any.length === 1) at.when[at.gi] = at.group.any[0]; // 「或」只剩一個＝一般條件
      if (!to.when.length) delete to.when;
      this.renderEditor();
    },
    /** 「或…」：第 i 個條件變成「符合其中一個就算」，再加一個空的 */
    wfCondOr(target, i) {
      const when = condTarget(this.editor.draft, target)?.when;
      if (!when?.[i]) return;
      if (!isAny(when[i])) when[i] = { any: [when[i]] };
      if (when[i].any.length < MAX_RULES) when[i].any.push({ field: '', op: '', value: '' });
      this.renderEditor();
    },
    wfCondClear(target) {
      const d = this.editor.draft;
      const to = condTarget(d, target);
      if (!to?.when) return;
      const before = JSON.parse(JSON.stringify(d));
      delete to.when;
      this.renderEditor();
      this._draftUndoToast(before, `🔀 已拿掉${this._wfCondLabel(target)}的條件（一定會走）`);
    },
    _condFieldList(target) {
      const d = this.editor.draft;
      const si = Number(String(target).split(':')[1]);
      const earlier = d.stages.slice(0, si).flatMap((st) => st.tasks);
      return condFields(d.fields || [], earlier, { time: true, quota: true });
    },
    /** 改條件的「看什麼」／比較方式／跟什麼比（重畫）或比較值（打字中不重畫） */
    wfCondSet(target, path, key, value) {
      const d = this.editor.draft;
      const at = this._condAt(target, path);
      if (!at) return;
      const { list, k, r } = at;
      const f = this._condFieldList(target).find((x) => x.key === (key === 'field' ? value : r.field));
      if (key === 'field') {
        // 🚦 送出時檢查：⏱️ 時間規則（參數有預設值）／📊 超過單位上限；還沒設定就順便打開（猜好欄位，可以改）
        if (isTimeRule(value)) {
          list[k] = newTimeCond(timeTypeOf(value));
          if (!conflictOn(d.conflict)) this._cfEnsureTime();
        } else if (value === QUOTA_FIELD) {
          list[k] = { field: QUOTA_FIELD, op: 'over' };
          if (!d.quota?.enabled) this._quotaEnable();
        } else {
          list[k] = newCondRule(f, d.fields || []);
        }
        this.renderEditor();
        return;
      }
      if (key === 'op') {
        list[k] = ruleOpChanged({ ...r, op: value }, f?.kind);
        if (value === 'failed') this._condCanFail(r.field);
        this.renderEditor();
        return;
      }
      if (key === 'ref') {
        if (value) { r.ref = value; r.value = ''; if (f?.kind === 'date' || f?.kind === 'num') r.add = r.add ?? 0; } else { delete r.ref; delete r.add; }
        this.renderEditor();
        return;
      }
      r[key] = ['n', 'add'].includes(key) ? (String(value).trim() === '' ? '' : Number(value)) : value;
      if (key === 'value' || key === 'add') return; // 打字中不重畫
      this.renderEditor();
    },
    /** 點了切換：星期幾（value）、重複要比的欄位（keys） */
    wfCondToggle(target, path, key, v) {
      const r = this._condAt(target, path)?.r;
      if (!r) return;
      const list = Array.isArray(r[key]) ? [...r[key]] : [];
      const i = list.findIndex((x) => String(x) === String(v));
      if (i >= 0) list.splice(i, 1); else list.push(v);
      r[key] = list;
      this.renderEditor();
    },
    /** 🙋 申請人是誰：加／拿掉一個人、職稱、單位 */
    wfCondWho(target, path, slot, add) {
      const r = this._condAt(target, path)?.r;
      if (!r) return;
      const names = { ...namesOf(this.editor.users || []), ...orgNames(this.org) };
      const value = Array.isArray(r.value) ? [...r.value] : [];
      const label = Array.isArray(r.names) ? [...r.names] : value.map((x) => slotLabel(x, names));
      const i = value.indexOf(slot);
      if (add && i < 0) { value.push(slot); label.push(slotLabel(slot, names)); }
      if (!add && i >= 0) { value.splice(i, 1); label.splice(i, 1); }
      r.value = value; r.names = label;
      this.renderEditor();
    },
    /** 條件用到「無法處理」：那一步打開「可以按無法處理」 */
    _condCanFail(field) {
      const t = this._wfTaskPos(String(field).replace(/^@task:/, ''))?.t;
      if (!t || t.can_fail) return;
      t.can_fail = true;
      UI.toast(`🛠️「${t.label || '未命名'}」可以按「無法處理」了（⚙️ 進階可以改按鈕文字）`, 'info', { duration: 6000 });
    },
    /** 🗓️ 條件用到時間、還沒設定：打開時間設定（猜日期、開始／結束、申請人），跟手動打開一樣 */
    _cfEnsureTime() {
      const d = this.editor.draft;
      const fields = (d.fields || []).filter((f) => !f.fill_at);
      d.conflict = { ...(d.conflict || {}), ...(d.conflict?.date ? {} : guessConflict(fields, { extra: ['@applicant'] })), enabled: true };
      const name = (k) => d.fields.find((f) => f.key === k)?.label || '';
      UI.toast(d.conflict.date ? `🗓️ 已打開「時間・排班表」：用「${name(d.conflict.date)}」${d.conflict.end_date ? `～「${name(d.conflict.end_date)}」` : ''}當時間（④ 其他可以改）` : '🗓️ 已打開「時間・排班表」：請在 ④ 其他選哪個欄位是日期', d.conflict.date ? 'info' : 'warn', { duration: 8000 });
    },
    /** 📊 條件用到「超過單位上限」、還沒開數量管控：打開（品項欄位先選第一個） */
    _quotaEnable() {
      const d = this.editor.draft;
      const item = (d.fields || []).find((f) => ITEM_TYPES.includes(f.type) && !f.fill_at);
      d.quota = { ...(d.quota || {}), enabled: true, item_field: d.quota?.item_field || item?.key || '' };
      UI.toast('📊 已打開「數量管控」：各單位的上限在「🗺️ 組織圖」設定', 'info', { duration: 8000 });
    },
    /**
     * 拿掉流程圖上某一種條件（關掉時間・排班表、數量管控時）：條件拿掉後沒有條件的那一段（駁回、超量審核）整段拿掉
     * @returns {number} 改了幾個地方
     */
    _stripConds(pred) {
      const d = this.editor.draft;
      let n = 0;
      d.stages = (d.stages || []).filter((st) => {
        if (leafRules(st.when).some(pred)) {
          n++;
          st.when = dropRules(st.when, pred);
          if (!st.when.length) return false; // 只為了這個條件才走的那一段
        }
        st.tasks = st.tasks.filter((t) => {
          if (!leafRules(t.when).some(pred)) return true;
          n++;
          t.when = dropRules(t.when, pred);
          return t.when.length > 0;
        });
        return st.tasks.length > 0;
      });
      if (n) { fixElses(d.stages); dropDanglingRefs(d); }
      return n;
    },
    /** 📊 數量管控開／關：開＝流程最前面加「超過單位上限 → 超量審核」（已經有就不加）；關＝拿掉流程圖上「超過單位上限」的路 */
    wfQuotaOn(on) {
      const d = this.editor.draft;
      const before = JSON.parse(JSON.stringify(d));
      if (on) {
        if (!d.quota?.enabled) this._quotaEnable();
        const added = addQuotaGate(d);
        this.renderEditor();
        if (added) this._draftUndoToast(before, '📊 流程最前面加了「超過單位上限 → 超量審核（單位主管）」，可以改成 🚫 駁回或給別人審');
        return;
      }
      d.quota = { ...(d.quota || {}), enabled: false };
      const n = this._stripConds((r) => r.field === QUOTA_FIELD);
      this.renderEditor();
      if (n) this._draftUndoToast(before, '📊 關掉數量管控，也拿掉流程圖上「超過單位上限」的路');
    },
    /** 🚫 申請後面加「⏱️ 某條時間規則 → 駁回」（🗓️ 時間設定畫面的「＋」） */
    wfAddTimeReject(type) {
      const d = this.editor.draft;
      if (!TIME_COND_LABEL[type]) return;
      const before = JSON.parse(JSON.stringify(d));
      if (!conflictOn(d.conflict)) this._cfEnsureTime();
      const task = defaultTask('REJECT');
      d.stages.unshift({ when: [newTimeCond(type)], tasks: [task] });
      this.renderEditor();
      this._draftUndoToast(before, `🚫 申請後面加了「${timeCondText(newTimeCond(type), scopeText(d.conflict, d.fields))} → 駁回」`);
      if (type !== 'overlap') this.wfOpenBlock('task', 0, 0); // 要填數字、選表
    },
    /* ---------- ⏰ 逾時 ---------- */
    wfTimeoutDragStart(ev) {
      this._wfDrag = { from: 'timeout', kind: 'timeout' };
      ev.dataTransfer.effectAllowed = 'copy';
      ev.dataTransfer.setData('text/plain', 'timeout');
    },
    wfTimeoutHint() { UI.toast('⏰ 把「逾時」拖到審核、處理或確認上；或點那一步，在裡面按「＋ 設定逾時」', 'info'); },
    wfTimeoutSet(si, ti) {
      const t = this.editor.draft.stages[si]?.tasks[ti];
      if (!t || !TIMEOUT_TYPES.includes(t.type)) { UI.toast('只有審核、處理、確認可以設定逾時', 'warn'); return; }
      if (!t.timeout) t.timeout = { after: 3, unit: 'day', action: 'remind' };
      ADV_OPEN.add(advKey(t, si, ti)); // 逾時收在「⚙️ 進階」裡：打開（連「⏰ 逾時」那一段）
      ADV_OPTS.add(advSecKey(t, si, ti, 'timeout'));
      this.wfOpenBlock('task', si, ti);
      this.renderEditor();
    },
    /** ⏰ ＋ 再加一段：比前一段晚一點（3 → 7 → 14）；第 2 段預設轉給職務代理人，之後預設通知負責的人的主管 */
    wfTimeoutAddLevel(si, ti) {
      const t = this.editor.draft.stages[si]?.tasks[ti];
      if (!t?.timeout) return;
      const levels = timeoutLevels(t.timeout);
      if (levels.length >= TIMEOUT_MAX_LEVELS) { UI.toast(`逾時最多 ${TIMEOUT_MAX_LEVELS} 段`, 'warn'); return; }
      const prev = levels[levels.length - 1];
      const unit = prev.unit === 'hour' ? 'hour' : 'day';
      const after = nextLevelAfter(prev.after, unit);
      const reassigned = levels.some((x) => x.action === 'reassign');
      t.timeout.then = [...(t.timeout.then || []), reassigned || prev.action !== 'remind'
        ? { after, unit, action: 'notify', targets: [ASSIGNEE_SUPERVISOR] }
        : { after, unit, action: 'reassign', deputy: true, targets: [] }];
      this.renderEditor();
    },
    wfTimeoutRemoveLevel(si, ti, k) {
      const d = this.editor.draft;
      const t = d.stages[si]?.tasks[ti];
      if (!t?.timeout?.then?.[k - 1]) return;
      const before = JSON.parse(JSON.stringify(d));
      t.timeout.then.splice(k - 1, 1);
      if (!t.timeout.then.length) delete t.timeout.then;
      this.renderEditor();
      this._draftUndoToast(before, `⏰ 已拿掉「${t.label || '未命名'}」逾時的第 ${k + 1} 段`);
    },
    wfTimeoutClear(si, ti) {
      const d = this.editor.draft;
      const t = d.stages[si]?.tasks[ti];
      if (!t?.timeout) return;
      const before = JSON.parse(JSON.stringify(d));
      delete t.timeout;
      this.renderEditor();
      this._draftUndoToast(before, `⏰ 已拿掉「${t.label || '未命名'}」的逾時`);
    },
    /* ---------- 📎 歸檔的附件（type: 'file' 的欄位，在 🗄️ 歸檔設計） ---------- */
    /** ＋ 📎 附件（申請時附）；inPlace：在 📒 登記的設定裡按的 → 留在原本的設定 */
    wfAddArchiveFile(inPlace = '') {
      const f = this._wfNewFileField('');
      if (inPlace || this.editor.block?.kind === 'archive') {
        this.renderEditor();
        if (inPlace) UI.toast(`📎 已加「${f.label}」：申請時附；要改名字、改成某一步附，點 🗄️ 歸檔`, 'success');
        return;
      }
      this.wfOpenBlock('archive');
      this.renderEditor();
    },
    _wfNewFileField(fillAt) {
      const d = this.editor.draft;
      let label = '附件';
      for (let n = 2; d.fields.some((f) => f.label === label); n++) label = `附件${n}`;
      const f = { ...defaultField('file'), label };
      if (fillAt) f.fill_at = fillAt;
      d.fields.push(f);
      return f;
    },
    wfNewFileDragStart(ev) {
      this._wfDrag = { from: 'newfile', kind: 'newfile' };
      ev.dataTransfer.effectAllowed = 'copy';
      ev.dataTransfer.setData('text/plain', 'newfile');
    },
    /** 從工具列拖 📎 放下：填寫申請／審核、處理、確認＝那時候附；📒 紀錄歸檔＝附件一起登記 */
    _wfNewFileAt(taskId) {
      const d = this.editor.draft;
      const pos = taskId ? this._wfTaskPos(taskId) : null;
      const t = pos?.t;
      if (taskId && !['APPROVE', 'EXECUTE', 'CONFIRM', 'REGISTER'].includes(t?.type)) { UI.toast('附件只能在申請時，或審核、處理、確認的時候附', 'warn'); return; }
      const before = JSON.parse(JSON.stringify(d));
      if (t?.type === 'REGISTER') {
        const has = d.fields.some((f) => f.type === 'file');
        const f = has ? null : this._wfNewFileField('');
        this.wfOpenBlock('task', pos.si, pos.ti);
        this.renderEditor();
        this._draftUndoToast(before, f ? `📎 已加「${f.label}」（申請時附），會一起登記到登記表` : '📎 單據的附件會一起登記到登記表');
        return;
      }
      const f = this._wfNewFileField(t ? t.id : '');
      this.wfOpenBlock('archive');
      this.renderEditor();
      this._draftUndoToast(before, `📎 已加「${f.label}」：${t ? `「${t.label || '未命名'}」時附` : '申請時附'}`);
    },
    /** 登記表沒有附件欄位 → 幫它加一個「📎 附件」（不用離開流程設定） */
    async wfRegAddFileCol(path) {
      const o = getPath(this.editor.draft, path);
      if (!o?.register_id) return;
      await this.run(async () => {
        const { register: r } = await ds.registers.get(o.register_id);
        const n = Math.max(0, ...r.fields.map((f) => Number(String(f.key).replace(/\D/g, '')) || 0)) + 1;
        let label = '附件';
        for (let i = 2; r.fields.some((f) => f.label === label); i++) label = `附件${i}`;
        await ds.registers.save({ id: r.id, name: r.name, icon: r.icon, desc: r.desc, active: r.active, sort: r.sort || null,
          add_by: r.add_by || [], view_by: r.view_by || [], managers: r.managers || [], places: r.places || [],
          fields: [...r.fields, { key: `f${n}`, label, type: 'file', required: false }] });
        this.editor.registers = await ds.registers.options().catch(() => this.editor.registers || []);
        this.renderEditor();
        UI.toast(`✓ 「${r.name}」加了「📎 ${label}」欄位：附件會一起登記`, 'success');
      });
    },
    wfFileFieldDragStart(ev, key) {
      ev.stopPropagation();
      this._wfDrag = { from: 'filefield', kind: 'filefield', key };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `filefield:${key}`);
    },
    _wfFileFieldTo(key, taskId) {
      const d = this.editor.draft;
      const f = d.fields.find((x) => x.key === key);
      if (!f) return;
      const pos = taskId ? this._wfTaskPos(taskId) : null;
      if (taskId && !['APPROVE', 'EXECUTE', 'CONFIRM'].includes(pos?.t.type)) { UI.toast('附件只能在申請時，或審核、處理、確認的時候附', 'warn'); return; }
      const before = JSON.parse(JSON.stringify(d));
      f.fill_at = taskId || '';
      if (!taskId) delete f.fill_at;
      this.renderEditor();
      this._draftUndoToast(before, `📎「${f.label}」改成${taskId ? `「${pos.t.label || '未命名'}」時附` : '申請時附'}`);
    },
    /** 扣庫存掛在哪一步（空白＝拿掉） */
    wfSetDeduct(taskId) {
      const d = this.editor.draft;
      if (!d?.inventory) return;
      d.inventory.deduct_task_id = taskId || '';
      this.renderEditor();
      const t = taskId && d.stages.flatMap((st) => st.tasks).find((x) => x.id === taskId);
      if (t) UI.toast(`📦 扣庫存改掛在「${t.label || '未命名'}」：${DEDUCT_WHEN[t.type] || '完成時'}自動扣`, 'success');
    },
    /** 拖欄位（調整順序）：拖的是選好的其中一個 → 選好的欄位一起拖 */
    wfFieldDragStart(ev, i) {
      const key = this.editor.draft.fields[i]?.key;
      const sel = this.editor.sel?.fields || [];
      this._wfDrag = { from: 'fields', kind: 'field', keys: sel.includes(key) && sel.length > 1 ? [...sel] : [key] };
      ev.dataTransfer.effectAllowed = 'copyMove';
      ev.dataTransfer.setData('text/plain', `field:${key}`);
    },
    wfDragEnd() {
      this._wfDrag = null;
      document.querySelectorAll('[data-wf-drop]').forEach((el) => el.classList.remove('ring-4', 'ring-blue-300'));
    },
    wfDragOver(ev) {
      const d = this._wfDrag;
      if (!d) return;
      // 只在放得下的地方亮起來：步驟 → 階段或兩個階段中間；模板 → 兩個階段中間；欄位 → 表單；
      // 流程裡原本的方塊（block）→ 📐 模板（存成模板）
      const zone = ev.currentTarget?.dataset?.dropZone;
      const kinds = [d.kind || 'task', ...(['task', 'multi', 'fields'].includes(d.from) ? ['block'] : [])];
      if (zone && !String(zone).split(/\s+/).some((k) => kinds.includes(k))) return;
      ev.preventDefault();
      ev.currentTarget.classList.add('ring-4', 'ring-blue-300'); // 放得下的地方亮起來（手機沒有滑鼠移過的效果）
    },
    wfDragLeave(ev) { ev.currentTarget.classList.remove('ring-4', 'ring-blue-300'); },
    /** 放下時按住 Option／Alt：複製一份，原本的不動 */
    _wfCopy: (ev) => !!ev?.altKey,
    /**
     * 拿出被拖的步驟：新的（從工具列）、原本的一個、或選好的好幾個（照原本的階段分組）
     * @returns {{ groups: object[][], fresh: boolean }|null} copy = 複製（換新代碼，原本的不動）
     */
    _wfTakeTasks(copy = false) {
      const d = this._wfDrag;
      this._wfDrag = null;
      if (!d || !['palette', 'task', 'multi', 'foreign'].includes(d.from)) return null;
      if (d.from === 'palette') return d.kind === 'task' ? { groups: [[defaultTask(d.type)]], fresh: true } : null;
      if (d.from === 'foreign') { // 模板或別的流程裡的一個步驟：複製進來
        const it = d.kind === 'task' ? this._foreignItem(d.src, 'task', d.id) : null;
        return it ? { groups: [[this._copyTask(it.task)]], fresh: false } : null;
      }
      const stages = this.editor.draft.stages;
      const ids = d.from === 'multi' ? d.tasks : [stages[d.si]?.tasks[d.ti]?.id].filter(Boolean);
      const groups = stages.map((st) => st.tasks.filter((t) => ids.includes(t.id))).filter((g) => g.length)
        .map((g) => (copy ? g.map((t) => ({ ...JSON.parse(JSON.stringify(t)), id: newId('t') })) : g));
      if (!groups.length) return null;
      if (!copy) stages.forEach((st) => { st.tasks = st.tasks.filter((t) => !ids.includes(t.id)); });
      return { groups, fresh: false };
    },
    /** 拖走後空掉的階段拿掉 */
    _wfDropEmpty() {
      const st = this.editor.draft.stages;
      for (let i = st.length - 1; i >= 0; i -= 1) if (!st[i].tasks.length) st.splice(i, 1);
    },
    /** 拖到某一欄：和那一欄的步驟同時進行（好幾個就全部放進這一欄） */
    wfDropStage(ev, si) {
      ev.preventDefault();
      const target = this.editor.draft.stages[si];
      const got = target ? this._wfTakeTasks(this._wfCopy(ev)) : null;
      if (!got) { this._wfDrag = null; return; }
      target.tasks.push(...got.groups.flat());
      this._wfDropEmpty();
      this.renderEditor();
      if (got.fresh) this._wfOpenTask(got.groups[0][0]);
    },
    /** 拖到兩欄之間：變成新的階段（好幾個 → 照原本的分組變成連續幾個階段） */
    wfDropNewStage(ev, pos) {
      ev.preventDefault();
      if (this._wfDrag?.from === 'template') { // 📐 模板拖到兩個階段中間：整段插在這裡
        const { src } = this._wfDrag;
        this._wfDrag = null;
        this.wfInsertTemplate(src, pos);
        return;
      }
      const after = this.editor.draft.stages.slice(pos); // 放在這些階段前面（拿走之後位置會變，用階段本身來記）
      const got = this._wfTakeTasks(this._wfCopy(ev));
      if (!got) return;
      this._wfDropEmpty();
      const stages = this.editor.draft.stages;
      const anchor = after.find((st) => stages.includes(st));
      stages.splice(anchor ? stages.indexOf(anchor) : stages.length, 0, ...got.groups.map((g) => ({ tasks: g })));
      this.renderEditor();
      if (got.fresh) this._wfOpenTask(got.groups[0][0]);
    },
    /** 表單：工具列的新欄位 → 加到最後；原本的欄位（一個或選好的好幾個）→ 移到放下的那個欄位前面（放在空白處 = 最後） */
    wfDropField(ev) {
      ev.preventDefault();
      const d = this._wfDrag;
      this._wfDrag = null;
      if (d?.from === 'palette' && d.kind === 'field') { this.wfPaletteAdd('field', d.type); return; }
      const draft = this.editor.draft;
      const before = ev.target?.closest?.('[data-sel-field]')?.dataset.selField || null;
      if (d?.from === 'foreign' && d.kind === 'field') { // 模板或別的流程裡的欄位：複製進來，放在放下的那個欄位前面
        const it = this._foreignItem(d.src, 'field', d.id);
        if (!it) return;
        const at = before ? draft.fields.findIndex((f) => f.key === before) : -1;
        draft.fields.splice(at < 0 ? draft.fields.length : at, 0, this._copyField(it.field));
        this.renderEditor();
        return;
      }
      if (d?.from !== 'fields') return;
      if (this._wfCopy(ev)) {
        const copies = draft.fields.filter((f) => d.keys.includes(f.key)).map((f) => ({ ...JSON.parse(JSON.stringify(f)), key: newFieldKey() }));
        const at = before ? draft.fields.findIndex((f) => f.key === before) : draft.fields.length;
        draft.fields.splice(at < 0 ? draft.fields.length : at, 0, ...copies);
      } else {
        if (before && d.keys.includes(before)) return; // 放回自己身上：不動
        const moving = draft.fields.filter((f) => d.keys.includes(f.key));
        const rest = draft.fields.filter((f) => !d.keys.includes(f.key));
        const at = before ? rest.findIndex((f) => f.key === before) : rest.length;
        rest.splice(at < 0 ? rest.length : at, 0, ...moving);
        draft.fields = rest;
      }
      this.renderEditor();
    },
    /** 點工具列：步驟加到最後一個新階段、欄位加到最後，並打開設定 */
    wfPaletteAdd(kind, type) {
      const draft = this.editor.draft;
      if (kind === 'task') {
        const task = defaultTask(type);
        // 🚫 駁回：加在申請後面（送出時就擋），先放一個空的條件等著選
        if (type === 'REJECT') draft.stages.unshift({ when: [{ field: '', op: '', value: '' }], tasks: [task] });
        else draft.stages.push({ tasks: [task] });
        this.renderEditor();
        this._wfOpenTask(task);
      } else {
        draft.fields.push(defaultField(type));
        this.renderEditor();
        this.wfOpenBlock('field', draft.fields.length - 1);
      }
    },
    /* ---------- 📐 模板：放在旁邊，整段插入或當基底 ---------- */
    /** 載入模板；載入不了（例如後端還是舊版）也不擋編輯流程，面板上說明原因 */
    async _loadTemplates() {
      try {
        const [templates, deleted] = await Promise.all([ds.workflowTemplates.list(), ds.workflowTemplates.deleted()]);
        Object.assign(this, { templates, deletedTemplates: deleted, templatesError: '' });
      } catch (ex) {
        if (!this.templates?.length) this.templates = JSON.parse(JSON.stringify(BUILTIN_TEMPLATES)); // 內建的還是可以用
        this.deletedTemplates ||= [];
        this.templatesError = ex?.status === 404 ? '後端還是舊的版本：重新啟動後端（start.command／start.bat）就有模板了' : (ex?.message || '模板載入失敗');
      }
    },
    _tplCtx() {
      return { templates: this.templates || [], deleted: this.deletedTemplates || [], workflows: this.workflows || [], draft: this.editor?.draft || {}, error: this.templatesError || '', selCount: this._selCount(), flowsOpen: !!this.editor?.flowsOpen };
    },
    /** 'tpl:<id>' 模板、'wf:<id>' 現有的流程 → { name, flow } */
    _tplSource(src = '') {
      const i = src.indexOf(':');
      const kind = src.slice(0, i);
      const id = src.slice(i + 1);
      if (kind === 'tpl') {
        const t = (this.templates || []).find((x) => x.id === id);
        return t ? { name: t.name, flow: t.flow } : null;
      }
      if (kind === 'wf') {
        const w = this.findWorkflow(id);
        return w ? { name: w.name, flow: templateFromFlow(w) } : null;
      }
      return null;
    },
    /** 打開／收起模板（桌機放在旁邊；手機打開視窗） */
    wfTemplates(open = null) {
      if (this.state.view !== 'workflow-edit') return;
      const wide = !!window.matchMedia?.('(min-width: 1024px)').matches;
      if (!wide) {
        UI.openModal(templateModal(this._tplCtx()), { label: '模板', wide: true });
        return;
      }
      this.editor.tplOpen = open == null ? !this.editor.tplOpen : !!open;
      localStorage.setItem('wfproto.tplOpen', this.editor.tplOpen ? '1' : '0');
      this.renderEditor();
    },
    wfTplDragStart(ev, src) {
      this._wfDrag = { from: 'template', kind: 'template', src };
      ev.dataTransfer.effectAllowed = 'copy';
      ev.dataTransfer.setData('text/plain', `template:${src}`);
    },
    /** 改了草稿之後的訊息：「↩ 復原」回到改之前（換了別的流程在編輯就不動） */
    _draftUndoToast(before, text) {
      const ed = this.editor;
      UI.toast(text, 'success', {
        duration: 10000,
        action: {
          label: '↩ 復原',
          onClick: () => {
            if (this.editor !== ed || this.state.view !== 'workflow-edit') return;
            ed.draft = before;
            this.renderEditor();
            UI.toast('↩ 已復原', 'success');
          },
        },
      });
    },
    /** ＋ 插入：模板的步驟整段插在第 pos 個階段的位置（null = 最後），欄位加到表單後面 */
    wfInsertTemplate(src, pos = null) {
      if (this.state.view !== 'workflow-edit') return;
      const t = this._tplSource(src);
      if (!t) { UI.toast('找不到這個模板', 'error'); return; }
      const before = this.editor.draft;
      const { draft, added, kept } = insertTemplate(before, t, pos, { makeId: () => newId('t'), makeKey: newFieldKey });
      this.editor.draft = draft;
      if ($('#wf-tpl-body')) UI.closeModal();
      this.renderEditor();
      const what = [`${added.stages} 個階段`, added.fields ? `${added.fields} 個欄位` : ''].filter(Boolean).join('、');
      this._draftUndoToast(before, `📐 已插入「${t.name}」：${what}${kept.length ? `（原本已有${kept.join('、')}，沒有改）` : ''}。點方塊可以修改`);
    },
    /** 以此為基底：用模板取代欄位和步驟（名稱、單號前綴不變） */
    wfUseTemplate(src) {
      if (this.state.view !== 'workflow-edit') return;
      const t = this._tplSource(src);
      if (!t) { UI.toast('找不到這個模板', 'error'); return; }
      const before = this.editor.draft;
      const untouched = !before.id && JSON.stringify(before) === this.editor.initial;
      if (!untouched && !confirm(`用「${t.name}」取代現在的欄位和步驟？\n\n名稱、單號前綴不會變；換了之後也可以按「↩ 復原」。`)) return;
      this.editor.draft = applyTemplateAsBase(before, t, blankWorkflow(), () => newId('t'));
      this.editor.errors = [];
      if ($('#wf-tpl-body')) UI.closeModal();
      this.renderEditor();
      this._draftUndoToast(before, `📐 已用「${t.name}」當基底，可以開始修改${before.id ? '' : '（記得取名稱、單號前綴）'}`);
    },
    /* ---------- 多選：選好幾個步驟、欄位，一起拖曳移動／複製，或存成模板（不用切換模式） ---------- */
    _selCount() {
      const sel = this.editor?.sel;
      const d = this.editor?.draft;
      if (!sel || !d) return 0;
      return d.stages.reduce((n, st) => n + st.tasks.filter((t) => sel.tasks.includes(t.id)).length, 0)
        + d.fields.filter((f) => sel.fields.includes(f.key)).length;
    },
    /**
     * 點方塊：Shift／⌘／Ctrl 點＝加選／取消；已經有選的時候點＝加選／取消；沒有選的時候＝打開設定
     */
    wfBlockClick(ev, kind, a, b, id) {
      if (ev?.shiftKey || ev?.metaKey || ev?.ctrlKey || this._selCount()) { this.wfSelToggle(kind, id); return; }
      this.wfOpenBlock(kind, a, b);
    },
    /** 手機：按住方塊不動再放開＝選／不選（touch-drag.js 的 onHold）；回傳 true = 處理掉了 */
    wfLongPress(el) {
      if (this.state.view !== 'workflow-edit' || this.editor.mode === 'detail') return false;
      const t = el?.closest?.('[data-sel-task]');
      const f = el?.closest?.('[data-sel-field]');
      if (!t && !f) return false;
      this.wfSelToggle(t ? 'task' : 'field', t ? t.dataset.selTask : f.dataset.selField);
      return true;
    },
    wfSelToggle(kind, id) {
      if (this.state.view !== 'workflow-edit') return;
      const sel = (this.editor.sel ||= { tasks: [], fields: [] });
      const list = kind === 'task' ? sel.tasks : sel.fields;
      const i = list.indexOf(id);
      if (i >= 0) list.splice(i, 1); else list.push(id);
      this.renderEditor();
    },
    wfSelClear() {
      if (this.state.view !== 'workflow-edit' || !this.editor.sel) return;
      this.editor.sel = null;
      this.renderEditor();
    },
    /** 滑鼠拖出框框的結果（marquee.js）；additive = 按住 Shift 加選；空的 = 點空白處或 Esc → 取消選取 */
    wfSelBox({ tasks = [], fields = [] } = {}, { additive = false } = {}) {
      if (this.state.view !== 'workflow-edit' || this.editor.mode === 'detail') return;
      if (!tasks.length && !fields.length && !additive) { this.wfSelClear(); return; }
      const sel = this.editor.sel || { tasks: [], fields: [] };
      this.editor.sel = additive
        ? { tasks: [...new Set([...sel.tasks, ...tasks])], fields: [...new Set([...sel.fields, ...fields])] }
        : { tasks: [...tasks], fields: [...fields] };
      this.renderEditor();
    },
    /** 選好的存成模板 */
    wfSaveSelection() {
      if (!this._selCount()) { UI.toast('先選要存的步驟或欄位', 'warn'); return null; }
      return this.saveAsTemplate(null, this.editor.sel);
    },
    /** 🗑 方塊右上角：刪除這一個步驟（kind='task'，a=階段、b=第幾個）或欄位（kind='field'，a=第幾個） */
    wfDeleteBlock(kind, a, b = null) {
      const d = this.editor.draft;
      const obj = kind === 'task' ? d?.stages?.[a]?.tasks[b] : d?.fields?.[a];
      if (obj) this._deleteBlocks([obj]);
    },
    /** 刪除選好的（選取列的 🗑、鍵盤 Delete） */
    wfDeleteSel() {
      if (!this._selCount()) { UI.toast('先選要刪除的步驟或欄位', 'warn'); return; }
      const d = this.editor.draft;
      const { tasks, fields } = this.editor.sel;
      this._deleteBlocks([
        ...d.stages.flatMap((st) => st.tasks.filter((t) => tasks.includes(t.id))),
        ...d.fields.filter((f) => fields.includes(f.key)),
      ]);
    },
    /**
     * 刪除方塊（步驟、欄位）；可以按「↩ 復原」
     * - 一個階段的步驟刪光了，那一欄也拿掉
     * - 刪掉的欄位、步驟如果被庫存連動、數量管控、摘要用到 → 那邊改成還沒設定（方塊會標 ⚠），不會指到不存在的東西
     * @param {object[]} objs 草稿裡的步驟、欄位物件
     */
    _deleteBlocks(objs) {
      if (this.state.view !== 'workflow-edit' || !objs.length) return;
      const d = this.editor.draft;
      const before = JSON.parse(JSON.stringify(d));
      const drop = new Set(objs);
      const gone = { tasks: [], fields: [] };
      d.stages.forEach((st) => {
        st.tasks = st.tasks.filter((t) => {
          if (!drop.has(t)) return true;
          gone.tasks.push(t);
          return false;
        });
      });
      d.stages = d.stages.filter((st) => st.tasks.length);
      d.fields = (d.fields || []).filter((f) => {
        if (!drop.has(f)) return true;
        gone.fields.push(f);
        return false;
      });
      if (!gone.tasks.length && !gone.fields.length) return;
      dropDanglingRefs(d);
      const sel = this.editor.sel;
      if (sel) {
        sel.tasks = sel.tasks.filter((id) => !gone.tasks.some((t) => t.id === id));
        sel.fields = sel.fields.filter((k) => !gone.fields.some((f) => f.key === k));
      }
      if (this.editor.block) { // 方塊視窗裡刪除 → 從別的方塊打開的就回到那裡，不然關掉視窗
        const back = this._blockBack();
        this.editor.block = back;
        if (back) this._showBlock();
        else { this.editor.blockStack = []; UI.closeModal(); }
      }
      this.renderEditor();
      const one = gone.tasks.length + gone.fields.length === 1 ? (gone.tasks[0] || gone.fields[0]) : null;
      const what = one
        ? `${gone.tasks.length ? '步驟' : '欄位'}「${one.label || '未命名'}」`
        : ` ${[gone.tasks.length ? `${gone.tasks.length} 個步驟` : '', gone.fields.length ? `${gone.fields.length} 個欄位` : ''].filter(Boolean).join('、')}`;
      this._draftUndoToast(before, `🗑 已刪除${what}`);
    },
    /** 拖的是選好的其中一個 → 選好的全部；不然只有拖的那一個 */
    _dragPick(d) {
      const sel = this.editor.sel || { tasks: [], fields: [] };
      const id = d.from === 'task' ? this.editor.draft.stages[d.si]?.tasks[d.ti]?.id : null;
      const inSel = d.from === 'multi' || (id && sel.tasks.includes(id)) || (d.from === 'fields' && sel.fields.includes(d.keys[0]));
      return inSel ? sel : d.from === 'task' ? { tasks: [id].filter(Boolean), fields: [] } : { tasks: [], fields: d.keys };
    },
    /** 把方塊拖到 📐 模板：選好的（或拖的那一個）存成模板 */
    wfDropToTemplates(ev) {
      ev.preventDefault();
      const d = this._wfDrag;
      this._wfDrag = null;
      this.wfDragEnd();
      if (!d || !['task', 'multi', 'fields'].includes(d.from)) return null;
      return this.saveAsTemplate(null, this._dragPick(d));
    },

    /* ---------- 流程之間搬欄位、步驟 ---------- */
    wfFlowsToggle(open) { if (this.editor) this.editor.flowsOpen = !!open; },
    /** 模板或別的流程裡的一個步驟／欄位：{ name: 來源名稱, task?, field? } */
    _foreignItem(src, kind, id) {
      const s = this._tplSource(src);
      if (!s) return null;
      if (kind === 'field') {
        const f = (s.flow.fields || []).find((x) => x.key === id);
        return f ? { name: s.name, field: f } : null;
      }
      const t = (s.flow.stages || []).flatMap((st) => st.tasks || []).find((x) => x.id === id);
      return t ? { name: s.name, task: t } : null;
    },
    /** 複製進來的欄位：代碼撞到就換新的 */
    _copyField(f) {
      const c = JSON.parse(JSON.stringify(f));
      delete c.auto_options;
      if (this.editor.draft.fields.some((x) => x.key === c.key)) c.key = newFieldKey();
      return c;
    },
    _copyTask(t) { return { ...JSON.parse(JSON.stringify(t)), id: newId('t') }; },
    /** 從模板或別的流程拖一個步驟／欄位出來 */
    wfForeignDragStart(ev, src, kind, id) {
      this._wfDrag = { from: 'foreign', kind, src, id };
      ev.dataTransfer.effectAllowed = 'copy';
      ev.dataTransfer.setData('text/plain', `${kind}:${id}`);
    },
    /** 點一下：加到最後（欄位加在表單最後；步驟變成最後一個階段）；手機的模板視窗開著就留著，可以繼續加 */
    wfForeignAdd(src, kind, id) {
      if (this.state.view !== 'workflow-edit') return;
      const it = this._foreignItem(src, kind, id);
      if (!it) return;
      const draft = this.editor.draft;
      const before = JSON.parse(JSON.stringify(draft));
      if (it.field) draft.fields.push(this._copyField(it.field));
      else draft.stages.push({ tasks: [this._copyTask(it.task)] });
      this.renderEditor();
      this._draftUndoToast(before, `已加入「${it.name}」的${it.field ? '欄位' : '步驟'}「${(it.field || it.task).label || ''}」`);
    },
    /** 把現在流程裡的方塊拖到「現有的流程」卡片上：加進那個流程 */
    wfDropToFlow(ev, wfId) {
      ev.preventDefault();
      ev.stopPropagation(); // 不要再算成「拖到模板」
      const d = this._wfDrag;
      this._wfDrag = null;
      this.wfDragEnd();
      if (!d || !['task', 'multi', 'fields'].includes(d.from)) return null;
      return this._addToFlow(wfId, this._dragPick(d));
    },
    /** 手機：選好的 → 選要加到哪個流程 */
    wfPickFlowFor() {
      if (!this._selCount()) { UI.toast('先選要加過去的步驟或欄位', 'warn'); return; }
      const part = templateFromSelection(this.editor.draft, this.editor.sel);
      const what = [part.counts.tasks ? `${part.counts.tasks} 個步驟` : '', part.counts.fields ? `${part.counts.fields} 個欄位` : ''].filter(Boolean).join('、');
      UI.openModal(flowPickForm({ flows: this.workflows.filter((w) => w.id !== this.editor.draft.id), what }), { label: '加到別的流程' });
    },
    wfAddSelTo(wfId) {
      UI.closeModal();
      return this._addToFlow(wfId, this.editor.sel);
    },
    /**
     * 選好的步驟、欄位加進別的流程（直接存成那個流程的新版本，之後送出的單才會用到）
     * 同代碼同類型、或同名稱同類型的欄位不重複加；可以按「↩ 復原」
     */
    async _addToFlow(wfId, pick) {
      const target = this.findWorkflow(wfId);
      if (!target || this.state.view !== 'workflow-edit' || !pick) return;
      const part = templateFromSelection(this.editor.draft, pick);
      if (!part.counts.tasks && !part.counts.fields) return;
      const { draft: next, added } = insertTemplate(toDraft(target), { name: '', flow: part.flow }, null, { makeId: () => newId('t'), makeKey: newFieldKey });
      if (!added.tasks && !added.fields) { UI.toast(`「${target.name}」已經有這些欄位了`, 'warn'); return; }
      const what = [added.tasks ? `${added.tasks} 個步驟` : '', added.fields ? `${added.fields} 個欄位` : ''].filter(Boolean).join('、');
      const inv = next.inventory?.enabled && !target.inventory?.enabled;
      if (!confirm(`把 ${what}加到「${target.name}」？\n\n欄位加在表單最後，步驟加在流程最後${inv ? '，也會開啟庫存連動' : ''}。\n「${target.name}」會存成新的版本，之後送出的單才會用到；加錯可以按「↩ 復原」。`)) return;
      await this.run(async () => {
        const { people, ...plain } = next;
        const saved = await ds.workflows.save(plain, { asDraft: !!target.incomplete?.length });
        this.workflows = await ds.workflows.list();
        if (this.state.view === 'workflow-edit') this.renderEditor();
        UI.toast(`📤 已把 ${what}加到「${saved.name}」（第 ${saved.version} 版）`, 'success', {
          duration: 10000, action: { label: '↩ 復原', onClick: () => this._restoreFlow(target) },
        });
      });
    },
    /** 復原別的流程（存回加之前的內容，成為再下一版） */
    async _restoreFlow(old) {
      await this.run(async () => {
        const { people, ...plain } = toDraft(old);
        await ds.workflows.save(plain, { asDraft: !!old.incomplete?.length });
        this.workflows = await ds.workflows.list();
        if (this.state.view === 'workflow-edit') this.renderEditor();
        UI.toast(`↩ 已復原「${old.name}」`, 'success');
      });
    },
    /**
     * 💾 存成模板：編輯中的流程，或流程清單上的某個流程（wfId）
     * @param {{ tasks: string[], fields: string[] }|null} pick 只存這幾個步驟、欄位（選好的、拖到模板的）
     */
    async saveAsTemplate(wfId = null, pick = null) {
      const inEditor = !wfId && this.state.view === 'workflow-edit';
      const src = wfId ? this.findWorkflow(wfId) : (inEditor ? this.editor.draft : null);
      if (!src) return;
      const part = inEditor && pick ? templateFromSelection(src, pick) : null;
      if (part && !part.counts.tasks && !part.counts.fields) {
        UI.toast('先選要存的步驟或欄位', 'warn');
        return;
      }
      await this.run(async () => {
        await this._loadTemplates();
        this._tplSave = { flow: part ? part.flow : templateFromFlow(src), fromList: !!wfId, part: !!part };
        UI.openModal(saveTemplateForm({ name: part ? '' : src.name || '', icon: src.icon || '📐', mine: this.templates.filter((t) => !t.builtIn), part }), { label: '存成模板' });
      });
    },
    async submitSaveTemplate(form) {
      const f = form.elements;
      const overwrite = f.saveAs?.value === 'overwrite' ? f.overwrite.value : '';
      const old = overwrite ? this.templates.find((t) => t.id === overwrite) : null;
      if (overwrite && !confirm(`用現在的內容覆蓋模板「${old?.name || ''}」？（名稱、說明不變）`)) return;
      await this.run(async () => {
        const { flow, fromList, part } = this._tplSave || {};
        const saved = await ds.workflowTemplates.save(overwrite
          ? { id: overwrite, flow }
          : { name: f.name.value, icon: f.icon.value, desc: f.desc.value, flow });
        UI.closeModal();
        await this._loadTemplates();
        if (this.state.view === 'workflow-edit') {
          if (part) this.editor.sel = null; // 存好了：取消選取
          this.renderEditor();
        }
        UI.toast(`💾 已${overwrite ? '更新' : '存成'}模板「${saved.name}」${part ? '（選好的部分）' : ''}`, 'success', fromList
          ? { duration: 9000, action: { label: '＋ 用它新增流程', onClick: () => this.newFromTemplate(saved.id) } }
          : undefined);
      });
    },
    /** 從模板新增流程（存成模板後的訊息上用） */
    async newFromTemplate(tplId) {
      await this.openWorkflowEditor();
      if (this.state.view === 'workflow-edit' && !this.editor.draft.id) this.wfUseTemplate(`tpl:${tplId}`);
    },
    editTemplate(id) {
      const tpl = (this.templates || []).find((t) => t.id === id && !t.builtIn);
      if (!tpl) return;
      UI.openModal(editTemplateForm(tpl), { label: '修改模板' });
    },
    async submitEditTemplate(form, id) {
      const f = form.elements;
      await this.run(async () => {
        const saved = await ds.workflowTemplates.save({ id, name: f.name.value, icon: f.icon.value, desc: f.desc.value });
        UI.closeModal();
        await this._loadTemplates();
        if (this.state.view === 'workflow-edit') this.renderEditor();
        UI.toast(`✅ 已修改模板「${saved.name}」`, 'success');
      });
    },

    /** 步驟併到前／後一個階段（和那一欄同時進行）；原本的階段空了就移除 */
    wfTaskShift(si, ti, dir) {
      const stages = this.editor.draft.stages;
      const to = si + dir;
      if (!stages[si]?.tasks[ti] || !stages[to]) return;
      const [task] = stages[si].tasks.splice(ti, 1);
      stages[to].tasks.push(task);
      if (!stages[si].tasks.length) stages.splice(si, 1);
      this._wfReopen(task);
    },
    /** 步驟拆成自己一個階段（放在原本那一欄的後面） */
    wfTaskSplit(si, ti) {
      const stages = this.editor.draft.stages;
      if (!stages[si] || stages[si].tasks.length < 2) return;
      const [task] = stages[si].tasks.splice(ti, 1);
      stages.splice(si + 1, 0, { tasks: [task] });
      this._wfReopen(task);
    },
    /** 移動後：畫面重繪，設定視窗跟著那個步驟的新位置 */
    _wfReopen(task) {
      const stages = this.editor.draft.stages;
      const si = stages.findIndex((s) => s.tasks.includes(task));
      this.editor.block = { kind: 'task', a: si, b: stages[si].tasks.indexOf(task) };
      this.renderEditor();
    },

    _wfOpenTask(task) {
      const stages = this.editor.draft.stages;
      const si = stages.findIndex((s) => s.tasks.includes(task));
      if (si >= 0) this.wfOpenBlock('task', si, stages[si].tasks.indexOf(task));
    },

    /** 更新草稿；rerender = true 時重繪編輯器（結構改變時才需要） */
    wfSet(path, value, rerender = false) {
      const d = this.editor.draft;
      const oldItem = d.inventory?.item_field;
      // 欄位改名：通知文字裡的 {舊名稱} 跟著改（兩個都有名字才改，避免打到一半清空）
      const renamed = /^fields\.(\d+)\.label$/.exec(path);
      if (renamed) {
        const was = String(d.fields?.[Number(renamed[1])]?.label || '').trim();
        const now = String(value || '').trim();
        if (was && now && was !== now && !d.fields.some((f, i) => i !== Number(renamed[1]) && String(f.label || '').trim() === was)) {
          (d.stages || []).forEach((st) => st.tasks.forEach((t) => NOTIFY_TEXT_KEYS.forEach((k) => {
            if (t[k]) t[k] = t[k].split(`{${was}}`).join(`{${now}}`);
          })));
        }
      }
      setPath(d, path, value);
      // 領用預設開數量管控（沒替單位設上限就是不限）；品項欄位跟著庫存連動
      if (path === 'inventory.direction' && value === 'in' && d.quota) d.quota.enabled = false; // 🛒 補貨不算單位額度
      if (path === 'inventory.enabled' && value && d.quota && !d.quota.enabled && d.inventory.direction !== 'in') {
        d.quota.enabled = true;
        d.quota.item_field = d.quota.item_field || d.inventory.item_field || '';
        addQuotaGate(d); // 流程圖上畫出「超過單位上限 → 超量審核」
      }
      if (path === 'inventory.item_field' && d.quota && (!d.quota.item_field || d.quota.item_field === oldItem)) d.quota.item_field = value;
      if (path.endsWith('.register_id')) { const o = getPath(d, path.slice(0, -'.register_id'.length)); if (o) { o.register_map = {}; if (!value && path === 'archive.register_id') delete o.register_id; } } // 換登記表：欄位對應重來（照名稱自動）
      if (rerender) this.renderEditor();
    },

    wfToggle(path, item, on) {
      const list = getPath(this.editor.draft, path);
      const i = list.indexOf(item);
      if (on && i < 0) list.push(item);
      if (!on && i >= 0) list.splice(i, 1);
    },

    /** 儲存流程時一併發布公告的設定（不重繪） */
    wfAnnounce(key, value, rerender = false) {
      this.editor.announce = { ...this.editor.announce, [key]: value };
      if (rerender) this.renderEditor();
    },
    /** 「④ 其他（需要時再開）」右邊的開關：直接開／關；開了要設定的（數量管控、庫存連動）順便打開設定 */
    wfQuickToggle(kind, on) {
      if (kind === 'announce') return this.wfAnnounce('enabled', on, true);
      if (kind === 'conflict') { this.cfToggle('wf', on); if (on) this.wfOpenBlock(kind); return; }
      if (kind === 'quota') { this.wfQuotaOn(on); if (on) this.wfOpenBlock(kind); return; }
      this.wfSet(`${kind}.enabled`, on, true);
      if (on) this.wfOpenBlock(kind);
    },

    wfOptions(index, text) {
      this.editor.draft.fields[index].options = text.split('\n').map((s) => s.trim()).filter(Boolean);
    },
    /* ---------- ⏱️ 時間規則（流程 ns='wf'、登記表 ns='reg' 共用，見 conflict-settings.js） ---------- */
    _cfDraft(ns) { return ns === 'reg' ? this._rg?.draft || null : this.editor?.draft || null; },
    /** 🔗 不能跟別的表撞：可以選的登記表、流程（不含自己；沒開時間規則的列出來但不能選） */
    _cfSources(ns) {
      const self = ns === 'reg' ? `reg:${this._rg?.draft?.id || ''}` : `wf:${this.editor?.draft?.id || ''}`;
      const regs = (ns === 'reg' ? this._reg?.list : this.editor?.registers) || [];
      return [
        ...regs.map((r) => ({ value: `reg:${r.id}`, label: r.name, icon: r.icon || '📒', on: conflictOn(r.conflict) })),
        ...(this.workflows || []).map((w) => ({ value: `wf:${w.id}`, label: w.name, icon: w.icon || '📝', on: conflictOn(w.conflict) })),
      ].filter((x) => x.value !== self);
    },
    /** 🔗 規則比的那個表叫什麼（知道的才寫；不知道＝「別的表」） */
    _srcName(src) {
      const [kind, id] = String(src || '').split(':');
      const list = kind === 'wf' ? this.workflows : [...(this._reg?.list || []), ...(this.editor?.registers || [])];
      return (list || []).find((x) => x.id === id)?.name || '';
    },
    /** ＋ 加規則 */
    cfRuleAdd(ns, type) {
      const d = this._cfDraft(ns);
      if (!d?.conflict || !RULE_TYPES[type]) return;
      if (ns === 'reg') this._rgPush();
      const rules = rulesOf(d.conflict);
      if (rules.length >= RULE_MAX) { UI.toast(`規則最多 ${RULE_MAX} 條`, 'warn'); return; }
      if (type === 'overlap' && rules.some((r) => r.type === 'overlap')) { UI.toast('已經有「⏱️ 時間不能重疊」了：要讓會議室同時借好幾間，改它的「同一時間最多幾筆」', 'info'); return; }
      const r = newRule(type, rules);
      d.conflict.rules = [...rules, r];
      this._cfShow(ns);
      setTimeout(() => document.querySelector(`[data-cf-rule="${r.id}"] input, [data-cf-rule="${r.id}"] select`)?.focus(), 30);
    },
    /** 改規則的數字、每天／每週／每月、擋下來／只提醒、跟哪個表比 */
    cfRule(ns, id, key, value) {
      const d = this._cfDraft(ns);
      if (!d?.conflict) return;
      if (ns === 'reg') this._rgPush();
      d.conflict.rules = rulesOf(d.conflict).map((r) => (r.id === id ? { ...r, [key]: value } : r));
      this._cfShow(ns);
    },
    /** ✕ 拿掉一條規則（↩ 復原放回原來的位置） */
    cfRuleDel(ns, id) {
      const d = this._cfDraft(ns);
      if (!d?.conflict) return;
      if (ns === 'reg') this._rgPush();
      const rules = rulesOf(d.conflict);
      const i = rules.findIndex((r) => r.id === id);
      if (i < 0) return;
      const gone = rules[i];
      d.conflict.rules = rules.filter((r) => r.id !== id);
      this._cfShow(ns);
      UI.toast(`✕ 已拿掉「${RULE_TYPES[gone.type]?.label || '規則'}」（${ns === 'wf' ? '儲存流程' : '儲存'}後才生效）`, 'info', {
        duration: 10000,
        action: { label: '↩ 復原', onClick: () => {
          const dd = this._cfDraft(ns);
          if (!dd?.conflict) return;
          const now = rulesOf(dd.conflict).filter((r) => r.id !== gone.id);
          now.splice(Math.min(i, now.length), 0, gone);
          dd.conflict.rules = now;
          this._cfShow(ns);
        } },
      });
    },
    _cfShow(ns) { if (ns === 'reg') this._rgShow(); else this.renderEditor(); },
    _cfExtra: (ns) => (ns === 'reg' ? ['@by'] : ['@applicant']),
    /** 打開：第一次先猜好（第一個日期、開始／結束時間、姓名或申請人）；關掉也留著設定 */
    cfToggle(ns, on) {
      const d = this._cfDraft(ns);
      if (!d) return;
      if (ns === 'reg') this._rgPush();
      const before = ns === 'wf' ? JSON.parse(JSON.stringify(d)) : null;
      const cur = d.conflict || {};
      const fields = (d.fields || []).filter((f) => !f.fill_at);
      d.conflict = on && !cur.date ? { ...guessConflict(fields, { extra: this._cfExtra(ns) }), enabled: true } : { date: '', end_date: '', start: '', end: '', same: [], ...cur, enabled: on };
      if (ns !== 'wf') { this._cfShow(ns); return; }
      // 流程：預設「時間不能重疊」＝申請後面「⏱️ 同一個人時間重疊 → 🚫 駁回」（流程圖上已經有時間規則就不加）；關掉＝拿掉流程圖上的時間規則
      const has = (d.stages || []).some((st) => leafRules(st.when).some((r) => isTimeRule(r.field)) || st.tasks.some((t) => leafRules(t.when).some((r) => isTimeRule(r.field))));
      if (on && !has) {
        d.stages.unshift({ when: [newTimeCond('overlap')], tasks: [defaultTask('REJECT')] });
        this._cfShow(ns);
        this._draftUndoToast(before, `🚫 申請後面加了「${timeCondText(newTimeCond('overlap'), scopeText(d.conflict, fields))} → 駁回」（預設；不要的話按 🗑）`);
        return;
      }
      const n = on ? 0 : this._stripConds((r) => isTimeRule(r.field));
      this._cfShow(ns);
      if (n) this._draftUndoToast(before, '🗓️ 關掉時間・排班表，也拿掉流程圖上的時間規則');
    },
    cfSet(ns, key, value) {
      const d = this._cfDraft(ns);
      if (!d?.conflict) return;
      if (ns === 'reg') this._rgPush();
      d.conflict[key] = value;
      if (key === 'start' && !value) d.conflict.end = ''; // 整天：不用結束時間
      if (key === 'date' && d.conflict.end_date === value) d.conflict.end_date = '';
      this._cfShow(ns);
    },
    cfSame(ns, key, on) {
      const d = this._cfDraft(ns);
      if (!d?.conflict) return;
      if (ns === 'reg') this._rgPush();
      const list = (d.conflict.same || []).filter((k) => k !== key);
      d.conflict.same = on ? [...list, key] : list;
      this._cfShow(ns);
    },
    /** 還沒有日期／時間欄位：直接加，順便選上 */
    cfAddField(ns, type) {
      const d = this._cfDraft(ns);
      if (!d?.conflict) return;
      if (ns === 'reg') this._rgPush();
      const name = (base) => { let l = base; for (let n = 2; d.fields.some((f) => f.label === l); n++) l = `${base}${n}`; return l; };
      const make = (t, label) => (ns === 'reg'
        ? { key: nextFieldKey(d.fields), label: name(label), type: t, required: true }
        : { ...defaultField(t), label: name(label), required: true });
      if (type === 'date') {
        const f = make('date', '日期');
        d.fields.push(f);
        d.conflict.date = f.key;
      } else {
        const a = make('time', '開始時間');
        d.fields.push(a);
        const b = make('time', '結束時間');
        d.fields.push(b);
        Object.assign(d.conflict, { start: a.key, end: b.key });
      }
      this._cfShow(ns);
      UI.toast(type === 'date' ? '📅 已加「日期」欄位，並選為「哪一天」' : '🕒 已加「開始時間」「結束時間」欄位', 'success');
    },
    /* ---------- 🔽 下拉選單的選項（流程 ns='wf'、登記表 ns='reg' 共用，見 options-editor.js） ---------- */
    _optField(ns, i) {
      if (ns === 'reg') return this._rg?.draft.fields[i] || null;
      return this.editor?.draft?.fields?.[i] || null;
    },
    _optLimits(ns) { return ns === 'reg' ? { max: REG_LIMITS.options, len: REG_LIMITS.option } : { max: 200, len: 30 }; },
    /** 改了選項：重畫，游標回到「打選項」的框（可以接著打下一個） */
    _optDone(ns, i) {
      if (ns === 'reg') this._rgShow(); else this.renderEditor();
      setTimeout(() => document.getElementById(`opt-${ns}-${i}-new`)?.focus(), 0);
    },
    /** 加選項（一次打好幾個也拆開）：重複的不加、太長的截掉 */
    optAdd(ns, i, el, text = el?.value) {
      const f = this._optField(ns, i);
      if (!f || !el) return;
      const add = splitOptions(text);
      if (!add.length) { el.focus(); return; }
      const { max, len } = this._optLimits(ns);
      if (ns === 'reg') this._rgPush();
      const list = [...(f.options || [])];
      const long = add.filter((o) => o.length > len);
      add.forEach((o) => { const v = o.slice(0, len); if (!list.includes(v) && list.length < max) list.push(v); });
      f.options = list;
      el.value = '';
      this._optDone(ns, i);
      if (long.length) UI.toast(`每個選項最多 ${len} 字，「${long[0].slice(0, 12)}…」已經截短`, 'warn');
    },
    /** 一次貼好幾行：拆成好幾個選項（一行的照平常貼進框裡） */
    optPaste(ev, ns, i) {
      const text = ev.clipboardData?.getData('text') || '';
      if (splitOptions(text).length < 2) return;
      ev.preventDefault();
      this.optAdd(ns, i, ev.target, `${ev.target.value}\n${text}`); // 輸入框放不下換行：直接拿貼上的字拆
    },
    optRemove(ns, i, k) {
      const f = this._optField(ns, i);
      if (!f) return;
      if (ns === 'reg') this._rgPush();
      f.options = (f.options || []).filter((_, j) => j !== k);
      this._optDone(ns, i);
    },
    /** ✏️ 一次修改（一行一個）：整個換掉，可以排順序 */
    optBulk(ns, i, text) {
      const f = this._optField(ns, i);
      if (!f) return;
      const { max, len } = this._optLimits(ns);
      if (ns === 'reg') this._rgPush();
      f.options = [...new Set(splitOptions(text).map((o) => o.slice(0, len)))].slice(0, max);
      if (ns === 'reg') this._rgShow(); else this.renderEditor();
    },

    /* ---------- 🧮 計算欄位的公式 ---------- */
    wfCalcAdd(i, tok) {
      const f = this.editor.draft.fields[i];
      if (!f) return;
      f.formula = [...(f.formula || []), tok].slice(0, 40);
      this.renderEditor();
    },
    wfCalcNum(i) {
      const v = $(`#ff-${i}-cnum`)?.value.trim() || '';
      if (!/^\d+(\.\d+)?$/.test(v)) { UI.toast('請輸入數字（例如 1.05）', 'warn'); return; }
      this.wfCalcAdd(i, v);
    },
    wfCalcDel(i, ti) {
      const f = this.editor.draft.fields[i];
      if (!f) return;
      f.formula = (f.formula || []).filter((_, k) => k !== ti);
      this.renderEditor();
    },
    /** 前面還沒有數字欄位：一次加「數量」「單價」，公式設成 數量 × 單價 */
    wfCalcStarter(i) {
      const d = this.editor.draft;
      const f = d.fields[i];
      if (!f) return;
      const name = (base) => { let l = base; for (let n = 2; d.fields.some((x) => x.label === l); n++) l = `${base}${n}`; return l; };
      const qty = { ...defaultField('stepper'), label: name('數量'), min: 1, max: 999, default: 1 };
      const price = { ...defaultField('stepper'), label: name('單價'), min: 0, max: 999999, default: 0 };
      d.fields.splice(i, 0, qty, price);
      if (this.editor.block?.kind === 'field' && this.editor.block.a === i) this.editor.block.a = i + 2; // 開著的設定跟著這個欄位
      f.formula = [`{${qty.key}}`, '*', `{${price.key}}`];
      if (!f.suffix) f.suffix = '元';
      this.renderEditor();
      UI.toast(`🧮 已加「${qty.label}」「${price.label}」，「${f.label || '計算'}」＝${qty.label} × ${price.label}`, 'success');
    },
    wfFieldType(index, type) {
      const d = this.editor.draft;
      const old = d.fields[index];
      const itemOf = [d.inventory, d.quota].some((c) => c?.enabled && c.item_field === old.key);
      // 領用的品項一律可以選好幾樣：不能改回一張一樣的下拉選單
      if (itemOf && old.type === 'itemlist' && type === 'select') {
        UI.toast('領用的品項一律可以選好幾樣，每一樣各填數量', 'warn');
        this.renderEditor();
        return;
      }
      const next = { ...defaultField(type), key: old.key, label: old.label, required: old.required };
      if (ITEM_TYPES.includes(old.type) && ITEM_TYPES.includes(type)) next.options = old.options || [];
      d.fields[index] = next;
      this.renderEditor();
      if (ITEM_TYPES.includes(type) && !next.options.length) setTimeout(() => document.getElementById(`opt-wf-${index}-new`)?.focus(), 0); // 選了下拉選單：馬上打選項
    },

    wfAddField(type = 'textarea') {
      this.editor.draft.fields.push(defaultField(type));
      this.renderEditor();
    },

    /** 新增一個階段（含一個步驟） */
    wfAddStage(type) {
      this.editor.draft.stages.push({ tasks: [defaultTask(type)] });
      this.renderEditor();
    },

    /** 🧩 開另一張單：選了業務 → 名稱一樣的欄位先對好 */
    wfSubflowPick(path, wfId) {
      const t = path.split('.').reduce((o, k) => o?.[k], this.editor.draft);
      if (!t) return;
      const w = (this.workflows || []).find((x) => x.id === wfId);
      t.workflow_id = wfId;
      t.field_map = w ? autoMapSubflow(this.editor.draft.fields || [], w.fields || []) : {};
      if (w && (!t.label || t.label === '開另一張單')) t.label = `開${w.name}`.slice(0, 20);
      this.renderEditor();
    },
    wfSubflowMap(path, key, from) {
      const t = path.split('.').reduce((o, k) => o?.[k], this.editor.draft);
      if (!t) return;
      t.field_map = { ...(t.field_map || {}) };
      if (from) t.field_map[key] = from; else delete t.field_map[key];
      this.renderEditor();
    },
    /** 📅 定時收單：多久收一次；換了就給一個合理的日子（每週＝週二、每月＝1 號） */
    wfBatchPer(path, per) {
      const t = getPath(this.editor.draft, path);
      if (!t) return;
      const was = t.schedule || {};
      t.schedule = { per, time: was.time || DEFAULT_BATCH_SCHEDULE.time };
      if (per === 'week') t.schedule.day = was.per === 'week' ? was.day : DEFAULT_BATCH_SCHEDULE.day;
      if (per === 'month') t.schedule.day = was.per === 'month' ? was.day : 1;
      this.renderEditor();
    },
    /** 📅 收單後面接「📣 通知申請人來領」（日期用變數，收單那天換成真的） */
    wfBatchPickup(si) {
      const d = this.editor.draft;
      const b = d.stages?.[si]?.tasks?.find((x) => x.type === 'BATCH');
      if (!b) return;
      const task = { ...defaultTask('NOTIFY'), label: '通知來領', targets: ['applicant'], notify_text: `已收單，請於${pickupVar(b.schedule)} 14:00 到倉庫領取` };
      d.stages.splice(si + 1, 0, { tasks: [task] });
      this.renderEditor();
      this._wfOpenTask(task);
      UI.toast('📣 已在後面接「通知來領」：時間、地點可以再改', 'success');
    },
    /** 🤝 同時的步驟要幾個完成才往下（0＝全部） */
    wfStageNeed(si, v) {
      const st = this.editor.draft?.stages?.[si];
      if (!st) return;
      const n = Number(v) || 0;
      if (n) st.need = n; else delete st.need;
      this.renderEditor();
    },
    /** 在某階段加入同時進行的步驟 */
    wfAddTask(stageIndex, type) {
      this.editor.draft.stages[stageIndex].tasks.push(defaultTask(type));
      this.renderEditor();
    },

    /** 刪除步驟；階段空了就一併刪除 */
    wfRemoveTask(stageIndex, taskIndex) {
      this.wfDeleteBlock('task', stageIndex, taskIndex);
    },

    /** 加入人員 / 職稱 / 申請人（從下拉選單） */
    /** 流程編輯器「依單位與層級」的「＋ 加入」 */
    wfAddOrgSlot(path) {
      const pick = readOrgPick(`op-${path.replace(/\./g, '-')}`);
      if (!pick) { UI.toast('請選擇單位或層級', 'warn'); return; }
      this.wfAddSlot(path, orgSlot(pick.unitId, pick.rankId));
    },

    /** 勾選器裡單位的勾選框（整個單位／職稱／人）：上面勾了下面跟著，改了下面就拆開（ui/access-tree.js） */
    apChange(el) { changeAccessNode(el); },

    /** 勾選器（倉庫、資料權限）的「依單位與層級」：加一個勾好的選項 */
    pickerAddOrg(name) {
      const pick = readOrgPick(`${name}-op`);
      if (!pick) { UI.toast('請選擇單位或層級', 'warn'); return; }
      const slot = orgSlot(pick.unitId, pick.rankId);
      if (slot === EVERYONE) return;
      // 已經有這個勾選框（例如「整個一堂」放在一堂底下）→ 直接勾起來
      const same = document.querySelector(`[data-picker="${CSS.escape(name)}"][value="${CSS.escape(slot)}"]`);
      if (same) {
        if (same.dataset.apNode) setAccessNode(same, true); else same.checked = true;
        const grp = same.closest('details'); if (grp) grp.open = true; // 收起來的單位打開給他看
        same.closest('label')?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const box = document.getElementById(`${name}-org-list`);
      if (!box) return;
      box.insertAdjacentHTML('beforeend', `<label class="flex items-center gap-3 min-h-[44px] px-2 rounded-lg hover:bg-slate-50 cursor-pointer">
        <input type="checkbox" class="w-6 h-6 accent-blue-700 shrink-0" data-picker="${esc(name)}" value="${esc(slot)}" checked>
        <span>${esc(slotLabel(slot, orgNames(this.org)))}</span></label>`);
      if (name === 'wf-start') this.wfStartSync();
    },

    wfAddSlot(path, slot) {
      if (!slot) return;
      const list = getPath(this.editor.draft, path);
      if (!list.includes(slot)) list.push(slot);
      this.renderEditor();
    },

    wfStartEveryone(on) {
      this.editor.draft.start_by = on ? [EVERYONE] : [];
      this.renderEditor();
    },
    /** 流程設定的「誰可以申請」（跟 🔐 資料權限同一個勾選器）：勾了就記到草稿，上面的小標籤跟著更新 */
    wfStartSync() {
      if (!this.editor?.draft || !document.querySelector('[data-picker="wf-start"]')) return;
      this.editor.draft.start_by = this._readPicker('wf-start');
      const chips = $('#wf-start-chips');
      if (chips) chips.innerHTML = slotChips(this.editor.draft.start_by, { ...namesOf(this.editor.users), ...orgNames(this.org) }, '（只有系統管理員）');
    },

    /** 清單內移動（欄位、階段、依序審核人） */
    wfMove(path, index, delta) {
      if (path === 'stages') return this._wfMoveGroup(index, delta);
      const list = getPath(this.editor.draft, path);
      const j = index + delta;
      if (j < 0 || j >= list.length) return;
      [list[index], list[j]] = [list[j], list[index]];
      this.renderEditor();
    },

    /** 階段往前／後：有條件的階段連同後面「否則」的路一起搬（跳過整組） */
    _wfMoveGroup(index, delta) {
      const stages = this.editor.draft.stages;
      const groups = stageGroups(stages);
      const gi = groups.findIndex((g) => g.includes(index));
      const gj = gi + delta;
      if (gi < 0 || gj < 0 || gj >= groups.length) return;
      const blocks = groups.map((g) => g.map((si) => stages[si]));
      [blocks[gi], blocks[gj]] = [blocks[gj], blocks[gi]];
      this.editor.draft.stages = blocks.flat();
      this.renderEditor();
    },

    /* ---------- ↪「否則」：有條件的箭頭不符合時怎麼走 ---------- */
    /** 第 si 個階段（有條件）不符合時：加一個「否則」的階段，放這一步 */
    wfElseAdd(si, type) {
      const stages = this.editor.draft.stages;
      if (!stages[si]) return;
      delete stages[si].else;
      const task = defaultTask(type);
      stages.splice(si + 1, 0, { otherwise: true, tasks: [task] });
      this.renderEditor();
      this._wfOpenTask(task);
    },
    /** 不符合時直接往下走（on = false：改回還沒決定） */
    wfElseSkip(si, on) {
      const st = this.editor.draft.stages[si];
      if (!st) return;
      if (on) st.else = 'skip'; else delete st.else;
      this.renderEditor();
    },
    /** 步驟拖到空的「否則」箭頭：變成「否則」那條路 */
    wfElseDrop(ev, si) {
      ev.preventDefault();
      ev.stopPropagation();
      const stages = this.editor.draft.stages;
      const head = stages[si];
      if (!head || !['palette', 'task', 'multi', 'foreign'].includes(this._wfDrag?.from)) { this.wfDragEnd(); return; }
      const before = JSON.parse(JSON.stringify(this.editor.draft));
      const after = stages.slice(si + 1);
      const got = this._wfTakeTasks(this._wfCopy(ev));
      if (!got) return;
      this._wfDropEmpty();
      const now = this.editor.draft.stages;
      if (!now.includes(head)) { // 把有條件的那一步整個拖進自己的「否則」：不動
        this.editor.draft = before;
        this.renderEditor();
        UI.toast('有條件的那一步不能拖到自己的「否則」', 'warn');
        return;
      }
      const anchor = after.find((st) => now.includes(st));
      delete head.else;
      const tasks = got.groups.flat();
      tasks.forEach((t) => { delete t.when; delete t.otherwise; });
      now.splice(anchor ? now.indexOf(anchor) : now.length, 0, { otherwise: true, tasks });
      this.renderEditor();
      if (got.fresh) this._wfOpenTask(got.groups[0][0]);
    },
    /** 同一階段的分岔都不符合時：加「否則」的步驟 */
    wfBranchElseAdd(si, type) {
      const st = this.editor.draft.stages[si];
      if (!st) return;
      delete st.branch_else;
      const task = { ...defaultTask(type), otherwise: true };
      st.tasks.push(task);
      this.renderEditor();
      this._wfOpenTask(task);
    },
    wfBranchElseSkip(si, on) {
      const st = this.editor.draft.stages[si];
      if (!st) return;
      if (on) st.branch_else = 'skip'; else delete st.branch_else;
      this.renderEditor();
    },
    /** 「否則」的步驟改成一定會做（on = false）／改成「否則」 */
    wfTaskOtherwise(si, ti, on) {
      const t = this.editor.draft.stages[si]?.tasks[ti];
      if (!t) return;
      const before = JSON.parse(JSON.stringify(this.editor.draft));
      if (on) { t.otherwise = true; delete t.when; } else delete t.otherwise;
      this.renderEditor();
      if (!on) this._draftUndoToast(before, `「${t.label || '未命名'}」改成一定會做`);
    },

    wfRemove(path, index) {
      if (path === 'fields') { this.wfDeleteBlock('field', index); return; } // 欄位：和方塊上的 🗑 一樣（可以復原）
      getPath(this.editor.draft, path).splice(index, 1);
      this.renderEditor();
    },

    wfCancel() {
      if (!confirm('放棄這次的修改？')) return;
      this.editor = { draft: null, users: [], errors: [], archives: [] };
      this.state.view = 'settings';
      this.render();
    },

    /** @param {boolean} asDraft 先存草稿：還沒設定完也可以存，但不會上線 */
    async wfSave(asDraft = false) {
      const { draft, users } = this.editor;
      const existing = draft.id ? this.findWorkflow(draft.id) : null;
      const check = validateWorkflow(draft, {
        others: this.workflows.filter((w) => w.id !== draft.id),
        userIds: users.map((u) => u.id),
        existing,
        archiveTargetIds: [
          ...this.archives.filter((t) => t.active).map((t) => t.id),
          ...(existing?.archive?.target_id ? [existing.archive.target_id] : []),
        ],
      });
      const showErrors = (list) => {
        this.editor.errors = list;
        this.renderEditor();
        window.scrollTo({ top: 0 });
        UI.toast('⚠ 流程設定有誤，請看上方說明', 'error');
      };
      if (!check.ok && !asDraft) return showErrors(check.errors);
      try {
        const saved = await ds.workflows.save({ ...draft, id: draft.id || undefined }, { announce: asDraft ? null : this.editor.announce, asDraft });
        if (this.editor.announce?.enabled && saved.active && !asDraft) UI.toast('📢 已在首頁發布公告', 'success');
        UI.toast(asDraft
          ? `📝 已存成草稿「${saved.name}」${saved.incomplete?.length ? `（還有 ${saved.incomplete.length} 個地方沒設定，不會上線）` : '（尚未上線）'}`
          : `✅ 已儲存流程「${saved.name}」（第 ${saved.version} 版）`, 'success');
        this.editor = { draft: null, users: [], errors: [], archives: [] };
        this.state.view = 'settings';
        this._wfJustSaved = saved.id;
        await this.render();
      } catch (err) {
        if (err?.status === 422) showErrors(err.details?.list || [err.message]);
        else this.handleError(err);
      }
    },

    async toggleWorkflowActive(id) {
      const wf = this.findWorkflow(id);
      if (!wf) return;
      if (!wf.active && wf.incomplete?.length) {
        // 草稿還沒設定完：直接打開，補完再上線
        UI.toast(`📝「${wf.name}」還有 ${wf.incomplete.length} 個地方沒設定好，先補完再上線`, 'warn');
        await this.openWorkflowEditor(id);
        return;
      }
      if (wf.active && !confirm(`停用「${wf.name}」？停用後不能再發起新申請，進行中的單據不受影響。`)) return;
      await this.run(async () => {
        await ds.workflows.save({ ...wf, active: !wf.active });
        UI.toast(`「${wf.name}」已${wf.active ? '停用' : '啟用'}`, 'success');
        await this._render();
      });
    },

    /* ================= 資料庫管理 ================= */
    dbTab(tab) {
      this.state.db.tab = tab;
      this.render();
    },

    dbBrowse(table) {
      this.state.db = { ...this.state.db, tab: 'browse', table, keyword: '', sort: '', dir: 'desc', page: 1 };
      this.closeDetail();
      this.state.view = 'database';
      this.render();
      window.scrollTo({ top: 0 });
    },

    dbQuery(extra = {}) {
      const d = this.state.db;
      return { keyword: d.keyword, sort: d.sort, dir: d.dir, page: d.page, pageSize: 20, ...extra };
    },

    /** 重新查詢資料表並更新畫面（保留搜尋框游標） */
    async renderDbBrowse() {
      const seq = ++this._dbSeq;
      const result = await ds.data.browse(this.state.db.table, this.dbQuery());
      const box = $('#db-browse');
      if (seq !== this._dbSeq || !box) return;
      this.dbResult = result;
      const kw = $('#db-kw');
      const hadFocus = kw && document.activeElement === kw;
      const caret = kw?.selectionStart ?? 0;
      box.innerHTML = browseView({ table: this.state.db.table, query: this.state.db, result });
      if (hadFocus) { const el = $('#db-kw'); el.focus(); el.setSelectionRange(caret, caret); }
    },

    dbSearch(keyword) {
      this.state.db.keyword = keyword;
      this.state.db.page = 1;
      this._debounced(() => this.renderDbBrowse());
    },

    dbSort(key) {
      const d = this.state.db;
      d.dir = d.sort === key && d.dir === 'desc' ? 'asc' : 'desc';
      d.sort = key;
      d.page = 1;
      this.run(() => this.renderDbBrowse());
    },

    dbPage(page) {
      this.state.db.page = page;
      this.run(() => this.renderDbBrowse());
    },

    showJson(index) {
      const row = this.dbResult?.items[index];
      if (row) UI.openModal(jsonModal(`原始資料：${DB_TABLES[this.state.db.table].label}`, row), { label: '原始資料', wide: true });
    },

    async exportTable(format) {
      await this.run(async () => {
        const { table } = this.state.db;
        const def = DB_TABLES[table];
        const { items } = await ds.data.browse(table, this.dbQuery({ page: 1, pageSize: 0 }));
        const name = `${def.label}_${ymd(nowISO())}`;
        if (format === 'json') {
          UI.download(`${name}.json`, new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' }));
        } else {
          const rows = [def.columns.map((c) => c[1]), ...items.map((r) => def.columns.map(([k, , kind]) => (r[k] === undefined || r[k] === null || r[k] === '' ? '' : cellText(r[k], kind))))];
          UI.download(`${name}.csv`, new Blob([BOM + toCsv(rows)], { type: 'text/csv;charset=utf-8;' }));
        }
        UI.toast(`⬇ 已匯出 ${items.length} 筆`, 'success');
      });
    },

    async downloadBackup() {
      await this.run(async () => {
        const dump = await ds.data.backup();
        UI.download(`行政管理備份_${ymd(nowISO())}.json`, new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' }));
        UI.toast('⬇ 已下載備份檔（內含帳號資料，請妥善保管）', 'success', { duration: 6000 });
      });
    },

    async restoreBackup(input) {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      let dump;
      try { dump = JSON.parse(await file.text()); }
      catch { UI.toast('⚠ 檔案不是有效的備份檔（要選 .json：下載的備份檔、db.json 或 backups 裡的 db-….json）', 'error', { duration: 8000 }); return; }
      // 資料檔本身（db.json、自動備份）：換成備份的格式來數筆數；時間用檔案的修改時間
      let parsed = null;
      try { parsed = storeDump(dump); } catch (ex) { UI.toast(`⚠ ${ex.message}`, 'error'); return; }
      const when = dump?.exportedAt ? fmtTime(dump.exportedAt) : file.lastModified ? `${fmtTime(new Date(file.lastModified).toISOString())}（檔案修改時間）` : '未知';
      const tables = (parsed ? parsed.dump.tables : dump?.tables) || {};
      if (!parsed && dump?.app !== 'wfproto') { UI.toast('⚠ 這不是本系統的備份檔（要選：下載的備份檔、db.json 或 backups 裡的 db-….json）', 'error', { duration: 8000 }); return; }
      const count = (k) => (Array.isArray(tables[k]) ? tables[k].filter((x) => !x?.deleted).length : 0);
      // 危險動作：先看清楚是哪一份，再打字確認；後端會先自動備份目前的資料
      const typed = await UI.prompt({
        title: '⬆ 從備份檔還原',
        desc: `目前所有資料會被這份備份整份覆蓋。${config.DATA_SOURCE === 'api' ? '伺服器會先自動備份目前的資料。' : ''}`,
        notice: `<dl class="grid grid-cols-[auto_1fr] gap-x-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3">
            <dt class="font-semibold">檔案</dt><dd class="break-all">${esc(file.name)}</dd>
            <dt class="font-semibold">備份時間</dt><dd>${esc(when)}</dd>
            <dt class="font-semibold">內容</dt><dd>單據 ${count('records')} 筆、人員 ${count('users')} 位、庫存品項 ${count('items')} 項、倉庫 ${count('warehouses')} 個</dd>
          </dl>`,
        label: '確定要還原，請輸入「還原」', required: true, match: '還原', rows: 1,
        confirmText: '整份還原', confirmClass: 'bg-red-700 hover:bg-red-800 text-white',
      });
      if (typed === null) return;
      await this._afterRestore(() => ds.data.restore(dump));
    },

    /** ♻️ 用伺服器上的某一份自動備份還原（不用先下載） */
    async restoreAutoBackup(name) {
      const m = /^db-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(name);
      const typed = await UI.prompt({
        title: '♻️ 從自動備份還原',
        desc: '目前所有資料會被這份自動備份整份覆蓋（伺服器會先把現在的資料再備份一份，按錯還可以還原回來）。還原後大家都要重新登入。',
        notice: `<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3">備份時間：<b>${esc(m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : name)}</b><br><span class="text-sm break-all">${esc(name)}</span></p>`,
        label: '確定要還原，請輸入「還原」', required: true, match: '還原', rows: 1,
        confirmText: '整份還原', confirmClass: 'bg-red-700 hover:bg-red-800 text-white',
      });
      if (typed === null) return;
      await this._afterRestore(() => ds.data.restoreAutoBackup(name));
    },
    async _afterRestore(doRestore) {
      await this.run(async () => {
        await doRestore();
        this.notifier.reset();
        this.closeDetail();
        UI.toast('✓ 已從備份還原，請用備份裡的帳號密碼重新登入', 'success', { duration: 10000 });
        await this._render();
      });
    },

    async purgeNotifications() {
      const days = await UI.prompt({
        title: '清除舊的已讀通知', desc: '只刪除「已讀」且超過指定天數的通知，未讀的不會刪。',
        label: '刪除幾天以前的已讀通知（例如 90）', required: true, confirmText: '清除',
      });
      if (days === null) return;
      await this.run(async () => {
        const { removed } = await ds.data.purgeNotifications({ olderThanDays: Number(days) });
        UI.toast(`🧹 已清除 ${removed} 則通知`, 'success');
        await this._render();
      });
    },

    /**
     * @param {{ onSaved?: (t) => void, preset?: { kind?: string, location?: string } }} [opts]
     *   onSaved：從流程編輯器新增時，存好後自動選上；preset：🗄️ 歸檔設定在某個存放地點按「＋ 新增」
     */
    /** 預設的電子歸檔：要改成紙本、停用、刪除前問一下（確定了就解開，之後跟一般的歸檔目標一樣） */
    _builtinAsk(t, what) {
      const users = (this._as?.board?.workflows || []).filter((w) => w.targetId === t.id).map((w) => w.name);
      const names = users.length ? users : (this.workflows || []).filter((w) => w.archive?.target_id === t.id).map((w) => w.name);
      return `「${t.name}」是預設的歸檔目標：新增的申請業務會先歸到這裡${names.length ? `；現在歸在這裡的有：${names.join('、')}` : ''}。\n\n確定要${what}嗎？\n（確定之後就解開，跟一般的歸檔目標一樣，之後不會再問）`;
    },

    openArchiveTargetForm(id = null, { onSaved = null, preset = null } = {}) {
      const t = id ? this.archives.find((x) => x.id === id) : null;
      const locations = this._as?.board?.locations || [...new Set(this.archives.flatMap(placesOf))];
      UI.openModal(archiveTargetModal(t, { preset, locations, canToggle: !!t }), { label: t ? `編輯 ${t.name}` : '新增歸檔目標' });
      $('#at-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const show = (msg) => { const el = $('#at-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
        const locs = [...document.querySelectorAll('#at-locs input[name="at-loc"]')].map((el) => el.value);
        const input = {
          ...(t || {}), name: $('#at-name').value, location: locs[0] || '', locations: locs,
          kind: document.querySelector('input[name="at-kind"]:checked')?.value || t?.kind || 'paper',
          retention_years: $('#at-years').value, note: $('#at-note').value,
        };
        if (!t) input.code = $('#at-code').value;
        const check = validateArchiveTarget({ ...input, unlock: true }, { others: this.archives.filter((x) => x.id !== t?.id), existing: t });
        if (!check.ok) return show(check.errors[0]);
        // 預設的電子歸檔改成紙本：先問，確認了就解開
        if (t?.builtin && input.kind !== 'electronic') {
          if (!confirm(this._builtinAsk(t, `改成「電子＋紙本」，紙本放「${check.value.locations.join('」「')}」`))) return;
          input.unlock = true;
        }
        try {
          const saved = await ds.archives.save(input);
          UI.closeModal();
          UI.toast(`✅ 已儲存歸檔目標「${saved.name}」${onSaved ? '，已幫你選上' : ''}`, 'success');
          if (onSaved) onSaved(saved);
          await this.render();
        } catch (ex) {
          if (ex?.status === 401) return this.handleError(ex);
          show(ex.message);
        }
      });
    },

    /** 歸檔目標表單：再放一個紙本地點 */
    atAddLoc() {
      const box = $('#at-locs');
      if (!box) return;
      box.insertAdjacentHTML('beforeend', archiveLocRow('', box.children.length));
      box.lastElementChild.querySelector('input')?.focus();
    },

    async toggleArchiveTarget(id) {
      const t = this.archives.find((x) => x.id === id);
      if (!t) return;
      const unlock = !!t.builtin && t.active;
      if (t.active && !confirm(unlock ? this._builtinAsk(t, '停用（停用後新增的申請業務會改先歸到別的歸檔目標；已歸檔的單據不受影響）') : `停用「${t.name}」？停用後流程不能再選它，已歸檔的單據不受影響。`)) return;
      await this.run(async () => {
        await ds.archives.save({ ...t, active: !t.active, ...(unlock ? { unlock: true } : {}) });
        UI.toast(`「${t.name}」已${t.active ? '停用' : '啟用'}`, 'success');
        await this._render();
      });
    },

    /** 資料修正：修改表單內容、變更歸檔目標（會記錄在歷程） */
    async openAmend(recordId) {
      await this.run(async () => {
        const rec = await ds.records.get(recordId);
        UI.openModal(amendModal(rec, this.archives), { label: `修正 ${rec.id}`, wide: true });
        $('#amend-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const show = (msg) => { const el = $('#am-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
          const data = readFormInput(rec.snapshot, 'am');
          const { ok, errors } = validateFormData(rec.snapshot, data, { all: true });
          showFieldErrors(rec.snapshot, errors, 'am');
          if (!ok) return;
          const reason = $('#am-reason').value.trim();
          if (!reason) { show('請填寫修正原因'); $('#am-reason').focus(); return; }
          try {
            await ds.data.amendRecord(rec.id, { data, archiveTargetId: $('#am-archive')?.value || undefined, reason });
            UI.closeModal();
            UI.toast(`✏️ 已修正 ${rec.id}，並記錄在歷程`, 'success');
            await this._render();
          } catch (ex) {
            if (ex?.status === 401) return this.handleError(ex);
            if (ex?.details && !ex.details.list) showFieldErrors(rec.snapshot, ex.details, 'am');
            show(ex.message);
          }
        });
      });
    },

    /* ================= 申請頁（前台） ================= */
    /** 重畫申請頁；若正在搜尋框打字，保留游標 */
    renderApply() {
      const q = $('#apply-q');
      const hadFocus = q && document.activeElement === q;
      const caret = q?.selectionStart ?? 0;
      const user = this.user();
      $('#app-main').innerHTML = applyView({
        services: this.startableServices(), registers: this._applyRegs || [], drafts: this.drafts || [],
        filters: this.state.apply, records: this.records, ctx: { user, access: this.access }, workflows: this.workflows,
      });
      if (hadFocus) { const el = $('#apply-q'); el.focus(); el.setSelectionRange(caret, caret); }
      if (!this._applyRegsLoading) this._loadApplyRegs();
    },

    /** 📒 紀錄歸檔分類：我可以直接登記的登記表（變了才重畫） */
    async _loadApplyRegs() {
      this._applyRegsLoading = true;
      try {
        const { registers } = await ds.registers.list();
        const regs = registers.filter((r) => r.active && r.canAdd);
        const changed = JSON.stringify(regs) !== JSON.stringify(this._applyRegs || []);
        this._applyRegs = regs;
        if (changed && this.state.view === 'apply') this.renderApply();
      } catch { /* 沒有登記表權限也沒關係，只是不顯示 */ } finally {
        setTimeout(() => { this._applyRegsLoading = false; }, 0);
      }
    },

    /** 申請頁 →「📝 登記一筆」：直接跳出登記視窗，不用先進登記表 */
    applyRegAdd(id) {
      this.run(async () => {
        const open = await ds.registers.get(id);
        this._reg = { ...(this._reg || {}), open };
        this.state.reg = { id, q: '', missing: false };
        this.regRowEdit();
      });
    },

    /** 目前使用者可以申請的業務（啟用中，新上線的排前面） */
    startableServices() {
      const user = this.user();
      const behalf = this.access.can(user, 'record.on_behalf'); // 🤝 幫別人填單：自己不能申請的業務也可以代別人申請
      return this.workflows
        .map((w) => (this.access.canStart(user, w.id) ? w : behalf && w.active && !w.incomplete ? { ...w, onlyBehalf: true } : null))
        .filter(Boolean)
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    },

    setApplyQuery(q) {
      this.state.apply.q = q;
      const box = $('#apply-services');
      if (box) box.innerHTML = serviceList(this.startableServices(), this.state.apply, this._applyRegs || []);
    },

    setApplyCategory(category) {
      this.state.apply.category = category;
      this.renderApply();
    },

    openServiceInfo(id) {
      const wf = this.findWorkflow(id);
      if (wf) UI.openModal(serviceInfoModal(wf, { canStart: this.access.canStart(this.user(), id), unitInfo: this.myUnitInfo() }), { label: `${wf.name}說明`, wide: true });
    },

    /** 目前使用者的單位與「單位主管」（不含自己） */
    myUnitInfo() {
      const user = this.user();
      const unit = this.units.find((x) => x.id === user?.unitId && x.active);
      if (!unit) return null;
      // 自己就是主管（單位裡沒有別的主管）→ 這一關跳過；單位沒設主管 → 往上級單位找（跟後端 supervisorChain 一樣）
      if ((unit.supervisors || []).includes(user.id) && !Object.keys(unit.supervisorPeople || {}).some((id) => id !== user.id)) return { unitName: unit.name, names: [], self: true };
      const seen = new Set();
      for (let u = unit; u && !seen.has(u.id); u = this.units.find((x) => x.id === u.parent_id && x.active)) {
        seen.add(u.id);
        const names = Object.entries(u.supervisorPeople || {}).filter(([id]) => id !== user.id).map(([, name]) => name);
        if (names.length) return { unitName: unit.name, names, upName: u.id === unit.id ? '' : u.name };
      }
      return { unitName: unit.name, names: [] };
    },

    /* ================= 歸檔查詢 ================= */
    arcQuery(extra = {}) {
      const a = this.state.arc;
      return {
        archive: a.targetId || '__any', archiveYear: a.year || '', keyword: a.q, expired: a.expired,
        sort: a.targetId ? 'archive' : 'archived', // 某個櫃子：依歸檔編號；全部：最近歸檔在前
        page: a.page, pageSize: 20, ...extra,
      };
    },

    async renderArchiveList() {
      const seq = ++this._arcSeq;
      const result = await ds.records.search(this.arcQuery());
      const box = $('#arc-results');
      if (seq !== this._arcSeq || !box) return;
      box.innerHTML = archiveResults(result, { canStorage: !!this._allowed?.storage });
    },

    /** 點櫃子 / 年度 */
    arcSelect(targetId, year) {
      this.state.arc = { ...this.state.arc, targetId, year: year || '', page: 1 };
      this.run(() => this._render());
    },

    arcSearch(q) {
      this.state.arc.q = q;
      this.state.arc.page = 1;
      this._debounced(() => this.renderArchiveList());
    },

    arcExpired(on) {
      this.state.arc.expired = on;
      this.state.arc.page = 1;
      this.run(() => this.renderArchiveList());
    },

    arcPage(page) {
      this.state.arc.page = page;
      this.run(async () => {
        await this.renderArchiveList();
        $('#arc-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },

    /** 目前這一格的完整清冊（不分頁） */
    async arcAll() {
      const { items } = await ds.records.search(this.arcQuery({ page: 1, pageSize: 0 }));
      const index = buildArchiveIndex(this.records, this.archives);
      const shelf = index.shelves.find((x) => x.id === this.state.arc.targetId);
      const title = folderTitle(index, this.state.arc) + (this.state.arc.expired ? '（已逾保存期限）' : '');
      return { items, title, location: shelf ? placesOf(shelf).join('、') : '' };
    },

    /** 清冊的欄位與內容（預覽、Excel 共用） */
    _arcSheet({ items, title, location }) {
      return {
        title: `歸檔清冊：${title}`, sub: `${location ? `存放位置：${location}・` : ''}共 ${items.length} 件・先看看，再下載 Excel 或列印`,
        name: '歸檔清冊',
        headers: ['歸檔編號', '歸檔目標', '存放位置', '單號', '業務', '內容', '申請人', '單位', '歸檔時間', '保存至', '狀態'],
        widths: ['3.4cm', '3cm', '3.4cm', '3.6cm', '3cm', '6cm', '2.4cm', '2.4cm', '3.4cm', '2.4cm', '1.8cm'],
        rows: items.map((r) => [r.archive.archiveNo, r.archive.targetName, r.archive.location || location, r.id, r.snapshot.name,
          summaryOf(r), r.applicantName, r.unitName || '', fmtTime(r.archive.archivedAt),
          r.archive.retainUntil ? fmtTime(r.archive.retainUntil).slice(0, 10) : '永久', r.status === 'REJECTED' ? '已駁回' : '已結案']),
      };
    },

    /** 👀 預覽清冊：先看，按「下載 Excel」或「列印」才做 */
    async arcPreview() {
      await this.run(async () => {
        const all = await this.arcAll();
        if (!all.items.length) { UI.toast('這一格沒有歸檔', 'warn'); return; }
        this._arcPrev = all;
        UI.openModal(previewModal({ sheet: this._arcSheet(all), onExcel: 'App.arcExport()', onPrint: 'App.arcPrint()' }), { label: '預覽歸檔清冊', wide: 'xl' });
      });
    },

    async arcExport() {
      await this.run(async () => {
        const all = this._arcPrev || await this.arcAll();
        if (!all.items.length) { UI.toast('沒有可匯出的歸檔', 'warn'); return; }
        const sheet = this._arcSheet(all);
        const safe = all.title.replace(/[\\/:*?"<>|（）・\s]+/g, '_');
        UI.download(`歸檔清冊_${safe}_${ymd(nowISO())}.xlsx`, new Blob([tablesXlsx([sheet])], { type: XLSX_MIME }));
        UI.toast(`⬇ 已下載 ${all.items.length} 件（Excel）`, 'success');
      });
    },

    async arcPrint() {
      await this.run(async () => {
        const { items, title, location } = this._arcPrev || await this.arcAll();
        if (!items.length) { UI.toast('沒有可列印的歸檔', 'warn'); return; }
        UI.closeModal();
        $('#print-area').innerHTML = printRegister(items, { title, location, printedBy: displayName(this.user()) });
        document.body.classList.add('printing');
        const done = () => {
          document.body.classList.remove('printing');
          $('#print-area').innerHTML = '';
          window.removeEventListener('afterprint', done);
        };
        window.addEventListener('afterprint', done);
        window.print();
      });
    },

    /* ================= 公告 ================= */
    /**
     * 📢 這台裝置之前看過的公告（每個人分開，內容改過就算新的）：首頁只留一行標題
     *   「之前」＝這次打開系統之前；這次才第一次看到的，這次都還是整篇顯示，下次打開才收起來
     */
    _annSeen(list = []) {
      const uid = this.user()?.id || '';
      const key = `wfproto.annSeen.${uid}`;
      const ver = (a) => `${a.updatedAt || ''}|${a.publishAt || ''}`;
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { saved = {}; }
      if (this._annSeenAt?.uid !== uid) this._annSeenAt = { uid, map: { ...saved } };
      const before = this._annSeenAt.map;
      // 首頁顯示的（前 3 則）記成看過；已經下架的拿掉
      const next = Object.fromEntries(list.filter((a) => saved[a.id] === ver(a)).map((a) => [a.id, ver(a)]));
      list.slice(0, 3).forEach((a) => { next[a.id] = ver(a); });
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* 存不了就每次都整篇顯示 */ }
      return new Set(list.filter((a) => before[a.id] === ver(a)).map((a) => a.id));
    },
    toggleAnnouncement(id) {
      if (this.expandedAnnouncements.has(id)) this.expandedAnnouncements.delete(id);
      else this.expandedAnnouncements.add(id);
      if (UI.isModalOpen()) return;
      this.render();
    },

    openAllAnnouncements() {
      const user = this.user();
      UI.openModal(allAnnouncementsModal(this.announcements, { canStart: (id) => this.access.canStart(user, id), canManage: this.access.can(user, 'announcement.manage') }), { label: '全部公告', wide: true });
    },

    async openAnnouncementForm(id = null) {
      await this.run(async () => {
        const list = id ? await ds.announcements.list({ all: true }) : [];
        const a = id ? list.find((x) => x.id === id) : null;
        UI.openModal(announcementModal(a, this.workflows, { maxDays: this.announceMax || 0 }), { label: a ? '編輯公告' : '發布公告', wide: true });
        $('#ann-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const show = (msg) => { const el = $('#ann-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
          const input = {
            ...(a || {}),
            type: document.querySelector('input[name="ann-type"]:checked')?.value,
            title: $('#ann-title').value, body: $('#ann-body').value, workflowId: $('#ann-wf').value,
            expiresAt: $('#ann-exp').value, pinned: $('#ann-pin').checked,
          };
          const check = validateAnnouncement(input, { workflowIds: this.workflows.map((w) => w.id), maxDays: this.announceMax || 0 });
          if (!check.ok) {
            if (!/標題|類型/.test(check.errors[0])) $('#ann-form details[data-adv]')?.setAttribute('open', ''); // 錯在收起來的「⚙️ 進階選項」裡：打開
            return show(check.errors[0]);
          }
          try {
            const saved = await ds.announcements.save(input);
            UI.closeModal();
            UI.toast(a ? `✅ 已更新公告「${saved.title}」` : `📢 已發布公告「${saved.title}」`, 'success');
            await this.render();
          } catch (ex) {
            if (ex?.status === 401) return this.handleError(ex);
            show(ex.message);
          }
        });
      });
    },

    async toggleAnnouncementActive(id) {
      await this.run(async () => {
        const a = (await ds.announcements.list({ all: true })).find((x) => x.id === id);
        if (!a) return;
        await ds.announcements.save({ ...a, active: !a.active });
        UI.toast(`「${a.title}」已${a.active ? '下架' : '上架'}`, 'success');
        await this._render();
      });
    },

    deleteAnnouncement(id) { return this.deleteThing('announcement', id); },
    /** 公告視窗的快速選過期日：n 天後（0 = 不過期） */
    annExpiry(n) {
      const el = $('#ann-exp');
      if (el) el.value = n ? addDaysDate(n) : '';
    },
    /** ⏳ 公告期限規則：最長顯示幾天 */
    async saveAnnounceMax(value) {
      await this.run(async () => {
        const r = await ds.settings.saveAnnounce({ maxDays: Number(value) });
        this.announceMax = r.maxDays;
        UI.toast(`⏳ 公告${r.maxDays ? `最長顯示 ${r.maxDays} 天` : '不限制顯示多久'}（之後發布、修改的公告照這個規則）`, 'success');
        await this._render();
      });
    },

    /* ================= 📣 快速通知 ================= */
    async openQuickNotify() {
      if (!this.access.can(this.user(), 'notify.quick')) return;
      await this.run(async () => {
        const users = await ds.users.list();
        this._qnUsers = users;
        UI.openModal(quickNotifyModal({ users, org: this.org, me: this.user() }), { label: '快速通知', wide: true });
        $('#qn-form').addEventListener('submit', (e) => { e.preventDefault(); this.sendQuickNotify(); });
        this.qnCount();
      });
    },
    /** 勾了誰 → 「會通知 N 人」 */
    qnCount() {
      const slots = this._readPicker('qn');
      const me = this.user();
      const n = (this._qnUsers || []).filter((u) => u.active && u.id !== me.id && slots.some((s) => slotMatches(s, u, null, this.org))).length;
      const el = $('#qn-count');
      if (el) el.textContent = slots.length ? `會通知 ${n} 人${slots.some((s) => slotMatches(s, me, null, this.org)) ? '（不含你自己）' : ''}` : '還沒選要通知誰';
    },
    async sendQuickNotify() {
      const show = (msg) => { const el = $('#qn-err'); if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } };
      const targets = this._readPicker('qn');
      const message = ($('#qn-msg')?.value || '').trim();
      if (!targets.length) return show('請選擇要通知誰');
      if (!message) return show('請輸入要通知的內容');
      try {
        const r = await ds.notifications.quick({ targets, message, important: !!$('#qn-imp')?.checked });
        UI.closeModal();
        UI.toast(`📣 已通知 ${r.count} 人：${r.names.slice(0, 5).join('、')}${r.count > 5 ? ' 等' : ''}`, 'success', { duration: 6000 });
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
    },

    /* ================= 🏷️ 財產保管 ================= */
    assetTab(tab) { this.state.assets.tab = tab; this.render(); },
    /** 篩選；打字的欄位（typing）等停下來再查，查完游標留在原地 */
    assetFilter(key, value, typing = false) {
      const st = this.state.assets;
      st.filters = { ...st.filters, [key]: value };
      if (key === 'hkeyword' || key === 'action') st.hpage = 1; else st.page = 1;
      if (key === 'flag') st.tab = 'list';
      clearTimeout(this._assetTimer);
      const run = async () => {
        const el = document.activeElement;
        const id = el?.id;
        const pos = el?.selectionStart;
        await this.render();
        const again = id ? $(`#${id}`) : null;
        if (again && typing) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { /* 不是文字框 */ } }
      };
      if (typing) this._assetTimer = setTimeout(run, 300); else run();
    },
    assetPage(n) { this.state.assets.page = n; this.render(); },

    /* --- 🔍 盤點明細：篩選、分頁、匯出 --- */
    /** 要看的那次盤點：選過的，不然進行中的，不然最近一次 */
    _checkIdOf(checks) {
      const id = this.state.assets.ck.checkId;
      const known = [checks?.current, ...(checks?.past || [])].filter(Boolean).map((c) => c.id);
      return known.includes(id) ? id : (checks?.current?.id || checks?.past?.[0]?.id || '');
    },
    async _loadCheckItems(checks) {
      const st = this.state.assets;
      const checkId = this._checkIdOf(checks);
      if (!checkId) return null;
      try {
        return await ds.assets.checkItems({ ...st.ck, checkId, page: st.cpage });
      } catch (e) {
        if (e?.status === 404) return { error: '盤點明細要等伺服器更新：請重新啟動伺服器（重新執行啟動指令）。' };
        if (e?.status === 401) throw e;
        return { error: e?.message || '拿不到盤點明細' };
      }
    },
    /** 篩選；打字的欄位（typing）等停下來再查，查完游標留在原地 */
    assetCheckFilter(key, value, typing = false) {
      const st = this.state.assets;
      st.ck = { ...st.ck, [key]: value };
      st.cpage = 1;
      st.tab = 'check';
      clearTimeout(this._assetTimer);
      const run = async () => {
        const el = document.activeElement;
        const id = el?.id;
        const pos = el?.selectionStart;
        await this.render();
        const again = id ? $(`#${id}`) : null;
        if (again && typing) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { /* 不是文字框 */ } }
        if (key === 'checkId') $('#ck-detail')?.scrollIntoView?.({ block: 'start' }); // 從「以前的盤點」按「看明細」
      };
      if (typing) this._assetTimer = setTimeout(run, 300); else return run();
      return null;
    },
    assetCheckPage(n) { this.state.assets.cpage = n; this.render(); },
    /** ⬇ 匯出盤點明細（照目前的篩選，全部） */
    async exportAssetCheck() {
      await this.run(async () => {
        const checks = await ds.assets.checks();
        const checkId = this._checkIdOf(checks);
        if (!checkId) { UI.toast('還沒有盤點', 'warn'); return; }
        const { check, items } = await ds.assets.checkItems({ ...this.state.assets.ck, checkId, page: 1, pageSize: 0 });
        if (!items.length) { UI.toast('沒有可匯出的資料', 'warn'); return; }
        const result = (r) => (r.result === 'waiting' ? '還沒確認' : CHECK_RESULTS[r.result]?.label || r.result);
        const rows = [['盤點名稱', '財產編號', '名稱', '類別', '保管單位', '保管人', '存放地點', '盤點結果', '說明', '確認時間', '確認的人', '備註'],
          ...items.map((r) => [check.title, r.no, r.name, r.categoryName, r.unitName, r.custodianName, r.location, result(r), r.note,
            r.at ? fmtTime(r.at) : '', r.byName, r.deleted ? '已刪除' : ''])];
        const safe = String(check.title).replace(/[\\/:*?"<>|]/g, '_');
        UI.download(`財產盤點_${safe}_${ymd(nowISO())}.csv`, new Blob([BOM + toCsv(rows)], { type: 'text/csv;charset=utf-8;' }));
        UI.toast(`⬇ 已匯出 ${items.length} 件`, 'success');
      });
    },
    /** ⬇ 匯出財產清冊（照目前的篩選，全部） */
    async exportAssets() {
      await this.run(async () => {
        const { items } = await ds.assets.list({ ...this.state.assets.filters, page: 1, pageSize: 0 });
        if (!items.length) { UI.toast('沒有可匯出的資料', 'warn'); return; }
        const rows = [['財產編號', '名稱', '類別', '規格', '狀態', '保管單位', '保管人', '存放地點', '取得日期', '金額', '使用年限', '已用年數', '移交中（給誰）', '最後盤點', '備註'],
          ...items.map((a) => [a.no, a.name, a.categoryName, a.spec || '', ASSET_STATUS[a.status]?.label || a.status, a.unitName, a.custodianName, a.location || '',
            a.acquiredAt || '', Number(a.cost) || '', a.lifeYears || '', a.acquiredAt ? usedYears(a.acquiredAt) : '', a.pending ? a.pending.toName : '',
            a.lastCheck ? `${CHECK_RESULTS[a.lastCheck.result]?.label || ''} ${fmtTime(a.lastCheck.at)}` : '', a.note || ''])];
        UI.download(`財產清冊_${ymd(nowISO())}.csv`, new Blob([BOM + toCsv(rows)], { type: 'text/csv;charset=utf-8;' }));
        UI.toast(`⬇ 已匯出 ${items.length} 件`, 'success');
      });
    },
    assetHistoryPage(n) { this.state.assets.hpage = n; this.render(); },
    /** 一件財產的詳情 */
    async openAsset(id) {
      await this.run(async () => {
        const a = await ds.assets.get(id);
        this._assetOpen = a;
        UI.openModal(assetDetailModal(a), { label: a.name, wide: true });
      });
    },
    /** 登錄／修改（保管人：任何單位的任何人） */
    async openAssetForm(id = null) {
      await this.run(async () => {
        const a = id ? await ds.assets.get(id) : null;
        const users = a ? [] : await ds.users.list();
        const categories = await ds.assets.categories();
        const first = categories.find((c) => c.active !== false)?.code || '';
        const suggestedNo = a || !first ? '' : await ds.assets.nextNo(first);
        this._invForm(assetFormModal(a, { users, units: this.units, suggestedNo, categories, canAddCategory: !!this.assetSummary?.canCategories }), a ? `修改 ${a.name}` : '登錄財產', async () => {
          const input = {
            ...(a ? { id: a.id } : { custodianId: $('#af-cust')?.value || '' }),
            category: $('#af-cat').value, no: $('#af-no').value, name: $('#af-name').value, spec: $('#af-spec').value,
            location: $('#af-loc').value, acquiredAt: $('#af-date').value, cost: $('#af-cost').value, lifeYears: $('#af-life').value, note: $('#af-note').value,
          };
          const saved = await ds.assets.save(input);
          return a ? `✅ 已儲存「${saved.name}」` : `🏷️ 已登錄 ${saved.no}「${saved.name}」，保管人：${saved.custodianName}`;
        }, { wide: true });
      });
    },
    /** 登錄表單裡直接新增類別：加入後自動選好、換建議編號，表單其他欄位不會不見 */
    async assetQuickAddCategory() {
      const err = (m) => { const el = $('#nc-err'); if (el) { el.textContent = `⚠ ${m}`; el.classList.remove('hidden'); } else UI.toast(`⚠ ${m}`, 'error'); };
      const input = { code: $('#nc-code')?.value || '', name: $('#nc-name')?.value || '', icon: $('#nc-icon')?.value || '' };
      let c;
      try { c = await ds.assets.saveCategory(input); } catch (ex) { err(ex.message); return; }
      const sel = $('#af-cat');
      if (sel) {
        sel.insertAdjacentHTML('beforeend', `<option value="${esc(c.code)}">${esc(c.icon)} ${esc(c.name)}</option>`);
        sel.value = c.code;
      }
      const box = $('#af-newcat');
      if (box) box.open = false;
      ['#nc-code', '#nc-name', '#nc-icon'].forEach((k) => { const el = $(k); if (el) el.value = ''; });
      await this.assetSuggestNo(c.code);
      UI.toast(`🗂️ 已新增類別「${c.name}」（${c.code}）並選好`, 'success');
    },
    /** 🗂️ 類別：新增、修改 */
    openAssetCategoryForm(code = '') {
      const c = code ? (this.assetCategories || []).find((x) => x.code === code) : null;
      this._invForm(assetCategoryModal(c), c ? `修改類別 ${c.name}` : '新增類別', async () => {
        const icon = document.querySelector('input[name="cf-icon"]:checked')?.value || '📦';
        const saved = await ds.assets.saveCategory(c
          ? { existingCode: c.code, name: $('#cf-name').value, icon, active: c.active !== false }
          : { code: $('#cf-code').value, name: $('#cf-name').value, icon });
        return `🗂️ 已${c ? '儲存' : '新增'}類別「${saved.name}」（${saved.code}）`;
      });
    },
    /** 停用／啟用類別（停用＝新登錄不能選，已登錄的不受影響） */
    async toggleAssetCategory(code) {
      const c = (this.assetCategories || []).find((x) => x.code === code);
      if (!c) return;
      await this.run(async () => {
        await ds.assets.saveCategory({ existingCode: code, name: c.name, icon: c.icon, active: c.active === false });
        UI.toast(`「${c.name}」已${c.active === false ? '啟用' : '停用'}`, 'success');
        await this._render();
      });
    },
    /** 換類別 → 換建議編號 */
    async assetSuggestNo(category) {
      const el = $('#af-no');
      if (!el) return;
      await this.run(async () => { el.value = await ds.assets.nextNo(category); });
    },
    async openAssetTransfer(id) {
      await this.run(async () => {
        const [a, users] = await Promise.all([ds.assets.get(id), ds.users.list()]);
        this._invForm(assetTransferModal(a, { users, units: this.units }), `移交 ${a.name}`, async (show) => {
          const toUserId = $('#at-to').value;
          if (!toUserId) { show('請選擇新的保管人'); return false; }
          const r = await ds.assets.transfer(id, { toUserId, location: $('#at-loc').value, note: $('#at-note').value });
          return `🔁 已送出移交給 ${r.pending.toName}，等對方確認接收`;
        }, { wide: true });
      });
    },
    async openAssetStatus(id) {
      await this.run(async () => {
        const a = await ds.assets.get(id);
        this._invForm(assetStatusModal(a), `${a.name} 狀態`, async () => {
          const status = document.querySelector('input[name="as-status"]:checked')?.value || '';
          const r = await ds.assets.setStatus(id, { status, note: $('#as-note').value });
          return `🔄 「${r.name}」改為「${ASSET_STATUS[r.status].label}」`;
        });
      });
    },
    async openAssetReport(id) {
      await this.run(async () => {
        const a = await ds.assets.get(id);
        this._invForm(assetReportModal(a), `回報 ${a.name}`, async () => {
          const kind = document.querySelector('input[name="ar-kind"]:checked')?.value || '';
          await ds.assets.report(id, { kind, note: $('#ar-note').value });
          return '📣 已通知財產管理人員';
        });
      });
    },
    /** 新保管人：確認接收／不接收 */
    async assetRespond(id, accept) {
      let note = '';
      if (accept) {
        if (!confirm('確認接收這件財產？之後你就是它的保管人。')) return;
      } else {
        note = await UI.prompt({ title: '不接收這件財產？', label: '原因', placeholder: '例：我們單位用不到', confirmText: '不接收' });
        if (note === null) return;
      }
      await this.run(async () => {
        const r = await ds.assets.respond(id, { accept, note });
        if (UI.isModalOpen()) UI.closeModal();
        UI.toast(accept ? `✅ 已接收「${r.name}」，你是保管人了` : `已回覆不接收「${r.name}」`, 'success');
        await this._render();
      });
    },
    /** 盤點確認：還在／損壞／找不到（後兩個要寫狀況） */
    async assetConfirm(id, result) {
      let note = '';
      if (result !== 'ok') {
        note = await UI.prompt({ title: `盤點：${CHECK_RESULTS[result].label}`, desc: '請寫一下狀況，財產管理人員會收到通知。', label: '狀況', required: true, confirmText: '送出' });
        if (note === null) return;
      }
      await this.run(async () => {
        const r = await ds.assets.confirm(id, { result, note });
        if (UI.isModalOpen()) UI.closeModal();
        UI.toast(`🔍 「${r.name}」：${CHECK_RESULTS[result].label}`, 'success');
        await this._render();
      });
    },
    async assetCancelTransfer(id) {
      if (!confirm('取消這次移交？')) return;
      await this.run(async () => {
        await ds.assets.cancelTransfer(id);
        UI.closeModal();
        UI.toast('已取消移交', 'success');
        await this._render();
      });
    },
    async assetResolveReport(id) {
      const note = await UI.prompt({ title: '回報已處理', label: '處理說明', placeholder: '例：已送修、已補發', confirmText: '已處理' });
      if (note === null) return;
      await this.run(async () => {
        await ds.assets.resolveReport(id, { note });
        UI.toast('✔ 已處理，回報的人會收到通知', 'success');
        await this._render();
      });
    },
    async startAssetCheck() {
      const title = $('#ck-title')?.value || '';
      if (!confirm('開始盤點？\n\n所有沒報廢的財產都要盤點，每位保管人會收到通知，逐件確認。')) return;
      await this.run(async () => {
        const r = await ds.assets.startCheck({ title });
        UI.toast(`🔍 「${r.title}」開始了：共 ${r.total} 件`, 'success');
        await this._render();
      });
    },
    async closeAssetCheck(id) {
      if (!confirm('結束盤點？還沒確認的會留在結果裡（未確認）。')) return;
      await this.run(async () => {
        const r = await ds.assets.closeCheck(id);
        UI.toast(`盤點結束：確認 ${r.done} / ${r.total} 件`, 'success');
        await this._render();
      });
    },

    /* ================= ↩ 撤回申請、📝 再申請一次 ================= */
    async withdrawRecord(id) {
      const note = await UI.prompt({
        title: '撤回這張申請？', desc: '撤回後流程就停止，正在等著處理的人會收到「不用處理了」的通知。之後可以再申請一次。',
        label: '撤回原因', placeholder: '例：已經找到了、數量填錯', confirmText: '確定撤回', confirmClass: 'bg-slate-800 hover:bg-slate-900 text-white',
      });
      if (note === null) return;
      await this.run(async () => {
        await ds.records.withdraw(id, { note });
        UI.toast(`↩ ${id} 已撤回`, 'success', { duration: 8000, action: { label: '📝 再申請一次', onClick: () => this.reapply(id) } });
        await this._render(); // 開著的單據詳情也會跟著更新
      });
    },
    /**
     * ↩ 退回：選退回給誰（申請人補正，或前面做過的某一步重新處理）、寫原因
     *   只能退回申請人時（前面沒有做過的步驟）就跟以前一樣直接寫要補正什麼
     */
    async returnRecord(id, taskId) {
      const rec = this.records.find((r) => r.id === id) || await ds.records.get(id).catch(() => null);
      const step = rec && findTask(rec, taskId);
      const rt = rec ? returnTargets(rec, taskId) : { applicant: true, steps: [] };
      const word = step?.return_text || '退回';
      const no = step?.reject_text || '駁回';
      this._returnTo = rt.applicant ? '' : rt.steps.at(-1)?.id || '';
      const verbOf = (type) => ({ APPROVE: '審核', CONFIRM: '確認' }[type] || '處理');
      const opt = (value, title, sub) => `
        <label class="flex items-start gap-3 rounded-xl border-2 border-slate-300 bg-white p-3 cursor-pointer hover:bg-orange-50">
          <input type="radio" name="ret-to" value="${esc(value)}" ${this._returnTo === value ? 'checked' : ''} onchange="App._returnTo = this.value" class="mt-1 w-6 h-6 accent-orange-600 shrink-0">
          <span><b>${title}</b><span class="block text-sm text-slate-600">${sub}</span></span>
        </label>`;
      const notice = rt.steps.length ? `
        <fieldset class="space-y-2">
          <legend class="font-semibold mb-1">退回給誰</legend>
          ${rt.applicant ? opt('', `📝 申請人 ${esc(rec.applicantName)}`, '改好之後重新送出，同一張單從第 1 關重新跑') : ''}
          ${[...rt.steps].reverse().map((s) => opt(s.id, `↩ 「${esc(s.label)}」`, `${s.by ? `${esc(s.by)} 處理過；` : ''}這一步重新${verbOf(s.type)}，後面照流程再走一次`)).join('')}
        </fieldset>` : '';
      const note = await UI.prompt({
        title: `↩ ${word} ${id}`,
        desc: rt.steps.length
          ? `${rec ? summaryOf(rec) + '・' : ''}選要退回給誰。不是不准，只是要改或重做；不准請用「${no}」。`
          : `${rec ? summaryOf(rec) + '・' : ''}退回給 ${rec?.applicantName || '申請人'} 修改，改好之後同一張單從第 1 關重新跑。不是不准，只是要改；不准請用「${no}」。`,
        notice,
        label: rt.steps.length ? '為什麼退回（對方會看到）' : '要補正什麼', placeholder: '例：數量請改成 2 箱；用途請寫清楚是哪一間', required: true,
        confirmText: `↩ ${word}`, confirmClass: 'bg-orange-600 hover:bg-orange-700 text-white',
      });
      if (note === null) return;
      const to = rt.steps.length ? this._returnTo || '' : '';
      await this.run(async () => {
        const { events } = await ds.records.act(id, { taskId: step?.id || taskId, decision: 'return', note, ...(to ? { to } : {}) });
        this.showEvents(events);
        await this._render();
      });
    },
    /** 🚫 作廢（record.void）：寫原因 → 流程停止，通知申請人和正在處理的人 */
    async voidRecord(id) {
      const rec = this.records.find((r) => r.id === id) || await ds.records.get(id).catch(() => null);
      const note = await UI.prompt({
        title: `🚫 作廢 ${id}？`,
        desc: `${rec ? summaryOf(rec) + '・' : ''}作廢後流程停止，正在處理的人會收到「不用處理了」，申請人也會收到通知。單據會留著、標「已作廢」，不能再恢復。${rec?.stockOut ? (rec.stockOut.in ? '⚠ 已經入庫了，作廢不會自動扣回庫存。' : '⚠ 東西已經出庫，作廢不會自動加回庫存。') : ''}`,
        label: '作廢原因（申請人會看到）', placeholder: '例：重複送出了（請看另一張）；送錯業務', required: true,
        confirmText: '🚫 作廢', confirmClass: 'bg-stone-700 hover:bg-stone-800 text-white',
      });
      if (note === null) return;
      await this.run(async () => {
        await ds.records.void(id, { note });
        UI.toast(`🚫 ${id} 已作廢`, 'success');
        await this._render();
      });
    },
    /** ✏️ 修改後重新送出：打開申請表，帶入原本的內容 */
    async resubmitRecord(id) {
      await this.run(async () => {
        const rec = await ds.records.get(id);
        if (rec.status !== 'RETURNED') { UI.toast('這張單已經不是「退回補正」了', 'warn'); await this._render(); return; }
        const wf = this.findWorkflow(rec.workflowId);
        if (!wf || !this.access.canStart(this.user(), wf.id)) { UI.toast('⚠ 這個申請業務已經停用，不能重新送出；可以撤回這張單', 'warn'); return; }
        const values = this._formValues(rec, wf);
        this.closeDetail();
        this.openForm(wf.id, { values, resubmit: rec, warehouseId: rec.warehouseId || '' });
      });
    },
    /**
     * 原本填的內容 → 申請表的預先帶入值（選項已經不在的就留空）
     * 業務改成「一張單好幾樣」之後，舊的單（一張一樣）轉成一行清單
     */
    _formValues(rec, wf) {
      const out = {};
      wf.fields.forEach((f) => {
        const v = rec.data?.[f.key];
        if (f.type === 'itemlist') {
          const cfg = wf.inventory?.enabled && wf.inventory.item_field === f.key ? rec.snapshot?.inventory : rec.snapshot?.quota;
          const lines = Array.isArray(v) ? v : recordLines(rec, cfg?.item_field === f.key ? cfg : { item_field: f.key });
          out[f.key] = lines.filter((l) => f.options.includes(l.item));
        } else if (v !== undefined && !Array.isArray(v) && (f.type !== 'select' || f.options.includes(v))) out[f.key] = v;
      });
      return out;
    },
    /** 再申請一次：打開同一個業務的申請表，帶入原本填的內容（選項已經不在的就留空） */
    async reapply(id) {
      await this.run(async () => {
        const rec = this.records.find((r) => r.id === id) || await ds.records.get(id);
        const wf = rec && this.findWorkflow(rec.workflowId);
        if (!wf || !this.access.canStart(this.user(), wf.id)) { UI.toast('⚠ 這個申請業務已經停用或刪除，不能再申請', 'warn'); return; }
        const values = this._formValues(rec, wf);
        this.closeDetail();
        this.openForm(wf.id, { values, warehouseId: rec.warehouseId || '' });
      });
    },

    /* ================= 🗑 刪除與 ↩ 恢復（每一種資料都一樣） ================= */
    /**
     * 刪除：確認 → 刪除 → 訊息上有「↩ 復原」（馬上反悔），之後也可以在各頁最下面的「🗑 已刪除」恢復
     * @param {'item'|'warehouse'|'workflow'|'archive'|'announcement'} kind 人員、單位另見 deleteUser / deleteUnit
     */
    async deleteThing(kind, id) {
      const K = {
        item: {
          name: this.invSummary?.items.find((i) => i.id === id)?.name,
          ask: (n) => `刪除品項「${n}」？\n\n這個倉庫就不再有這個品項，申請選項也會拿掉；以前的進出紀錄都保留，之後可以恢復。`,
          run: () => ds.inventory.removeItem(id),
        },
        warehouse: (() => {
          // 只從這裡領的申請業務：一起刪除（恢復倉庫時一起回來）；也從別的倉庫領的：只把這個倉庫拿掉（恢復時加回去）
          // 沒有「設定流程」權限的交給後端說明找誰
          const using = this.workflows.filter((w) => w.inventory?.enabled && warehouseIdsOf(w.inventory).includes(id));
          const linked = using.filter((w) => warehouseIdsOf(w.inventory).length === 1);
          const shared = using.filter((w) => warehouseIdsOf(w.inventory).length > 1);
          const together = linked.length > 0 && this.access.can(this.user(), 'workflow.manage');
          const sharedNote = shared.length ? `\n申請業務「${shared.map((w) => w.name).join('、')}」也從別的倉庫領，不會刪除，只是不再列出這個倉庫的品項（恢復倉庫時會加回去）。` : '';
          return {
            name: this.warehouses.find((w) => w.id === id)?.name,
            ask: (n) => (together
              ? `刪除倉庫「${n}」？\n\n申請業務「${linked.map((w) => w.name).join('、')}」只從這個倉庫領，會一起刪除（同仁就不能再申請）。${sharedNote}\n倉庫、品項（數量都是 0）和這些業務之後都可以一起恢復；進出紀錄、以前的單據都保留。`
              : `刪除倉庫「${n}」？\n\n倉庫和裡面的品項（數量都是 0）會從清單拿掉；進出紀錄保留，之後可以在庫存頁最下面恢復。${sharedNote}`),
            run: () => ds.warehouses.remove(id, { withWorkflows: together }),
          };
        })(),
        workflow: {
          name: this.workflows.find((w) => w.id === id)?.name,
          ask: (n) => `刪除申請業務「${n}」？\n\n同仁就看不到、不能再申請；進行中的單據會照原本的流程跑完。之後可以在流程設定最下面恢復。\n（只想暫時關掉的話，用「停用」就好）`,
          run: () => ds.workflows.remove(id),
        },
        archive: (() => {
          const t = this.archives.find((x) => x.id === id);
          return {
            name: t?.name,
            ask: (n) => (t?.builtin ? `${this._builtinAsk(t, '刪除')}\n刪除之後可以恢復。` : `刪除歸檔目標「${n}」？\n\n之後可以恢復。`),
            run: () => ds.archives.remove(id, t?.builtin ? { unlock: true } : undefined),
          };
        })(),
        assetCategory: {
          name: (this.assetCategories || []).find((c) => c.code === id)?.name,
          ask: (n) => `刪除類別「${n}」？\n\n之後可以在類別頁最下面恢復；代碼不會給別的類別用。`,
          run: () => ds.assets.removeCategory(id),
        },
        asset: {
          name: (this.assetList || []).find((a) => a.id === id)?.name || (this._assetOpen?.id === id ? this._assetOpen.name : ''),
          ask: (n) => `刪除財產「${n}」？\n\n只有登錄錯誤才刪除；不再使用的財產請用「報廢」。之後可以在財產清冊最下面恢復。`,
          run: () => ds.assets.remove(id),
        },
        workflowTemplate: {
          name: (this.templates || []).find((t) => t.id === id)?.name,
          ask: (n) => `刪除模板「${n}」？\n\n已經用它建好的流程不受影響；之後可以在模板最下面恢復。`,
          run: () => ds.workflowTemplates.remove(id),
        },
        announcement: {
          name: (this._annList || []).find((a) => a.id === id)?.title,
          ask: (n) => `刪除公告「${n}」？\n\n首頁就看不到了，之後可以在公告管理最下面恢復。（只想暫時隱藏請用「下架」）`,
          run: () => ds.announcements.remove(id),
        },
      }[kind];
      if (!K) return;
      const name = K.name || '這一筆';
      if (!confirm(`${K.ask(name)}\n\n${this._trashNote()}`)) return;
      try {
        const r = await K.run();
        if (UI.isModalOpen()) UI.closeModal();
        if (kind === 'warehouse' && this.state.inv.warehouseId === id) this.state.inv = emptyInv();
        if (kind === 'workflowTemplate') await this._loadTemplates();
        // 在流程編輯器裡刪除：關掉編輯器，回到流程設定（最下面「🗑 已刪除」可以恢復）
        if (kind === 'workflow' && this.state.view === 'workflow-edit' && this.editor?.draft?.id === id) {
          this.editor = { draft: null, users: [], errors: [], archives: [] };
          this.state.view = 'settings';
        }
        const extra = kind === 'workflow' && r?.open ? `（還有 ${r.open} 張進行中，會照原本的流程跑完）`
          : kind === 'warehouse' ? `${r?.workflows?.length ? `和申請業務「${r.workflows.join('、')}」` : ''}${r?.detachedFrom?.length ? `（「${r.detachedFrom.join('、')}」不再列出這個倉庫的品項）` : ''}` : '';
        this._undoToast(kind, id, `🗑 已刪除「${name}」${extra}`);
        await this._render();
      } catch (ex) {
        // 品項還有數量：直接給「移轉」「盤點」的入口
        if (kind === 'item' && ex?.status === 409 && ex.details?.stock) {
          const canMove = this._transferTargets().length > 0;
          UI.toast(`⚠ ${ex.message}`, 'error', {
            duration: 10000,
            action: canMove ? { label: '🔁 移轉', onClick: () => { UI.closeModal(); this.openTransfer(id); } } : { label: '盤點調整', onClick: () => { UI.closeModal(); this.openAdjust(id); } },
          });
          return;
        }
        this.handleError(ex);
      }
    },

    /** 刪除後的訊息：「↩ 復原」= 馬上恢復；並提醒什麼時候自動永久刪除 */
    _undoToast(kind, id, text) {
      UI.toast(`${text}｜⏳ ${this._trashWhen()}`, 'success', { duration: 12000, action: { label: '↩ 復原', onClick: () => this.restoreThing(kind, id) } });
    },
    /** 「3 天後（12/6 15:30）自動永久刪除，之前可以恢復」 */
    _trashWhen() {
      const days = this.trashDays ?? TRASH_DEFAULT_DAYS;
      if (!days) return '不會自動永久刪除，可以在「🗑 已刪除」恢復';
      return `${days} 天後（${fmtTime(purgeAtOf(nowISO(), days))}）自動永久刪除，在那之前可以恢復`;
    },
    /** 刪除確認視窗最後一行 */
    _trashNote() {
      return `⏳ ${this._trashWhen()}。`;
    },

    /**
     * 永久刪除（「🗑 已刪除」清單上的按鈕）：不能恢復
     * @param {HTMLElement} [el] 按鈕（從那一列拿名稱）
     */
    async purgeThing(kind, id, el) {
      const P = {
        item: () => ds.inventory.purgeItem(id),
        warehouse: () => ds.warehouses.purge(id),
        workflow: () => ds.workflows.purge(id),
        workflowTemplate: () => ds.workflowTemplates.purge(id),
        archive: () => ds.archives.purge(id),
        announcement: () => ds.announcements.purge(id),
        asset: () => ds.assets.purge(id),
        assetCategory: () => ds.assets.purgeCategory(id),
        unit: () => ds.units.purge(id),
        user: () => ds.users.purge(id),
        register: () => ds.registers.purge(id),
      }[kind];
      if (!P) return;
      const name = el?.closest?.('[data-name]')?.dataset?.name || '這一筆';
      const also = {
        warehouse: '倉庫裡的品項、進出紀錄，和跟著它一起刪除的申請業務，都會一起永久刪除（以前的申請單據不受影響）。',
        item: '以前的進出紀錄會保留在倉庫裡。',
        workflow: '以前的單據照樣查得到。',
        user: '帳號、密碼，和他的通知、職務代理、臨時權限都會清掉；以前單據上的名字照樣顯示。',
        register: '登記表裡的每一列都會一起永久刪除。',
        unit: '以前單據上的單位名稱照樣顯示。',
      }[kind] || '';
      if (!confirm(`永久刪除「${name}」？\n\n永久刪除後就不能恢復了。${also ? `\n${also}` : ''}`)) return;
      await this.run(async () => {
        const r = await P();
        UI.toast(`🗑 已永久刪除「${r?.name || name}」${r?.workflows?.length ? `和申請業務「${r.workflows.join('、')}」` : ''}`, 'success');
        await this._render();
      });
    },

    /** 🗑 已刪除的資料：保留天數＋全部的已刪除清單（有權限管理的種類） */
    /* ================= 📜 操作紀錄 ================= */
    _auditRange() {
      const f = this.auditF;
      if (f.period === 'custom') return { from: f.from, to: f.to };
      const d = new Date();
      d.setDate(d.getDate() - (Number(f.period) - 1));
      const ymdLocal = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      return { from: ymdLocal(d), to: '' };
    },
    async renderAudit({ live = false, reload = true } = {}) {
      this.auditF ||= { period: '7', from: '', to: '', user: '', cat: '', q: '', trivial: false, failed: false, limit: 200 };
      if (!this.access.can(this.user(), 'audit.view')) { $('#app-main').innerHTML = '<p class="text-slate-700">需要「查看操作紀錄」權限。</p>'; return; }
      const range = this._auditRange();
      const key = `${range.from}|${range.to}`;
      if (reload || !this.auditData || this.auditKey !== key) {
        this.auditData = await ds.audit.list(range);
        this.auditKey = key;
      }
      const y = live ? window.scrollY : null;
      $('#app-main').innerHTML = orgTabs('audit', (p) => this.access.can(this.user(), p)) + auditView({ data: this.auditData, f: this.auditF });
      if (y !== null) window.scrollTo({ top: y });
    },
    auditSet(key, value) {
      this.auditF ||= {};
      const f = this.auditF;
      if (key === 'cat' || key === 'user') f[key] = f[key] === value && key === 'user' ? '' : value; // 再點一次同一個人＝取消
      else f[key] = value;
      if (key === 'period' && value === 'custom' && !f.from) f.from = this._auditRange().from || '';
      f.limit = 200;
      const needData = ['period', 'from', 'to'].includes(key);
      this.run(() => this.renderAudit({ reload: needData }));
    },
    auditSearch(text) {
      clearTimeout(this._auditT);
      this._auditT = setTimeout(() => {
        this.auditF.q = text;
        this.auditF.limit = 200;
        const pos = $('#au-q')?.selectionStart;
        this.renderAudit({ reload: false }).then(() => { const el = $('#au-q'); if (el) { el.focus(); if (pos != null) el.setSelectionRange(pos, pos); } });
      }, 250);
    },
    auditMore() {
      this.auditF.limit += 200;
      this.renderAudit({ reload: false });
    },
    /* ================= 📊 報表 ================= */
    async renderReports({ live = false } = {}) {
      this.reportF ||= { tab: 'consumption', period: 'month', from: '', to: '', warehouseId: '', unitId: '', group: 'unit' };
      const f = this.reportF;
      const r = reportRange(f);
      this.reportData = await ds.reports.get({ ...r, warehouseId: f.warehouseId, unitId: f.unitId });
      const y = live ? window.scrollY : null;
      const user = this.user();
      // 即時更新重畫時：展開／收起的單位照原本的
      const was = live ? new Map([...document.querySelectorAll('[data-rp-unit]')].map((d) => [d.dataset.rpUnit, d.open])) : null;
      $('#app-main').innerHTML = reportsView({
        data: this.reportData, f, canExport: this.access.can(user, 'report.export'),
        canRestock: this.warehouses.some((w) => w.canManage),
      });
      if (was) document.querySelectorAll('[data-rp-unit]').forEach((d) => { if (was.has(d.dataset.rpUnit)) d.open = was.get(d.dataset.rpUnit); });
      if (y !== null) window.scrollTo({ top: y });
    },
    reportSet(key, value) {
      this.reportF ||= {};
      const f = this.reportF;
      f[key] = value;
      if (key === 'period' && value === 'custom' && !f.from) Object.assign(f, reportRange({ period: 'month' }));
      this.run(() => this.renderReports());
    },
    reportExport(format) {
      if (!this.access.can(this.user(), 'report.export')) { UI.toast('⚠ 您沒有匯出報表的權限', 'error'); return; }
      const sheets = reportSheets(this.reportData, this.reportF).filter((s) => s.rows.length);
      if (!sheets.length) { UI.toast('沒有可匯出的資料', 'warn'); return; }
      const name = `報表_${ymd(nowISO())}`;
      UI.download(format === 'csv' ? `${name}.csv` : `${name}.ods`, format === 'csv'
        ? new Blob([BOM + tablesCsv(sheets)], { type: 'text/csv;charset=utf-8;' })
        : new Blob([tablesOds(sheets)], { type: 'application/vnd.oasis.opendocument.spreadsheet' }));
      UI.toast(`⬇ 已匯出 ${sheets.length} 張表`, 'success');
    },
    /* ---------- 🛒 補貨清單：偏低的品項 → 一鍵帶入補貨申請（核准後到貨入庫） ---------- */
    /** @param {string} [warehouseId] 沒給：目前的倉庫（庫存頁）、報表選的倉庫，或第一個要補貨的倉庫 */
    async openRestock(warehouseId = '') {
      const managed = this.warehouses.filter((w) => w.canManage);
      const whId = warehouseId
        || (this.state.view === 'inventory' ? this.state.inv.warehouseId : '')
        || (this.state.view === 'reports' ? this.reportF?.warehouseId : '')
        || (managed.find((w) => w.restockCount) || managed[0])?.id || '';
      const wh = this.warehouses.find((w) => w.id === whId);
      if (!wh) { UI.toast('請先選一個倉庫', 'warn'); return; }
      await this.run(async () => {
        const data = await ds.reports.get({ warehouseId: whId });
        this._restock = { wh, rows: (data.stock?.rows || []).filter((r) => r.warehouseId === whId), showAll: false };
        this._showRestock();
      });
    },
    _showRestock() {
      const { wh, rows, showAll } = this._restock;
      const user = this.user();
      const flows = this.workflows.filter((w) => isRestockFlow(w) && w.active && !w.deleted
        && warehouseIdsOf(w.inventory).includes(wh.id) && this.access.canStart(user, w.id));
      const html = restockModal({ wh, rows, flows, showAll, canDirect: !!wh.canManage, canSetup: this.access.can(user, 'workflow.manage') });
      if (UI.isModalOpen() && $('[data-rs-modal]')) $('[data-rs-modal]').innerHTML = html;
      else UI.openModal(`<div data-rs-modal>${html}</div>`, { label: '補貨清單', wide: true });
      this.restockCount();
    },
    restockShowAll(on) {
      const keep = this._restockPicks();
      this._restock.showAll = on;
      this._showRestock();
      // 已經勾的、改過的數量保留
      document.querySelectorAll('[data-rs-row]').forEach((el) => {
        const k = keep.find((p) => p.item === el.dataset.item);
        el.querySelector('[data-rs-on]').checked = !!k;
        if (k) el.querySelector('[data-rs-qty]').value = k.qty;
      });
      this.restockCount();
    },
    /** 勾了哪些、各補多少 */
    _restockPicks() {
      return [...document.querySelectorAll('[data-rs-row]')].filter((el) => el.querySelector('[data-rs-on]').checked).map((el) => {
        const row = this._restock.rows.find((r) => r.name === el.dataset.item);
        return { item: el.dataset.item, itemId: row?.itemId || '', qty: Math.max(1, Math.floor(Number(el.querySelector('[data-rs-qty]').value) || 0)) };
      });
    },
    /** 整組勾／不勾 */
    restockGroup(el) {
      el.closest('[data-rs-group]').querySelectorAll('[data-rs-on]').forEach((b) => { b.checked = el.checked; });
      this.restockCount();
    },
    /** 一組收起／打開 */
    restockFold(btn) {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? '收起 ▴' : '展開 ▾';
      document.getElementById(btn.getAttribute('aria-controls'))?.classList.toggle('hidden', !open);
    },
    /** 補貨清單打字找：沒有符合的那類整組藏起來（勾好的不會不見，只是暫時看不到） */
    restockFind(text) {
      const words = searchWords(text);
      let shown = 0;
      document.querySelectorAll('[data-rs-row]').forEach((el) => {
        const hit = words.every((w) => el.dataset.pick.includes(w));
        el.classList.toggle('hidden', !hit);
        if (hit) shown++;
      });
      document.querySelectorAll('[data-rs-group]').forEach((g) => {
        g.classList.toggle('hidden', !g.querySelector('[data-rs-row]:not(.hidden)'));
        if (words.length) {
          g.querySelector('ul')?.classList.remove('hidden');
          const b = g.querySelector('[aria-expanded]');
          if (b) { b.setAttribute('aria-expanded', 'true'); b.textContent = '收起 ▴'; }
        }
      });
      $('#rs-none')?.classList.toggle('hidden', shown > 0);
    },
    restockAll(on) {
      document.querySelectorAll('[data-rs-on]').forEach((el) => { el.checked = on; });
      this.restockCount();
    },
    restockCount() {
      const n = this._restockPicks().length;
      const total = document.querySelectorAll('[data-rs-on]').length;
      const all = document.querySelector('[data-rs-all]');
      if (all) { all.checked = !!total && n === total; all.indeterminate = n > 0 && n < total; } // 全選跟著下面連動
      document.querySelectorAll('[data-rs-n]').forEach((el) => { el.textContent = n ? `（${n} 樣）` : ''; });
      // 每一類：整組的勾跟著下面連動、顯示「已勾 n／m」
      document.querySelectorAll('[data-rs-group]').forEach((g) => {
        const boxes = [...g.querySelectorAll('[data-rs-on]')];
        const k = boxes.filter((b) => b.checked).length;
        const head = g.querySelector('[data-rs-gall]');
        head.checked = k === boxes.length; head.indeterminate = k > 0 && k < boxes.length;
        g.querySelector('[data-rs-gn]').textContent = k ? `已勾 ${k}／${boxes.length}` : `${boxes.length} 項`;
      });
      document.querySelectorAll('[data-rs-go]').forEach((el) => { el.disabled = !n; el.classList.toggle('opacity-50', !n); });
    },
    restockGo(workflowId) {
      const picks = this._restockPicks();
      if (!picks.length) { UI.toast('請先勾要補的品項', 'warn'); return; }
      const wf = this.findWorkflow(workflowId);
      const whId = this._restock.wh.id;
      UI.closeModal();
      this.openForm(workflowId, { values: { [wf.inventory.item_field]: picks.map((p) => ({ item: p.item, qty: p.qty, warehouseId: whId })) }, warehouseId: whId });
    },
    /** 東西已經到了、不用核准：直接開進貨單，勾的品項帶進去 */
    async restockDirect() {
      const picks = this._restockPicks();
      const whId = this._restock.wh.id;
      UI.closeModal();
      if (!(this.state.view === 'inventory' && this.state.inv.warehouseId === whId && this.invSummary)) {
        this.jumpTo('inventory', { warehouseId: whId });
        await this.render();
      }
      this.openReceive('', picks.filter((p) => p.itemId).map((p) => ({ itemId: p.itemId, qty: p.qty })));
    },
    /** 還沒有補貨業務：到流程設定（新增業務時選「🛒 補貨／請購」） */
    restockSetup() {
      UI.closeModal();
      this.jumpTo('settings');
      UI.toast('按「＋ 新增業務」，在「📦 庫存連動」選「🛒 補貨／請購」，勾這個倉庫', 'notify', { duration: 9000 });
    },

    /** 報表「申請統計」點業務 → 歷史紀錄搜尋，帶同一段期間 */
    openHistoryFor(workflowId) {
      const r = reportRange(this.reportF || { period: 'month' });
      this.goHistory({ wf: workflowId, from: r.from, to: r.to, unitId: this.reportF?.unitId && this.reportF.unitId !== '-' ? this.reportF.unitId : '' });
    },

    /** 其他畫面的「📜 操作紀錄 ↗」：只看某個人 */
    openAuditFor(userId = '') {
      this.auditF = { period: '30', from: '', to: '', user: userId, cat: '', q: '', trivial: false, failed: false, limit: 200 };
      if (UI.isModalOpen()) UI.closeModal();
      this.go('audit');
    },

    async renderTrash() {
      const user = this.user();
      const can = (p) => this.access.can(user, p);
      const jobs = [
        can('workflow.manage') && ['workflow', () => ds.workflows.deleted()],
        can('workflow.manage') && ['workflowTemplate', () => ds.workflowTemplates.deleted()],
        can('warehouse.manage') && ['warehouse', () => ds.warehouses.deleted()],
        ['item', async () => (await Promise.all(this.warehouses.filter((w) => w.canManage).map((w) => ds.inventory.deletedItems({ warehouseId: w.id })
          .then((rows) => rows.map((r) => ({ ...r, whName: w.name })))))).flat()],
        can('announcement.manage') && ['announcement', () => ds.announcements.deleted()],
        (can('archive.manage') || can('data.manage')) && ['archive', () => ds.archives.deleted()],
        can('unit.manage') && ['unit', () => ds.units.deleted()],
        can('user.manage') && ['user', () => ds.users.deleted()],
        can('asset.manage') && ['asset', () => ds.assets.deleted()],
        can('asset.category') && ['assetCategory', () => ds.assets.deletedCategories()],
        can('register.manage') && ['register', () => ds.registers.deleted()],
      ].filter(Boolean);
      const lists = await Promise.all(jobs.map(([, f]) => f().catch(() => [])));
      const notes = { item: (r) => (r.whName ? `（${esc(r.whName)}）` : ''), user: (r) => (r.originalAccount ? `（帳號 ${esc(r.originalAccount)}）` : '') };
      const sections = jobs.map(([kind], i) => ({ kind, title: TRASH_KINDS[kind], rows: lists[i], note: notes[kind] || (() => '') })).filter((x) => x.rows.length);
      $('#app-main').innerHTML = trashView({ days: this.trashDays ?? TRASH_DEFAULT_DAYS, canSet: can('trash.manage'), sections });
    },

    /** 改保留天數（選了就存）；改短的話，已經超過的會馬上永久刪除 */
    async saveTrashDays(value) {
      const days = Number(value);
      const old = this.trashDays ?? TRASH_DEFAULT_DAYS;
      if (days && (!old || days < old) && !confirm(`改成保留 ${days} 天？\n\n已經刪除超過 ${days} 天的資料會馬上永久刪除，不能恢復。`)) {
        await this._render();
        return;
      }
      await this.run(async () => {
        const r = await ds.settings.saveTrash({ days });
        this.trashDays = r.days;
        setTrashContext({ days: r.days });
        UI.toast(`已改成${r.days ? `刪除 ${r.days} 天後自動永久刪除` : '不自動永久刪除（只能手動）'}${r.purged ? `；已永久刪除 ${r.purged} 筆超過期限的資料` : ''}`, 'success');
        await this._render();
      });
    },

    /**
     * 恢復原狀（各頁最下面「🗑 已刪除」的「↩ 恢復」，或刪除訊息上的「↩ 復原」）
     * 人員：原本的帳號被別人用了 → 請管理員輸入新帳號
     */
    async restoreThing(kind, id) {
      const R = {
        item: () => ds.inventory.restoreItem(id),
        warehouse: () => ds.warehouses.restore(id),
        workflow: () => ds.workflows.restore(id),
        workflowTemplate: () => ds.workflowTemplates.restore(id),
        archive: () => ds.archives.restore(id),
        announcement: () => ds.announcements.restore(id),
        asset: () => ds.assets.restore(id),
        assetCategory: () => ds.assets.restoreCategory(id),
        unit: () => ds.units.restore(id),
        user: (opts) => ds.users.restore(id, opts),
        register: () => ds.registers.restore(id),
      }[kind];
      if (!R) return;
      await this.run(async () => {
        let r;
        try { r = await R(); }
        catch (ex) {
          if (kind !== 'user' || ex?.details?.code !== 'ACCOUNT_TAKEN') throw ex;
          const account = await UI.prompt({ title: '原本的帳號被別人用了', desc: `${ex.message}。請輸入要給他的新帳號（3–20 個英文、數字或 . _ -）`, label: '新帳號', required: true, confirmText: '用這個帳號恢復' });
          if (!account) return;
          r = await R({ account });
        }
        const saved = r?.workflow || r;
        // 公告的名稱是 title；人員的 title 是職稱，要用「姓名 職稱」
        const name = (kind === 'announcement' ? saved?.title : kind === 'user' ? displayName(saved) : saved?.name) || '';
        if (UI.isModalOpen()) UI.closeModal();
        const wfBack = r?.restoredWorkflows || [];
        // 自己恢復的業務不要再跳「🆕 新的申請業務」
        if (this._seen) [kind === 'workflow' ? id : null, ...wfBack.map((w) => w.id)].filter(Boolean).forEach((x) => this._seen.svc.add(x));
        const wfAgain = r?.reattachedWorkflows || [];
        UI.toast(`↩ 已恢復「${name}」${wfBack.length ? `和申請業務「${wfBack.map((w) => w.name).join('、')}」` : ''}${wfAgain.length ? `；「${wfAgain.map((w) => w.name).join('、')}」又可以領這個倉庫的品項了` : ''}${r?.warning ? `：${r.warning}` : ''}${kind === 'user' && saved?.account ? `（帳號 ${saved.account}）` : ''}`, r?.warning ? 'warn' : 'success', r?.warning ? { duration: 9000 } : undefined);
        if (this.state.view === 'org' && this.orgEdit && !this.orgEdit.dirty) this.orgEdit = null; // 組織圖重新載入（恢復的人或單位要出現）
        if (kind === 'workflowTemplate') await this._loadTemplates();
        await this._render();
      });
    },

    /* ================= 庫存 ================= */
    invTab(tab) {
      this.state.inv.tab = tab;
      this.render();
    },

    /** 從庫存總覽點「紀錄」：切到進出紀錄並篩選該品項 */
    invLedgerFor(itemId) {
      this.state.inv = { ...emptyInv(), warehouseId: this.state.inv.warehouseId, tab: 'ledger', query: { ...emptyInv().query, itemId }, list: this._invList() };
      this.render();
    },

    /** 切換倉庫（停留在同一個分頁，篩選條件清空；清單的排序方式保留） */
    invWarehouse(id) {
      const { sort, dir } = this._invList();
      this.state.inv = { ...emptyInv(), tab: this.state.inv.tab, warehouseId: id, list: { ...emptyInvList(), sort, dir } };
      this.render();
    },

    /* ---------- 庫存清單：搜尋、篩選、排序（只在畫面上整理，不用再問後端） ---------- */
    _invList() {
      if (!this.state.inv.list) this.state.inv.list = emptyInvList();
      return this.state.inv.list;
    },

    /**
     * 改搜尋字或篩選
     * @param {'q'|'stock'|'items'} key q＝搜尋字；stock／items＝那個分頁的篩選
     * @param {boolean} toggle 篩選鈕再點一次＝取消
     */
    invList(key, value, toggle = false) {
      const l = this._invList();
      l[key] = toggle && l[key] === value ? '' : String(value ?? '');
      if (key === 'q') {
        // 打字時稍等一下再重畫（品項圖片多時比較順）
        clearTimeout(this._invListTimer);
        this._invListTimer = setTimeout(() => this._renderInvResults(), 120);
      } else this._renderInvResults();
    },

    /** 排序：選單選、或點表頭（點同一欄＝反過來） */
    invSort(key, fromHeader = false) {
      const l = this._invList();
      if (fromHeader && l.sort === key) l.dir = (l.dir || defaultSortDir(key)) === 'desc' ? 'asc' : 'desc';
      else { l.sort = key; l.dir = defaultSortDir(key); }
      this._renderInvResults();
    },

    invSortDir() {
      const l = this._invList();
      l.dir = (l.dir || defaultSortDir(l.sort)) === 'desc' ? 'asc' : 'desc';
      this._renderInvResults();
    },

    invListClear() {
      Object.assign(this._invList(), { q: '', stock: '', items: '', cat: '' });
      const q = $('#inv-q');
      if (q) q.value = '';
      this._renderInvResults();
      q?.focus();
    },

    /** 只重畫清單（搜尋框不動，焦點留在原本的按鈕上） */
    _renderInvResults() {
      const box = $('#inv-results');
      if (!box || !this.invSummary) { this.render(); return; }
      const focused = document.activeElement?.id;
      const refocus = focused && box.contains(document.activeElement);
      const canManage = !!this.currentWarehouse?.canManage;
      box.innerHTML = this.state.inv.tab === 'items'
        ? itemsResults(this.invSummary, canManage, this._invList())
        : stockResults(this.invSummary, canManage, this._invList());
      if (refocus) document.getElementById(focused)?.focus();
    },

    async renderLedger() {
      const seq = ++this._invSeq;
      const result = await ds.inventory.movements({ warehouseId: this.state.inv.warehouseId, ...this.state.inv.query, pageSize: 20 });
      const box = $('#inv-ledger');
      if (seq !== this._invSeq || !box) return;
      const kw = $('#lg-kw');
      const hadFocus = kw && document.activeElement === kw;
      const caret = kw?.selectionStart ?? 0;
      box.innerHTML = ledgerView({ query: this.state.inv.query, result, items: this.invSummary.items });
      if (hadFocus) { const el = $('#lg-kw'); el.focus(); el.setSelectionRange(caret, caret); }
    },

    invFilter(key, value, debounce = false) {
      this.state.inv.query[key] = value;
      this.state.inv.query.page = 1;
      if (debounce) this._debounced(() => this.renderLedger());
      else this.run(() => this.renderLedger());
    },

    invPage(page) {
      this.state.inv.query.page = page;
      this.run(() => this.renderLedger());
    },

    async exportLedger() {
      await this.run(async () => {
        const { items } = await ds.inventory.movements({ warehouseId: this.state.inv.warehouseId, ...this.state.inv.query, page: 1, pageSize: 0 });
        if (!items.length) { UI.toast('沒有可匯出的資料', 'warn'); return; }
        const rows = [['時間', '類型', '品項', '數量', '結存', '單號', '進貨單號', '進貨日期', '供應商', '移轉單號', '移轉對象倉庫', '說明', '經手人'],
          ...items.map((m) => [fmtTime(m.createdAt), MOVEMENT_TYPES[m.type]?.label || m.type, m.itemName,
            m.type === 'OUT' ? -m.qty : m.qty, m.balanceAfter, m.recordId, m.receiptNo || '', m.date, m.supplier, m.transferNo || '', m.counterpartName || '', m.note, m.actorName])];
        UI.download(`${this.currentWarehouse?.name || '庫存'}_進出紀錄_${ymd(nowISO())}.csv`, new Blob([BOM + toCsv(rows)], { type: 'text/csv;charset=utf-8;' }));
        UI.toast(`⬇ 已匯出 ${items.length} 筆`, 'success');
      });
    },

    /** 庫存彈窗共用：顯示錯誤、送出、完成後重繪 */
    _invForm(html, label, submit, { wide = false } = {}) {
      UI.openModal(html, { label, wide });
      $('#inv-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const show = (msg) => { const el = $('#inv-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
        try {
          const msg = await submit(show);
          if (msg === false) return;
          UI.closeModal();
          if (msg) UI.toast(msg, 'success');
          await this.render();
        } catch (ex) {
          if (ex?.status === 401) return this.handleError(ex);
          show(ex.message);
        }
      });
    },

    /* ---------- 🗂️ 類型設定：類型方塊、關鍵字、品項拖到別類；儲存才一次送出 ---------- */
    /**
     * @param {string} [focus] 打開後捲到這個類型（點 📂 圖示進來的）
     * @param {string} [warehouseId] 哪個倉庫；沒給＝庫存頁目前的倉庫
     */
    async openItemTypes(focus = '', warehouseId = '') {
      const id = warehouseId || this.currentWarehouse?.id || '';
      const wh = this.warehouses.find((w) => w.id === id);
      if (!wh?.canManage) { UI.toast('要有這個倉庫的管理權限才能設定類型', 'warn'); return; }
      if (UI.isModalOpen() && $('#wf-form') && !confirm('打開類型設定會關掉正在填的申請表，確定嗎？')) return;
      await this.run(async () => {
        const here = this.state.view === 'inventory' && this.currentWarehouse?.id === id && this.invSummary;
        const summary = here ? this.invSummary : await ds.inventory.summary({ warehouseId: id });
        this._types = {
          wh, cats: {}, undo: [], dirty: false,
          items: summary.items.map(({ id: itemId, name, category }) => ({ id: itemId, name, category: category || '' })),
          types: (summary.types || []).map((t) => ({ name: t.name, words: [...(t.words || [])], from: t.name })),
        };
        UI.openModal(`<div data-types-wrap>${itemTypesModal(this._types)}</div>`, { label: '類型設定', wide: true });
        // 視窗打開時會先把焦點放在第一個按鈕，等一下再捲到這一類
        if (focus) setTimeout(() => {
          const card = [...document.querySelectorAll('[data-types-wrap] [data-type-drop]')].find((el) => el.dataset.typeDrop === focus);
          if (!card) return;
          card.querySelector('input')?.focus({ preventScroll: true });
          card.scrollIntoView({ block: 'start' });
          card.classList.add('ring-4');
          setTimeout(() => card.classList.remove('ring-4'), 1600);
        }, 80);
      });
    },
    _typesShow() {
      const wrap = $('[data-types-wrap]');
      if (!wrap) return;
      const box = wrap.querySelector('.overflow-y-auto');
      const top = box?.scrollTop || 0;
      wrap.innerHTML = itemTypesModal(this._types);
      const nb = wrap.querySelector('.overflow-y-auto');
      if (nb) nb.scrollTop = top;
    },
    /** 改之前先記下來（↩ 復原） */
    _typesPush() {
      const st = this._types;
      st.undo.push(JSON.stringify({ types: st.types, cats: st.cats }));
      if (st.undo.length > 50) st.undo.shift();
      st.dirty = true;
    },
    _typesNameOk(name, skip = -1) {
      if (!name) return '類型名稱不能空白';
      if (name.length > TYPE_NAME_MAX) return `類型名稱最多 ${TYPE_NAME_MAX} 字`;
      if (name === OTHER_GROUP) return `「${OTHER_GROUP}」是保留的，請換個名稱`;
      if (this._types.types.some((t, i) => i !== skip && t.name === name)) return `已經有「${name}」了`;
      return '';
    },
    typesRename(i, value) {
      const st = this._types;
      const name = String(value || '').trim();
      const old = st.types[i]?.name;
      if (!old || name === old) return;
      const bad = this._typesNameOk(name, i);
      if (bad) { UI.toast(`⚠ ${bad}`, 'warn'); this._typesShow(); return; }
      this._typesPush();
      st.types[i].name = name;
      // 視窗裡剛指定到舊名稱的也跟著換（之前存過的由後端依 from 換）
      Object.keys(st.cats).forEach((id) => { if (st.cats[id] === old) st.cats[id] = name; });
      st.items.forEach((it) => { if (it.category === old && !(it.id in st.cats)) st.cats[it.id] = name; });
      this._typesShow();
    },
    typesWords(i, value) {
      const st = this._types;
      const words = splitWords(value);
      if (JSON.stringify(words) === JSON.stringify(st.types[i]?.words || [])) return;
      this._typesPush();
      st.types[i].words = words;
      this._typesShow();
    },
    typesMove(i, d) {
      const st = this._types;
      const j = i + d;
      if (j < 0 || j >= st.types.length) return;
      this._typesPush();
      [st.types[i], st.types[j]] = [st.types[j], st.types[i]];
      this._typesShow();
    },
    typesRemove(i) {
      const st = this._types;
      const t = st.types[i];
      if (!t) return;
      this._typesPush();
      st.types.splice(i, 1);
      Object.keys(st.cats).forEach((id) => { if (st.cats[id] === t.name) st.cats[id] = ''; });
      this._typesShow();
      UI.toast(`🗑 已拿掉類型「${t.name}」，裡面指定的品項改回自動歸類`, 'info', { action: { label: '↩ 復原', onClick: () => this.typesUndo() } });
    },
    typesAdd() {
      const st = this._types;
      let name = '新類型';
      for (let n = 2; st.types.some((t) => t.name === name); n += 1) name = `新類型${n}`;
      this._typesPush();
      st.types.push({ name, words: [], from: '' });
      this._typesShow();
      const inputs = document.querySelectorAll('[data-types-wrap] input[aria-label="類型名稱"]');
      const el = inputs[inputs.length - 1];
      el?.scrollIntoView({ block: 'center' });
      el?.focus(); el?.select();
    },
    typesDrag(e, id) {
      e.dataTransfer.setData('text/plain', id);
      e.dataTransfer.effectAllowed = 'move';
    },
    typesOver(e, el) {
      e.preventDefault();
      el.classList.add('ring-4');
    },
    typesDrop(e, el) {
      e.preventDefault();
      el.classList.remove('ring-4');
      const id = e.dataTransfer.getData('text/plain');
      if (id) this._typesAssign(id, el.dataset.typeDrop);
    },
    /** @param {string} name 類型名稱；'' ＝改回自動 */
    _typesAssign(id, name) {
      const st = this._types;
      const it = st.items.find((x) => x.id === id);
      if (!it) return;
      const cur = typeOfItem(st, it);
      if (name ? !cur.auto && cur.name === name : cur.auto) return;
      this._typesPush();
      st.cats[id] = name;
      this._typesShow();
    },
    /** 點品項：選要移到哪一類（不方便拖的時候） */
    typesPick(id, btn) {
      const st = this._types;
      const it = st.items.find((x) => x.id === id);
      if (!it) return;
      const cur = typeOfItem(st, it);
      const opts = [
        ...st.types.map((t) => ({ v: t.name, label: `📂 ${t.name}`, hint: '', cur: !cur.auto && cur.name === t.name, cls: 'border-slate-300 hover:bg-blue-50' })),
        { v: OTHER_GROUP, label: `📦 ${OTHER_GROUP}`, hint: '不放任何類型', cur: !cur.auto && cur.name === OTHER_GROUP, cls: 'border-slate-300 hover:bg-blue-50' },
        { v: '', label: '↺ 自動（依關鍵字）', hint: `會放在「${guessCategory(it.name, st.types)}」`, cur: cur.auto, cls: 'border-dashed border-slate-400 hover:bg-slate-100' },
      ];
      this._cellPop(btn, `把「${it.name}」移到…`, opts, (v) => this._typesAssign(id, v));
    },
    typesUndo() {
      const st = this._types;
      const last = st.undo.pop();
      if (!last) return;
      Object.assign(st, JSON.parse(last));
      st.dirty = st.undo.length > 0;
      this._typesShow();
    },
    typesClose() {
      if (this._types?.dirty && !confirm('類型設定還沒儲存，確定要關掉？')) return;
      UI.closeModal();
    },
    async typesSave() {
      const st = this._types;
      await this.run(async () => {
        const r = await ds.inventory.saveTypes({
          warehouseId: st.wh.id,
          types: st.types.map(({ name, words, from }) => ({ name, words, from })),
          items: Object.entries(st.cats).map(([id, category]) => ({ id, category })),
        });
        UI.closeModal();
        UI.toast(`🗂️ 已儲存「${st.wh.name}」的類型${r.changed ? `（${r.changed} 個品項換了類型）` : ''}`, 'success');
        this.catalog = await ds.inventory.catalog(); // 申請時選品項的分組也跟著換
        await this.render();
      });
    },

    /** 進貨單：可多個品項，現有品項或自訂新品項 */
    /** @param {{ itemId: string, qty: number }[]} [preset] 預先帶入好幾行（🛒 補貨清單） */
    openReceive(itemId = '', preset = []) {
      this._rcSeq = Math.max(preset.length, 1);
      this._invForm(receiveModal(this.invSummary.items, itemId, preset), '進貨單', async (show) => {
        const input = { warehouseId: this.state.inv.warehouseId, date: $('#rc-date').value, supplier: $('#rc-supplier').value, note: $('#rc-note').value, lines: this._readReceiptLines() };
        const check = validateReceipt(input, { items: this.invSummary.items });
        if (!check.ok) { show(check.errors.slice(0, 4).join('\n')); return false; }
        const { newItems } = check.value;
        if (newItems.length && !confirm(`會新增 ${newItems.length} 個品項到品項清單：\n${newItems.map((i) => `・${i.name}（${i.unit}）`).join('\n')}\n\n${t('stock.minimum')} 0、沒有圖片，之後可在品項設定修改。確定登記？`)) return false;
        const r = await ds.inventory.receive(input);
        const created = r.createdItems.length ? `，新增品項：${r.createdItems.map((i) => i.name).join('、')}` : '';
        return `📦 進貨單 ${r.receiptNo}：${r.movements.length} 個品項已入庫${created}`;
      }, { wide: true });
    },

    /** 讀出進貨單每一行；完全空白的行略過，row = 畫面上的行號 */
    _readReceiptLines() {
      return [...document.querySelectorAll('#rc-lines [data-rc-line]')].map((el, i) => {
        const v = (k) => el.querySelector(`[data-k="${k}"]`)?.value ?? '';
        const item = v('item');
        if (item === NEW_ITEM) return { row: i + 1, newName: v('name'), unit: readUnitPick(el.querySelector('[data-k="unit"]'), el.querySelector('[data-k="unit-other"]')), qty: v('qty') };
        if (!item && !v('qty').trim()) return null;
        return { row: i + 1, itemId: item, qty: v('qty') };
      }).filter(Boolean);
    },

    _renumberReceipt() {
      document.querySelectorAll('#rc-lines [data-rc-line]').forEach((el, i) => {
        el.querySelector('[data-rc-no]').textContent = i + 1;
        el.querySelector('[data-k="item"]').setAttribute('aria-label', `第 ${i + 1} 行品項`);
      });
    },

    addReceiptLine() {
      const n = ++this._rcSeq;
      $('#rc-lines').insertAdjacentHTML('beforeend', receiptLineHtml(this.invSummary.items, n));
      this._renumberReceipt();
      this._openItemPicker(`rc-${n}-item`);
    },
    /** 新加的一行：品項選擇器直接打開 */
    _openItemPicker(id) {
      const d = document.getElementById(`gp-ip-${id}`);
      if (!d) return;
      d.open = true;
      (d.querySelector('input[type="search"]') || d.querySelector('summary'))?.focus();
    },

    removeReceiptLine(n) {
      const lines = document.querySelectorAll('#rc-lines [data-rc-line]');
      const el = document.querySelector(`#rc-lines [data-rc-line="${n}"]`);
      if (!el) return;
      if (lines.length === 1) {
        // 只剩一行：清空，不刪除
        el.outerHTML = receiptLineHtml(this.invSummary.items, n);
        this._renumberReceipt();
        return;
      }
      el.remove();
      this._renumberReceipt();
    },

    /** 單位選「＋ 自己輸入」：打開輸入框 */
    unitPicked(id) {
      const sel = document.getElementById(id);
      const other = document.getElementById(`${id}-other`);
      if (!sel || !other) return;
      const on = sel.value === OTHER_UNIT;
      other.classList.toggle('hidden', !on);
      if (on) other.focus();
    },

    /** 換品項：選「新品項」時展開名稱與單位；現有品項顯示單位 */
    receiptLineChanged(n) {
      const sel = $(`#rc-${n}-item`);
      const isNew = sel.value === NEW_ITEM;
      $(`#rc-${n}-new`).classList.toggle('hidden', !isNew);
      const unit = isNew ? '' : (this.invSummary?.items || []).find((i) => i.id === sel.value)?.unit;
      $(`#rc-${n}-unit`).textContent = unit ? `（${unit}）` : '';
      if (isNew) $(`#rc-${n}-name`).focus();
    },

    /* ---------- 🔁 倉庫之間移轉 ---------- */
    /** 可以移入的倉庫：自己能管理、啟用中、不是目前這個 */
    _transferTargets() {
      return this.warehouses.filter((w) => w.canManage && w.active && w.id !== this.state.inv.warehouseId);
    },
    openTransfer(itemId = '') {
      const from = this.warehouses.find((w) => w.id === this.state.inv.warehouseId);
      if (!from) return;
      this._tfSeq = 1;
      const targets = this._transferTargets();
      this._invForm(transferModal(from, this.invSummary.items, targets, { selected: itemId, canAddWarehouse: this.access.can(this.user(), 'warehouse.manage') }),
        `從${from.name}移轉`, async (show) => {
          const input = { fromWarehouseId: from.id, toWarehouseId: $('#tf-to')?.value || '', note: $('#tf-note')?.value || '', lines: this._readTransferLines() };
          if (!input.toWarehouseId) { show('請選擇要移到哪個倉庫'); return false; }
          const to = targets.find((w) => w.id === input.toWarehouseId);
          const toSummary = await ds.inventory.summary({ warehouseId: to.id });
          const check = validateTransfer(input, { fromItems: this.invSummary.items, toItems: toSummary.items, availableOf: (i) => i.available });
          if (!check.ok) { show(check.errors.slice(0, 4).join('\n')); return false; }
          const lines = check.value.lines.map((l) => `・${l.name} × ${l.qty} ${l.unit}${l.isNew ? `（「${to.name}」沒有這個品項，會新增）` : '（加到現有的）'}`);
          if (!confirm(`從「${from.name}」移到「${to.name}」：\n${lines.join('\n')}\n\n確定移轉？`)) return false;
          const r = await ds.inventory.transfer(input);
          const created = r.createdItems.length ? `，「${r.to.name}」新增品項：${r.createdItems.map((i) => i.name).join('、')}` : '';
          return `🔁 移轉單 ${r.transferNo}：${r.lines.length} 個品項已移到「${r.to.name}」${created}`;
        }, { wide: true });
    },
    /** 讀出移轉單每一行；完全空白的行略過 */
    _readTransferLines() {
      return [...document.querySelectorAll('#tf-lines [data-tf-line]')].map((el, i) => {
        const v = (k) => el.querySelector(`[data-k="${k}"]`)?.value ?? '';
        if (!v('item') && !v('qty').trim()) return null;
        return { row: i + 1, itemId: v('item'), qty: v('qty') };
      }).filter(Boolean);
    },
    _renumberTransfer() {
      document.querySelectorAll('#tf-lines [data-tf-line]').forEach((el, i) => {
        el.querySelector('[data-tf-no]').textContent = i + 1;
        el.querySelector('[data-k="item"]').setAttribute('aria-label', `第 ${i + 1} 行品項`);
      });
    },
    addTransferLine() {
      const n = ++this._tfSeq;
      $('#tf-lines').insertAdjacentHTML('beforeend', transferLineHtml(this.invSummary.items, n));
      this._renumberTransfer();
      this._openItemPicker(`tf-${n}-item`);
    },
    removeTransferLine(n) {
      const lines = document.querySelectorAll('#tf-lines [data-tf-line]');
      const el = document.querySelector(`#tf-lines [data-tf-line="${n}"]`);
      if (!el) return;
      if (lines.length === 1) {
        el.outerHTML = transferLineHtml(this.invSummary.items, n);
        this._renumberTransfer();
        return;
      }
      el.remove();
      this._renumberTransfer();
    },

    /** 進出紀錄：只看某張進貨單 */
    invLedgerReceipt(receiptNo) {
      this.state.inv = { ...emptyInv(), warehouseId: this.state.inv.warehouseId, tab: 'ledger', query: { ...emptyInv().query, keyword: receiptNo } };
      this.render();
    },

    /* ================= 倉庫（積木）與資料權限 ================= */
    /** 勾選器的結果（勾了「所有人」就只留所有人） */
    _readPicker(name) {
      // 被上面（整個單位、職稱）帶著勾的人不另外存
      const list = [...document.querySelectorAll(`[data-picker="${name}"]`)].filter(accessPicked).map((el) => el.value);
      return list.includes(EVERYONE) ? [EVERYONE] : list;
    },

    /** 新增倉庫／倉庫設定（基本資料需 warehouse.manage；誰能看／管需 access.manage） */
    /**
     * @param {string|null} id
     * @param {{ inEditor?: boolean, onSaved?: (wh) => void }} [ctx] 從流程編輯器新增：不另外建立申請業務，存好後自動選上
     */
    openWarehouseForm(id = null, { inEditor = false, onSaved = null, location = '' } = {}) {
      return this.run(async () => {
        const wh = id ? this.warehouses.find((w) => w.id === id) : null;
        const can = (p) => this.access.can(this.user(), p);
        const opts = {
          canBasic: can('warehouse.manage'), canAccess: can('access.manage'),
          canCreateWorkflow: !inEditor && can('warehouse.manage') && can('workflow.manage'),
        };
        opts.users = opts.canAccess ? await ds.users.list() : [];
        opts.org = this.org;
        opts.joinable = opts.canCreateWorkflow ? this._joinableWorkflows() : [];
        opts.locations = opts.canBasic ? (await ds.locations.list()).locations : [];
        opts.presetLocation = location;
        this._invForm(warehouseModal(wh, opts), wh ? `倉庫設定：${wh.name}` : '新增倉庫', async () => {
          const input = { ...(wh ? { id: wh.id } : {}) };
          if (opts.canBasic) {
            Object.assign(input, {
              name: $('#wh-name').value, location: $('#wh-loc').value, note: $('#wh-note').value,
              icon: document.querySelector('input[name="wh-icon"]:checked')?.value || '📦', active: wh ? $('#wh-active').checked : true,
            });
          }
          if (opts.canAccess) Object.assign(input, { managers: this._readPicker('wh-managers'), viewers: this._readPicker('wh-viewers') });
          // 同仁怎麼申請：加到現有業務／建立新的業務／先不要
          const mode = wh ? 'none' : document.querySelector('input[name="wh-wf-mode"]:checked')?.value || 'none';
          const createWorkflow = mode === 'new';
          const joinWorkflowId = mode.startsWith('join:') ? mode.slice(5) : '';
          const { warehouse, workflow } = await ds.warehouses.save(input, { createWorkflow, joinWorkflowId });
          if (onSaved) {
            onSaved(warehouse);
            return `✅ 已建立「${warehouse.name}」，已幫你選上。之後可以用「前往新增品項 ↗」補品項`;
          }
          this.state.inv = { ...emptyInv(), warehouseId: warehouse.id };
          if (joinWorkflowId && workflow) return `✅ 已建立「${warehouse.name}」，加到申請業務「${workflow.name}」`;
          return workflow ? `✅ 已建立「${warehouse.name}」與申請業務「${workflow.name}」` : `✅ 已儲存「${warehouse.name}」`;
        }, { wide: true });
      });
    },

    /** 倉庫還沒有申請業務：一鍵建立「○○領用」 */
    createWarehouseWorkflow(whId) {
      return this.run(async () => {
        const wh = this.warehouses.find((w) => w.id === whId);
        if (!wh) return;
        if (!confirm(`替「${wh.name}」建立申請業務？\n\n流程：單位主管審核 → 倉庫管理人員扣帳\n品項選項會自動等於這個倉庫的品項，之後可在「⚙️ 流程設定」修改。`)) return;
        const { workflow } = await ds.warehouses.save({ id: wh.id }, { createWorkflow: true });
        UI.toast(`✅ 已建立申請業務「${workflow.name}」，同仁在「📝 申請」就看得到`, 'success');
        await this._render();
      });
    },

    /** 現有、有庫存連動的申請業務（新倉庫可以加進去；流程一樣就不用另外建一個） */
    _joinableWorkflows() {
      return (this.workflows || []).filter((w) => w.inventory?.enabled && !w.deleted).map((w) => ({ id: w.id, name: w.name, icon: w.icon }));
    },

    /** 倉庫還沒有申請業務：加到現有的業務（流程一樣，同仁在同一個業務選品項） */
    joinWarehouseWorkflow(whId, wfId) {
      return this.run(async () => {
        const wh = this.warehouses.find((w) => w.id === whId);
        const wf = this.workflows.find((w) => w.id === wfId);
        if (!wh || !wf) return;
        if (!confirm(`把「${wh.name}」加到申請業務「${wf.name}」？\n\n同仁在「${wf.name}」就能選這個倉庫的品項（依倉庫分組）；流程一樣，扣帳交給「${wh.name}」的管理人員。\n之後可在「⚙️ 流程設定」的「📦 庫存連動」取消勾選。`)) return;
        const { workflow } = await ds.warehouses.save({ id: wh.id }, { joinWorkflowId: wf.id });
        UI.toast(`✅ 「${workflow.name}」現在也可以領「${wh.name}」的品項了`, 'success');
        await this._render();
      });
    },

    /** 🔐 資料權限：倉庫的管理／查看 */
    openWarehouseAccess(id) {
      return this.run(async () => {
        const wh = this.warehouses.find((w) => w.id === id);
        if (!wh) return;
        const users = await ds.users.list();
        this._invForm(warehouseAccessModal(wh, users, this.org), `${wh.name} 資料權限`, async () => {
          await ds.warehouses.save({ id, managers: this._readPicker('wh-managers'), viewers: this._readPicker('wh-viewers') });
          return `✅ 已更新「${wh.name}」的資料權限`;
        }, { wide: true });
      });
    },

    /** 🔐 資料權限：誰可以申請、誰可以查看某業務的全部單據（只存有改的） */
    openWorkflowViewers(id) {
      return this.run(async () => {
        const wf = this.workflows.find((w) => w.id === id);
        if (!wf) return;
        const users = await ds.users.list();
        const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
        this._invForm(workflowViewersModal(wf, users, this.org), `${wf.name} 資料權限`, async () => {
          const startBy = this._readPicker('wf-start');
          const viewers = this._readPicker('wf-viewers');
          if (!startBy.length && (wf.start_by || []).length && !confirm(`「${wf.name}」沒有勾任何人可以申請：之後只有系統管理員能申請。確定？`)) return false;
          if (!same(startBy, wf.start_by)) await ds.workflows.setStartBy(id, startBy);
          if (!same(viewers, wf.viewers)) await ds.workflows.setViewers(id, viewers);
          return `✅ 已更新「${wf.name}」的權限`;
        }, { wide: true });
      });
    },

    openAdjust(itemId = '') {
      this._invForm(adjustModal(this.invSummary.items, itemId), '盤點調整', async (show) => {
        const input = { itemId: $('#aj-item').value, counted: $('#aj-count').value, reason: $('#aj-reason').value };
        const check = validateAdjustment(input);
        if (!check.ok) { show(check.errors[0]); return false; }
        const item = this.invSummary.items.find((i) => i.id === input.itemId);
        if (item && !confirm(`「${item.name}」系統數量 ${item.stock}，實際 ${check.value.counted}，差額 ${check.value.counted - item.stock > 0 ? '+' : ''}${check.value.counted - item.stock}。確定調整？`)) return false;
        const m = await ds.inventory.adjust(input);
        return `✓ 已調整 ${m.itemName}，目前 ${m.balanceAfter}`;
      });
    },

    /* ---------- 📍 地點管理：倉庫依地點分類，拖到別的地點就整個搬過去 ---------- */
    /** @param {string} focusId 從倉庫卡片點進來：先選好這個倉庫 */
    async openLocations(focusId = '') {
      return this.run(async () => {
        const data = await ds.locations.list();
        this._loc = { locations: data.locations, warehouses: data.warehouses, sel: focusId ? [focusId] : [], editing: '', drag: null };
        this._locRender();
      });
    },
    _locArgs() {
      const L = this._loc;
      return { ...L, canAddWarehouse: this.access.can(this.user(), 'warehouse.manage') };
    },
    _locRender() {
      if ($('#loc-body')) $('#loc-body').innerHTML = locationsBody(this._locArgs());
      else UI.openModal(locationsModal(this._locArgs()), { label: '地點管理', wide: true });
      if (this._loc.editing) setTimeout(() => $('#loc-rename')?.select(), 30);
    },
    _locErr(ex) {
      if (ex?.status === 401) return this.handleError(ex);
      const el = $('#loc-err');
      if (!el) return UI.toast(`⚠ ${ex.message}`, 'error');
      el.textContent = `⚠ ${ex.message}`;
      el.classList.remove('hidden');
      return undefined;
    },
    /** 改完重新讀：地點視窗、後面的庫存頁都更新 */
    async _locReload() {
      const data = await ds.locations.list();
      Object.assign(this._loc, { locations: data.locations, warehouses: data.warehouses });
      if (this.state.view === 'inventory') await this.render();
      if (UI.isModalOpen() && $('#loc-body')) this._locRender();
    },
    locToggle(id) {
      const L = this._loc;
      L.sel = L.sel.includes(id) ? L.sel.filter((x) => x !== id) : [...L.sel, id];
      this._locRender();
    },
    locClearSel() {
      this._loc.sel = [];
      this._locRender();
    },
    /** 框選（ui/marquee.js）：Shift／⌘ 加選，不然換成這次框到的；點空白處＝取消選取 */
    locSelBox(picked, { additive = false } = {}) {
      const L = this._loc;
      if (!L || !$('#loc-body')) return;
      const ids = picked.whs || [];
      L.sel = additive ? [...new Set([...L.sel, ...ids])] : ids;
      this._locRender();
    },
    locDragStart(ev, id) {
      const L = this._loc;
      if (!L) return;
      L.drag = L.sel.includes(id) ? [...L.sel] : [id];
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `wh:${L.drag.join(',')}`);
    },
    _locUnmark() {
      document.querySelectorAll('[data-loc-zone]').forEach((el) => { el.style.background = ''; el.style.borderColor = ''; });
    },
    locDragEnd() {
      if (this._loc) this._loc.drag = null;
      this._locUnmark();
    },
    locDragOver(ev) {
      if (!this._loc?.drag) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      this._locUnmark();
      Object.assign(ev.currentTarget.style, DROP_HI.move);
    },
    locDragLeave(ev) {
      if (!ev.currentTarget.contains(ev.relatedTarget)) Object.assign(ev.currentTarget.style, { background: '', borderColor: '' });
    },
    async locDrop(ev, name) {
      ev.preventDefault();
      const ids = this._loc?.drag || [];
      this.locDragEnd();
      await this._locMove(ids, name);
    },
    /** 點選的替代方式：選好的倉庫搬到這個地點 */
    locMoveHere(name) { return this._locMove(this._loc.sel, name); },
    async _locMove(ids, location) {
      const L = this._loc;
      const list = ids.filter((id) => (L.warehouses.find((w) => w.id === id)?.location || '') !== location);
      if (!list.length) return;
      try {
        const r = await ds.locations.move({ warehouseIds: list, location });
        L.sel = [];
        UI.toast(`📍 ${r.moved.map((m) => m.name).join('、')} → ${location ? `「${location}」` : '未指定地點'}`, 'success');
        await this._locReload();
      } catch (ex) { this._locErr(ex); }
    },
    /** 新增地點；有選好的倉庫 → 一起搬進去 */
    async locAdd() {
      const L = this._loc;
      const name = $('#loc-new').value;
      try {
        const r = L.sel.length ? await ds.locations.move({ warehouseIds: L.sel, location: name }) : await ds.locations.save({ name });
        const moved = r.moved?.length ? `，搬進去：${r.moved.map((m) => m.name).join('、')}` : '';
        UI.toast(`📍 已新增地點「${r.location ?? r.name}」${moved}`, 'success');
        L.sel = [];
        await this._locReload();
        $('#loc-new')?.focus();
      } catch (ex) { this._locErr(ex); }
    },
    locEdit(name) {
      this._loc.editing = name;
      this._locRender();
    },
    async locRename(from) {
      try {
        const r = await ds.locations.save({ from, name: $('#loc-rename').value });
        this._loc.editing = '';
        if (r.name !== from) UI.toast(`📍「${from}」改名為「${r.name}」${r.moved ? `（${r.moved} 個倉庫一起改）` : ''}`, 'success');
        await this._locReload();
      } catch (ex) { this._locErr(ex); }
    },
    async locRemove(name) {
      const n = this._loc.warehouses.filter((w) => (w.location || '') === name).length;
      if (!confirm(`刪除地點「${name}」？${n ? `\n裡面的 ${n} 個倉庫會變成「未指定地點」（倉庫和品項都不會刪）。` : ''}`)) return;
      try {
        await ds.locations.remove({ name });
        UI.toast(`🗑 已刪除地點「${name}」${n ? `，${n} 個倉庫改成未指定地點` : ''}`, 'success');
        this._loc.sel = [];
        await this._locReload();
      } catch (ex) { this._locErr(ex); }
    },
    /** ↗ 前往這個倉庫（看不到庫存的倉庫：只能在這裡搬） */
    locGo(id) {
      const w = this.warehouses.find((x) => x.id === id && x.canView);
      if (!w) { UI.toast('您沒有查看這個倉庫庫存的權限（可以搬它的地點）', 'warn'); return; }
      UI.closeModal();
      this.state.view = 'inventory';
      this.invWarehouse(id);
    },
    locNewWarehouse(name) {
      this.openWarehouseForm(null, { location: name });
    },

    /* ---------- 🗄️ 歸檔設定：拖曳決定哪個業務歸到哪、要不要印紙本、紙本放哪 ---------- */
    async renderArchiveSetup({ live = false } = {}) {
      if (live && (this._as?.drag || this._as?.editing || UI.isModalOpen())) return; // 正在拖、改名、開著視窗：先不要重畫
      const board = await ds.archives.board();
      // 讀資料的這一下剛好開始拖：不要重畫（重畫會把拖著的東西換掉、「拖著什麼」也會不見 → 放不下去），放下後會再讀
      if (live && (this._as?.drag || this.dragPreview?.active() || this.touchDrag?.active())) return;
      this._as = {
        sel: { kind: '', ids: [] }, editing: '', q: '', place: '',
        // 🧩 拖曳（預設）／📋 清單，記住上次的選擇（換新的 key：之前預設是清單，大家先回到拖曳）
        mode: localStorage.getItem('wfproto.archiveView') === 'list' ? 'list' : 'board',
        ...(this._as || {}), drag: live ? this._as?.drag || null : null, board, canStorage: !!this._allowed?.storage,
      };
      if (live && $('#as-body')) {
        const y = window.scrollY;
        $('#as-body').innerHTML = archiveSetupBody(this._as);
        window.scrollTo({ top: y });
      } else $('#app-main').innerHTML = archiveSetupView(this._as);
    },
    _asRender() {
      if (!$('#as-body')) return;
      const A = this._as;
      // 地點被改名、刪掉了：篩選回到全部
      if (A.place && A.place !== '__e' && !A.board.locations.includes(A.place) && !A.board.targets.some((t) => placesOf(t).includes(A.place))) A.place = '';
      if ($('#as-place')) $('#as-place').innerHTML = archivePlaceOptions(A.board, A.place);
      $('#as-body').innerHTML = archiveSetupBody(A);
      if (this._as.editing) setTimeout(() => $('#as-rename')?.select(), 30);
    },
    /** 改完重新讀：畫面、流程設定用的歸檔目標都更新 */
    async _asReload() {
      const [board, archives] = await Promise.all([ds.archives.board(), ds.archives.list()]);
      this._as.board = board;
      this.archives = archives;
      this._asRender();
    },
    _asErr(ex) {
      if (ex?.status === 401) return this.handleError(ex);
      const el = $('#as-err');
      if (!el) return UI.toast(`⚠ ${ex.message}`, 'error');
      el.textContent = `⚠ ${ex.message}`;
      el.classList.remove('hidden');
      el.scrollIntoView?.({ block: 'nearest' });
      return undefined;
    },
    /** 📋 清單／🧩 拖曳 */
    asMode(mode) {
      const A = this._as;
      if (!A || A.mode === mode) return;
      A.mode = mode === 'board' ? 'board' : 'list';
      A.sel = { kind: '', ids: [] };
      A.editing = '';
      localStorage.setItem('wfproto.archiveView', A.mode);
      $('#app-main').innerHTML = archiveSetupView(A);
    },
    /** 搜尋、只看某個地點：兩種看法共用（輸入框不重畫，打字不會中斷） */
    asSearch(q) {
      this._as.q = q;
      this._asRender();
    },
    asPlace(place) {
      this._as.place = place;
      this._asRender();
    },
    /** 📋 清單：直接選「辦完歸到」 */
    asAssignOne(id, targetId) {
      if (!targetId) return undefined;
      return this._asAssign([id], targetId);
    },
    /** 📋 清單：被駁回的單也歸檔 */
    async asRejected(id, on) {
      const w = this._as.board.workflows.find((x) => x.id === id);
      if (!w) return;
      try {
        if (!w.targetId) throw new Error(`請先選「${w.name}」辦完歸到哪裡`);
        await ds.archives.assign({ workflowIds: [id], targetId: w.targetId, includeRejected: !!on });
        UI.toast(`🗄️「${w.name}」被駁回的單${on ? '也會' : '不會'}歸檔`, 'success');
        await this._asReload();
      } catch (ex) { this._asErr(ex); await this._asReload().catch(() => {}); }
    },
    /** 點一下＝選／不選；一次只選一種（業務或歸檔目標），換另一種就重選 */
    asToggle(kind, id) {
      const A = this._as;
      if (!A) return;
      const ids = A.sel.kind === kind ? A.sel.ids : [];
      const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
      A.sel = { kind: next.length ? kind : '', ids: next };
      this._asRender();
    },
    asClearSel() {
      this._as.sel = { kind: '', ids: [] };
      this._asRender();
    },
    /** 框選（ui/marquee.js）：框到歸檔目標的標題就選目標，不然選業務；Shift／⌘ 加選；點空白處、Esc＝取消選取 */
    asSelBox(picked, { additive = false } = {}) {
      const A = this._as;
      if (!A || A.mode !== 'board' || !$('#as-body')) return;
      const kind = picked.ats?.length ? 'at' : picked.wfs?.length ? 'wf' : '';
      const ids = kind === 'at' ? picked.ats : kind === 'wf' ? picked.wfs : [];
      if (additive && !kind) return;
      A.sel = additive && A.sel.kind === kind ? { kind, ids: [...new Set([...A.sel.ids, ...ids])] } : { kind, ids };
      this._asRender();
    },
    /** from：從哪一格拖出來的（歸檔目標的紙本放好幾個地點時，拖的是那一份） */
    asDragStart(ev, kind, id, from = '') {
      const A = this._as;
      if (!A) return;
      A.drag = { kind, ids: A.sel.kind === kind && A.sel.ids.includes(id) ? [...A.sel.ids] : [id], from };
      // 從紙本地點拖出歸檔目標：別的存放地點會分成「搬過來／複製一份」兩半（styles.css 的 .as-split）
      if (kind === 'at' && from) {
        document.body.dataset.asDrag = 'paper';
        ev.target?.closest?.('[data-as-zone]')?.setAttribute('data-as-src', '');
      }
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `${kind}:${A.drag.ids.join(',')}`);
      this._asLastDrag = A.drag; // 中途畫面被重畫、「拖著什麼」不見了，還找得到
    },
    /** 現在拖著什麼（{ kind, ids }） */
    _asDragOf(ev) {
      if (this._as?.drag) return this._as.drag;
      // 這一頁開始的拖曳還在進行中（不是從別的地方拖進來的檔案、文字）
      return this.dragPreview?.active() || this.touchDrag?.active() ? this._asLastDrag || null : null;
    },
    _asUnmark() {
      document.querySelectorAll('[data-as-zone], [data-at-card]').forEach((el) => { el.style.background = ''; el.style.borderColor = ''; });
      document.querySelectorAll('[data-as-half].is-over').forEach((el) => el.classList.remove('is-over'));
    },
    /** 存放地點分成兩半：上半＝搬過來、下半＝複製一份 */
    asSplitOver(ev) {
      if (this._asDragOf(ev)?.kind !== 'at') return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = ev.currentTarget.dataset.asHalf === 'copy' ? 'copy' : 'move';
      if (ev.currentTarget.classList.contains('is-over')) return;
      this._asUnmark();
      ev.currentTarget.classList.add('is-over');
    },
    asSplitLeave(ev) {
      if (!ev.currentTarget.contains(ev.relatedTarget)) ev.currentTarget.classList.remove('is-over');
    },
    async asSplitDrop(ev, location, copy) {
      const d = this._asDragOf(ev);
      if (d?.kind !== 'at' || !d.ids.length) return;
      ev.preventDefault();
      this.asDragEnd();
      await this._asPlace(d.ids, 'paper', location, { from: d.from || '', copy: copy || ev.altKey || ev.ctrlKey });
    },
    asDragEnd() {
      if (this._as) this._as.drag = null;
      delete document.body.dataset.asDrag;
      document.querySelectorAll('[data-as-src]').forEach((el) => el.removeAttribute('data-as-src'));
      this._asLastDrag = null;
      this._asUnmark();
    },
    _asOver(ev, kind) {
      if (this._asDragOf(ev)?.kind !== kind) return;
      ev.preventDefault();
      const copy = kind === 'at' && (ev.altKey || ev.ctrlKey); // ⌥ Option／Ctrl＝複製
      ev.dataTransfer.dropEffect = copy ? 'copy' : 'move';
      this._asUnmark();
      Object.assign(ev.currentTarget.style, copy ? DROP_HI.copy : DROP_HI.move);
    },
    /** 業務拖到歸檔目標上 */
    asWfOver(ev) { this._asOver(ev, 'wf'); },
    asLeave(ev) {
      if (!ev.currentTarget.contains(ev.relatedTarget)) Object.assign(ev.currentTarget.style, { background: '', borderColor: '' });
    },
    async asWfDrop(ev, targetId) {
      const d = this._asDragOf(ev);
      if (d?.kind !== 'wf' || !d.ids.length) return;
      ev.preventDefault();
      this.asDragEnd();
      await this._asAssign(d.ids, targetId);
    },
    /** 一整格（只做電子／存放地點）：歸檔目標＝搬過來；業務＝歸到這一格的目標（放在卡片上的由卡片處理） */
    asBoxOver(ev) {
      if (ev.defaultPrevented) return; // 裡面的卡片收了
      const k = this._asDragOf(ev)?.kind;
      if (k) this._asOver(ev, k);
    },
    async asBoxDrop(ev, kind, location) {
      if (ev.defaultPrevented) return;
      const d = this._asDragOf(ev);
      if (!d?.ids.length) return;
      ev.preventDefault();
      this.asDragEnd();
      if (d.kind === 'at') await this._asPlace(d.ids, kind, location, { from: d.from || '', copy: ev.altKey || ev.ctrlKey });
      else if (d.kind === 'wf') await this._asWfToPlace(d.ids, kind, location);
    },
    /**
     * 業務拖到一整格：這一格只有一個歸檔目標（只做電子：預設的電子歸檔）→ 直接歸過去；
     * 好幾個 → 問要哪一個；空的 → 新增一個放這裡
     */
    async _asWfToPlace(ids, kind, location) {
      const A = this._as;
      const here = A.board.targets.filter((t) => t.active && (kind === 'electronic' ? t.kind === 'electronic' : placesOf(t).includes(location)));
      const one = kind === 'electronic' ? here.find((t) => t.id === DEFAULT_ARCHIVE_TARGET_ID) || (here.length === 1 ? here[0] : null) : here.length === 1 ? here[0] : null;
      if (one) return this._asAssign(ids, one.id);
      A.pending = { ids, kind, location };
      if (!here.length) return this.asPickTarget('');
      const names = ids.map((id) => A.board.workflows.find((w) => w.id === id)?.name).filter(Boolean);
      UI.openModal(archivePickTargetModal({ names, place: kind === 'electronic' ? '' : location, targets: here }), { label: '歸到哪一個歸檔目標' });
    },
    /** 選好（或新增）要歸到的歸檔目標 */
    asPickTarget(targetId) {
      const p = this._as?.pending;
      if (!p) return;
      this._as.pending = null;
      if (UI.isModalOpen()) UI.closeModal();
      if (targetId) return this._asAssign(p.ids, targetId);
      this.openArchiveTargetForm(null, { preset: { kind: p.kind, location: p.location }, onSaved: (t) => this._asAssign(p.ids, t.id) });
    },
    /** 點選的替代方式：選好的業務歸到這個目標 */
    asAssignHere(targetId) { return this._asAssign(this._as.sel.ids, targetId); },
    async _asAssign(ids, targetId, { undo = true } = {}) {
      const A = this._as;
      const list = ids.filter((id) => A.board.workflows.find((w) => w.id === id)?.targetId !== targetId);
      if (!list.length) return;
      // 原本歸到哪（復原用）
      const before = new Map(list.map((id) => [id, A.board.workflows.find((w) => w.id === id)?.targetId || '']));
      try {
        const r = await ds.archives.assign({ workflowIds: list, targetId });
        A.sel = { kind: '', ids: [] };
        const back = async () => {
          const groups = new Map();
          before.forEach((from, id) => { if (from) groups.set(from, [...(groups.get(from) || []), id]); });
          try {
            for (const [from, wids] of groups) await ds.archives.assign({ workflowIds: wids, targetId: from });
            UI.toast('↩ 已復原', 'success');
          } catch (ex) { this._asErr(ex); }
          await this._asReload();
        };
        if (r.moved.length) UI.toast(`🗄️ ${r.moved.map((m) => m.name).join('、')} → 之後歸到「${r.target.name}」`, 'success', undo ? { action: { label: '↩ 復原', onClick: back } } : undefined);
        await this._asReload();
      } catch (ex) { this._asErr(ex); }
    },
    /** 點選的替代方式：選好的歸檔目標搬到這裡（只做電子／某個存放地點） */
    asPlaceHere(kind, location) { return this._asPlace(this._as.sel.ids, kind, location); },
    /**
     * 歸檔目標搬到「只做電子」或某個存放地點
     * from：從哪一格拖出來的（紙本放好幾個地點的只搬那一份）；copy：複製＝原本的地點留著，再多放一份（同時存兩個地方）
     */
    async _asPlace(ids, kind, location, { from = '', copy = false } = {}) {
      const A = this._as;
      const byId = new Map(A.board.targets.map((t) => [t.id, t]));
      const paper = (t) => t.kind !== 'electronic';
      if (copy && kind === 'electronic') {
        UI.toast('每一格都有電子檔，不用複製到「只做電子」；要拿掉紙本就直接拖過來（不要按 ⌥）', 'info');
        return;
      }
      const moving = ids.map((id) => byId.get(id)).filter((t) => t && (kind === 'electronic' ? paper(t) : !placesOf(t).includes(location)));
      const list = moving.map((t) => t.id);
      if (!list.length) return;
      // 預設的電子歸檔（新業務預設歸到這裡）改成紙本：先問，確認了就解開
      const builtin = kind === 'paper' ? moving.find((t) => t.builtin) : null;
      if (builtin && !confirm(this._builtinAsk(builtin, `改成「電子＋紙本」，紙本放「${location}」`))) return;
      try {
        const r = await ds.archives.place({ targetIds: list, kind, location, from, copy, ...(builtin ? { unlock: true } : {}) });
        A.sel = { kind: '', ids: [] };
        // 照每個目標原本的地點放回去（原本的存放地點被刪掉了也會加回來）
        const setPlaces = async (pick, done) => {
          try {
            for (const m of r.moved) await ds.archives.place({ targetIds: [m.id], places: pick(m) });
            UI.toast(done, 'success');
          } catch (ex) { this._asErr(ex); }
          await this._asReload();
        };
        const undo = { label: '↩ 復原', onClick: () => setPlaces((m) => m.before, '↩ 已復原') };
        // 搬過來的：原本的地點也留著＝兩邊都放
        const both = r.moved.filter((m) => m.before.length && m.after.length);
        const keepBoth = { label: '📄 兩邊都放', onClick: () => setPlaces((m) => [...new Set([...m.after, ...m.before])], `📄 紙本兩邊都放：${both.map((m) => m.name).join('、')}`) };
        const names = r.moved.map((m) => m.name).join('、');
        const text = copy ? `📄 ${names} → 紙本也放「${r.location}」（同時存 ${Math.max(...r.moved.map((m) => m.after.length))} 個地方）`
          : kind === 'paper' ? `📍 ${names} → 電子＋紙本放「${r.location}」`
            : r.moved.map((m) => (m.after.length ? `📍 ${m.name} 不再放「${m.from}」（還放在「${m.after.join('」「')}」）` : `💾 ${m.name} → 只做電子歸檔（不用印紙本）`)).join('；');
        if (r.moved.length) UI.toast(text, 'success', { actions: [undo, ...(!copy && kind === 'paper' && both.length ? [keepBoth] : [])], duration: 6000 });
        await this._asReload();
      } catch (ex) { this._asErr(ex); }
    },
    asNewTarget(kind, location) {
      this.openArchiveTargetForm(null, { preset: { kind, location } });
    },
    asEditTarget(id) {
      this.openArchiveTargetForm(id);
    },
    /** ⚙ 單一業務：歸到哪、被駁回的也歸檔 */
    asWfSettings(id) {
      const A = this._as;
      const wf = A?.board?.workflows.find((w) => w.id === id);
      if (!wf) return;
      UI.openModal(archiveWfModal({ wf, targets: A.board.targets, locations: A.board.locations, canFlow: this.access.can(this.user(), 'workflow.manage') }), { label: `${wf.name}的歸檔設定` });
      $('#as-wf-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const show = (msg) => { const el = $('#as-wf-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
        const targetId = document.querySelector('input[name="as-wf-target"]:checked')?.value || '';
        if (!targetId) return show('請選擇辦完之後要歸到哪裡');
        try {
          const r = await ds.archives.assign({ workflowIds: [id], targetId, includeRejected: $('#as-wf-rej').checked });
          UI.closeModal();
          if (r.moved.length) UI.toast(`🗄️ 已更新「${wf.name}」的歸檔設定：歸到「${r.target.name}」`, 'success');
          await this._asReload();
        } catch (ex) {
          if (ex?.status === 401) return this.handleError(ex);
          show(ex.message);
        }
        return undefined;
      });
    },
    asEditWorkflow(id) {
      UI.closeModal();
      this.openWorkflowEditor(id);
    },
    asEditLocation(name) {
      this._as.editing = name;
      this._asRender();
    },
    async asRenameLocation(from) {
      try {
        const r = await ds.archives.saveLocation({ from, name: $('#as-rename').value });
        this._as.editing = '';
        if (this._as.place === from) this._as.place = r.name;
        if (r.name !== from) UI.toast(`📍「${from}」改名為「${r.name}」${r.moved ? `（${r.moved} 個歸檔目標一起改）` : ''}`, 'success');
        await this._asReload();
      } catch (ex) { this._asErr(ex); }
    },
    async asRemoveLocation(name) {
      const inside = this._as.board.targets.filter((t) => placesOf(t).includes(name));
      if (inside.length) { this._asErr({ message: `「${name}」還放著：${inside.map((t) => t.name).join('、')}，請先把它們拖到別的地方` }); return; }
      try {
        await ds.archives.removeLocation({ name });
        UI.toast(`🗑 已刪除存放地點「${name}」`, 'success', { action: { label: '↩ 復原', onClick: async () => {
          try { await ds.archives.saveLocation({ name }); UI.toast(`↩ 已把「${name}」加回來`, 'success'); } catch (ex) { this._asErr(ex); }
          await this._asReload();
        } } });
        await this._asReload();
      } catch (ex) { this._asErr(ex); }
    },
    /** 新增存放地點；有選好的歸檔目標 → 一起搬進去 */
    async asAddLocation() {
      const A = this._as;
      const name = $('#as-new-loc').value;
      const ids = A.sel.kind === 'at' ? A.sel.ids : [];
      try {
        if (ids.length && name.trim()) {
          await ds.archives.saveLocation({ name });
          await this._asPlace(ids, 'paper', name.trim().replace(/\s+/g, ' '));
        } else {
          const r = await ds.archives.saveLocation({ name });
          UI.toast(`📍 已新增存放地點「${r.name}」`, 'success');
          await this._asReload();
        }
        $('#as-new-loc')?.focus();
      } catch (ex) { this._asErr(ex); }
    },

    /* ---------- 📋 盤存表：匯出（看得到的倉庫）、匯入（能管理的倉庫）放在同一個視窗 ---------- */
    async openStocktake(tab = 'export', { resume = false } = {}) {
      const prev = this._st || {};
      const cur = this.state.inv.warehouseId;
      this._st = {
        tab, month: prev.month || monthKey(nowISO()), format: prev.format || 'ods',
        selected: [cur].filter(Boolean), title: STOCKTAKE_DEFAULT_TITLE, imp: {},
        // 關掉時還有沒存的修改 → 「打開繼續改」接著改
        ...(resume ? { month: monthKey(nowISO()), selected: prev.selected || [], edits: prev.edits || {}, open: prev.open } : {}),
      };
      try { this._st.title = (await ds.settings.stocktake()).title; } catch (ex) { if (ex?.status === 401) return this.handleError(ex); }
      this._stRender();
    },
    _stRender() {
      const st = this._st;
      const canAddWarehouse = this.access.can(this.user(), 'warehouse.manage');
      const html = stocktakeModal({ ...st, warehouses: this.warehouses, months: monthOptions(nowISO()), canAddWarehouse });
      if ($('#st-root')) $('#st-root').outerHTML = html;
      else UI.openModal(html, { label: '盤存表', wide: true, onClose: () => this._stClosed() });
      if (st.tab === 'export' || !(this.warehouses.some((w) => w.canManage) || canAddWarehouse)) this.stRefresh();
      else this._stImportRender();
    },
    stTab(tab) {
      if ($('#st-title')) this._st.title = $('#st-title').value;
      this._st.tab = tab;
      this._stRender();
    },
    stFormat(v) {
      this._st.format = v;
      this.stTab('export');
    },
    /** 全選 ↔ 只留目前的倉庫 */
    stAll() {
      const st = this._st;
      const views = this.warehouses.filter((w) => w.canView).map((w) => w.id);
      st.selected = views.every((id) => st.selected.includes(id)) ? [this.state.inv.warehouseId].filter(Boolean) : views;
      this.stTab('export');
    },
    /** 匯出：選的月份、倉庫 → 預覽 */
    async stRefresh() {
      const st = this._st;
      if (!st || !$('#st-preview')) return;
      st.month = $('#st-month')?.value || st.month;
      const boxes = [...document.querySelectorAll('input[name="st-wh"]')];
      if (boxes.length) {
        st.selected = boxes.filter((b) => b.checked).map((b) => b.value);
        boxes.forEach((b) => b.closest('label').className = b.closest('label').className
          .replace(/border-(blue-700|slate-300) bg-(blue-50|white)/, b.checked ? 'border-blue-700 bg-blue-50' : 'border-slate-300 bg-white'));
      }
      const seq = (st.seq = (st.seq || 0) + 1);
      try {
        const sheets = await Promise.all(st.selected.map((id) => ds.inventory.stocktake({ warehouseId: id, month: st.month })));
        if (seq !== st.seq || !$('#st-preview')) return;
        st.sheets = sheets;
        // 展開的倉庫：重畫後保持展開（第一次：只有一個倉庫就展開）
        const shown = [...document.querySelectorAll('#st-preview details[data-wh]')];
        if (shown.length) st.open = new Set(shown.filter((d) => d.open).map((d) => d.dataset.wh));
        const current = st.month === monthKey(nowISO());
        if (!current) st.edits = {}; // 以前的月份不能改
        Object.keys(st.edits || {}).forEach((id) => { if (!st.selected.includes(id)) delete st.edits[id]; }); // 取消勾選的倉庫：不改了
        const pastHint = !current && sheets.some((x) => this.warehouses.find((w) => w.id === x.warehouseId)?.canManage);
        $('#st-preview').innerHTML = stocktakePreview(sheets, { edits: st.edits || {}, open: st.open || null, pastHint });
        this._stBar();
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        if ($('#st-preview')) $('#st-preview').innerHTML = `<p class="rounded-xl border-2 border-red-400 bg-red-50 p-3 font-semibold text-red-800" role="alert">⚠ ${esc(ex.message)}</p>`;
      }
    },
    /* ✏️ 盤存表直接改（本月、能管理那個倉庫＝跟匯入同一個權限）：改格子 → 💾 儲存 → ↩ 復原 */
    _stCount() {
      return Object.values(this._st?.edits || {}).reduce((n, items) => n + Object.keys(items).length, 0);
    },
    _stBar() {
      if ($('#st-editbar')) $('#st-editbar').innerHTML = stocktakeEditBar(this._stCount());
    },
    /** 記下修改（還沒存）：盤存↔餘存互算；同一格在電腦表格、手機卡片的輸入框跟著變；改過的格子標顏色 */
    stEdit(el) {
      const st = this._st;
      const [wh, itemId, f] = el.dataset.st.split('|');
      const r = st.sheets?.find((x) => x.warehouseId === wh)?.rows.find((x) => x.itemId === itemId);
      if (!r) return;
      const mine = ((st.edits ||= {})[wh] ||= {});
      const e = (mine[itemId] ||= {});
      const v = el.value;
      const sync = (k, val) => document.querySelectorAll(`#st-preview [data-st="${CSS.escape(k)}"]`).forEach((x) => { if (x !== el && x.value !== val) x.value = val; });
      sync(el.dataset.st, v);
      if (f === 'opening' || f === 'closing') {
        const t = v.trim().replace(/[,，\s]/g, '');
        const n = /^-?\d+$/.test(t) ? Number(t) : null;
        const closing = n === null ? t : f === 'closing' ? n : n + r.in - r.out;
        if (closing === r.closing) delete e.closing; else e.closing = closing;
        const other = f === 'opening' ? 'closing' : 'opening';
        if (n !== null) sync(`${wh}|${itemId}|${other}`, String(other === 'closing' ? closing : closing - r.in + r.out));
      } else {
        const orig = f === 'unit' ? r.unit : r.itemNote || '';
        if (v.trim() === orig) delete e[f]; else e[f] = v;
      }
      if (!Object.keys(e).length) delete mine[itemId];
      document.querySelectorAll(`#st-preview [data-st-row="${CSS.escape(`${wh}|${itemId}`)}"] input[data-st]`).forEach((x) => {
        const xf = x.dataset.st.split('|')[2];
        const on = xf === 'opening' || xf === 'closing' ? e.closing !== undefined : e[xf] !== undefined;
        x.classList.toggle('border-amber-500', on); x.classList.toggle('bg-amber-50', on);
        x.classList.toggle('border-slate-300', !on); x.classList.toggle('bg-white', !on);
      });
      $('#st-err')?.classList.add('hidden');
      this._stBar();
    },
    /** 像試算表：Enter／↓ 到下一列同一欄，Shift+Enter／↑ 上一列；最後一列按 Enter → 💾 儲存 */
    stKey(ev) {
      if (ev.isComposing || !['Enter', 'ArrowDown', 'ArrowUp'].includes(ev.key)) return;
      const el = ev.target;
      const f = el.dataset.st.split('|')[2];
      const list = [...document.querySelectorAll('#st-preview input[data-st]')].filter((x) => x.dataset.st.endsWith(`|${f}`) && x.offsetParent !== null);
      const next = list[list.indexOf(el) + (ev.key === 'ArrowUp' || (ev.key === 'Enter' && ev.shiftKey) ? -1 : 1)];
      ev.preventDefault();
      if (next) { next.focus(); next.select(); }
      else if (ev.key === 'Enter' && this._stCount()) $('#st-editbar button:last-child')?.focus();
    },
    stCancelEdits() {
      this._st.edits = {};
      this.stRefresh();
    },
    async stSaveEdits() {
      const st = this._st;
      const show = (msg) => { const el = $('#st-err'); if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } };
      const rowOf = (wh, id) => st.sheets?.find((x) => x.warehouseId === wh)?.rows.find((x) => x.itemId === id);
      const batches = Object.entries(st.edits || {}).map(([warehouseId, items]) => ({
        warehouseId,
        changes: Object.entries(items).map(([itemId, e]) => ({
          itemId,
          ...(e.closing !== undefined ? { count: e.closing, was: rowOf(warehouseId, itemId)?.closing } : {}),
          ...(e.unit !== undefined ? { unit: e.unit } : {}),
          ...(e.note !== undefined ? { note: e.note } : {}),
        })),
      })).filter((b) => b.changes.length);
      if (!batches.length) return;
      const done = [];
      try {
        for (const b of batches) {
          done.push(await ds.inventory.editStocktake(b));
          delete st.edits[b.warehouseId]; // 一個倉庫存好了就清掉（下一個倉庫失敗時不會重複存）
        }
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
      if (!done.length) return;
      this._stDone(done, '💾 已儲存');
      await this.stRefresh();
      this._render({ live: true });
    },
    /** 存好了：講改了什麼＋↩ 復原（把數量、單位、備考改回去；數量也是記成盤點調整） */
    _stDone(results, verb) {
      const list = results.flatMap((r) => r.changes);
      const adjusted = results.reduce((n, r) => n + r.adjusted, 0);
      const warnings = results.flatMap((r) => r.warnings || []);
      const undo = results.map((r) => ({
        warehouseId: r.warehouseId,
        changes: r.changes.map((c) => ({
          itemId: c.itemId,
          ...(c.diff ? { count: c.stock, was: c.count } : {}),
          ...(c.unitFrom !== undefined ? { unit: c.unitFrom } : {}),
          ...(c.noteFrom !== undefined ? { note: c.noteFrom } : {}),
        })),
      })).filter((u) => u.changes.length);
      const names = list.slice(0, 3).map((c) => `「${c.name}」`).join('') + (list.length > 3 ? ` 等 ${list.length} 項` : '');
      const msg = list.length ? `${verb}${names}${adjusted ? `（${adjusted} 項數量記成盤點調整）` : ''}` : '沒有要改的（跟系統一樣）';
      UI.toast([msg, ...warnings.map((w) => `⚠ ${w}`)].join('\n'), warnings.length ? 'warn' : 'success', {
        duration: warnings.length ? 12000 : 8000,
        ...(undo.length && verb !== '↩ 已復原' ? { action: { label: '↩ 復原', onClick: () => this.run(async () => {
          const back = [];
          for (const u of undo) back.push(await ds.inventory.editStocktake(u));
          this._stDone(back, '↩ 已復原');
          if ($('#st-preview')) await this.stRefresh();
          this._render({ live: true });
        }) } } : {}),
      });
    },
    /** 關掉視窗時還有沒存的修改：提醒＋可以打開繼續改 */
    _stClosed() {
      const n = this._stCount();
      if (!n) return;
      UI.toast(`✏️ 盤存表還有 ${n} 項沒儲存`, 'warn', { duration: 15000, action: { label: '打開繼續改', onClick: () => this.openStocktake('export', { resume: true }) } });
    },
    async stDownload() {
      const st = this._st;
      const show = (msg) => { const el = $('#st-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
      if (!st.selected.length) return show('請至少選一個倉庫');
      if (this._stCount()) return show('還有修改沒儲存：先按「💾 儲存」（或「✕ 不改了」）再下載');
      try {
        const sheets = await Promise.all(st.selected.map((id) => ds.inventory.stocktake({ warehouseId: id, month: st.month })));
        const title = cleanTitle($('#st-title').value) || STOCKTAKE_DEFAULT_TITLE;
        // 改了標題：能管理倉庫的人改了就記下來，下次（別人）匯出也用這個標題
        if (title !== st.title && this.warehouses.some((w) => w.canManage)) {
          try { st.title = (await ds.settings.saveStocktake({ title })).title; } catch { /* 存不了就只用在這一次 */ }
        }
        const name = stocktakeFileName(st.month, st.format);
        UI.download(name, st.format === 'csv'
          ? new Blob([BOM + stocktakeCsv(sheets, { title })], { type: 'text/csv;charset=utf-8;' })
          : new Blob([stocktakeOds(sheets, { title })], { type: 'application/vnd.oasis.opendocument.spreadsheet' }));
        UI.toast(`⬇ 已下載「${name}」（${sheets.map((s) => s.warehouseName).join('、')}）`, 'success');
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
    },
    _stManageable() { return this.warehouses.filter((w) => w.canManage && w.active !== false); },
    /** ⬇ 庫存匯入的空白範本：工作表名稱用現在的倉庫（沒有倉庫就「文具用品」） */
    stTemplate() {
      const cur = (this.warehouses || []).find((w) => w.id === this.state.inv.warehouseId);
      UI.download('庫存匯入範本.xlsx', new Blob([tablesXlsx(stocktakeTemplateSheets(cur?.name))], { type: XLSX_MIME }));
      UI.toast('⬇ 已下載範本：一張工作表＝一個倉庫，填好名稱、單位、數量後回來「📥 從 Excel 匯入」', 'success', { duration: 7000 });
    },
    _stImportRender() {
      if (!$('#st-import')) return;
      $('#st-import').innerHTML = stocktakeImportBody(this._st.imp, this._stManageable(), { canAddWarehouse: this.access.can(this.user(), 'warehouse.manage') });
    },
    stPickFile(input) {
      const file = input.files?.[0];
      input.value = '';
      if (file) this._stRead(file);
    },
    stDrop(e) {
      e.preventDefault();
      e.currentTarget?.classList.remove('ring-4');
      const file = e.dataTransfer?.files?.[0];
      if (file) this._stRead(file);
    },
    /** 讀檔 → 找出每一張盤存表 → 猜要匯到哪個倉庫 → 每張先比對 */
    async _stRead(file) {
      const imp = { fileName: file.name, loading: true };
      this._st.imp = imp;
      this._stImportRender();
      try {
        const book = await readSpreadsheet(file);
        const manage = this._stManageable();
        const labels = Object.fromEntries(manage.map((w) => [w.id, w.sheetLabel || '']));
        const found = book.sheets.flatMap((s) => readTables(s.rows).map((t) => ({ sheet: s.name, ...t })));
        const used = new Set();
        const canAdd = this.access.can(this.user(), 'warehouse.manage');
        imp.tables = found.map((t, i) => {
          let target = guessWarehouse(t, manage.filter((w) => !used.has(w.id)), labels);
          const cur = this.state.inv.warehouseId;
          if (!target && found.length === 1 && manage.some((w) => w.id === cur)) target = cur; // 只有一張表：猜不到就匯到目前的倉庫
          // 新倉庫的名稱：表上的類別《文具用品》，沒有就用工作表名稱（去掉 _1202 這種日期）
          const newName = (t.label || String(t.sheet || '').replace(/[_\s-]*\d{3,8}$/, '') || '倉庫').slice(0, 20);
          if (!target && canAdd && !this.warehouses.some((w) => w.name === newName)) target = `new:${i}`; // 猜不到：新增一個倉庫（剛架好的系統）
          if (target) used.add(target);
          return { ...t, target, newName, plan: null, loading: !!target, error: '' };
        });
      } catch (ex) {
        imp.error = ex.message;
      }
      imp.loading = false;
      if (this._st.imp !== imp) return;
      this._stImportRender();
      await Promise.all((imp.tables || []).map((t, i) => (t.target ? this._stPlan(i) : null)));
    },
    _stInput(t, apply) {
      if (t.target.startsWith('new:')) return { warehouseId: '', newWarehouse: { name: t.newName }, rows: t.rows, fileName: this._st.imp.fileName, title: t.title, label: t.label, month: t.month, apply };
      return { warehouseId: t.target, rows: t.rows, fileName: this._st.imp.fileName, title: t.title, label: t.label, month: t.month, apply };
    },
    async _stPlan(i) {
      const imp = this._st.imp;
      const t = imp.tables[i];
      const seq = (t.seq = (t.seq || 0) + 1);
      t.plan = null;
      t.error = '';
      t.loading = !!t.target;
      this._stImportRender();
      if (!t.target) return;
      try {
        const plan = await ds.inventory.importStocktake(this._stInput(t, false));
        if (seq !== t.seq) return;
        t.plan = plan;
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        if (seq !== t.seq) return;
        t.error = ex.message;
      }
      t.loading = false;
      if (this._st.imp === imp) this._stImportRender();
    },
    stTarget(i, id) {
      this._st.imp.tables[i].target = id;
      this._stPlan(i);
    },
    /** 新倉庫改名字 → 再比對一次（名字重複會告訴他） */
    stNewName(i, v) {
      this._st.imp.tables[i].newName = String(v || '').trim().slice(0, 20);
      this._stPlan(i);
    },
    async stApply() {
      const imp = this._st.imp;
      const list = imp.tables.filter((t) => t.target && t.plan && !t.error);
      $('#st-apply').disabled = true;
      const done = [];
      try {
        for (const t of list) {
          if (t.target.startsWith('new:')) { // 先建倉庫（可以的話順便建「○○領用」申請業務，同仁才申請得到）
            const { warehouse } = await ds.warehouses.save({ name: t.newName, icon: '📦', location: '', note: '', active: true },
              { createWorkflow: this.access.can(this.user(), 'workflow.manage') });
            t.target = warehouse.id;
          }
          done.push(await ds.inventory.importStocktake(this._stInput(t, true)));
        }
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        const el = $('#st-err');
        el.textContent = `⚠ ${done.length ? `已匯入 ${done.map((r) => r.warehouseName).join('、')}；` : ''}${ex.message}`;
        el.classList.remove('hidden');
        $('#st-apply').disabled = false;
        return;
      }
      UI.closeModal();
      const what = (a) => [a.created && `新增 ${a.created} 個品項`, a.adjusted && `調整 ${a.adjusted} 個數量`, a.updated && `更新 ${a.updated} 個單位／備考`].filter(Boolean).join('、') || '數字都一樣';
      UI.toast(`📥 已匯入盤存表｜${done.map((r) => `${r.warehouseName}：${what(r.applied)}`).join('；')}`, 'success');
      await this.render();
    },

    openItemForm(id = null, presetName = '') {
      const item = id ? this.invSummary.items.find((i) => i.id === id) : null;
      this._itemImage = item?.image || '';
      this._invForm(itemModal(item, presetName, this.invSummary.items, this.invSummary.types || [], !!this.currentWarehouse?.canManage), item ? `編輯 ${item.name}` : '新增品項', async (show) => {
        const input = {
          ...(item || {}), name: item ? item.name : $('#it-name').value, unit: readUnitPick($('#it-unit'), $('#it-unit-other')),
          safety_stock: $('#it-safety').value, note: $('#it-note').value, category: $('#it-cat').value, active: item ? $('#it-active').checked : true,
          image: this._itemImage, warehouseId: item?.warehouseId || this.state.inv.warehouseId,
        };
        const check = validateItem(input, { others: this.invSummary.items.filter((i) => i.id !== item?.id), existing: item, terms: getTerms() });
        if (!check.ok) { show(check.errors[0]); return false; }
        const saved = await ds.inventory.saveItem(input);
        return `✅ 已儲存品項「${saved.name}」`;
      });
    },

    /** 新增品項：打名稱時，分類的提示跟著換（不填就用這個） */
    itemCatGuess(name) {
      const el = $('#it-cat [data-auto]');
      if (el) el.textContent = autoLabel(guessCategory(name, this.invSummary?.types || []));
    },

    /** 品項設定：選照片（先縮小再預覽） */
    async pickItemImage(input) {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try {
        this._itemImage = await resizeImage(file);
        $('#it-img-preview').innerHTML = `<img src="${this._itemImage}" alt="新圖片預覽" class="w-full h-full object-cover">`;
      } catch (err) {
        UI.toast(`⚠ ${err.message}`, 'error');
      }
    },

    clearItemImage() {
      this._itemImage = '';
      $('#it-img-preview').innerHTML = '<span aria-hidden="true">📦</span>';
    },

    /** 點縮圖放大（倉庫管理人員在庫存頁可以更換或移除圖片） */
    previewImage(itemId) {
      const own = this.state.view === 'inventory' ? this.invSummary?.items.find((i) => i.id === itemId) : null;
      const item = own || this.catalog.find((i) => i.id === itemId);
      const canManage = !!own && !!this.currentWarehouse?.canManage;
      if (item?.image) UI.openModal(imagePreviewModal(item, { canManage }), { label: `${item.name} 圖片`, wide: true });
    },

    /** 直接上傳／更換品項圖片（庫存頁縮圖的 📷上傳、預覽視窗的「更換圖片」） */
    uploadItemImage(itemId, input) {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return undefined;
      return this.run(async () => {
        const item = await this._itemForImage(itemId);
        const image = await resizeImage(file);
        await ds.inventory.saveItem({ ...item, image });
        UI.toast(`✅ 已更新「${item.name}」的圖片`, 'success');
        await this._afterImageChange(itemId);
      });
    },

    removeItemImage(itemId) {
      return this.run(async () => {
        const item = await this._itemForImage(itemId);
        if (!confirm(`確定移除「${item.name}」的圖片？`)) return;
        await ds.inventory.saveItem({ ...item, image: '' });
        UI.toast(`已移除「${item.name}」的圖片`, 'success');
        await this._afterImageChange(itemId);
      });
    },

    async _itemForImage(itemId) {
      const items = (await ds.inventory.summary({ warehouseId: this.state.inv.warehouseId })).items;
      const item = items.find((i) => i.id === itemId);
      if (!item) throw new Error('找不到此品項，請重新整理');
      return item;
    },

    /** 換圖後：重畫頁面；若預覽視窗開著就換成新圖（已移除則關閉） */
    async _afterImageChange(itemId) {
      const previewOpen = !!$('#modal-root [data-image-preview]');
      UI.closeModal();
      await this._render();
      if (previewOpen) this.previewImage(itemId);
    },

    /* ================= 🗺️ 組織圖（單位・層級・職稱・人員） ================= */
    /** 載入；有還沒儲存的修改時保留（例如剛在視窗裡新增了人員或單位） */
    /** 組織圖上每個人有沒有臨時開啟的權限（⏱ 標記） */
    async _loadOrgGrants() {
      if (!this.orgEdit) return;
      try { this.orgEdit.grants = await ds.grants.list({ status: 'active' }); } catch { this.orgEdit.grants = []; }
      try { this.orgEdit.delegations = await ds.delegations.list({ status: 'active' }); } catch { this.orgEdit.delegations = []; }
    },

    async loadOrg() {
      const users = await ds.users.list();
      this.admin = { ...(this.admin || {}), users }; // 點人名開「編輯人員」會用到
      const fresh = JSON.parse(JSON.stringify(this.orgData));
      const e = this.orgEdit;
      if (e?.dirty) {
        // 新增的單位補進草稿、刪除的單位移出草稿
        const kept = e.draft.units.filter((u) => fresh.units.some((x) => x.id === u.id));
        if (kept.length !== e.draft.units.length) { e.draft.units = kept; e.sel = null; } // 選取用的是單位的順序，刪了就取消選取
        fresh.units.forEach((u) => { if (!e.draft.units.some((x) => x.id === u.id)) e.draft.units.push(u); });
        e.draft.units.forEach((u) => { const f = fresh.units.find((x) => x.id === u.id); if (f) { u.name = f.name; u.active = f.active; } });
        if (e.peopleOrdered) {
          // 拖曳改了人員順序還沒儲存：照拖好的順序（新來的人排在後面）
          const pos = new Map(e.users.map((u, k) => [u.id, k]));
          users.sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
        }
        e.users = users;
      } else {
        this.orgEdit = { draft: fresh, users, moves: {}, dirty: false, sel: null, drag: null, open: e?.open || new Set(), grants: e?.grants || [] };
      }
      await this._loadOrgGrants();
      this.renderOrg();
    },

    /** 人員（套用還沒儲存的移動） */
    _orgPeople() {
      const e = this.orgEdit;
      return e.users.filter((u) => u.active).map((u) => (e.moves[u.id] ? { ...u, ...e.moves[u.id], moved: true } : u));
    },

    renderOrg() {
      const e = this.orgEdit;
      const can = (p) => this.access.can(this.user(), p);
      const y = window.scrollY;
      const main = $('#app-main');
      const keep = scrollSnapshot(main); // 展開「👥 職稱（N位）」、選人：組織圖左右捲到的位置不要跳回最前面
      main.innerHTML = orgTabs('org', can) + orgModeSwitch('org', can) + orgView({
        draft: e.draft, people: this._orgPeople(), sel: e.sel, open: e.open, dirty: e.dirty, mobileUnit: e.mobileUnit || 0, grants: e.grants || [], delegations: e.delegations || [],
        caps: { editPeople: can('user.manage'), editUnits: can('unit.manage'), grant: can('permission.grant'), delegate: can('delegation.manage') },
      });
      scrollRestore(main, keep);
      window.scrollTo(0, y);
    },

    _orgChanged() { this.orgEdit.dirty = true; this.orgEdit.sel = null; this.renderOrg(); },

    /** 手機：切換要看的單位（選取的人員、職稱保留，才能跨單位移動） */
    orgMobileUnit(i) {
      this.orgEdit.mobileUnit = i;
      this.renderOrg();
    },

    orgToggleOpen(key) {
      const o = this.orgEdit.open;
      if (o.has(key)) o.delete(key); else o.add(key);
      this.renderOrg();
    },

    /* --- 拖曳：職稱（⠿）改層級；人員改單位／職稱 --- */
    orgDragStart(ev, unitIdx, titleIdx) {
      this.orgEdit.drag = { kind: 'title', unit: unitIdx, title: titleIdx };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `title:${unitIdx}:${titleIdx}`);
    },
    orgPersonDragStart(ev, userId) {
      this.orgEdit.drag = { kind: 'person', userId };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `person:${userId}`);
      ev.stopPropagation();
      // 拖到組織圖外面的空白、停一下 → 下方的「取消修改／儲存」換成「🚪 移出單位」（本來就沒有單位的人不用）
      //   看游標在不在圖的範圍裡（不看游標下面是什麼）：邊拖邊滾輪、經過下方按鈕列都不會誤觸
      //   出現在下方按鈕列的位置：不會蓋住任何職稱方塊
      const me = this._orgPeople().find((p) => p.id === userId);
      if (!me || !this.orgEdit.draft.units.some((u) => u.id === me.unitId)) return;
      let since = 0;
      this._orgOutWatch = (e) => {
        const zone = document.querySelector('[data-org-out]');
        if (!zone || !zone.classList.contains('hidden')) return; // 出現了就留著，放開前不收
        const x = e.clientX;
        const y = e.clientY;
        const inChart = (!x && !y) || [...document.querySelectorAll('[data-org-chart]')].some((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
        if (inChart) { since = 0; return; }
        since ||= Date.now();
        if (Date.now() - since >= 350) this._orgShowOut(true);
      };
      document.addEventListener('dragover', this._orgOutWatch);
    },
    /** 下方按鈕列 ⇄「🚪 放在這裡＝移出單位」 */
    _orgShowOut(on) {
      const zone = document.querySelector('[data-org-out]');
      if (!zone) return;
      zone.classList.toggle('hidden', !on);
      zone.classList.toggle('flex', on);
      zone.classList.remove('bg-amber-200');
      document.querySelector('[data-org-foot-btns]')?.classList.toggle('hidden', on);
    },
    orgDragEnd() {
      if (this.orgEdit) this.orgEdit.drag = null;
      if (this._orgOutWatch) {
        document.removeEventListener('dragover', this._orgOutWatch);
        this._orgOutWatch = null;
      }
      this._orgShowOut(false);
      this._orgUnmark();
      document.querySelectorAll('[data-drop-unit]').forEach((el) => el.classList.remove('bg-blue-50', 'bg-red-50'));
    },
    orgDragOver(ev, unitIdx) {
      const d = this.orgEdit?.drag;
      if (!d || d.kind !== 'title') return;
      ev.currentTarget.classList.add(d.unit === unitIdx ? 'bg-blue-50' : 'bg-red-50');
      if (!ev.target?.closest?.('[data-org-block]')) this._orgUnmark(); // 放在格子的空白處＝移到這一層，不是排在某個方塊前後
      if (d.unit === unitIdx) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; }
    },
    orgDragLeave(ev) { ev.currentTarget.classList.remove('bg-blue-50', 'bg-red-50'); },
    /** 職稱方塊上：人員＝換到這個職稱；職稱（同單位）＝排在這個方塊前面／後面（藍線） */
    orgBlockDragOver(ev, unitIdx, titleIdx) {
      const d = this.orgEdit?.drag;
      if (d?.kind === 'person') {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
        if (!ev.target?.closest?.('[data-org-person]')) this._orgUnmark(); // 放在方塊上（不是某個人上面）＝換到這個職稱
        return;
      }
      if (d?.kind !== 'title' || d.unit !== unitIdx) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      if (d.title === titleIdx) this._orgUnmark();
      else this._orgMark(ev.currentTarget, this._orgAfter(ev, 'y') ? 'bottom' : 'top');
    },
    orgDrop(ev, unitIdx, rankId) {
      const d = this.orgEdit.drag;
      if (!d || d.kind !== 'title') return;
      ev.preventDefault();
      this.orgDragEnd();
      if (d.unit !== unitIdx) { UI.toast('職稱只能在同一個單位內上下移動；人員才可以拖到別的單位', 'warn'); return; }
      this.orgEdit.sel = d;
      this.orgMoveTo(rankId);
    },
    orgDropPerson(ev, unitIdx, titleIdx) {
      const d = this.orgEdit.drag;
      if (d?.kind === 'title') {
        if (d.unit !== unitIdx) return; // 別的單位：交給格子（會說明不能跨單位）
        ev.preventDefault();
        ev.stopPropagation();
        const after = this._orgAfter(ev, 'y');
        this.orgDragEnd();
        this._orgPlaceTitle(d.unit, d.title, titleIdx, after);
        return;
      }
      if (!d || d.kind !== 'person') return;
      ev.preventDefault();
      ev.stopPropagation();
      this.orgDragEnd();
      this.orgEdit.sel = { kind: 'person', userId: d.userId };
      this.orgMovePersonTo(unitIdx, titleIdx);
    },

    /** 「🚪 移出單位」：拖人放上來＝不屬於任何單位 */
    orgNoUnitDragOver(ev) {
      if (this.orgEdit?.drag?.kind !== 'person') return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      ev.currentTarget.classList.add('bg-amber-200');
    },
    orgNoUnitDragLeave(ev) {
      if (!ev.currentTarget.contains(ev.relatedTarget)) ev.currentTarget.classList.remove('bg-amber-200');
    },
    orgDropNoUnit(ev) {
      const d = this.orgEdit?.drag;
      if (d?.kind !== 'person') return;
      ev.preventDefault();
      ev.stopPropagation();
      this.orgDragEnd();
      this.orgEdit.sel = { kind: 'person', userId: d.userId };
      this.orgMovePersonOut();
    },

    /* --- 拖曳改順序：藍線標出會放在哪裡 --- */
    /** 放在目標的後半（下面／右邊）？ */
    _orgAfter(ev, axis) {
      const r = ev.currentTarget?.getBoundingClientRect?.();
      if (!r) return false;
      return axis === 'x' ? ev.clientX > r.left + r.width / 2 : ev.clientY > r.top + r.height / 2;
    },
    _orgMark(el, side) {
      if (this._orgMarked && this._orgMarked !== el) this._orgUnmark();
      const c = 'rgb(var(--l-blue-600))'; // 深色模式自動變亮（ui/theme.js）
      const line = { top: `inset 0 4px 0 ${c}`, bottom: `inset 0 -4px 0 ${c}`, left: `inset 4px 0 0 ${c}`, right: `inset -4px 0 0 ${c}` }[side];
      if (el?.style) el.style.boxShadow = line;
      this._orgMarked = el;
    },
    _orgUnmark() {
      if (this._orgMarked?.style) this._orgMarked.style.boxShadow = '';
      this._orgMarked = null;
    },

    /** 人員放在別人上面／下面：排在他前面／後面（別的方塊的人＝順便換過去） */
    orgPersonDragOver(ev, userId) {
      const d = this.orgEdit?.drag;
      if (d?.kind !== 'person') return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.dataTransfer.dropEffect = 'move';
      if (d.userId === userId) this._orgUnmark();
      else this._orgMark(ev.currentTarget, this._orgAfter(ev, 'y') ? 'bottom' : 'top');
    },
    orgDropOnPerson(ev, userId) {
      const d = this.orgEdit?.drag;
      if (d?.kind !== 'person') return;
      ev.preventDefault();
      ev.stopPropagation();
      const after = this._orgAfter(ev, 'y');
      this.orgDragEnd();
      this._orgPlacePerson(d.userId, userId, after);
    },
    /** 點選的替代方式：⇄ 選了人 → 在別人身上點「排前面／排後面」 */
    orgPlaceSelPerson(userId, after) {
      const s = this.orgEdit?.sel;
      if (s?.kind !== 'person') return;
      this._orgPlacePerson(s.userId, userId, after);
    },
    _orgPlacePerson(userId, targetId, after) {
      const e = this.orgEdit;
      if (userId === targetId) return;
      const people = this._orgPeople();
      const me = e.users.find((u) => u.id === userId);
      const target = people.find((p) => p.id === targetId);
      if (!me || !target) return;
      // 換到對方的職稱方塊
      if (me.unitId === target.unitId && me.title === target.title) delete e.moves[userId];
      else e.moves[userId] = { unitId: target.unitId, title: target.title };
      const list = e.users.filter((u) => u.id !== userId);
      list.splice(list.findIndex((u) => u.id === targetId) + (after ? 1 : 0), 0, me);
      if (list.some((u, k) => u !== e.users[k])) e.peopleOrdered = true;
      e.users = list;
      e.open.add(`${target.unitId}|${target.title}`);
      this._orgChanged();
    },

    /** 職稱方塊排到另一個方塊前面／後面（同一個單位；跟著那個方塊的層級） */
    orgPlaceSelTitle(titleIdx, after) {
      const s = this.orgEdit?.sel;
      if (s?.kind !== 'title') return;
      this._orgPlaceTitle(s.unit, s.title, titleIdx, after);
    },
    _orgPlaceTitle(unitIdx, fromIdx, toIdx, after) {
      const unit = this.orgEdit.draft.units[unitIdx];
      const t = unit?.titles[fromIdx];
      const target = unit?.titles[toIdx];
      if (!t || !target || t === target) { this.orgEdit.sel = null; this.renderOrg(); return; }
      const before = JSON.stringify(unit.titles);
      const list = unit.titles.filter((x) => x !== t);
      list.splice(list.indexOf(target) + (after ? 1 : 0), 0, t);
      t.rankId = target.rankId;
      unit.titles = list;
      if (JSON.stringify(list) === before) { this.orgEdit.sel = null; this.renderOrg(); return; }
      this._orgChanged();
    },

    /** 單位：拖曳欄位標題（手機：單位分頁）左右移動 */
    orgUnitDragStart(ev, unitIdx) {
      this.orgEdit.drag = { kind: 'unit', unit: unitIdx };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `unit:${unitIdx}`);
    },
    orgUnitDragOver(ev, unitIdx) {
      const d = this.orgEdit?.drag;
      if (d?.kind !== 'unit') return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      if (d.unit === unitIdx) this._orgUnmark();
      else this._orgMark(ev.currentTarget, this._orgAfter(ev, 'x') ? 'right' : 'left');
    },
    orgDropUnit(ev, unitIdx) {
      const d = this.orgEdit?.drag;
      if (d?.kind !== 'unit') return;
      ev.preventDefault();
      const after = this._orgAfter(ev, 'x');
      this.orgDragEnd();
      this._orgPlaceUnit(d.unit, unitIdx, after);
    },
    /** ◀ ▶：跟旁邊（畫面上看得到的）單位交換 */
    orgMoveUnit(unitIdx, dir) {
      const units = this._orgShownUnits();
      const u = this.orgEdit.draft.units[unitIdx];
      const next = units[units.indexOf(u) + dir];
      if (!u || !next) return;
      this._orgPlaceUnit(unitIdx, this.orgEdit.draft.units.indexOf(next), dir > 0);
    },
    /** 組織圖上顯示的單位（停用而且沒有職稱的不顯示；跟 orgView 一樣） */
    _orgShownUnits() { return this.orgEdit.draft.units.filter((u) => u.active !== false || u.titles.length); },
    _orgPlaceUnit(fromIdx, toIdx, after) {
      const e = this.orgEdit;
      const units = e.draft.units;
      const u = units[fromIdx];
      const target = units[toIdx];
      if (!u || !target || u === target) return;
      const shown = this._orgShownUnits();
      const phone = shown[Math.min(e.mobileUnit || 0, shown.length - 1)]; // 手機正在看的單位：換順序後還是看它
      const list = units.filter((x) => x !== u);
      list.splice(list.indexOf(target) + (after ? 1 : 0), 0, u);
      if (list.every((x, k) => x === units[k])) return;
      e.draft.units = list;
      e.unitsOrdered = true;
      if (phone) e.mobileUnit = Math.max(0, this._orgShownUnits().indexOf(phone));
      this._orgChanged();
    },

    /** 階層：拖曳 ⠿ 上下移動（上面＝比較高） */
    orgRankDragStart(ev, rankId) {
      this.orgEdit.drag = { kind: 'rank', rankId };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `rank:${rankId}`);
      ev.stopPropagation();
    },
    orgRankDragOver(ev, rankId) {
      const d = this.orgEdit?.drag;
      if (d?.kind !== 'rank') return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      if (d.rankId === rankId) this._orgUnmark();
      else this._orgMark(ev.currentTarget, this._orgAfter(ev, 'y') ? 'bottom' : 'top');
    },
    orgDropRank(ev, rankId) {
      const d = this.orgEdit?.drag;
      if (d?.kind !== 'rank') return;
      ev.preventDefault();
      const below = this._orgAfter(ev, 'y');
      this.orgDragEnd();
      this._orgPlaceRank(d.rankId, rankId, !below);
    },
    /** 層級由低到高存；畫面上由上（高）往下（低）排：放在目標上面＝比它高一級 */
    _orgPlaceRank(rankId, targetId, above) {
      const ranks = this.orgEdit.draft.ranks;
      const r = ranks.find((x) => x.id === rankId);
      if (!r || rankId === targetId) return;
      const list = ranks.filter((x) => x !== r);
      const j = list.findIndex((x) => x.id === targetId);
      if (j < 0) return;
      list.splice(above ? j + 1 : j, 0, r);
      if (list.every((x, k) => x === ranks[k])) return;
      this.orgEdit.draft.ranks = list;
      this._orgChanged();
    },

    /* --- 點選移動（手機、鍵盤） --- */
    orgSelect(unitIdx, titleIdx) {
      const s = this.orgEdit.sel;
      this.orgEdit.sel = s?.kind === 'title' && s.unit === unitIdx && s.title === titleIdx ? null : { kind: 'title', unit: unitIdx, title: titleIdx };
      this.renderOrg();
    },
    orgSelectPerson(userId) {
      const s = this.orgEdit.sel;
      this.orgEdit.sel = s?.kind === 'person' && s.userId === userId ? null : { kind: 'person', userId };
      this.renderOrg();
    },
    orgMoveTo(rankId) {
      const s = this.orgEdit.sel;
      const t = s?.kind === 'title' && this.orgEdit.draft.units[s.unit]?.titles[s.title];
      if (!t || t.rankId === rankId) { this.orgEdit.sel = null; this.renderOrg(); return; }
      t.rankId = rankId;
      this._orgChanged();
    },
    /** 人員換到某個職稱方塊（可以跨單位） */
    orgMovePersonTo(unitIdx, titleIdx) {
      const e = this.orgEdit;
      const s = e.sel;
      const unit = e.draft.units[unitIdx];
      const t = unit?.titles[titleIdx];
      const u = s?.kind === 'person' && e.users.find((x) => x.id === s.userId);
      if (!u || !t) return;
      if (u.unitId === unit.id && u.title === t.title) delete e.moves[u.id];
      else e.moves[u.id] = { unitId: unit.id, title: t.title };
      e.open.add(`${unit.id}|${t.title}`);
      this._orgChanged();
    },

    /** 人員移出單位（不屬於任何處室單位；職稱保留）：⇄ 選人後點「🚪 移出單位」，或拖到「🚪 移出單位」 */
    orgMovePersonOut() {
      const e = this.orgEdit;
      const s = e.sel;
      const u = s?.kind === 'person' && e.users.find((x) => x.id === s.userId);
      if (!u) return;
      const now = this._orgPeople().find((p) => p.id === u.id);
      if (!e.draft.units.some((x) => x.id === now?.unitId)) { e.sel = null; this.renderOrg(); return; } // 已經沒有單位
      if (!e.draft.units.some((x) => x.id === u.unitId)) delete e.moves[u.id]; // 本來就沒有單位：回到原狀
      else e.moves[u.id] = { unitId: '', title: now.title || u.title || '' };
      this._orgChanged();
      UI.toast(`🚪 ${u.name} 移出單位（按「儲存組織圖」才生效）`, 'info');
    },

    /* --- 階層 --- */
    async orgAddRank(where) {
      const name = await UI.prompt({
        title: where === 'top' ? '＋ 新增最高階層' : '＋ 新增最低階層', label: '階層名稱', required: true,
        placeholder: '例：院長、主任、副組長', confirmText: '新增',
      });
      if (name === null) return;
      const ranks = this.orgEdit.draft.ranks;
      const r = { id: `rk_${Date.now().toString(36)}`, name: name.slice(0, 10) };
      if (where === 'top') ranks.push(r); else ranks.unshift(r);
      this._orgChanged();
    },
    async orgRenameRank(rankId) {
      const r = this.orgEdit.draft.ranks.find((x) => x.id === rankId);
      if (!r) return;
      const name = await UI.prompt({ title: `命名階層：${r.name}`, label: '新的名稱', required: true, placeholder: r.name, confirmText: '改名' });
      if (name === null || name === r.name) return;
      r.name = name.slice(0, 10);
      this._orgChanged();
    },
    /** dir：1 = 往上（變高）、-1 = 往下（變低） */
    orgMoveRank(rankId, dir) {
      const ranks = this.orgEdit.draft.ranks;
      const i = ranks.findIndex((x) => x.id === rankId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= ranks.length) return;
      [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
      this._orgChanged();
    },
    orgRemoveRank(rankId) {
      const d = this.orgEdit.draft;
      if (d.units.some((u) => u.titles.some((t) => t.rankId === rankId))) { UI.toast('這個階層還有職稱，請先移走', 'warn'); return; }
      d.ranks = d.ranks.filter((x) => x.id !== rankId);
      this._orgChanged();
    },

    /* --- 職稱方塊、人員 --- */
    async orgAddTitle(unitIdx, rankId) {
      const unit = this.orgEdit.draft.units[unitIdx];
      const rank = this.orgEdit.draft.ranks.find((x) => x.id === rankId);
      if (!unit || !rank) return;
      const title = await UI.prompt({
        title: `「${unit.name}」新增職稱（${rank.name}）`, label: '職稱', required: true,
        placeholder: '例：護理師、副組長', confirmText: '新增方塊',
      });
      if (title === null) return;
      const v = title.trim().slice(0, 10);
      if (unit.titles.some((t) => t.title === v)) { UI.toast(`「${unit.name}」已經有「${v}」`, 'warn'); return; }
      unit.titles.push({ title: v, rankId });
      this._orgChanged();
    },
    orgRemoveTitle(unitIdx, titleIdx) {
      const e = this.orgEdit;
      const unit = e.draft.units[unitIdx];
      const t = unit?.titles[titleIdx];
      if (!t) return;
      const n = this._orgPeople().filter((u) => u.unitId === unit.id && u.title === t.title).length;
      if (n && !confirm(`「${unit.name}」有 ${n} 位人員是「${t.title}」，移除後他們會沒有層級。確定移除？`)) return;
      unit.titles.splice(titleIdx, 1);
      this._orgChanged();
    },
    /** 在職稱方塊裡「＋ 人員」：開新增人員視窗，單位與職稱先填好 */
    orgAddPerson(unitIdx, titleIdx) {
      const unit = this.orgEdit.draft.units[unitIdx];
      const t = unit?.titles[titleIdx];
      if (!t) return;
      this.openUserForm({ preset: { unitId: unit.id, title: t.title } });
    },

    orgDiscard() {
      if (!confirm('放棄還沒儲存的修改？')) return;
      const reload = this.orgEdit.peopleOrdered; // 人員順序：重新讀一次
      this.orgEdit.draft = JSON.parse(JSON.stringify(this.orgData));
      Object.assign(this.orgEdit, { moves: {}, dirty: false, sel: null, peopleOrdered: false, unitsOrdered: false });
      if (reload) this.run(() => this.loadOrg());
      else this.renderOrg();
    },
    orgSave() {
      return this.run(async () => {
        const e = this.orgEdit;
        const d = e.draft;
        const can = (p) => this.access.can(this.user(), p);
        // 只有「帳號管理」權限的人只能動人員；架構（層級、職稱、單位順序）要「設定單位」
        if (can('unit.manage')) {
          await ds.org.save({ ranks: d.ranks, units: d.units.map((u) => ({ id: u.id, titles: u.titles })), ...(e.unitsOrdered ? { unitOrder: d.units.map((u) => u.id) } : {}) });
        }
        const moves = Object.entries(e.moves);
        for (const [id, m] of moves) await ds.users.update(id, { unitId: m.unitId, title: m.title });
        if (e.peopleOrdered) await ds.users.reorder(e.users.map((u) => u.id));
        UI.toast(`✅ 已儲存組織圖${moves.length ? `（${moves.length} 位人員換了單位／職稱）` : ''}`, 'success');
        Object.assign(e, { dirty: false, moves: {}, peopleOrdered: false, unitsOrdered: false });
        await this._render();
      });
    },

    /* ================= 用詞設定 ================= */
    /* ---------- 🔗 資料關聯 ---------- */
    async renderRelations({ reload = true } = {}) {
      if (reload || !this._relData) this._relData = await ds.relations.overview();
      const data = this._relData;
      this.state.rel ||= { tab: 'item', mode: localStorage.getItem('wfproto.relMode') === 'list' ? 'list' : 'graph', q: '', sel: [] };
      const st = this.state.rel;
      if (st.tab === 'item' && !data.items.length) st.tab = 'asset';
      if (st.tab === 'asset' && !data.assets.length) st.tab = 'item';
      const full = relationModel(data, st.tab);
      st.sel = st.sel.filter((id) => full.entities.has(id));
      // 搜尋：組名、成員名稱、倉庫／單位名稱
      const k = nameKey(st.q);
      const hit = (...xs) => !k || xs.some((x) => nameKey(x).includes(k));
      const colName = (id) => full.cols.find((c) => c.id === id)?.name || '';
      const eHit = (e) => hit(e.label, st.tab === 'item' ? colName(e.col) : (e.assets || []).map((a) => a.unitName).join(' '));
      const model = k ? { ...full, groups: full.groups.filter((g) => hit(g.name) || g.members.some(eHit)), free: full.free.filter(eHit) } : full;
      this._relSugs = data.canManage ? suggestGroups([...full.entities.values()].map((e) => ({ id: e.id, name: e.label, col: e.col })), {
        groups: data.groups.filter((g) => g.kind === st.tab), dismissed: data.dismissed, oneEachCol: st.tab === 'item',
      }) : [];
      const main = $('#app-main');
      const keep = scrollSnapshot(main);
      main.innerHTML = relationsView({ data, st, model, sugs: this._relSugs, links: { inventory: this._allowed?.inventory, assets: this._allowed?.assets } });
      scrollRestore(main, keep);
    },
    relTab(v) { this.state.rel = { ...this.state.rel, tab: v, sel: [] }; this.run(() => this.renderRelations({ reload: false })); },
    relMode(m) {
      this.state.rel.mode = m === 'list' ? 'list' : 'graph';
      localStorage.setItem('wfproto.relMode', this.state.rel.mode);
      this.run(() => this.renderRelations({ reload: false }));
    },
    relSearch(q) {
      this.state.rel.q = q;
      this._debounced(() => this.renderRelations({ reload: false }).then(() => { const el = $('#rel-q'); if (el) { el.focus(); el.setSelectionRange(q.length, q.length); } }));
    },
    relToggle(id) {
      const st = this.state.rel;
      st.sel = st.sel.includes(id) ? st.sel.filter((x) => x !== id) : [...st.sel, id];
      this.run(() => this.renderRelations({ reload: false }));
    },
    relClearSel() { this.state.rel.sel = []; this.run(() => this.renderRelations({ reload: false })); },
    _relGroups() { return this._relData.groups.filter((g) => g.kind === this.state.rel.tab); },
    _relGroupOf(id) { return this._relGroups().find((g) => g.members.includes(id)) || null; },

    /**
     * 改關聯：先記下這一類原本的樣子，做完提示「↩ 復原」
     * @param {() => Promise} ops @param {string} msg
     */
    async _relDo(ops, msg) {
      const kind = this.state.rel.tab;
      const before = JSON.parse(JSON.stringify(this._relGroups()));
      await this.run(async () => {
        await ops();
        this.state.rel.sel = [];
        await this.renderRelations();
        const after = this._relGroups();
        UI.toast(msg, 'success', { action: { label: '↩ 復原', onClick: () => this.run(async () => {
          const was = new Set(before.map((g) => g.id));
          for (const g of after.filter((x) => !was.has(x.id))) await ds.relations.remove(g.id).catch(() => {});
          for (const g of before) {
            const now = after.find((x) => x.id === g.id);
            if (!now || now.name !== g.name || now.members.join() !== g.members.join()) await ds.relations.save({ ...g, kind, restore: true });
          }
          await this.renderRelations();
          UI.toast('↩ 已復原', 'info');
        }) } });
      });
    },
    _relLink(ids, name = '') { return ds.relations.save({ kind: this.state.rel.tab, members: ids, name }); },
    _relAddTo(gid, ids) {
      const g = this._relGroups().find((x) => x.id === gid);
      return ds.relations.save({ id: gid, kind: g.kind, name: g.name, members: [...new Set([...g.members, ...ids])] });
    },
    async _relUnlink(ids) {
      for (const g of this._relGroups().filter((x) => x.members.some((m) => ids.includes(m)))) {
        await ds.relations.save({ id: g.id, kind: g.kind, name: g.name, members: g.members.filter((m) => !ids.includes(m)) });
      }
    },
    relAccept(i) {
      const s = this._relSugs[i];
      if (s) this._relDo(() => this._relLink(s.ids, s.name), `🔗 已連成一組：${s.name}`);
    },
    relAcceptAll() {
      const list = [...this._relSugs];
      if (!list.length) return;
      this._relDo(async () => { for (const s of list) await this._relLink(s.ids, s.name); }, `🔗 已建立 ${list.length} 組關聯`);
    },
    relDismiss(i) {
      const s = this._relSugs[i];
      if (!s) return;
      const pairs = s.ids.flatMap((a, x) => s.ids.slice(x + 1).map((b) => pairKey(a, b)));
      this.run(async () => {
        await ds.relations.dismiss({ pairs });
        await this.renderRelations();
        UI.toast(`✕ 「${s.name}」不再建議`, 'info', { action: { label: '↩ 復原', onClick: () => this.run(async () => { await ds.relations.dismiss({ pairs, undo: true }); await this.renderRelations(); }) } });
      });
    },
    relLinkSelected() {
      const ids = [...this.state.rel.sel];
      if (ids.length >= 2) this._relDo(() => this._relLink(ids), `🔗 已把 ${ids.length} 筆連成一組`);
    },
    relAddSelected(gid) {
      const ids = [...this.state.rel.sel];
      const g = this._relGroups().find((x) => x.id === gid);
      if (ids.length && g) this._relDo(() => this._relAddTo(gid, ids), `🔗 已放進「${g.name}」`);
    },
    relUnlinkSelected() {
      const ids = this.state.rel.sel.filter((id) => this._relGroupOf(id));
      if (ids.length) this._relDo(() => this._relUnlink(ids), `✂ 已拿出 ${ids.length} 筆`);
    },
    async relRename(gid) {
      const g = this._relGroups().find((x) => x.id === gid);
      if (!g) return;
      const name = await UI.prompt({ title: '改組名', desc: '總表第一欄會用這個名稱', label: '組名', required: true, confirmText: '儲存', rows: 1, placeholder: g.name });
      if (name && name !== g.name) this._relDo(() => ds.relations.save({ id: g.id, kind: g.kind, members: g.members, name }), `✏️ 已改名為「${name}」`);
    },
    relRemove(gid) {
      const g = this._relGroups().find((x) => x.id === gid);
      if (g) this._relDo(() => ds.relations.remove(gid), `🗑 已解除「${g.name}」（品項本身沒有刪掉）`);
    },

    /* 拖曳：拖到某一組＝加進去；拖到另一個還沒關聯的＝連成一組；拖到「還沒關聯的」＝拿出來 */
    relDragStart(ev, id, from = '') {
      const sel = this.state.rel.sel;
      this._relDrag = { ids: sel.includes(id) ? [...sel] : [id], from };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `rel:${this._relDrag.ids.join(',')}`);
    },
    relDragEnd() { this._relDrag = null; this._relUnmark(); },
    _relUnmark() { document.querySelectorAll('[data-rel-row], [data-rel-pool], [data-rel-chip]').forEach((el) => { el.style.background = ''; el.style.borderColor = ''; }); },
    relLeave(ev) { if (!ev.currentTarget.contains(ev.relatedTarget)) Object.assign(ev.currentTarget.style, { background: '', borderColor: '' }); },
    _relOver(ev) {
      if (!this._relDrag) return false;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      this._relUnmark();
      Object.assign(ev.currentTarget.style, DROP_HI.move);
      return true;
    },
    relRowOver(ev) { if (!ev.defaultPrevented) this._relOver(ev); },
    relChipOver(ev) {
      const id = ev.currentTarget.dataset.relChip;
      if (this._relDrag && !this._relDrag.ids.includes(id)) { this._relOver(ev); ev.stopPropagation(); }
    },
    relPoolOver(ev) {
      if (this._relDrag?.ids.some((id) => this._relGroupOf(id))) this._relOver(ev);
    },
    relRowDrop(ev, gid) {
      const d = this._relDrag;
      if (!d || ev.defaultPrevented) return;
      ev.preventDefault();
      this.relDragEnd();
      const g = this._relGroups().find((x) => x.id === gid);
      const ids = d.ids.filter((id) => !g?.members.includes(id));
      if (g && ids.length) this._relDo(() => this._relAddTo(gid, ids), `🔗 已放進「${g.name}」`);
    },
    relChipDrop(ev, target) {
      const d = this._relDrag;
      if (!d || d.ids.includes(target)) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.relDragEnd();
      const g = this._relGroupOf(target);
      if (g) this._relDo(() => this._relAddTo(g.id, d.ids), `🔗 已放進「${g.name}」`);
      else this._relDo(() => this._relLink([target, ...d.ids]), `🔗 已連成一組（${d.ids.length + 1} 筆）`);
    },
    relPoolDrop(ev) {
      const d = this._relDrag;
      if (!d) return;
      ev.preventDefault();
      this.relDragEnd();
      const ids = d.ids.filter((id) => this._relGroupOf(id));
      if (ids.length) this._relDo(() => this._relUnlink(ids), `✂ 已拿出 ${ids.length} 筆`);
    },

    /* 👀 總表：選組、欄位、倉庫 → 預覽 → 下載 Excel／列印 */
    relSheet() {
      const kind = this.state.rel.tab;
      const model = relationModel(this._relData, kind);
      const saved = (localStorage.getItem(`wfproto.relFields.${kind}`) || '').split(',').filter((f) => RELATION_FIELDS[kind].some((x) => x.key === f));
      this._relSheet = { kind, model, opt: { fields: saved.length ? saved : DEFAULT_FIELDS[kind], colIds: model.cols.map((c) => c.id), groupIds: model.groups.map((g) => g.id), withFree: !model.groups.length } };
      const sheet = relationSheet(model, kind, this._relSheet.opt);
      UI.openModal(previewModal({ sheet, side: sheetOptions(model, kind, this._relSheet.opt), label: '總表的選項', onExcel: 'App.relSheetExcel()', onPrint: 'App.relSheetPrint()' }), { label: '預覽總表', wide: 'xl' });
    },
    relSheetOpt() {
      const S = this._relSheet;
      const form = $('#rel-sheet-opt');
      if (!S || !form) return;
      const vals = (n) => [...form.querySelectorAll(`input[name="${n}"]:checked`)].map((x) => x.value);
      S.opt = { fields: vals('field'), colIds: vals('col'), groupIds: vals('group'), withFree: vals('free').length > 0 };
      localStorage.setItem(`wfproto.relFields.${S.kind}`, S.opt.fields.join(','));
      const sheet = relationSheet(S.model, S.kind, S.opt);
      $('#preview-table').innerHTML = previewTable(sheet);
      const h = $('#preview-modal h2');
      if (h) h.textContent = `👀 ${sheet.title}`;
    },
    relSheetAll(on) {
      document.querySelectorAll('#rel-sheet-opt input[name="group"]').forEach((x) => { x.checked = on; });
      this.relSheetOpt();
    },
    relSheetExcel() {
      const S = this._relSheet;
      if (!S) return;
      if (!S.opt.fields.length) { UI.toast('至少選一個欄位', 'warn'); return; }
      const sheet = relationSheet(S.model, S.kind, S.opt);
      if (!sheet.rows.length) { UI.toast('沒有選任何一組', 'warn'); return; }
      UI.download(`${RELATION_KINDS[S.kind].label}總表_${ymd(nowISO())}.xlsx`, new Blob([tablesXlsx([sheet])], { type: XLSX_MIME }));
      UI.toast(`⬇ 已下載總表（${sheet.rows.length} 列）`, 'success');
    },
    /* ================= 📒 登記表 ================= */
    /** 清單或點開的那一個（state.reg.id） */
    async renderRegisters() {
      this.state.reg ||= { id: '', q: '', missing: false, f: {} };
      const R = this.state.reg;
      const can = (p) => this.access.can(this.user(), p);
      const { registers, canCreate } = await ds.registers.list({ all: true });
      let open = null;
      if (R.id) {
        open = await ds.registers.get(R.id).catch((ex) => { UI.toast(`⚠ ${ex.message}`, 'warn'); return null; });
        if (!open) R.id = '';
      }
      // 🗓️ 排班表／📋 清單、看一週／一個月：每個登記表各記一份（這台電腦；預設排班表、一週）
      if (open && R.viewFor !== R.id) {
        R.viewFor = R.id;
        let v = {};
        try { v = JSON.parse(localStorage.getItem(`wf.regView.${R.id}`) || '{}') || {}; } catch { v = {}; }
        R.view = v.view === 'list' ? 'list' : 'grid';
        R.span = v.span === 'month' ? 'month' : 'week';
        R.reveal = true; // 剛打開：一個月的表捲到今天
      }
      // ↕ 自己選的排序：每個登記表各記一份（這台電腦）
      if (open && R.sortFor !== R.id) {
        R.sortFor = R.id;
        try { R.sort = JSON.parse(localStorage.getItem(`wf.regSort.${R.id}`) || 'null'); } catch { R.sort = null; }
      }
      const deleted = !open && can('register.manage') ? await ds.registers.deleted().catch(() => []) : [];
      this._reg = { list: registers, canCreate, open, deleted };
      R.me = { id: this.user()?.id || '', name: this.user()?.name || '' }; // 🗓️ 排班表：自己那一列（同一個＝登記的人時）
      this._regPaint();
      if (R.reveal && open) { R.reveal = false; this._regSchedReveal(R.at || toDateInput(new Date())); }
    },
    _regPaint({ keepFocus = false } = {}) {
      const main = $('#app-main');
      const D = this._reg;
      if (!main || !D) return;
      // 正在打字的框（搜尋、依欄位找）：重畫後游標留在原地
      const a = keepFocus ? document.activeElement : null;
      const focusId = a?.id || '';
      let caret = null;
      try { caret = a?.selectionStart ?? null; } catch { caret = null; }
      const snap = scrollSnapshot(main); // 寬的表格左右捲到哪裡（直接改右邊的格子後不要跳回最左邊）
      const banner = $('#return-banner')?.outerHTML || ''; // 上方的「↩ 回到…」列：重畫時留著
      main.innerHTML = banner + registersView({ ...D, st: this.state.reg, links: { settings: !!this._allowed?.settings, storage: !!this._allowed?.storage } });
      scrollRestore(main, snap);
      const el = focusId && document.getElementById(focusId);
      if (el) { el.focus(); try { if (caret !== null) el.setSelectionRange(caret, caret); } catch { /* date 之類的不能設游標 */ } }
    },
    regOpen(id) {
      this.state.reg = { id, q: '', missing: false, f: {} };
      this.run(async () => { await this.renderRegisters(); window.scrollTo({ top: 0 }); });
    },
    /** 從別的地方（流程設定）前往某個登記表 */
    regJump(id) {
      this.state.reg = { id, q: '', missing: false, f: {} };
      this.jumpTo('registers');
    },
    regFind(q) {
      this.state.reg.q = q;
      this._regPaint({ keepFocus: true });
    },
    regOnlyMissing() {
      this.state.reg.missing = !this.state.reg.missing;
      this._regPaint();
    },
    /** ⏱️ 只看時間重疊的列 */
    regOnlyConflict() {
      this.state.reg.clash = !this.state.reg.clash;
      this._regPaint();
    },
    /** 🔎 依欄位找：part＝範圍的哪一邊（from／to／min／max） */
    regFilter(key, value, part = '') {
      const st = this.state.reg;
      st.f ||= {};
      if (part) st.f[key] = { ...(typeof st.f[key] === 'object' ? st.f[key] : {}), [part]: value };
      else st.f[key] = value;
      st.fOpen = true;
      this._regPaint({ keepFocus: true });
    },
    regFilterClear() {
      this.state.reg.f = {};
      this._regPaint();
    },
    regFilterOpen(open) { if (this.state.reg) this.state.reg.fOpen = open; },
    /* ---- ↕ 排序 ---- */
    _regSorts() {
      const reg = this._reg?.open?.register;
      const saved = (reg && cleanSort(reg.sort, reg.fields)) || DEFAULT_SORT;
      return { reg, saved, now: (reg && cleanSort(this.state.reg.sort, reg.fields)) || saved };
    },
    /** 點表頭（dir 沒給）：同一欄就反過來，換一欄就用那一欄常用的方向（日期新的在上面，其他由小到大） */
    regSort(key, dir = '') {
      const { reg, saved, now } = this._regSorts();
      if (!reg) return;
      key ||= now.key;
      if (!dir) dir = key === now.key ? (now.dir === 'asc' ? 'desc' : 'asc') : ['date', 'time'].includes(sortType(reg, key)) ? 'desc' : 'asc';
      const next = { key, dir };
      const same = next.key === saved.key && next.dir === saved.dir;
      this.state.reg.sort = same ? null : next;
      try { if (same) localStorage.removeItem(`wf.regSort.${reg.id}`); else localStorage.setItem(`wf.regSort.${reg.id}`, JSON.stringify(next)); } catch { /* 無痕模式記不住也沒關係 */ }
      this._regPaint({ keepFocus: true });
    },
    regSortReset() {
      const reg = this._reg?.open?.register;
      if (!reg) return;
      this.state.reg.sort = null;
      try { localStorage.removeItem(`wf.regSort.${reg.id}`); } catch { /* 略過 */ }
      this._regPaint();
    },
    /** 💾 存成預設排序：大家打開都照這樣排，💽 存成的 Excel 也照這樣排（可以 ↩ 復原） */
    async regSortSave() {
      const { reg, now } = this._regSorts();
      if (!reg?.canManage) return;
      const before = reg.sort || null;
      const save = async (sort) => {
        await ds.registers.save({ ...reg, sort });
        try { localStorage.removeItem(`wf.regSort.${reg.id}`); } catch { /* 略過 */ }
        this.state.reg.sort = null;
        await this.renderRegisters();
      };
      await this.run(async () => {
        await save(now);
        UI.toast(`💾 已存成預設排序：依「${sortLabel(reg, now.key)}」${dirLabel(sortType(reg, now.key), now.dir)}（大家打開都照這樣排，Excel 檔也一樣）`, 'success', {
          duration: 10000, action: { label: '↩ 復原', onClick: () => this.run(async () => { await save(before); UI.toast('↩ 已改回原來的預設排序', 'success'); }) },
        });
      });
    },
    _regShown() {
      const { register: reg, rows } = this._reg.open;
      const st = this.state.reg;
      const sort = cleanSort(st.sort, reg.fields) || cleanSort(reg.sort, reg.fields) || DEFAULT_SORT;
      return sortRows(reg, rows.filter((r) => (!st.missing || r.missing.length) && rowMatches(reg, r, st.q) && rowFilterMatch(reg, r, st.f || {})), sort);
    },
    regPreview() {
      if (!this._reg?.open) return;
      const sheet = registerSheet(this._reg.open.register, this._regShown());
      const searching = this.state.reg.q || this.state.reg.missing || activeFilters(this._reg.open.register, this.state.reg.f || {}).length;
      sheet.sub = `${sheet.rows.length} 筆${searching ? '（照目前的搜尋）' : ''}・先看看對不對，再下載 Excel 或列印`;
      UI.openModal(previewModal({ sheet, onExcel: 'App.regExcel()', onPrint: 'App.regPrint()' }), { label: '預覽登記表', wide: 'xl' });
    },
    regExcel() {
      const reg = this._reg?.open?.register;
      if (!reg) return;
      const sheet = registerSheet(reg, this._regShown());
      UI.download(`${reg.name}_${ymd(nowISO())}.xlsx`, new Blob([tablesXlsx([sheet])], { type: XLSX_MIME }));
      UI.toast(`⬇ 已下載「${reg.name}」（${sheet.rows.length} 筆）`, 'success');
    },
    regPrint() {
      const reg = this._reg?.open?.register;
      if (!reg) return;
      const sheet = registerSheet(reg, this._regShown());
      UI.closeModal();
      $('#print-area').innerHTML = printSheet(sheet, displayName(this.user()));
      document.body.classList.add('printing');
      const done = () => { document.body.classList.remove('printing'); $('#print-area').innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      window.print();
    },

    /* ---- ⬆ 匯入 ---- */
    regImport() {
      const reg = this._reg?.open?.register;
      if (!reg?.canAdd) return;
      this._ri = { reg, fileName: '', sheets: [], sheetIdx: 0, plan: null, map: null, show: 'all' };
      UI.openModal(importModal(this._ri), { label: `匯入到 ${reg.name}`, wide: 'xl' });
    },
    _riShow() {
      if (!this._ri || !UI.isModalOpen()) return;
      const box = document.querySelector('[data-reg-import] .overflow-y-auto');
      const top = box?.scrollTop || 0;
      UI.openModal(importModal(this._ri), { label: `匯入到 ${this._ri.reg.name}`, wide: 'xl' });
      const again = document.querySelector('[data-reg-import] .overflow-y-auto');
      if (again) again.scrollTop = top;
    },
    _riPlan() {
      const R = this._ri;
      const rows = R.sheets[R.sheetIdx]?.rows || [];
      R.plan = importPlan(R.reg, rows, { map: R.map, existing: this._reg?.open?.rows || [] });
      R.map = R.plan.map;
    },
    regImportFile(input) {
      const file = input.files?.[0];
      input.value = '';
      if (file) this._riRead(file);
    },
    regImportDrop(e) {
      e.preventDefault();
      e.currentTarget?.classList.remove('ring-4');
      const file = e.dataTransfer?.files?.[0];
      if (file) this._riRead(file);
    },
    /** 讀檔 → 好幾個工作表時挑欄名對上最多的那一個 → 比對 */
    async _riRead(file) {
      const R = this._ri;
      if (!R) return;
      Object.assign(R, { fileName: file.name, loading: true, error: '', plan: null, map: null, show: 'all' });
      this._riShow();
      try {
        const book = await readSpreadsheet(file);
        R.sheets = book.sheets.filter((x) => (x.rows || []).length);
        if (!R.sheets.length) throw new Error('檔案裡沒有資料');
        const hits = R.sheets.map((x) => findHeader(x.rows, R.reg).hits);
        R.sheetIdx = hits.indexOf(Math.max(...hits));
        this._riPlan();
      } catch (ex) {
        R.error = ex.message || String(ex);
      }
      R.loading = false;
      this._riShow();
    },
    regImportSheet(i) {
      const R = this._ri;
      if (!R) return;
      R.sheetIdx = i;
      R.map = null;
      this._riPlan();
      this._riShow();
    },
    regImportMap(key, col) {
      const R = this._ri;
      if (!R) return;
      R.map = { ...R.map, [key]: Number(col) };
      this._riPlan();
      this._riShow();
    },
    regImportShow(v) {
      if (!this._ri) return;
      this._ri.show = v;
      this._riShow();
    },
    regImportTemplate() {
      const reg = this._ri?.reg || this._reg?.open?.register;
      if (!reg) return;
      UI.download(`${reg.name}_匯入範本.xlsx`, new Blob([tablesXlsx([registerTemplate(reg)])], { type: XLSX_MIME }));
      UI.toast('⬇ 已下載空白範本：填好之後拖回來匯入', 'success');
    },
    async regImportGo() {
      const R = this._ri;
      const rows = (R?.plan?.rows || []).filter((r) => r.status === 'new').map((r) => r.data);
      if (!rows.length) return;
      const btn = $('#ri-go');
      if (btn) btn.disabled = true;
      try {
        const res = await ds.registers.importRows(R.reg.id, { rows, fileName: R.fileName });
        const regId = R.reg.id;
        const extra = [R.plan.counts.dup + res.dup ? `重複略過 ${R.plan.counts.dup + res.dup} 筆` : '', R.plan.counts.bad + res.bad ? `有問題沒匯入 ${R.plan.counts.bad + res.bad} 筆` : '', res.conflict ? `⏱️ 時間重疊沒匯入 ${res.conflict} 筆` : ''].filter(Boolean).join('、');
        this._ri = null;
        UI.closeModal();
        UI.toast(`⬆ 已匯入 ${res.added.length} 筆${extra ? `（${extra}）` : ''}`, 'success', {
          duration: 15000,
          action: res.added.length ? { label: '↩ 復原', onClick: () => this.run(async () => { const r = await ds.registers.removeRows(regId, { ids: res.added }); UI.toast(`↩ 已拿掉剛剛匯入的 ${r.removed} 筆`, 'success'); await this.renderRegisters(); }) } : undefined,
        });
        await this.renderRegisters();
      } catch (ex) {
        if (btn) btn.disabled = false;
        if (ex?.status === 401) return this.handleError(ex);
        UI.toast(`⚠ ${ex.message}`, 'warn');
      }
    },

    /* ---- 登記一筆／修改／刪除 ---- */
    /** @param {object} [prefill] 新的一筆先填好的值（🗓️ 排班表空白格的 ＋） */
    regRowEdit(rowId, prefill = {}) {
      const open = this._reg?.open;
      if (!open) return;
      const row = rowId ? open.rows.find((r) => r.id === rowId) : null;
      UI.openModal(rowModal(open.register, row, { me: this.user()?.name || '', myUnit: this.user()?.unitName || '', unitNames: (this.units || []).filter((x) => x.active !== false).map((x) => x.name), prefill }), { label: row ? '修改登記' : '登記一筆' });
      setTimeout(() => document.querySelector('[data-reg-field]')?.focus(), 30);
    },
    async regRowSave(rowId) {
      const open = this._reg?.open;
      if (!open) return;
      const data = {};
      document.querySelectorAll('[data-reg-field]').forEach((el) => { data[el.dataset.regField] = el.type === 'checkbox' ? el.checked : el.hasAttribute('data-files') ? readFiles(el.id) : el.value; });
      // 必填先在畫面上檢查（後端也會再檢查一次）
      const errs = {};
      open.register.fields.forEach((f) => {
        const v = data[f.key];
        if (f.required && (f.type === 'check' ? !v : f.type === 'file' ? !v?.length : !String(v ?? '').trim())) errs[f.key] = f.type === 'check' ? '請勾選' : f.type === 'file' ? '請附上檔案' : '必填';
      });
      const show = (map) => {
        document.querySelectorAll('[data-reg-err]').forEach((p) => {
          const m = map[p.dataset.regErr];
          p.classList.toggle('hidden', !m);
          p.textContent = m ? `⚠ ${m}` : '';
          document.getElementById(`reg-f-${p.dataset.regErr}`)?.setAttribute('aria-invalid', m ? 'true' : 'false');
        });
        const first = open.register.fields.find((f) => map[f.key]);
        if (first) document.getElementById(`reg-f-${first.key}`)?.focus();
      };
      document.querySelector('[data-reg-msg]')?.classList.add('hidden');
      if (Object.keys(errs).length) { show(errs); UI.toast('⚠ 還有必填的沒填', 'warn'); return; }
      try {
        const saved = rowId ? await ds.registers.updateRow(rowId, data) : await ds.registers.addRow(open.register.id, data);
        UI.closeModal();
        this._ruleWarn(saved?.warnings);
        if (this.state.view === 'registers') {
          UI.toast(rowId ? '✓ 已儲存修改' : `✓ 已登記到「${open.register.name}」`, 'success');
          await this.renderRegisters();
        } else {
          // 從申請頁登記的：留在原頁，給一個「看登記表」
          const regId = open.register.id;
          UI.toast(`✓ 已登記到「${open.register.name}」`, 'success', { action: { label: '看登記表 ↗', onClick: () => this.regJump(regId) } });
          if (this.state.view === 'apply') this._loadApplyRegs(); // 更新「目前 N 筆」
        }
      } catch (ex) {
        if (ex?.details?.fields) {
          show(ex.details.fields);
          // ⏱️ 時間重疊這種長的說明：放在視窗裡（toast 一下就不見）
          const box = document.querySelector('[data-reg-msg]');
          if (box) { box.textContent = ex.message; box.classList.remove('hidden'); box.scrollIntoView({ block: 'nearest' }); }
          UI.toast(`⚠ ${ex.message.length > 40 ? '沒辦法登記，原因寫在視窗裡' : ex.message}`, 'warn');
          return;
        }
        this.handleError(ex);
      }
    },
    /* ---- ✏️ 表格上直接改一格（誰可以改：後端給每一列 canEdit） ---- */
    regCellEdit(el) {
      if (!el || el.querySelector('[data-cell-input]')) return;
      if (window.getSelection?.()?.toString()) return; // 正在選字（要複製）：不要變成輸入框
      const open = this._reg?.open;
      const rowId = el.closest('[data-reg-row]')?.dataset.regRow;
      const row = open?.rows.find((r) => r.id === rowId);
      const f = open?.register.fields.find((x) => x.key === el.dataset.regCell);
      if (!row || !f || row.canEdit === false) return;
      document.querySelectorAll('[data-cell-input]').forEach((x) => x.blur()); // 另一格還開著：先存
      el.innerHTML = cellEditor(f, row.data?.[f.key], { unitNames: (this.units || []).filter((x) => x.active !== false).map((x) => x.name) });
      const inp = el.querySelector('[data-cell-input]');
      inp?.focus();
      try { inp?.select?.(); } catch { /* date 之類的不能選 */ }
    },
    /** 格子本身（還沒變成輸入框）：Enter／F2 開始改 */
    regCellKeyOpen(ev) {
      if (ev.target !== ev.currentTarget || !['Enter', 'F2'].includes(ev.key)) return;
      ev.preventDefault();
      this.regCellEdit(ev.currentTarget);
    },
    /** 輸入框：Enter 存（多行的 Ctrl／⌘＋Enter）、Esc 不改 */
    regCellKey(ev) {
      if (ev.isComposing) return; // 中文選字的 Enter
      const el = ev.target;
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); this.regCellSave(el, { cancel: true }); return; }
      if (ev.key !== 'Enter' || (el.tagName === 'TEXTAREA' && !(ev.ctrlKey || ev.metaKey))) return;
      ev.preventDefault();
      this.regCellSave(el);
    },
    async regCellSave(el, { cancel = false } = {}) {
      if (!el?.isConnected || el.dataset.busy) return;
      el.dataset.busy = '1';
      const cellEl = el.closest('[data-reg-cell]');
      const rowId = cellEl?.closest('[data-reg-row]')?.dataset.regRow;
      const open = this._reg?.open;
      const row = open?.rows.find((r) => r.id === rowId);
      const f = open?.register.fields.find((x) => x.key === cellEl?.dataset.regCell);
      const done = () => {
        // 已經點了別的格子在改：先不重畫（會把那個輸入框換掉），這一格先顯示新的字，等那一格改完一起重畫
        if ([...document.querySelectorAll('[data-cell-input]')].some((x) => x !== el)) {
          if (cellEl?.isConnected && row && f) cellEl.textContent = regCellText(f, row.data?.[f.key]);
          return;
        }
        const wasFocused = document.activeElement === el;
        this._regPaint();
        // 鍵盤操作：游標回到剛剛那一格（可以繼續按 Tab、Enter）
        if (wasFocused) [...document.querySelectorAll(`[data-reg-row="${CSS.escape(rowId || '')}"] [data-reg-cell="${CSS.escape(f?.key || '')}"]`)].find((x) => x.offsetParent)?.focus({ preventScroll: true });
        if (this._live.afterEdit) { this._live.afterEdit = false; this.onLiveChange(); }
      };
      if (!row || !f) { done(); return; }
      const value = f.type === 'check' ? (el.value === '' ? '' : el.value === 'true') : el.value;
      const before = row.data?.[f.key];
      const same = f.type === 'check' ? (value === '' ? before === undefined || before === '' : regCellText(f, value) === regCellText(f, before)) : String(value).trim() === String(before ?? '').trim();
      if (cancel || same) { done(); return; }
      try {
        const next = await ds.registers.updateCell(rowId, { key: f.key, value });
        this._regCellPut(open, next);
        done();
        this._ruleWarn(next.warnings);
        const regId = open.register.id;
        const show = (v) => regCellText(f, v) || '（空白）';
        UI.toast(`✏️ 已改「${f.label}」：${show(next.before)} → ${show(next.data?.[f.key])}`, 'success', {
          duration: 10000,
          action: { label: '↩ 復原', onClick: () => this.run(async () => {
            const back = await ds.registers.updateCell(rowId, { key: f.key, value: next.before, allowEmpty: true });
            if (this._reg?.open?.register.id === regId) { this._regCellPut(this._reg.open, back); this._regPaint(); }
            UI.toast(`↩ 已把「${f.label}」改回 ${show(back.data?.[f.key])}`, 'info');
          }) },
        });
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        // 不對（例如日期格式、必填）：輸入框留著、標紅色，改好再按 Enter；點別的地方就不改
        delete el.dataset.busy;
        if (!el.isConnected) return;
        el.setAttribute('aria-invalid', 'true');
        el.classList.replace('border-blue-700', 'border-red-600');
        UI.toast(`⚠ ${ex.message}`, 'warn', { duration: 8000 });
        el.onblur = () => { el.onblur = null; if (el.isConnected && el.getAttribute('aria-invalid') === 'true') done(); };
        el.focus();
      }
    },
    /** 📏 規則設「只提醒」的：存好了，跳黃色提醒（不擋） */
    _ruleWarn(warnings, tail = '') {
      if (!warnings?.length) return;
      UI.toast(`⚠ 提醒：${warnings.join('；')}${tail ? `（${tail}）` : ''}`, 'warn', { duration: 12000 });
    },
    /** 存好的那一列放回畫面的資料 */
    _regCellPut(open, next) {
      const { before, key, keys, warnings, ...row } = next;
      const i = open.rows.findIndex((r) => r.id === row.id);
      if (i >= 0) open.rows[i] = { ...open.rows[i], ...row };
    },
    /* ---- 🗓️ 排班表（有開 ⏱️ 時間規則的登記表；畫面見 views/register-schedule.js） ---- */
    _regViewSave() {
      const R = this.state.reg;
      try { localStorage.setItem(`wf.regView.${R.id}`, JSON.stringify({ view: R.view, span: R.span })); } catch { /* 無痕模式 */ }
    },
    /** 🗓️ 排班表／📋 清單 */
    regView(view) {
      const R = this.state.reg;
      R.view = view === 'list' ? 'list' : 'grid';
      this._regViewSave();
      this._regPaint();
      this._regSchedReveal(R.at || toDateInput(new Date()));
    },
    /** 一次看一週／一個月 */
    regSchedSpan(span) {
      const R = this.state.reg;
      R.span = span === 'month' ? 'month' : 'week';
      this._regViewSave();
      this._regPaint();
      this._regSchedReveal(R.at || toDateInput(new Date()));
    },
    /** 一個月的表很寬：左右捲到那一天（不動上下）；等下一個畫面（Tailwind 剛加上新的寬度樣式）再量 */
    _regSchedReveal(day, kind = 'reg') {
      const go = () => {
        const box = document.querySelector(`[data-keep-scroll="${kind}-sched"]`);
        const cell = box?.querySelector(`[data-sched-cell="${CSS.escape(day)}"]`);
        if (!box || !cell || box.scrollWidth <= box.clientWidth) return;
        const label = box.querySelector('thead th')?.offsetWidth || 0;
        box.scrollLeft = Math.max(0, cell.offsetLeft - label - (box.clientWidth - label - cell.offsetWidth) / 2);
      };
      go();
      setTimeout(go, 50);
    },
    /** ← 上一段（-1）／今天（0）／下一段 → （1） */
    regSchedGo(dir) {
      const R = this.state.reg;
      const today = toDateInput(new Date());
      R.at = dir ? schedStep(R.span, R.at || today, dir) : today;
      this._regPaint();
      this._regSchedReveal(dir ? (R.span === 'month' ? R.at : '') : today);
    },
    /** 跳到某一天（上一個／下一個重疊、前一筆／下一筆） */
    regSchedAt(day) {
      const R = this.state.reg;
      R.at = day;
      R.view = 'grid';
      this._regPaint();
      this._regSchedReveal(day);
      const cell = [...document.querySelectorAll(`[data-sched-cell="${CSS.escape(day)}"]`)].find((x) => x.offsetParent);
      cell?.scrollIntoView({ block: 'nearest' });
    },
    /** 空白格的 ＋：那天、那一組（例如值班人員）先填好；時間照那一組最近一筆（排班通常同一個時段） */
    regSchedAdd(day, values = '') {
      const open = this._reg?.open;
      const c = open?.register.conflict;
      if (!c) return;
      let vals = {};
      try { vals = values ? JSON.parse(values) : {}; } catch { vals = {}; }
      const prefill = { [c.date]: day };
      if (c.end_date) prefill[c.end_date] = day;
      Object.entries(vals).forEach(([k, v]) => { if (!k.startsWith('@')) prefill[k] = v; });
      if (c.start) {
        const low = (v) => String(v ?? '').trim().toLowerCase();
        const mine = (r) => (c.same || []).every((k) => k.startsWith('@') || low(r.data?.[k]) === low(vals[k]));
        const timed = open.rows.filter((r) => r.data?.[c.start]);
        const newest = (list) => [...list].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
        const pick = newest(timed.filter(mine)) || newest(timed);
        if (pick) {
          prefill[c.start] = pick.data[c.start];
          if (c.end && pick.data[c.end]) prefill[c.end] = pick.data[c.end];
        }
      }
      this.regRowEdit('', prefill);
    },
    regSchedDragStart(ev, id, day) {
      this._regDrag = { id, day };
      ev.dataTransfer.effectAllowed = 'copyMove';
      ev.dataTransfer.setData('text/plain', `regrow:${id}`);
    },
    _regSchedUnmark() {
      document.querySelectorAll('[data-sched-cell]').forEach((el) => { el.style.background = ''; el.style.outline = ''; el.style.outlineOffset = ''; });
    },
    regSchedDragEnd() {
      this._regDrag = null;
      this._regSchedUnmark();
    },
    regSchedOver(ev) {
      if (!this._regDrag) return;
      ev.preventDefault();
      const copy = ev.altKey || ev.ctrlKey;
      ev.dataTransfer.dropEffect = copy ? 'copy' : 'move';
      this._regSchedUnmark();
      const hi = copy ? DROP_HI.copy : DROP_HI.move;
      Object.assign(ev.currentTarget.style, { background: hi.background, outline: `3px solid ${hi.borderColor}`, outlineOffset: '-3px' });
    },
    regSchedLeave(ev) {
      if (!ev.currentTarget.contains(ev.relatedTarget)) Object.assign(ev.currentTarget.style, { background: '', outline: '', outlineOffset: '' });
    },
    /** 放下：換天／換人（⌥ Option／Ctrl＝複製一份）；重疊的話後端擋下來，畫面不變 */
    async regSchedDrop(ev) {
      ev.preventDefault();
      const d = this._regDrag;
      const el = ev.currentTarget;
      const copy = ev.altKey || ev.ctrlKey;
      this.regSchedDragEnd();
      const open = this._reg?.open;
      const row = d && open?.rows.find((r) => r.id === d.id);
      if (!row) return;
      let values = null;
      try { values = el.dataset.group ? JSON.parse(el.dataset.group) : null; } catch { values = null; }
      const mv = moveSet(open.register, row, d.day, el.dataset.schedCell, values);
      if (mv.error) { UI.toast(`⚠ ${mv.error}`, 'warn'); return; }
      if (!Object.keys(mv.set).length) return; // 放回原來的格子
      const reg = open.register;
      const back = async (fn, msg) => this.run(async () => {
        await fn();
        UI.toast(msg, 'info');
        if (this.state.view === 'registers' && this._reg?.open?.register.id === reg.id) await this.renderRegisters();
      });
      try {
        if (copy) {
          const data = { ...row.data, ...mv.set };
          reg.fields.filter((f) => f.type === 'file' || f.type === 'calc').forEach((f) => { delete data[f.key]; }); // 附件不跟著複製；計算的重算
          const added = await ds.registers.addRow(reg.id, data);
          await this.renderRegisters();
          this._ruleWarn(added.warnings);
          UI.toast(`📋 已複製一份（${mv.text}）`, 'success', { duration: 10000, action: { label: '↩ 復原', onClick: () => back(() => ds.registers.removeRow(added.id), '↩ 已拿掉複製的那一份') } });
        } else {
          const next = await ds.registers.updateCell(row.id, { set: mv.set });
          await this.renderRegisters();
          this._ruleWarn(next.warnings);
          UI.toast(`🗓️ 已改：${mv.text}`, 'success', { duration: 10000, action: { label: '↩ 復原', onClick: () => back(() => ds.registers.updateCell(row.id, { set: next.before, allowEmpty: true }), '↩ 已改回去') } });
        }
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        UI.toast(`⚠ ${ex.message}`, 'warn', { duration: 12000 });
      }
    },
    async regRowRemove(rowId) {
      if (!confirm('刪除這一列？\n\n刪除後可以按「↩ 復原」。')) return;
      await this.run(async () => {
        await ds.registers.removeRow(rowId);
        UI.toast(`🗑 已刪除一列｜⏳ ${this._trashWhen()}`, 'success', {
          duration: 12000,
          action: { label: '↩ 復原', onClick: () => this.run(async () => { await ds.registers.restoreRow(rowId); UI.toast('↩ 已復原', 'success'); await this.renderRegisters(); }) },
        });
        await this.renderRegisters();
      });
    },

    /* ---- ⚙️ 設定欄位（新增／修改登記表） ---- */
    /** @param {{ onSaved?: (reg) => void }} [opts] 從流程編輯器開的：建好就選上 */
    async regEdit(id = '', opts = {}) {
      await this.run(async () => {
        const can = (p) => this.access.can(this.user(), p);
        let draft;
        if (id) {
          const { register } = this._reg?.open?.register?.id === id ? this._reg.open : await ds.registers.get(id);
          draft = JSON.parse(JSON.stringify({ id: register.id, name: register.name, icon: register.icon, desc: register.desc, active: register.active, fields: register.fields,
            add_by: register.add_by || [], view_by: register.view_by || [], managers: register.managers || [], edit_by: register.edit_by || [], own_edit: register.own_edit !== false, places: register.places || [], sort: register.sort || null, ...(register.conflict ? { conflict: register.conflict } : {}) }));
        } else draft = blankRegister();
        const users = await ds.users.list().catch(() => null);
        // 紙本地點可以直接選：歸檔用的地點＋其他登記表用過的
        const locations = [...new Set([...(this._as?.board?.locations || []), ...(this.archives || []).flatMap(placesOf), ...(this._reg?.list || []).flatMap((r) => r.places || [])])];
        this._rg = { draft, initial: JSON.stringify(draft), undo: [], users, org: this.org, locations, canDelete: !!id, errors: [], openAccess: !id ? false : this._rg?.openAccess, onSaved: opts.onSaved || null };
        this._rg.cfSources = this._cfSources('reg');
        UI.openModal(registerEditModal(this._rg), { label: id ? '設定登記表' : '新增登記表', wide: 'xl' });
        if (!id) setTimeout(() => $('#reg-name')?.focus(), 30);
        if (opts.focus === 'places') setTimeout(() => document.querySelector('[data-reg-places]')?.scrollIntoView({ block: 'center' }), 30);
      });
    },
    /** 視窗裡的勾選（誰可以用）先記下來，重畫才不會不見 */
    _rgReadPickers() {
      const R = this._rg;
      if (!R?.users || !document.querySelector('[data-picker="reg-add"]')) return;
      R.draft.add_by = this._readPicker('reg-add');
      R.draft.view_by = this._readPicker('reg-view');
      R.draft.managers = this._readPicker('reg-mgr');
      R.draft.edit_by = this._readPicker('reg-edit');
    },
    _rgShow() {
      const box = document.querySelector('[data-reg-edit]');
      if (!box) return;
      const scroll = box.querySelector('.overflow-y-auto')?.scrollTop || 0;
      this._rg.cfSources = this._cfSources('reg');
      box.outerHTML = registerEditModal(this._rg);
      const again = document.querySelector('[data-reg-edit] .overflow-y-auto');
      if (again) again.scrollTop = scroll;
    },
    _rgPush() {
      this._rgReadPickers();
      this._rg.undo.push(JSON.stringify(this._rg.draft));
      if (this._rg.undo.length > 50) this._rg.undo.shift();
    },
    /** 改一個值：i = -1 是登記表本身（名稱、圖示…），否則是第 i 個欄位 */
    regDef(i, key, value, rerender = false) {
      const R = this._rg;
      if (!R) return;
      if (rerender) this._rgPush();
      const target = i < 0 ? R.draft : R.draft.fields[i];
      if (!target) return;
      if (key === 'options') target.options = String(value).split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean);
      else target[key] = value;
      if (key === 'type' && value === 'select' && !(target.options || []).length) target.options = [];
      if (key === 'type' && value === 'calc') { target.formula ||= []; target.decimals ??= 0; target.required = false; }
      if (rerender) this._rgShow();
      if (key === 'type' && value === 'select' && !target.options.length) setTimeout(() => document.getElementById(`opt-reg-${i}-new`)?.focus(), 0); // 選了下拉選單：馬上打選項
    },
    /* ---- 🧮 登記表的計算欄位（公式編輯跟流程共用 calcEditor） ---- */
    regCalcAdd(i, tok) {
      const f = this._rg?.draft.fields[i];
      if (!f) return;
      this._rgPush();
      f.formula = [...(f.formula || []), tok].slice(0, 40);
      this._rgShow();
    },
    regCalcNum(i) {
      const v = $(`#rc-${i}-cnum`)?.value.trim() || '';
      if (!/^\d+(\.\d+)?$/.test(v)) { UI.toast('請輸入數字（例如 1.05）', 'warn'); return; }
      this.regCalcAdd(i, v);
    },
    regCalcDel(i, ti) {
      const f = this._rg?.draft.fields[i];
      if (!f) return;
      this._rgPush();
      f.formula = (f.formula || []).filter((_, k) => k !== ti);
      this._rgShow();
    },
    /** 前面還沒有數字欄位：一次加「數量」「單價」（數字），公式設成 數量 × 單價 */
    regCalcStarter(i) {
      const d = this._rg?.draft;
      const f = d?.fields[i];
      if (!f) return;
      this._rgPush();
      const name = (base) => { let l = base; for (let n = 2; d.fields.some((x) => x.label === l); n++) l = `${base}${n}`; return l; };
      const qty = { key: nextFieldKey(d.fields), label: name('數量'), type: 'number', required: false };
      const price = { key: nextFieldKey([...d.fields, qty]), label: name('單價'), type: 'number', required: false };
      d.fields.splice(i, 0, qty, price);
      f.formula = [`{${qty.key}}`, '*', `{${price.key}}`];
      if (!f.label) f.label = name('總額');
      if (!f.suffix) f.suffix = '元';
      this._rgShow();
    },
    regDefMove(i, delta) {
      const list = this._rg?.draft.fields;
      const j = i + delta;
      if (!list || j < 0 || j >= list.length) return;
      this._rgPush();
      [list[i], list[j]] = [list[j], list[i]];
      this._rgShow();
    },
    regDefRemove(i) {
      const R = this._rg;
      const f = R?.draft.fields[i];
      if (!f) return;
      this._rgPush();
      R.draft.fields.splice(i, 1);
      this._rgShow();
      UI.toast(`已拿掉欄位「${f.label || '（沒有名稱）'}」${R.draft.id ? '（儲存後才生效；舊資料這一欄會保留在檔案裡）' : ''}`, 'info', { action: { label: '↩ 復原', onClick: () => this.regUndo() } });
    },
    regDefAdd(type) {
      const R = this._rg;
      if (!R) return;
      this._rgPush();
      R.draft.fields.push({ key: nextFieldKey(R.draft.fields), label: '', type, required: false, ...(type === 'select' ? { options: [] } : {}), ...(type === 'calc' ? { formula: [], decimals: 0 } : {}) });
      this._rgShow();
      const cards = document.querySelectorAll('[data-reg-def]');
      const last = cards[cards.length - 1];
      last?.scrollIntoView({ block: 'center' });
      last?.querySelector('input')?.focus();
    },
    regUndo() {
      const R = this._rg;
      if (!R?.undo.length) return;
      R.draft = JSON.parse(R.undo.pop());
      this._rgShow();
    },
    regAccessToggle(open) { if (this._rg) this._rg.openAccess = open; },
    /* ---- 📁 存放位置 ---- */
    regPlaceKind(kind) {
      const d = this._rg?.draft;
      if (!d) return;
      this._rgPush();
      d.places = kind === 'paper' ? ((d.places || []).length ? d.places : ['']) : [];
      this._rgShow();
      if (kind === 'paper') $('#reg-place-0')?.focus();
    },
    regPlace(i, value) {
      const d = this._rg?.draft;
      if (d?.places && i < d.places.length) d.places[i] = value;
    },
    regPlaceAdd() {
      const d = this._rg?.draft;
      if (!d) return;
      this._rgPush();
      (d.places ||= []).push('');
      this._rgShow();
      document.getElementById(`reg-place-${d.places.length - 1}`)?.focus();
    },
    regPlaceRemove(i) {
      const d = this._rg?.draft;
      if (!d?.places?.[i] && d?.places?.[i] !== '') return;
      this._rgPush();
      d.places.splice(i, 1);
      this._rgShow();
    },
    regEditClose() {
      const R = this._rg;
      if (R) this._rgReadPickers();
      if (R && JSON.stringify(R.draft) !== R.initial && !confirm('放棄這次的修改？')) return;
      this._rg = null;
      UI.closeModal();
    },
    async regSave() {
      const R = this._rg;
      if (!R) return;
      this._rgReadPickers();
      if ((R.draft.places || []).length && !R.draft.places.some((x) => String(x).trim())) {
        R.errors = ['選了「🗄️ 紙本＋電子」：請填紙本放在哪裡（或改成「💾 只做電子」）'];
        this._rgShow();
        $('#reg-place-0')?.focus({ preventScroll: true });
        document.querySelector('[data-reg-edit] .overflow-y-auto')?.scrollTo({ top: 0 });
        return;
      }
      try {
        const saved = await ds.registers.save(R.draft);
        const onSaved = R.onSaved;
        this._rg = null;
        UI.closeModal();
        UI.toast(R.draft.id ? `✓ 已儲存「${saved.name}」` : `✓ 已建立「${saved.name}」`, 'success');
        if (onSaved) { await onSaved(saved); return; }
        this.state.reg = { ...(this.state.reg || {}), id: saved.id, q: '', missing: false, ...(saved.id === this.state.reg?.id ? {} : { f: {} }) };
        if (this.state.view === 'registers') await this.renderRegisters();
      } catch (ex) {
        if (ex?.status === 422) {
          R.errors = ex.details?.list || [ex.message];
          this._rgShow();
          document.querySelector('[data-reg-edit] .overflow-y-auto')?.scrollTo({ top: 0 });
          UI.toast('⚠ 請看上方說明', 'warn');
          return;
        }
        this.handleError(ex);
      }
    },
    async regRemove(id) {
      const R = this._rg;
      const name = R?.draft.name || '這個登記表';
      if (!confirm(`刪除登記表「${name}」？\n\n大家就看不到、不能再登記；設定歸檔時登記到這裡的申請也不再登記。\n\n${this._trashNote()}`)) return;
      await this.run(async () => {
        const r = await ds.registers.remove(id);
        this._rg = null;
        UI.closeModal();
        this.state.reg = { id: '', q: '', missing: false };
        this._undoToast('register', id, `🗑 已刪除「${r.name}」${r.usedBy?.length ? `（「${r.usedBy.join('、')}」歸檔時不再登記）` : ''}`);
        await this.renderRegisters();
      });
    },

    relSheetPrint() {
      const S = this._relSheet;
      if (!S) return;
      const sheet = relationSheet(S.model, S.kind, S.opt);
      UI.closeModal();
      $('#print-area').innerHTML = printSheet(sheet, displayName(this.user()));
      document.body.classList.add('printing');
      const done = () => { document.body.classList.remove('printing'); $('#print-area').innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      window.print();
    },

    /* ---------- 💽 存放位置 ---------- */
    async renderStorage() {
      this._storage = await ds.system.storage();
      $('#app-main').innerHTML = storageView(this._storage);
      // 正在寫檔案：過一下再看一次進度
      clearTimeout(this._storageTimer);
      if (this._storage.archiveFiles?.busy) this._storageTimer = setTimeout(() => this.state.view === 'storage' && this.renderStorage().catch(() => {}), 2500);
    },

    /* ---------- 🌐 公開網址 ---------- */
    async renderPublicLink() {
      const p = await ds.system.publicLink();
      if (this.state.view !== 'public') return;
      $('#app-main').innerHTML = publicLinkView(p);
      // 下載、連線中：過幾秒再看一次
      clearTimeout(this._publicTimer);
      if (p.on && p.status !== 'ready' && p.status !== 'error') this._publicTimer = setTimeout(() => this.state.view === 'public' && this.renderPublicLink().catch(() => {}), 2500);
    },
    async setPublicLink(on) {
      if (!on) {
        const p = await ds.system.publicLink().catch(() => ({}));
        const msg = p.viaTunnel ? '關掉公開網址？\n\n你現在就是從公開網址連進來的，關掉後這個畫面會斷線，要回辦公室網路才能再開。' : '關掉公開網址？\n\n在外面的人會馬上斷線；之後再開會是新的網址。';
        if (!confirm(msg)) return;
      }
      try { await ds.system.setPublicLink(on); } catch (ex) { return this.handleError(ex); }
      UI.toast(on ? '🌐 公開網址開啟中…（第一次要下載程式，約 1～2 分鐘）' : '🌐 已關閉公開網址', on ? 'info' : 'success');
      await this.renderPublicLink();
    },

    /* ---------- 🖥️ 系統開關 ---------- */
    async renderServerControl() {
      const s = await ds.system.serverInfo();
      if (this.state.view !== 'server') return;
      const allowed = this._allowed || {};
      $('#app-main').innerHTML = serverControlView(s, { canData: !!allowed.database, canStorage: !!allowed.storage });
    },
    async setAutostart(on) {
      if (!on && !confirm('關掉開機自動開啟？\n\n之後這台電腦重開機，要有人雙擊 start 系統才會開。')) return;
      try { await ds.system.setAutostart(on); } catch (ex) { return this.handleError(ex); }
      UI.toast(on ? '🖥️ 已打開開機自動開啟' : '🖥️ 已關掉開機自動開啟', 'success');
      await this.renderServerControl();
    },
    /** ⏻ 關閉／🔄 重新啟動整個系統：回應送回來後伺服器才關；重新啟動就等它回來再重新整理 */
    async serverPower(action) {
      const restart = action === 'restart';
      const s = await ds.system.serverInfo().catch(() => ({}));
      const far = s.here ? '' : '\n\n⚠ 你不在架系統的電腦上：關掉後要有人到那台電腦雙擊 start（或重新開機）才能再開。';
      const msg = restart
        ? '重新啟動系統？\n\n大約 10 秒大家都連不上；資料不會不見（沒勾「保持登入」的人要重新登入）。'
        : `關閉整個系統？\n\n所有人都會馬上連不上（正在填的東西沒送出會不見）。關閉前會自動備份一份。${far}`;
      if (!confirm(msg)) return;
      if (!restart && !confirm('確定要關閉？關掉後網頁上沒辦法再打開。')) return;
      let out;
      try { out = await ds.system.serverPower(action); } catch (ex) { return this.handleError(ex); }
      this._serverStopped = true;
      $('#app-main').innerHTML = serverStoppedView({ restart, backup: out?.backup || '', backupProblem: out?.backupProblem || '' });
      if (!restart) return;
      // 等舊的關掉（約 1 秒）再開始問：首頁打得開就重新整理
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = Date.now() + 90_000;
      await wait(3000);
      while (Date.now() < until) {
        try {
          const r = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(3000) });
          if (r.ok) return location.reload();
        } catch { /* 還沒好 */ }
        await wait(1500);
      }
      $('#app-main').innerHTML = serverStoppedView({ restart, failed: true });
    },

    copyText(text) {
      const done = () => UI.toast('📋 已複製', 'success', { duration: 1800 });
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => window.prompt('複製這段文字：', text));
      else window.prompt('複製這段文字：', text);
    },

    /** 打開選資料夾的視窗：從目前用的位置開始 */
    storagePick(purpose) {
      const s = this._storage || {};
      const v = s.server || {};
      const start = purpose === 'archive' ? s.archiveFiles?.folder || '' : purpose === 'backups' ? v.backupDir : v.dataDir;
      const parent = start ? start.replace(/[\\/][^\\/]*$/, '') : '';
      this._picker = { purpose, current: start, newName: null };
      return this.run(async () => {
        const b = await ds.system.browseFolders(purpose === 'data' ? parent : start || '').catch(() => ds.system.browseFolders(''));
        this._picker.b = b;
        UI.openModal(folderPicker(purpose, b, this._picker), { label: '選資料夾', wide: true });
      });
    },

    storageBrowse(path) {
      return this.run(async () => {
        const b = await ds.system.browseFolders(path);
        Object.assign(this._picker, { b, newName: null });
        $('#modal-root [role=dialog]').innerHTML = folderPicker(this._picker.purpose, b, this._picker);
      });
    },

    /** ＋ 新資料夾：第一次按顯示輸入框，送出才建立 */
    storageNewFolder(open = false) {
      const pk = this._picker;
      if (open) {
        pk.newName = pk.purpose === 'data' ? '行政系統' : pk.purpose === 'backups' ? '行政系統備份' : '電子歸檔';
        $('#modal-root [role=dialog]').innerHTML = folderPicker(pk.purpose, pk.b, pk);
        $('#folder-new-name')?.select();
        return undefined;
      }
      const name = $('#folder-new-name')?.value.trim();
      if (!name) return undefined;
      return this.run(async () => {
        const b = await ds.system.createFolder(pk.b.path, name);
        Object.assign(pk, { b, newName: null });
        $('#modal-root [role=dialog]').innerHTML = folderPicker(pk.purpose, b, pk);
        UI.toast(`📁 已建立「${name}」`, 'success');
      });
    },

    storageChoose() {
      const { purpose, b } = this._picker || {};
      if (!b?.path) return undefined;
      return this.run(async () => {
        if (purpose === 'data') {
          if (!confirm(`把資料庫搬到\n${b.path}\n\n會先自動備份，複製後讀回來比對，成功才換過去（搬的時候其他人的動作會等一下）。\n舊的資料夾留著不刪，標記「已搬走」。`)) return;
          UI.toast('📦 搬移中…', 'info');
          await ds.system.moveData({ target: b.path });
          UI.toast(`✓ 資料庫已搬到 ${b.path}`, 'success', { duration: 6000 });
        } else if (purpose === 'backups') {
          await ds.system.setBackupFolder(b.path);
          UI.toast(`✓ 自動備份改放在 ${b.path}（已先備份一次確認寫得進去）`, 'success', { duration: 6000 });
        } else {
          await ds.system.setArchiveFiles({ on: true, folder: b.path });
          UI.toast(`✓ 電子歸檔會存到 ${b.path}`, 'success', { duration: 6000 });
        }
        UI.closeModal();
        await this.renderStorage();
      });
    },

    /** 電子歸檔存成檔案的開關：第一次打開先選資料夾 */
    storageArchiveToggle(on) {
      const af = this._storage?.archiveFiles || {};
      if (on && !af.folder) return this.storagePick('archive');
      return this.run(async () => {
        await ds.system.setArchiveFiles({ on, folder: af.folder });
        UI.toast(on ? '📄 已打開：申請紀錄和電子歸檔會依日期存成檔案' : '已關閉：之後不再寫檔案（已經寫好的檔案留著）', on ? 'success' : 'info', {
          action: { label: '↩ 復原', onClick: () => this.storageArchiveToggle(!on) },
        });
        await this.renderStorage();
      });
    },

    renderTerms() {
      $('#app-main').innerHTML = termsView({ terms: getTerms() });
      $('#terms-form').addEventListener('submit', (e) => { e.preventDefault(); this.saveTerms(); });
    },

    /** 從輸入框讀出目前的用詞（空白 = 用預設） */
    _readTerms() {
      const map = {};
      document.querySelectorAll('#terms-form [data-term]').forEach((el) => { map[el.dataset.term] = el.value; });
      return normalizeTerms(map);
    },

    previewTerms() {
      const box = $('#terms-preview');
      if (box) box.innerHTML = termsPreview(this._readTerms());
    },

    resetTerm(key) {
      const el = document.querySelector(`#terms-form [data-term="${key}"]`);
      if (!el) return;
      el.value = '';
      el.focus();
      this.previewTerms();
    },

    resetAllTerms() {
      if (!confirm('確定把所有用詞恢復成預設？（按「儲存用詞」後才會生效）')) return;
      document.querySelectorAll('#terms-form [data-term]').forEach((el) => { el.value = ''; });
      this.previewTerms();
    },

    saveTerms() {
      return this.run(async () => {
        const saved = await ds.settings.saveTerms(this._readTerms());
        setTerms(saved);
        const changed = TERM_DEFS.filter((d) => saved[d.key]).length;
        UI.toast(changed ? `✅ 已儲存用詞（${changed} 個自訂）` : '✅ 已全部使用預設用詞', 'success');
        this.renderTerms();
      });
    },

    /* ================= 單位與領用上限 ================= */
    /** 單位上限的品項很多：輸入品名的一部分只留符合的；有符合的倉庫自動展開，清掉就回到原本開合 */
    unitQuotaFilter(text) {
      const q = String(text || '').trim().toLowerCase();
      const form = $('#unit-form');
      if (!form) return;
      const groups = [...form.querySelectorAll('[data-quota-group]')];
      if (q && !form.dataset.searching) { form.dataset.searching = '1'; groups.forEach((g) => { g.dataset.wasOpen = g.open ? '1' : ''; }); }
      let shown = 0;
      groups.forEach((g) => {
        let hits = 0;
        g.querySelectorAll('[data-quota-row]').forEach((row) => {
          const hit = !q || `${row.dataset.item} ${row.dataset.cat || ''}`.toLowerCase().includes(q);
          row.hidden = !hit;
          if (hit) hits += 1;
        });
        // 分類小標題：那一類都沒符合就一起藏
        g.querySelectorAll('[data-quota-cat]').forEach((h) => {
          h.hidden = ![...g.querySelectorAll('[data-quota-row]')].some((row) => !row.hidden && row.dataset.cat === h.dataset.quotaCat);
        });
        shown += hits;
        g.hidden = !!q && !hits;
        if (q) g.open = hits > 0;
      });
      if (!q && form.dataset.searching) { delete form.dataset.searching; groups.forEach((g) => { g.open = g.dataset.wasOpen === '1'; }); }
      $('#un-q-none')?.classList.toggle('hidden', !q || shown > 0);
    },

    /** 領用業務還沒開「數量管控」：直接打開那個業務的數量管控設定 */
    async openQuotaSettings(id) {
      UI.closeModal();
      await this.openWorkflowEditor(id);
      if (this.editor?.draft?.id === id) this.wfOpenBlock('quota');
    },

    openUnitForm(id = null) {
      const unit = id ? this.units.find((x) => x.id === id) : null;
      const users = this.admin.users?.length ? this.admin.users : [];
      const open = (list) => {
        UI.openModal(unitModal(unit, { users: list, workflows: this.workflows, canEditWorkflows: this.access.can(this.user(), 'workflow.manage'), quotaItems: this._quotaItems, units: this.units }), { label: unit ? `編輯 ${unit.name}` : '新增單位', wide: true });
        $('#unit-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const show = (msg) => { const el = $('#un-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); el.scrollIntoView({ block: 'nearest' }); };
          const input = {
            ...(unit || {}),
            name: $('#un-name').value,
            location: $('#un-loc')?.value ?? unit?.location ?? '',
            phone: $('#un-phone')?.value ?? unit?.phone ?? '',
            note: $('#un-note').value,
            supervisors: [...document.querySelectorAll('[data-supervisor]')].filter((el) => el.checked).map((el) => el.dataset.supervisor),
            parent_id: $('#un-parent')?.value ?? unit?.parent_id ?? '',
            quotas: [...document.querySelectorAll('[data-quota-row]')].map((row) => ({
              workflow_id: row.dataset.wf,
              item: row.dataset.item,
              per_request: document.getElementById(`${row.dataset.id}-per`).value,
              monthly: document.getElementById(`${row.dataset.id}-mon`).value,
            })),
          };
          const check = validateUnit(input, {
            others: this.units.filter((x) => x.id !== unit?.id),
            userIds: list.filter((x) => x.active).map((x) => x.id),
            workflows: this.workflows,
            existing: unit,
          });
          if (!check.ok) return show(check.errors[0]);
          try {
            const saved = await ds.units.save(input);
            UI.closeModal();
            UI.toast(`✅ 已儲存單位「${saved.name}」`, 'success');
            await this.render();
          } catch (ex) {
            if (ex?.status === 401) return this.handleError(ex);
            show(ex.message);
          }
        });
      };
      // 每次打開都重新拿品項與剩多少（從組織圖點進來、或庫存剛變動過）
      this.run(async () => {
        const [list, quotaItems] = await Promise.all([users.length ? users : ds.users.list(), ds.units.quotaItems().catch(() => null)]);
        this._quotaItems = quotaItems;
        open(list);
      });
    },

    /** 刪除單位（單位設定視窗、單位清單）：有人員或設定用到時，系統會說明要先處理什麼 */
    async deleteUnit(id) {
      const unit = this.units.find((x) => x.id === id);
      if (!unit) return;
      if (!confirm(`刪除「${unit.name}」？\n\n刪除後從清單與組織圖消失（領用上限、職稱一起刪除）；以前的單據仍保留單位名稱。\n\n${this._trashNote()}`)) return;
      await this.run(async () => {
        await ds.units.remove(id);
        UI.closeModal();
        this._undoToast('unit', id, `🗑 已刪除「${unit.name}」`);
        await this._render();
      });
    },

    /* ================= 人員與權限管理 ================= */
    /** 人員表單：換單位或打職稱時，更新職稱建議與層級提示 */
    refreshTitleHint(p) {
      const unitId = $(`#${p}-unit`)?.value || '';
      const title = $(`#${p}-title`)?.value.trim() || '';
      const list = $(`#${p}-title-list`);
      if (list) list.innerHTML = titleOptions(this.org, unitId);
      const hint = $(`#${p}-rank`);
      if (hint) hint.innerHTML = rankHint(this.org, unitId, title, this.access.can(this.user(), 'unit.manage'));
    },

    /** @param {{ onSaved?: (u) => Promise<void>|void }} [opts] 從流程編輯器新增時，存好後更新人員清單 */
    openUserForm({ onSaved = null, preset = null } = {}) {
      const canUnit = this.access.can(this.user(), 'unit.manage');
      UI.openModal(userFormModal(this.units, { canEditUnits: canUnit && !onSaved, org: this.org, canEditOrg: canUnit && !onSaved }), { label: '新增人員' });
      if (preset) {
        // 從組織圖的職稱方塊新增：單位、職稱先填好
        if ($('#uf-unit')) $('#uf-unit').value = preset.unitId || '';
        if ($('#uf-title')) $('#uf-title').value = preset.title || '';
        this.refreshTitleHint('uf');
      }
      $('#user-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const show = (msg) => { const el = $('#uf-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
        const { ok, data, errors } = validateNewUser({
          name: $('#uf-name').value, title: $('#uf-title').value, ext: $('#uf-ext')?.value || '', unitId: $('#uf-unit').value, account: $('#uf-account').value,
          password: $('#uf-password').value, role: $('#uf-admin')?.checked ? 'admin' : 'staff',
        });
        if (!ok) return show(Object.values(errors)[0]);
        try {
          const u = await ds.users.create({ ...data, temporary: true }); // 管理員給的是暫時密碼：本人第一次登入要改
          UI.closeModal();
          UI.toast(`✅ 已新增 ${displayName(u)}（帳號 ${u.account}${u.role === 'admin' ? '・系統管理員' : ''}）；第一次登入會要他改密碼${onSaved ? '，現在可以指定了' : ''}`, 'success', { duration: 6000 });
          if (onSaved) await onSaved(u);
          await this.render();
        } catch (ex) {
          if (ex?.status === 401) return this.handleError(ex);
          show(ex.message);
        }
      });
    },

    /** 👤 從任何地方打開一個人的視窗（基本資料、能做什麼、功能權限、職務代理、操作紀錄都在這裡） */
    async openPerson(id) {
      if (!this.admin?.users?.some((x) => x.id === id)) {
        try { this.admin = { ...(this.admin || {}), users: await ds.users.list() }; } catch (ex) { return this.handleError(ex); }
      }
      UI.closeModal();
      await this.editUser(id);
    },
    /** 🔐 資料權限 👤 依人員，直接打開這個人 */
    personToData(userId) {
      localStorage.setItem('wfproto.daMode', 'people');
      this._daOpen = userId;
      this.go('data-access');
    },
    async editUser(id) {
      const u = this.admin?.users?.find((x) => x.id === id);
      if (!u) return;
      const can = (p) => this.access.can(this.user(), p);
      const canUnit = can('unit.manage');
      const canEdit = can('user.manage');
      // 🔑 這個人的權限（層級給的＋臨時開啟的）：看得到成員名單的人才看得到
      let grantsHtml = '';
      if (['permission.grant', 'user.manage', 'unit.manage', 'access.manage'].some(can)) {
        try { grantsHtml = this._grantsHtml(await ds.grants.forUser(id)); } catch (ex) { if (ex?.status === 401) return this.handleError(ex); }
      }
      // 🧑‍🤝‍🧑 職務代理：他不在時由誰代理、他現在代理誰（有「設定職務代理人」才能設定）
      let delegationsHtml = '';
      if (['delegation.manage', 'user.manage', 'unit.manage', 'access.manage', 'permission.grant'].some(can)) {
        try { delegationsHtml = await this._delegationsHtml(u); } catch (ex) { if (ex?.status === 401) return this.handleError(ex); }
      }
      // 🧾 他能做什麼（跟「🎖️ 我的職權」同一份）：可以申請、負責的步驟、倉庫、看得到全部單據的業務
      let accessHtml = '';
      if (['user.manage', 'unit.manage', 'access.manage', 'permission.grant', 'delegation.manage'].some(can)) {
        try {
          const my = await ds.users.access(id);
          accessHtml = personAccessSection(my, { user: u, names: { ...namesOf(this.admin.users || []), ...orgNames(this.org) }, dataLink: !!this._allowed?.['data-access'] });
        } catch (ex) { if (ex?.status === 401) return this.handleError(ex); }
      }
      this._dlUser = u.id;
      UI.openModal(userEditModal(u, this.units, { canEditUnits: canUnit, org: this.org, canEditOrg: canUnit, canDelete: u.id !== this.user().id, isSelf: u.id === this.user().id, canEdit, grantsHtml, delegationsHtml, accessHtml, canAudit: this.access.can(this.user(), 'audit.view') }), { label: `${canEdit ? '編輯' : '查看'} ${u.name}` });
      if (!canEdit) return;
      $('#user-edit-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const show = (msg) => { const el = $('#ue-err'); el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); };
        const name = $('#ue-name').value.trim();
        const title = $('#ue-title').value.trim();
        if (!name) return show('請輸入姓名');
        const titleErr = validateTitle(title);
        if (titleErr) return show(titleErr);
        const ext = $('#ue-ext')?.value.trim() || '';
        const extErr = validateExt(ext);
        if (extErr) return show(extErr);
        try {
          const saved = await ds.users.update(id, { name, title, ext, unitId: $('#ue-unit').value });
          UI.closeModal();
          UI.toast(`已更新為「${displayName(saved)}」`, 'success');
          await this.render();
        } catch (ex) {
          if (ex?.status === 401) return this.handleError(ex);
          show(ex.message);
        }
      });
    },

    /* --- 🧑‍🤝‍🧑 職務代理人：「👤 我的帳號」自己設定；組織圖點人名幫別人設定（只重畫 #dl-box） --- */
    async _delegationsHtml(u, { open = false } = {}) {
      const list = await ds.delegations.list({ userId: u.id });
      const unitName = (id) => this.units.find((x) => x.id === id)?.name || '';
      const candidates = (this.admin?.users || []).filter((x) => x.active && !x.deleted && x.id !== u.id)
        .map((x) => ({ id: x.id, name: x.name, title: x.title || '', role: x.role, unitName: unitName(x.unitId) }));
      return userDelegationsSection({ user: u, list, candidates, canManage: this.access.can(this.user(), 'delegation.manage'), open });
    },
    /** 人員視窗開著 → 只重畫視窗裡那一塊；在「👤 我的帳號」→ 整頁重畫 */
    async _refreshDelegations() {
      const u = UI.isModalOpen() && $('#dl-box') ? this.admin?.users?.find((x) => x.id === this._dlUser) : null;
      if (u) $('#dl-box').outerHTML = await this._delegationsHtml(u);
      else await this._render();
      if (this.state.view === 'org' && this.orgEdit) { await this._loadOrgGrants(); this.renderOrg(); } // 組織圖上的 🧑‍🤝‍🧑 標記
    },
    /** @param {string} userId 被代理人（'' = 自己） */
    async delegationSubmit(userId = '') {
      const show = (msg) => { const el = $('#dl-err'); if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } };
      const delegateId = $('#dl-deputy')?.value || '';
      if (!delegateId) return show('請選擇由誰代理');
      const from = $('#dl-from')?.value || '';
      const until = $('#dl-until')?.value || '';
      if (!until) return show('請填寫代理到什麼時候');
      const iso = (v) => (v ? new Date(v).toISOString() : '');
      if (from && Date.parse(iso(until)) <= Date.parse(iso(from))) return show('「到」要在「從」之後');
      try {
        const d = await ds.delegations.create({ userId: userId || undefined, delegateId, from: iso(from), until: iso(until), reason: ($('#dl-reason')?.value || '').trim() });
        UI.toast(`🧑‍🤝‍🧑 ${d.principalName} ${fmtTime(d.from)}～${fmtTime(d.until)} 由 ${d.delegateName} 代理，已通知他`, 'success',
          { duration: 8000, action: { label: '↩ 取消', onClick: () => this.delegationCancel(d.id, { quiet: true }) } });
        await this._refreshDelegations();
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
    },
    async delegationCancel(id, { quiet = false } = {}) {
      if (!quiet && !confirm('取消這個職務代理？\n\n代理中的會馬上結束，雙方都會收到通知。')) return;
      await this.run(async () => {
        const d = await ds.delegations.cancel(id);
        UI.toast(`已取消：${d.principalName} 由 ${d.delegateName} 代理`, 'success');
        await this._refreshDelegations();
      });
    },

    /* --- 🔑 臨時開權限（人員設定視窗裡）：開啟、收回之後只重畫 #ue-grants，視窗裡改到一半的不會不見 --- */
    _grantsHtml(data, { open = false } = {}) {
      const me = this.user();
      const myPerms = me.role === 'admin' ? [...PERMISSION_KEYS] : (this.session?.permissions || []);
      return grantsSection({ ...data, myPerms, me, canGrant: this.access.can(me, 'permission.grant'), open, permLink: !!this._allowed?.permissions });
    },
    async _refreshGrants(userId, opts) {
      const box = $('#ue-grants');
      if (box) box.outerHTML = this._grantsHtml(await ds.grants.forUser(userId), opts);
      if (this.state.view === 'org' && this.orgEdit) { await this._loadOrgGrants(); this.renderOrg(); } // 組織圖上的 ⏱ 標記
      // 🔑 功能權限 👤 依人員：重畫表
      if (this.state.view === 'permissions' && $('#pp-people')) await this._ppReload();
    },
    /** 「開多久」選了「自訂到…」才出現時間欄 */
    grantDurationPicked() {
      const v = document.querySelector('input[name="grant-dur"]:checked')?.value;
      $('#grant-custom-box')?.classList.toggle('hidden', v !== 'custom');
      const input = $('#grant-custom');
      if (v !== 'custom' || !input) return;
      // 先帶「明天這個時候」，改一下就好；不能選過去的時間
      const local = (ms) => { const d = new Date(ms); return `${toDateInput(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
      input.min = local(Date.now());
      if (!input.value) input.value = local(Date.now() + 24 * 3600000);
      input.focus();
    },
    async grantSubmit(userId) {
      const show = (msg) => { const el = $('#grant-err'); if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); } };
      const perms = [...document.querySelectorAll('input[name="grant-perm"]:checked')].map((x) => x.value);
      if (!perms.length) return show('請勾選要開啟的權限');
      const choice = document.querySelector('input[name="grant-dur"]:checked')?.value || '1d';
      const until = grantUntil(choice, Date.now(), $('#grant-custom')?.value || '');
      if (until === null) return show('請選擇要開到什麼時候');
      const reason = ($('#grant-reason')?.value || '').trim();
      try {
        const g = await ds.grants.create({ userId, perms, until, reason });
        UI.toast(`🔑 已開啟 ${g.userName} 的「${perms.map((k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k).join('、')}」${until ? `，到 ${fmtTime(until)}` : '（永久，直到收回）'}`, 'success',
          { action: { label: '↩ 收回', onClick: () => this.grantRevoke(g.id, userId, { quiet: true }) } });
        await this._refreshGrants(userId);
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
    },
    /** 收回：馬上失效；↩ 復原＝用同樣的權限、時間、原因再開一次（時間還沒到的話） */
    async grantRevoke(id, userId, { quiet = false } = {}) {
      await this.run(async () => {
        const g = await ds.grants.revoke(id);
        const names = g.perms.map((k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k).join('、');
        const again = !g.until || Date.parse(g.until) > Date.now();
        UI.toast(quiet ? `已收回 ${g.userName} 的「${names}」` : `🔑 已收回 ${g.userName} 的「${names}」`, 'success',
          again ? { action: { label: '↩ 復原', onClick: async () => {
            await this.run(async () => { await ds.grants.create({ userId: g.userId, perms: g.perms, until: g.until, reason: g.reason }); await this._refreshGrants(userId); });
          } } } : undefined);
        await this._refreshGrants(userId);
      });
    },

    /** 👤 我的帳號：改自己的姓名（系統管理員、能管理人員的人） */
    async saveMyName() {
      const name = ($('#me-name')?.value || '').trim();
      if (!name) { UI.toast('請輸入姓名', 'warn'); $('#me-name')?.focus(); return; }
      if (name === this.user().name) { UI.toast('姓名沒有改變', 'info'); return; }
      await this.run(async () => {
        await ds.users.update(this.user().id, { name });
        this.session = await ds.auth.me();
        UI.toast(`✅ 姓名已改成「${name}」`, 'success');
        await this.render();
      });
    },

    /** 系統管理員開關（權限其他部分跟著層級走） */
    /** el：人員視窗裡的勾選（取消或失敗時改回原值） */
    async setAdmin(id, on, el = null) {
      const u = this.admin.users.find((x) => x.id === id);
      if (on && !confirm(`讓 ${u?.name} 成為系統管理員？系統管理員擁有全部權限。`)) { if (el) el.checked = !on; await this.render(); return; }
      await this.run(async () => {
        await ds.users.update(id, { role: on ? 'admin' : 'staff' });
        UI.toast(on ? `已將 ${u?.name} 設為系統管理員` : `${u?.name} 不再是系統管理員（權限改依層級）`, 'success');
      });
      await this.render(); // 失敗時也重繪，讓勾選回到原值
      if (el) el.checked = this.admin.users.find((x) => x.id === id)?.role === 'admin';
    },

    /** 刪除人員（人員設定視窗、人員清單）：不能刪自己、要留一位系統管理員 */
    async deleteUser(id) {
      const u = this.admin.users.find((x) => x.id === id);
      if (!u) return;
      if (!confirm(`刪除 ${displayName(u)}？\n\n刪除後從所有清單消失、不能再登入；以前的單據仍保留他的姓名。\n他目前輪到要處理的單，會改由系統管理員代理。\n\n${this._trashNote()}`)) return;
      await this.run(async () => {
        const { pending } = await ds.users.remove(id);
        if (this.orgEdit) delete this.orgEdit.moves[id]; // 組織圖上還沒儲存的移動
        UI.closeModal();
        this._undoToast('user', id, `🗑 已刪除 ${displayName(u)}${pending ? `（有 ${pending} 張進行中的單原本輪到他，請系統管理員代理或改流程）` : ''}`);
        await this._render();
      });
    },


    /* ---------- 🚀 剛架好的系統：開始使用 ---------- */
    async finishSetup() {
      try { await ds.settings.finishSetup(); } catch (ex) { return this.handleError(ex); }
      UI.toast('✅ 設定完成，可以開始使用了', 'success');
      await this.render();
    },
    /** 先跳過：這次登入不再出現，下次登入再提醒 */
    setupLater() {
      this._setupLater = true;
      this.render();
    },

    /* ---------- 📥 從 Excel 匯入人員 ---------- */
    openUserImport() {
      this._imp = null;
      UI.openModal(importStartModal({ canUnits: this.access.can(this.user(), 'unit.manage') }), { label: '從 Excel 匯入人員', wide: 'xl' });
    },
    userImportTemplate() {
      UI.download('人員匯入範本.xlsx', new Blob([tablesXlsx(importTemplateSheets({ units: this.units || [] }))], { type: XLSX_MIME }));
      UI.toast('⬇ 已下載範本：填好之後回來按「📂 選擇檔案…」', 'success', { duration: 6000 });
    },
    /** 選了檔案 → 讀出每一列 → 伺服器檢查（不建立）→ 👀 預覽 */
    async userImportFile(input) {
      const file = input.files?.[0];
      input.value = ''; // 改好同一個檔案再選一次也會觸發
      if (!file) return;
      const err = $('#imp-err');
      const show = (msg) => { err.textContent = `⚠ ${msg}`; err.classList.remove('hidden'); $('#imp-preview').innerHTML = ''; };
      err.classList.add('hidden');
      try {
        const got = importRowsFromBook(await readSpreadsheet(file));
        if (got.error) return show(got.error);
        if (!got.rows.length) return show('檔案裡沒有人員（「姓名」下面是空的）');
        const sum = await ds.users.importMany({ rows: got.rows, dryRun: true });
        this._imp = { rows: got.rows, sum, fileName: file.name };
        $('#imp-preview').innerHTML = importPreview(sum, file.name);
        $('#imp-preview').scrollIntoView({ block: 'nearest' });
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        show(ex.message);
      }
    },
    /** 確定匯入：分批送（每個暫時密碼都要雜湊，一次 8 個） */
    async userImportCommit() {
      const imp = this._imp;
      if (!imp) return;
      const ok = imp.sum.rows.filter((r) => r.status === 'new' || r.status === 'ext');
      const rows = imp.rows.filter((r) => ok.some((x) => x.line === r.line)); // 只送預覽時會新增、會更新分機的列（帳號由系統給）
      const btn = $('#imp-go');
      const prog = $('#imp-progress');
      if (btn) btn.disabled = true;
      prog.classList.remove('hidden');
      const created = [];
      let updated = 0;
      let expiresAt = '';
      try {
        for (let i = 0; i < rows.length; i += 8) {
          prog.textContent = `處理中… ${created.length + updated}／${rows.length} 人（請不要關掉）`;
          const r = await ds.users.importMany({ rows: rows.slice(i, i + 8) });
          created.push(...r.rows.filter((x) => x.status === 'created'));
          updated += r.counts?.updated || 0;
          expiresAt = r.expiresAt || expiresAt;
        }
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        prog.textContent = `⚠ 建立到第 ${created.length} 人時出錯：${ex.message}${created.length ? '（已建立的帳號密碼在下面，先下載）' : ''}`;
        if (!created.length && !updated) { if (btn) btn.disabled = false; return; }
      }
      if (!created.length) { // 只有更新分機：沒有新的帳號密碼要發
        UI.closeModal();
        UI.toast(`✅ 已更新 ${updated} 人的分機`, 'success', { duration: 6000 });
        return this.render();
      }
      this._impResult = importResultSheet(created, expiresAt);
      this.userImportShow();
      UI.toast(`✅ 已建立 ${created.length} 個帳號${updated ? `、更新 ${updated} 人的分機` : ''}；請先下載或列印帳號密碼清單`, 'success', { duration: 8000 });
      await this.render();
    },
    userImportShow() {
      if (!this._impResult) return;
      UI.openModal(previewModal({ sheet: this._impResult, onExcel: 'App.userImportExcel()', onPrint: 'App.userImportPrint()' }), { label: '帳號與暫時密碼', wide: 'xl' });
    },
    userImportExcel() {
      if (!this._impResult) return;
      UI.download(`人員帳號與暫時密碼_${ymd(nowISO())}.xlsx`, new Blob([tablesXlsx([this._impResult])], { type: XLSX_MIME }));
      UI.toast('⬇ 已下載：裡面有密碼，發完就刪掉，不要轉寄', 'success', { duration: 6000 });
    },
    userImportPrint() {
      if (!this._impResult) return;
      UI.closeModal();
      $('#print-area').innerHTML = printSheet(this._impResult, displayName(this.user()));
      document.body.classList.add('printing');
      const done = () => {
        document.body.classList.remove('printing'); $('#print-area').innerHTML = ''; window.removeEventListener('afterprint', done);
        this.userImportShow(); // 印完回到清單（還沒下載的可以再下載）
      };
      window.addEventListener('afterprint', done);
      window.print();
    },

    /* ================= 🔑 匯出暫時帳密（還沒登入設定的人） ================= */
    openTempExport() {
      UI.openModal(tempExportPickModal(this.admin.users, this.units), { label: '匯出暫時帳密', wide: true });
    },
    /** 勾單位＝整個單位；全選＝全部；改下面的人 → 上面跟著變（全勾／半勾／沒勾） */
    tempPickAll(on) {
      document.querySelectorAll('[data-te-person]').forEach((x) => { x.checked = on; });
      this.tempPickSync();
    },
    tempPickUnit(gi, on) {
      document.querySelectorAll(`[data-te-of="${gi}"]`).forEach((x) => { x.checked = on; });
      this.tempPickSync();
    },
    tempPickSync() {
      const mark = (box, list) => {
        const n = list.filter((x) => x.checked).length;
        box.checked = n > 0 && n === list.length;
        box.indeterminate = n > 0 && n < list.length;
      };
      document.querySelectorAll('[data-te-unit]').forEach((box) => mark(box, [...document.querySelectorAll(`[data-te-of="${box.dataset.teUnit}"]`)]));
      const all = [...document.querySelectorAll('[data-te-person]')];
      if ($('#te-all')) mark($('#te-all'), all);
      const n = all.filter((x) => x.checked).length;
      const go = $('#te-go');
      if (go) { go.disabled = !n; go.textContent = n ? `🔑 產生 ${n} 人的暫時密碼` : '🔑 產生暫時密碼'; }
    },
    async tempExportGo() {
      const ids = [...document.querySelectorAll('[data-te-person]')].filter((x) => x.checked).map((x) => x.dataset.tePerson);
      if (!ids.length) return;
      const go = $('#te-go');
      const prog = $('#te-progress');
      go.disabled = true;
      prog.classList.remove('hidden');
      const out = { rows: [], skipped: [], urls: [], expiresAt: '' };
      try {
        for (let i = 0; i < ids.length; i += 8) {
          prog.textContent = `產生中… ${out.rows.length}／${ids.length} 人（請不要關掉）`;
          const r = await ds.users.reissueTemp({ ids: ids.slice(i, i + 8) });
          out.rows.push(...r.rows);
          out.skipped.push(...(r.skipped || []));
          out.urls = r.urls || out.urls;
          out.expiresAt = r.expiresAt || out.expiresAt;
        }
      } catch (ex) {
        if (ex?.status === 401) return this.handleError(ex);
        const el = $('#te-err');
        el.textContent = `⚠ 產生到第 ${out.rows.length} 人時出錯：${ex.message}${out.rows.length ? '（已產生的在下面，先複製或下載）' : ''}`;
        el.classList.remove('hidden');
        if (!out.rows.length) { go.disabled = false; prog.classList.add('hidden'); return; }
      }
      if (!out.urls.length && !['127.0.0.1', 'localhost'].includes(location.hostname)) out.urls = [location.origin]; // 瀏覽器試用版、或伺服器沒給：用現在開的網址
      this._tempOut = out;
      this.tempShow();
      UI.toast(`🔑 已產生 ${out.rows.length} 人的暫時密碼；關掉前先複製或下載`, 'success', { duration: 8000 });
      await this.render();
    },
    tempShow() {
      if (this._tempOut) UI.openModal(tempExportResultModal(this._tempOut), { label: '暫時帳密', wide: true });
    },
    _tempMsg(r) { const o = this._tempOut; return tempMessage(r, { url: o.urls[0] || '', expiresAt: o.expiresAt }); },
    tempCopy(i) {
      const r = this._tempOut?.rows[i];
      if (r) this.copyText(this._tempMsg(r));
    },
    tempCopyAll() {
      if (this._tempOut) this.copyText(this._tempOut.rows.map((r) => this._tempMsg(r)).join('\n\n────────\n\n'));
    },
    _tempSheet() {
      const o = this._tempOut;
      const sheet = importResultSheet(o.rows, o.expiresAt);
      return { ...sheet, sub: `${o.urls[0] ? `網址：${o.urls[0]}。` : ''}${sheet.sub}` };
    },
    tempExcel() {
      if (!this._tempOut) return;
      UI.download(`暫時帳號與密碼_${ymd(nowISO())}.xlsx`, new Blob([tablesXlsx([this._tempSheet()])], { type: XLSX_MIME }));
      UI.toast('⬇ 已下載：裡面有密碼，發完就刪掉，不要轉寄', 'success', { duration: 6000 });
    },
    tempPrint() {
      if (!this._tempOut) return;
      UI.closeModal();
      $('#print-area').innerHTML = printSheet(this._tempSheet(), displayName(this.user()));
      document.body.classList.add('printing');
      const done = () => {
        document.body.classList.remove('printing'); $('#print-area').innerHTML = ''; window.removeEventListener('afterprint', done);
        this.tempShow(); // 印完回到訊息清單
      };
      window.addEventListener('afterprint', done);
      window.print();
    },

    async resetPassword(id) {
      const u = this.admin.users.find((x) => x.id === id);
      if (!u) return;
      const pw = await UI.prompt({
        title: `重設 ${u.name} 的密碼`, desc: '這是暫時密碼：告訴本人，他登入後要馬上改成自己的密碼（7 天內要登入，沒改就失效）。原本的密碼會立刻不能用。',
        label: '暫時密碼（至少 4 碼）', required: true, confirmText: '設定暫時密碼',
      });
      if (pw === null) return;
      const msg = validatePassword(pw);
      if (msg) { UI.toast(`⚠ ${msg}`, 'error'); return; }
      await this.run(async () => {
        await ds.users.update(id, { password: pw, temporary: true });
        UI.toast(`🔑 已設定 ${u.name} 的暫時密碼；他登入後要改成自己的`, 'success', { duration: 6000 });
        await this.render(); // 人員清單標「🔑 暫時密碼」
      });
    },

    /** 🔑 功能權限：這個權限從哪一層以上開始有（'' = 只有系統管理員）；原本是 👤 指定人員的，改成依層級 */
    async setRankPermission(key, rankId) {
      const label = PERMISSION_DEFS.find((p) => p.key === key)?.short || key;
      const wasPeople = !!this.rankPermissions?.['@people']?.[key]?.length;
      await this.setPermConfig(key, { rankId },
        `「${label}」：${rankId ? `🪜 ${this.org.rankName(rankId)}以上` : '📥 還沒設定（只有系統管理員）'}${wasPeople ? '（原本指定的人已拿掉）' : ''}`);
    },
    /**
     * 🔑 設定一個權限誰可以用（兩種只能一種）：{ rankId } 依層級、{ people: slots } 指定人員；都沒有＝還沒設定
     *   存好跳提示＋↩ 復原（整份設定放回改之前）
     */
    async setPermConfig(key, { rankId = '', people = [] } = {}, text = '') {
      this.permSel = '';
      const prev = this.rankPermissions || await ds.permissions.get();
      const before = JSON.stringify([prev[key] || '', prev['@people']?.[key] || []]);
      const next = { ...prev, [key]: people.length ? '' : rankId, '@people': { ...(prev['@people'] || {}) } };
      if (people.length) next['@people'][key] = people;
      else delete next['@people'][key];
      if (JSON.stringify([next[key], next['@people'][key] || []]) === before) { await this.render(); return; }
      await this.run(async () => {
        await ds.permissions.save(next);
        const undo = { label: '↩ 復原', onClick: () => this.run(async () => {
          await ds.permissions.save(prev);
          UI.toast('↩ 已復原', 'success');
          await this._render();
        }) };
        UI.toast(text || '已儲存', 'success', { actions: [undo], duration: 6000 });
      });
      await this.render();
    },

    /* --- 🔑 功能權限圖：拖曳方塊到別的層級；手機用 ⇅ 選取再點「移到這一層」 --- */
    permDragStart(ev, key) {
      this.permDrag = key;
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `perm:${key}`);
    },
    permDragEnd() {
      this.permDrag = null;
      document.querySelectorAll('[data-perm-level]').forEach((el) => el.classList.remove('ring-4', 'ring-blue-400'));
    },
    permDragOver(ev) {
      if (!this.permDrag) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      ev.currentTarget.classList.add('ring-4', 'ring-blue-400');
    },
    permDragLeave(ev) { ev.currentTarget.classList.remove('ring-4', 'ring-blue-400'); },
    permDrop(ev, rankId) {
      const key = this.permDrag;
      if (!key) return;
      ev.preventDefault();
      this.permDragEnd();
      // 拖到「👤 指定人員」：打開視窗選誰可以用（選好、儲存才算）
      if (rankId === '@people') { this.openPermission(key, 'people'); return; }
      this.setRankPermission(key, rankId);
    },
    permSelect(key) {
      this.permSel = this.permSel === key ? '' : key;
      this.render();
    },
    /** 🔐 資料權限：📦 依資料／👤 依人員 */
    daMode(mode) {
      localStorage.setItem('wfproto.daMode', mode === 'people' ? 'people' : 'data');
      this.run(() => this._render());
    },
    /** 👤 依人員的篩選：只重畫表（搜尋框打字不會中斷） */
    daSet(key, value) {
      this.daF ||= { q: '', unitId: '', show: 'all', all: false };
      this.daF[key] = value;
      if (!this._da) return;
      if (key !== 'q' && $('#da-filters')) $('#da-filters').outerHTML = dataAccessPeopleFilters({ ...this._da, f: this.daF });
      if ($('#da-people')) $('#da-people').innerHTML = dataAccessPeopleBody({ ...this._da, f: this.daF });
    },
    /**
     * 👤 依人員：改「這個人」看得到什麼（點格子或人名）
     *   只改有變的倉庫／業務；被整組帶到又要拿掉他的，先問（那一組會拆成其他人逐一列出）
     */
    daPerson(userId, focus = '') {
      const d = this._da;
      const user = d?.users.find((u) => u.id === userId);
      if (!user) return;
      const org = this.org;
      this._invForm(dataAccessPersonModal({ ...d, user, focus }), `${user.name} 看得到什麼`, async () => {
        const picked = (key) => {
          const box = document.querySelector(`[data-da-key="${CSS.escape(key)}"]`);
          const v = box?.querySelector('input[type="radio"]:checked')?.value;
          return box && v && v !== box.dataset.orig ? v : '';
        };
        const changes = [];
        d.warehouses.filter((w) => w.active !== false).forEach((w) => {
          const v = picked(`wh:${w.id}`);
          if (!v) return;
          const m = setPersonIn(w.managers, user, v === 'manage', d.users, org);
          // 可以管理就看得到：查看名單裡直接指定的他拿掉（不重複）
          const vw = v === 'manage' ? { slots: (w.viewers || []).filter((x) => x !== userSlot(user.id)), split: [] } : setPersonIn(w.viewers, user, v === 'view', d.users, org);
          changes.push({ kind: 'wh', x: w, managers: m.slots, viewers: vw.slots, split: [...m.split, ...vw.split] });
        });
        d.workflows.filter((w) => w.active !== false).forEach((w) => {
          const a = picked(`ap:${w.id}`);
          if (a) {
            const r = setPersonIn(w.start_by, user, a === 'apply', d.users, org);
            changes.push({ kind: 'ap', x: w, start_by: r.slots, split: r.split });
          }
          const v = picked(`wf:${w.id}`);
          if (!v) return;
          const r = setPersonIn(w.viewers, user, v === 'all', d.users, org);
          changes.push({ kind: 'wf', x: w, viewers: r.slots, split: r.split });
        });
        if (!changes.length) return '';
        const names = { ...namesOf(d.users), ...orgNames(org) };
        const splits = changes.filter((c) => c.split.length);
        const everyoneSplit = splits.some((c) => c.split.includes(EVERYONE));
        if (splits.length && !confirm(`${user.name} 是跟著整組一起有權限的：\n${splits.map((c) => `・${c.kind === 'ap' ? '申請' : ''}${c.x.name}：${[...new Set(c.split)].map((x) => slotLabel(x, names)).join('、')}`).join('\n')}\n\n只拿掉他，這幾組會拆開：${everyoneSplit ? '「所有人」改成其他每個單位（整個單位，以後新來的也有）＋同單位的其他人；' : ''}單位、職稱改成逐一列出其他人（之後新來的人不會自動有）。確定？`)) return false;
        for (const c of changes) {
          if (c.kind === 'wh') await ds.warehouses.save({ id: c.x.id, managers: c.managers, viewers: c.viewers });
          else if (c.kind === 'ap') await ds.workflows.setStartBy(c.x.id, c.start_by);
          else await ds.workflows.setViewers(c.x.id, c.viewers);
        }
        return `✅ 已更新 ${user.name} 的權限：${[...new Set(changes.map((c) => `${c.kind === 'ap' ? '申請' : ''}${c.x.name}`))].join('、')}`;
      }, { wide: true });
      if (focus) setTimeout(() => document.querySelector(`[data-da-key="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'center' }), 50);
    },
    /**
     * 🏢 整個單位（unit:<id>＝現在和以後在這個單位的人）對一個倉庫／業務的權限
     * @param {string} key wh:<倉庫id>／wf:<業務id>
     * @param {'none'|'view'|'manage'|'all'} level 倉庫：none／view／manage；業務：none／all
     * @returns {Promise<{ name: string, before: string, level: string } | null>}
     */
    async _daUnitSet(unitId, key, level) {
      const d = this._da;
      const slot = `unit:${unitId}`;
      const id = key.slice(3);
      if (key.startsWith('wh:')) {
        const w = d?.warehouses.find((x) => x.id === id);
        if (!w) return null;
        const before = (w.managers || []).includes(slot) ? 'manage' : (w.viewers || []).includes(slot) ? 'view' : 'none';
        const managers = (w.managers || []).filter((x) => x !== slot);
        const viewers = (w.viewers || []).filter((x) => x !== slot);
        if (level === 'manage') managers.push(slot);
        if (level === 'view') viewers.push(slot);
        await ds.warehouses.save({ id, managers, viewers });
        Object.assign(w, { managers, viewers });
        return { name: w.name, before, level };
      }
      const w = d?.workflows.find((x) => x.id === id);
      if (!w) return null;
      if (key.startsWith('ap:')) {
        // 誰可以申請：開放所有人時，「不開」＝改成其他每個單位（拿掉這個單位）；其他照一般的加／拿掉這個單位
        const cur = w.start_by || [];
        const before = cur.includes(EVERYONE) ? 'everyone' : cur.includes(slot) ? 'apply' : 'none';
        let startBy;
        if (level === 'everyone') startBy = [EVERYONE];
        else if (cur.includes(EVERYONE)) {
          if (level === 'apply') return { name: `申請${w.name}`, before, level: 'apply' };
          startBy = d.units.filter((u) => u.active !== false && !u.deleted && u.id !== unitId).map((u) => `unit:${u.id}`);
          // 沒有單位的人：本來就可以申請，逐一列出
          startBy.push(...d.users.filter((u) => u.active && u.role !== 'admin' && (!u.unitId || !d.units.some((x) => x.id === u.unitId && x.active !== false && !x.deleted))).map((u) => userSlot(u.id)));
        } else startBy = [...cur.filter((x) => x !== slot), ...(level === 'apply' ? [slot] : [])];
        await ds.workflows.setStartBy(id, startBy);
        Object.assign(w, { start_by: startBy });
        return { name: `申請${w.name}`, before, level };
      }
      const before = (w.viewers || []).includes(slot) ? 'all' : 'none';
      const viewers = (w.viewers || []).filter((x) => x !== slot);
      if (level === 'all') viewers.push(slot);
      await ds.workflows.setViewers(id, viewers);
      Object.assign(w, { viewers });
      return { name: w.name, before, level };
    },
    /** 改完整個單位的權限：提示＋↩ 復原（照原本的一個一個放回去） */
    _daUnitDone(unit, done) {
      const LV = { manage: '🛠 可以管理', view: '👀 可以查看', all: '✓ 看得到全部單據', apply: '📝 可以申請', everyone: '所有人都可以申請', none: '不開' };
      const text = done.length === 1
        ? (done[0].level === 'none' ? `🏢 整個${unit.name} 拿掉「${done[0].name}」的權限` : `🏢 整個${unit.name} →「${done[0].name}」${LV[done[0].level]}（以後新來的人也一樣）`)
        : `🏢 已更新整個${unit.name}的權限：${done.map((c) => `${c.name}（${LV[c.level]}）`).join('、')}`;
      const undo = { label: '↩ 復原', onClick: () => this.run(async () => {
        for (const c of [...done].reverse()) await this._daUnitSet(unit.id, c.key, c.before);
        UI.toast('↩ 已復原', 'success');
        await this._render({ live: true });
      }) };
      UI.toast(text, 'success', { actions: [undo], duration: 6000 });
    },
    /** 🏢 單位名稱旁的 ＋：一次改整個單位看得到什麼 */
    daUnit(unitId, focus = '') {
      const d = this._da;
      const unit = d?.units.find((u) => u.id === unitId);
      if (!unit) return;
      this._invForm(dataAccessUnitModal({ ...d, unit, focus }), `整個${unit.name}看得到什麼`, async () => {
        const changed = [...document.querySelectorAll('#inv-form [data-da-key]')]
          .map((box) => ({ key: box.dataset.daKey, v: box.querySelector('input[type="radio"]:checked')?.value || '', orig: box.dataset.orig }))
          .filter((c) => c.v && c.v !== c.orig);
        if (!changed.length) return '';
        const done = [];
        for (const c of changed) {
          const r = await this._daUnitSet(unitId, c.key, c.v);
          if (r) done.push({ ...r, key: c.key });
        }
        if (done.length) this._daUnitDone(unit, done);
        return '';
      }, { wide: true });
      if (focus) setTimeout(() => document.querySelector(`[data-da-key="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'center' }), 50);
    },
    /**
     * 🏢 單位那一列的格子：直接在表格裡改
     *   業務：按一下＝開／再按一下＝拿掉；倉庫：格子旁跳出「👀 查看／🛠 管理／✕ 不開」
     */
    daUnitCell(unitId, key, btn) {
      const d = this._da;
      const unit = d?.units.find((u) => u.id === unitId);
      if (!unit) return;
      const slot = `unit:${unitId}`;
      const apply = (level) => this.run(async () => {
        const r = await this._daUnitSet(unitId, key, level);
        if (r && r.before !== level) this._daUnitDone(unit, [{ ...r, key }]);
        await this._render({ live: true });
      });
      if (key.startsWith('wf:')) {
        const w = d.workflows.find((x) => x.id === key.slice(3));
        if (w) apply((w.viewers || []).includes(slot) ? 'none' : 'all');
        return;
      }
      if (key.startsWith('ap:')) {
        const w = d.workflows.find((x) => x.id === key.slice(3));
        if (!w) return;
        const sb = w.start_by || [];
        if (!sb.includes(EVERYONE)) { apply(sb.includes(slot) ? 'none' : 'apply'); return; }
        this._cellPop(btn, `🏢 整個${unit.name}・${w.icon || '📝'} 申請${w.name}`, [
          { v: 'none', label: '✕ 這個單位不能申請', hint: '改成其他每個單位都可以，只拿掉這個單位', cls: 'border-slate-400 text-slate-800 hover:bg-slate-100' },
        ], (v) => apply(v), '現在開放所有人申請（預設）。');
        return;
      }
      const w = d.warehouses.find((x) => x.id === key.slice(3));
      if (!w) return;
      const cur = (w.managers || []).includes(slot) ? 'manage' : (w.viewers || []).includes(slot) ? 'view' : 'none';
      this._cellPop(btn, `🏢 整個${unit.name}・${w.icon || '📦'} ${w.name}`, [
        { v: 'view', label: '👀 查看', hint: '看數量、進出紀錄', cls: 'border-sky-600 text-sky-900 hover:bg-sky-50' },
        { v: 'manage', label: '🛠 管理', hint: '進貨、盤點、品項', cls: 'border-green-700 text-green-900 hover:bg-green-50' },
        ...(cur !== 'none' ? [{ v: 'none', label: '✕ 不開', hint: '拿掉整個單位的權限', cls: 'border-slate-400 text-slate-800 hover:bg-slate-100' }] : []),
      ].map((o) => ({ ...o, cur: o.v === cur })), (v) => { if (v !== cur) apply(v); });
    },
    /** 格子旁的小選單（點外面、Esc、捲動就關）；note＝標題下面的說明（可以換行） */
    _cellPop(btn, title, options, onPick, note = '') {
      document.querySelector('[data-da-pop]')?.remove();
      const pop = document.createElement('div');
      pop.dataset.daPop = '1';
      pop.setAttribute('role', 'menu');
      pop.setAttribute('aria-label', title);
      pop.tabIndex = -1;
      pop.className = 'fixed z-[70] w-64 max-h-[70vh] overflow-y-auto rounded-2xl border-2 border-slate-300 bg-white p-2 shadow-2xl space-y-1.5';
      pop.innerHTML = `<p class="px-1 text-sm font-bold text-slate-700">${esc(title)}</p>${note ? `<p class="px-1 text-sm text-slate-600 whitespace-pre-line">${esc(note)}</p>` : ''}${options.map((o, i) => `
        <button type="button" role="menuitem" data-i="${i}" class="w-full min-h-[44px] rounded-xl border-2 bg-white px-3 py-1 text-left ${o.cls} ${o.cur ? 'ring-4 ring-blue-200' : ''}">
          <b>${esc(o.label)}</b>${o.cur ? ' <span class="text-sm">（目前）</span>' : ''}<span class="block text-sm text-slate-600">${esc(o.hint)}</span>
        </button>`).join('')}`;
      document.body.append(pop);
      const r = btn.getBoundingClientRect();
      const { offsetWidth: pw, offsetHeight: ph } = pop;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - pw / 2), window.innerWidth - pw - 8);
      const top = r.bottom + 4 + ph <= window.innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - ph - 4);
      Object.assign(pop.style, { left: `${left}px`, top: `${top}px` });
      const close = (refocus) => {
        pop.remove();
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('scroll', onScroll, true);
        if (refocus) btn.focus();
      };
      const outside = (e) => { if (!pop.contains(e.target)) close(false); };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } };
      const onScroll = (e) => { if (!pop.contains(e.target)) close(false); };
      pop.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]');
        if (!b) return;
        close(false);
        onPick(options[Number(b.dataset.i)].v);
      });
      setTimeout(() => {
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('scroll', onScroll, true);
      }, 0);
      (pop.querySelector('[data-i]') || pop).focus();
    },
    /** 從資料權限跳到 🔑 功能權限 👤 依人員，直接選好這個人 */
    daToPerm(userId) {
      localStorage.setItem('wfproto.permMode', 'people');
      this._ppOpen = userId;
      this.go('permissions');
    },
    /** 🔑 功能權限：🪜 依層級／🗺️ 組織圖／👤 依人員 */
    permMode(mode) {
      localStorage.setItem('wfproto.permMode', ['people', 'org'].includes(mode) ? mode : 'level');
      this.permSel = '';
      this.run(() => this._render());
    },
    /** 點層級名稱：切到 🗺️ 組織圖，捲到那一層 */
    permOrgAt(rankId) {
      this._permFocusRank = rankId;
      this.permMode('org');
    },
    /** 🔍 找有某些權限的人：加／拿掉一個條件 */
    permFilterKey(key, on) {
      if (!key) return;
      this.permF ||= { keys: [], match: 'all', only: false };
      const keys = this.permF.keys.filter((k) => k !== key);
      this.permF = { ...this.permF, keys: on ? [...keys, key] : keys };
      this.run(() => this._render());
    },
    /** 🔍 全部都有／有任一個（match）、只顯示符合的人（only） */
    permFilterSet(k, v) {
      this.permF = { ...(this.permF || { keys: [], match: 'all', only: false }), [k]: v };
      this.run(() => this._render());
    },
    permFilterClear() {
      this.permF = { keys: [], match: 'all', only: !!this.permF?.only };
      this.run(() => this._render());
    },
    /** 🗺️ 組織圖：顯示層級預設的權限（全部列出）／只看特殊的 */
    permShowDefault(on) {
      localStorage.setItem('wfproto.permShowDefault', on ? '1' : '0');
      this.run(() => this._render());
    },
    /** 權限視窗：🪜 依層級／👤 指定人員／📥 先不設定 —— 只顯示選的那一種 */
    permModeSec(v) {
      document.querySelectorAll('[data-perm-sec]').forEach((el) => el.classList.toggle('hidden', el.dataset.permSec !== v));
      $('#perm-err')?.classList.add('hidden');
    },
    /** 👤 依人員的篩選：只重畫表（搜尋框打字不會中斷） */
    ppSet(key, value) {
      this.ppF ||= { q: '', unitId: '', group: '', all: false };
      this.ppF[key] = value;
      if (!this._pp) return;
      if (key !== 'q' && $('#pp-filters')) $('#pp-filters').outerHTML = permPeopleFilters({ ...this._pp, f: this.ppF });
      if ($('#pp-people')) $('#pp-people').innerHTML = permPeopleBody({ ...this._pp, f: this.ppF });
    },
    /** 改完：重新拿「另外開的權限」，重畫表（捲動位置留著） */
    async _ppReload() {
      if (!this._pp) return;
      // 🗺️ 組織圖／🪜 依層級：整頁重畫
      if (!$('#pp-people')) { await this._render(); return; }
      this._pp.grants = await ds.grants.list({ status: 'active' }).catch(() => this._pp.grants);
      this._pp.rankPermissions = this.rankPermissions = await ds.permissions.get().catch(() => this._pp.rankPermissions);
      const box = document.querySelector('[data-keep-scroll="perm-people"]');
      const pos = box ? [box.scrollLeft, box.scrollTop] : null;
      if ($('#pp-people')) $('#pp-people').innerHTML = permPeopleBody({ ...this._pp, f: this.ppF });
      const nb = document.querySelector('[data-keep-scroll="perm-people"]');
      if (nb && pos) [nb.scrollLeft, nb.scrollTop] = pos;
    },
    /**
     * 改「另外開的權限」：on＝要新開的權限、off＝要收回的 [{ key, g }]
     *   同一筆開了好幾項、只收回其中一項：那一筆收回，剩下的照原本的時間、原因再開一次
     * @param {{ userId?: string, unitId?: string }} target
     * @returns {Promise<{ created: object[], revoked: object[] }>} ↩ 復原用
     */
    async _ppApply(target, { on = [], off = [], until = '', reason = '' }) {
      const created = [];
      const revoked = [];
      const byGrant = new Map();
      off.forEach(({ key, g }) => { if (!byGrant.has(g.id)) byGrant.set(g.id, { g, keys: [] }); byGrant.get(g.id).keys.push(key); });
      const whom = (g) => (g.unitId ? { unitId: g.unitId } : { userId: g.userId });
      for (const { g, keys } of byGrant.values()) {
        await ds.grants.revoke(g.id);
        revoked.push(g);
        const rest = g.perms.filter((k) => !keys.includes(k));
        if (rest.length) created.push(await ds.grants.create({ ...whom(g), perms: rest, until: g.until, reason: g.reason }));
      }
      if (on.length) created.push(await ds.grants.create({ ...target, perms: on, until, reason }));
      return { created, revoked };
    },
    /** 改完的提示＋↩ 復原（新開的收回、收回的照原本的再開；已經到期的就不再開） */
    _ppDone(text, log) {
      const undo = { label: '↩ 復原', onClick: () => this.run(async () => {
        if (log.perm) await ds.permissions.save(log.perm); // 👤 指定人員放回改之前
        for (const g of log.created) await ds.grants.revoke(g.id).catch(() => {});
        for (const g of log.revoked) {
          if (!g.until || Date.parse(g.until) > Date.now()) await ds.grants.create({ ...(g.unitId ? { unitId: g.unitId } : { userId: g.userId }), perms: g.perms, until: g.until, reason: g.reason });
        }
        UI.toast('↩ 已復原', 'success');
        await this._ppReload();
      }) };
      UI.toast(text, 'success', { actions: [undo], duration: 6000 });
    },
    /** 視窗裡的每一列：有變的 → on（新開）／off（收回，附那一筆） */
    _ppReadRows(grantOf) {
      const on = [];
      const off = [];
      document.querySelectorAll('#inv-form [data-pp-key]').forEach((box) => {
        const v = box.querySelector('input[type="radio"]:checked')?.value;
        if (!v || v === box.dataset.orig) return;
        const key = box.dataset.ppKey;
        if (v === 'on') on.push(key);
        else if (grantOf(key)) off.push({ key, g: grantOf(key) });
      });
      return { on, off };
    },
    /** 視窗裡的「開多久、原因」 */
    _ppReadDur(show) {
      const choice = document.querySelector('#inv-form input[name="grant-dur"]:checked')?.value || '1d';
      const until = grantUntil(choice, Date.now(), $('#grant-custom')?.value || '');
      if (until === null) { show('請選擇要開到什麼時候'); return null; }
      return { until, reason: ($('#grant-reason')?.value || '').trim() };
    },
    _ppText(who, { on, off }, until) {
      const names = (keys) => keys.map((k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k).join('、');
      return `🔑 ${who}：${[on.length && `開了「${names(on)}」${until ? `（到 ${fmtTime(until)}）` : '（永久，直到收回）'}`, off.length && `收回「${names(off.map((x) => x.key))}」`].filter(Boolean).join('；')}`;
    },
    /** 👤 點格子或人名：改這個人有哪些功能（點的那一格標出來） */
    ppPerson(userId, focus = '') {
      const d = this._pp;
      const user = d?.users.find((u) => u.id === userId);
      if (!user) return;
      const temp = new Map();
      d.grants.filter((g) => g.status === 'active' && g.userId === userId).forEach((g) => g.perms.forEach((k) => { if (!temp.has(k)) temp.set(k, g); }));
      this._invForm(permPersonModal({ ...d, user, focus }), `${user.name} 的功能權限`, async (show) => {
        const ch = this._ppReadRows((k) => temp.get(k));
        // 👤 指定人員的權限：把他加進／拿出指定的人
        const pc = [...document.querySelectorAll('#inv-form [data-pp-people]')]
          .map((box) => ({ key: box.dataset.ppPeople, v: box.querySelector('input[type="radio"]:checked')?.value, orig: box.dataset.orig }))
          .filter((x) => x.v && x.v !== x.orig);
        if (!ch.on.length && !ch.off.length && !pc.length) return '';
        const dur = ch.on.length ? this._ppReadDur(show) : { until: '', reason: '' };
        if (!dur) return false;
        let perm = null;
        const back = [];
        if (pc.length) {
          perm = await ds.permissions.get();
          const next = { ...perm, '@people': { ...(perm['@people'] || {}) } };
          pc.forEach(({ key, v }) => {
            const list = (next['@people'][key] || []).filter((x) => x !== `user:${userId}`);
            if (v === 'on') list.push(`user:${userId}`);
            if (list.length) next['@people'][key] = list;
            else { delete next['@people'][key]; next[key] = ''; back.push(key); } // 沒有指定的人了 → 放回 📥 還沒設定
          });
          await ds.permissions.save(next);
        }
        const log = ch.on.length || ch.off.length ? await this._ppApply({ userId }, { ...ch, ...dur }) : { created: [], revoked: [] };
        const short = (k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k;
        const pOn = pc.filter((x) => x.v === 'on').map((x) => short(x.key));
        const pOff = pc.filter((x) => x.v !== 'on').map((x) => short(x.key));
        const pText = [
          pOn.length && `👤 指定給他「${pOn.join('、')}」`,
          pOff.length && `👤 從「${pOff.join('、')}」的指定人員拿掉`,
        ].filter(Boolean).join('；') + (back.length ? `（「${back.map(short).join('、')}」沒有指定的人了，放回 📥 還沒設定）` : '');
        const text = ch.on.length || ch.off.length ? [this._ppText(user.name, ch, dur.until), pText].filter(Boolean).join('；') : `🔑 ${user.name}：${pText}`;
        this._ppDone(text, { ...log, perm });
        await this._ppReload();
        return '';
      }, { wide: true });
      if (focus) setTimeout(() => document.querySelector(`#inv-form [data-pp-key="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'center' }), 50);
    },
    /** 🏢 單位名稱旁的 ＋：一次改整個單位有哪些功能 */
    ppUnit(unitId, focus = '', preset = '') {
      const d = this._pp;
      const unit = d?.units.find((u) => u.id === unitId);
      if (!unit) return;
      const ug = unitGrantsOf(unitId, d.grants);
      this._invForm(permUnitModal({ ...d, unit, focus }), `整個${unit.name}的功能權限`, async (show) => {
        const ch = this._ppReadRows((k) => ug.get(k));
        if (!ch.on.length && !ch.off.length) return '';
        const dur = ch.on.length ? this._ppReadDur(show) : { until: '', reason: '' };
        if (!dur) return false;
        const log = await this._ppApply({ unitId }, { ...ch, ...dur });
        this._ppDone(this._ppText(`整個${unit.name}`, ch, dur.until), log);
        await this._ppReload();
        return '';
      }, { wide: true });
      if (preset) { const r = document.querySelector(`#inv-form input[name="pp-${CSS.escape(preset)}"][value="on"]:not(:disabled)`); if (r) r.checked = true; }
      if (focus) setTimeout(() => document.querySelector(`#inv-form [data-pp-key="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'center' }), 50);
    },
    /**
     * 🏢 單位那一列的格子：直接在表格裡改
     *   沒開：格子旁跳出「開多久」（1 天／1 週／1 個月／永久／其他時間、原因…）；開著：「✕ 收回」或「改時間、原因…」
     */
    ppUnitCell(unitId, key, btn) {
      const d = this._pp;
      const unit = d?.units.find((u) => u.id === unitId);
      const p = PERMISSION_DEFS.find((x) => x.key === key);
      if (!unit || !p) return;
      const g = unitGrantsOf(unitId, d.grants).get(key);
      const title = `🏢 整個${unit.name}・${p.short}`;
      const blocked = !d.canGrant ? '要開權限給別人，需要「臨時開權限」這個權限。'
        : d.me.role !== 'admin' && d.me.unitId === unitId ? `你也在${unit.name}，不能開給自己的單位。`
          : !g && !d.myPerms.includes(key) ? '你自己沒有這個權限，不能開給別人。'
            : g && !(d.me.role === 'admin' || g.grantedBy === d.me.id || g.perms.every((k) => d.myPerms.includes(k))) ? '這筆開的權限你自己沒有，不能收回。' : '';
      const info = g ? `開著：${grantUntilText(g)}・${g.grantedByName} 開的${g.reason ? `・原因：${g.reason}` : ''}` : '';
      if (blocked) { this._cellPop(btn, title, [], () => {}, [info, blocked].filter(Boolean).join('\n')); return; }
      const run = (fn) => this.run(async () => { await fn(); await this._ppReload(); });
      if (g) {
        this._cellPop(btn, title, [
          { v: 'off', label: '✕ 收回', hint: g.perms.length > 1 ? '只收回這一項，同一次開的其他照舊' : '整個單位馬上就沒有', cls: 'border-red-300 text-red-800 hover:bg-red-50' },
          { v: 'edit', label: '🕒 改時間、原因…', hint: '打開整個單位的設定', cls: 'border-slate-400 text-slate-800 hover:bg-slate-100' },
        ], (v) => {
          if (v === 'edit') { this.ppUnit(unitId, key); return; }
          run(async () => {
            const ch = { on: [], off: [{ key, g }] };
            const log = await this._ppApply({ unitId }, ch);
            this._ppDone(this._ppText(`整個${unit.name}`, ch, ''), log);
          });
        }, info);
        return;
      }
      const opt = (id, label) => { const until = grantUntil(id, Date.now()); return { v: id, label, hint: until ? `到 ${fmtTime(until)}` : '直到收回', cls: 'border-violet-500 text-violet-900 hover:bg-violet-50' }; };
      this._cellPop(btn, `${title}：開多久？`, [
        opt('1d', '1 天'), opt('1w', '1 週'), opt('1m', '1 個月'), opt('forever', '永久'),
        { v: 'more', label: '其他時間、原因…', hint: '打開整個單位的設定', cls: 'border-slate-400 text-slate-800 hover:bg-slate-100' },
      ], (v) => {
        if (v === 'more') { this.ppUnit(unitId, key, key); return; }
        run(async () => {
          const until = grantUntil(v, Date.now());
          const ch = { on: [key], off: [] };
          const log = await this._ppApply({ unitId }, { ...ch, until, reason: '' });
          this._ppDone(this._ppText(`整個${unit.name}`, ch, until), log);
        });
      }, `現在和以後在${unit.name}的人都有`);
    },
    permMoveTo(rankId) {
      if (!this.permSel) return;
      if (rankId === '@people') { this.openPermission(this.permSel, 'people'); return; }
      this.setRankPermission(this.permSel, rankId);
    },
    /** 點方塊：說明、目前有誰、誰可以用（🪜 依層級／👤 指定人員／📥 先不設定）；tab＝一打開選哪一種 */
    async openPermission(key, tab = '') {
      const def = PERMISSION_DEFS.find((p) => p.key === key);
      if (!def) return;
      await this.run(async () => {
        const [rankPermissions, users, grants] = await Promise.all([ds.permissions.get(), ds.users.list(), ds.grants.list({ status: 'active' })]);
        this.rankPermissions = rankPermissions;
        const dest = this._permDest(key);
        UI.openModal(permissionModal(key, {
          rankPermissions, org: this.org, users, canEdit: this.access.can(this.user(), 'user.manage'), goLabel: dest ? destLabel(dest) : '', grants, tab,
        }), { label: def.short });
        this._permUsers = users;
      });
    },

    /** 這個權限的功能頁面（自己沒有那一頁的權限 → null） */
    _permDest(key) {
      const dest = PERM_DEST[key];
      if (!dest) return null;
      if (dest.action === 'reset') return this.access.can(this.user(), 'system.reset') ? dest : null;
      if (dest.action === 'quicknotify') return this.access.can(this.user(), 'notify.quick') ? dest : null;
      return this._allowed?.[dest.view] ? dest : null;
    },
    /**
     * 權限方塊：點一下 → 說明（稍等一下，看是不是雙擊）；雙擊 → 「要前往嗎？」→ 那個功能的頁面
     * 拖曳不會觸發點擊，所以和拖曳不衝突
     */
    permTap(key) {
      clearTimeout(this._permTapTimer);
      if (this._permTapKey === key && Date.now() - this._permTapAt < 400) {
        this._permTapKey = null;
        this.confirmPermJump(key);
        return;
      }
      this._permTapKey = key;
      this._permTapAt = Date.now();
      this._permTapTimer = setTimeout(() => {
        if (this._permTapKey !== key) return;
        this._permTapKey = null;
        this.openPermission(key);
      }, 300);
    },
    confirmPermJump(key) {
      const def = PERMISSION_DEFS.find((p) => p.key === key);
      if (!def) return;
      const dest = this._permDest(key);
      if (!dest) { UI.toast(`「${def.short}」的頁面你沒有權限開啟`, 'warn'); return; }
      this._myJump = { icon: PERM_GROUP_STYLE[def.group]?.icon || '🔑', title: def.short, desc: def.label, dest };
      UI.openModal(jumpConfirmModal(this._myJump, { lead: '權限' }), { label: '前往' });
    },
    /** 說明視窗裡的「前往 ↗」：已經是明確的按鈕，直接跳 */
    goPermDest(key) {
      const def = PERMISSION_DEFS.find((p) => p.key === key);
      const dest = this._permDest(key);
      if (!def || !dest) return;
      this._myJump = { icon: '', title: def.short, desc: def.label, dest };
      this.doMyJump();
    },
    /** 權限視窗的「儲存」：兩種只能選一種 */
    async savePermissionConfig(key) {
      const mode = document.querySelector('input[name="perm-mode"]:checked')?.value || 'rank';
      if (mode === 'people') {
        const people = this._readPicker('perm-people');
        if (!people.length) {
          const err = $('#perm-err');
          if (err) { err.textContent = '請至少勾一個人、單位或職稱（或改選「🪜 依層級」）'; err.classList.remove('hidden'); }
          return;
        }
        const label = PERMISSION_DEFS.find((p) => p.key === key)?.short || key;
        const names = { ...namesOf(this._permUsers || []), ...orgNames(this.org) };
        const text = people.map((x) => slotLabel(x, names));
        UI.closeModal();
        await this.setPermConfig(key, { people }, `「${label}」：👤 指定 ${text.slice(0, 6).join('、')}${text.length > 6 ? ` 等 ${text.length} 個` : ''}`);
        return;
      }
      const rankId = mode === 'rank' ? ($('#perm-level')?.value || '') : '';
      UI.closeModal();
      await this.setRankPermission(key, rankId);
    },
  };

  return App;
}
