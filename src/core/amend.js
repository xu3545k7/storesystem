/**
 * 資料修正（資料庫管理）：修改單據表單內容、變更歸檔目標
 *
 * 純邏輯：不讀寫儲存。每次修正都會在歷程留下「誰、何時、改了什麼、原因」，不會無聲地改資料。
 */
import { displayName, isActive } from '../domain/constants.js';
import { archiveSeqKey, buildArchive } from '../domain/archives.js';
import { Errors } from '../shared/errors.js';
import { nowISO } from '../shared/time.js';
import { validateFormData } from './validation.js';
import { fieldText, normalizeLines } from '../domain/item-lines.js';

const show = (v) => (v === '' || v === null || v === undefined || (Array.isArray(v) && !v.length) ? '（空白）' : fieldText(null, v));
/** 比較用：品項清單比內容（含倉庫），其他比文字 */
const cmp = (v) => (Array.isArray(v) ? JSON.stringify(normalizeLines(v)) : String(v ?? ''));

/**
 * @param {object} original 目前的單據（不會被修改）
 * @param {object} patch
 * @param {object} [patch.data]            新的表單內容（依單據自己的流程快照驗證）
 * @param {object|null} [patch.archiveTarget] 要改歸檔到的目標（傳入目標物件）
 * @param {string} patch.reason            修正原因（必填）
 * @param {object} patch.user              執行修正的人
 * @param {(key: string) => number} [patch.lastSeq] 歸檔流水號目前用到第幾號
 * @returns {{ record: object, sequences: Record<string, number>, changes: string[] }}
 */
export function amendRecord(original, { data, archiveTarget, reason, user, lastSeq = () => 0, now = nowISO }) {
  const why = String(reason ?? '').trim();
  if (!why) throw Errors.invalid('請填寫修正原因');
  if (why.length > 200) throw Errors.invalid('修正原因最多 200 字');

  const rec = JSON.parse(JSON.stringify(original));
  const changes = [];
  const sequences = {};
  const t = now();

  if (data) {
    const { ok, data: clean, errors } = validateFormData(rec.snapshot, data, { all: true });
    if (!ok) throw Errors.invalid('表單資料有誤，請檢查標示的欄位', errors);
    // 品項清單：修正畫面沒有倉庫資訊 → 同一樣東西沿用原本的倉庫
    rec.snapshot.fields.filter((f) => f.type === 'itemlist').forEach((f) => {
      const before = normalizeLines(rec.data[f.key]);
      clean[f.key] = clean[f.key].map((l) => (l.warehouseId ? l : { ...l, warehouseId: before.find((b) => b.item === l.item)?.warehouseId || '' }));
    });
    const inv = rec.snapshot.inventory;
    if (rec.stockOut && inv && [inv.item_field, inv.qty_field].filter(Boolean).some((k) => cmp(rec.data[k]) !== cmp(clean[k]))) {
      throw Errors.conflict('這張單已經出庫，不能修改品項或數量；如數量有誤，請到「📦 庫存」做盤點調整');
    }
    rec.snapshot.fields.forEach((f) => {
      if (cmp(rec.data[f.key]) !== cmp(clean[f.key])) {
        changes.push(`${f.label}：${show(rec.data[f.key])} → ${show(clean[f.key])}`);
      }
    });
    rec.data = clean;
  }

  if (archiveTarget && archiveTarget.id !== rec.archive?.targetId) {
    if (isActive(rec)) throw Errors.conflict('單據尚未結案，不能變更歸檔目標');
    const key = archiveSeqKey(archiveTarget.id, t);
    const seq = (lastSeq(key) || 0) + 1;
    sequences[key] = seq;
    const before = rec.archive ? `${rec.archive.targetName}（${rec.archive.archiveNo}）` : '未歸檔';
    rec.archive = buildArchive(archiveTarget, t, seq);
    changes.push(`歸檔目標：${before} → ${rec.archive.targetName}（${rec.archive.archiveNo}）`);
  }

  if (!changes.length) throw Errors.invalid('沒有任何變更');
  rec.history.push({
    stageIndex: -2, taskId: 'amend', type: 'AMEND', label: '資料修正', action: 'amend',
    actorId: user.id, actorName: `${displayName(user)}（資料庫管理）`, time: t,
    note: `${changes.join('；')}｜原因：${why}`,
  });
  rec.updatedAt = t;
  return { record: rec, sequences, changes };
}
