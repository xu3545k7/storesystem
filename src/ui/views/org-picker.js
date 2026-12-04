/**
 * 「依單位與位階」選擇列（流程編輯器、倉庫與資料權限的勾選器共用）
 *   單位：各單位／申請人的單位／某單位；位階：不限（全體）／某位階以上
 * 選項依「🪜 位階與職稱」動態產生
 */
import { esc } from '../../shared/html.js';

const SEL = 'min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white';

/**
 * @param {string} key 這一列的 id 前綴
 * @param {object|null} org createOrg 的結果
 * @param {{ allowApplicantUnit?: boolean, onAdd: string }} opts onAdd：「＋ 加入」的 onclick
 */
export function orgPickRow(key, org, { allowApplicantUnit = false, onAdd }) {
  if (!org || (!org.units.length && !org.ranks.length)) return '';
  const units = org.units.filter((u) => u.active !== false);
  const ranksHighFirst = [...org.ranks].reverse();
  return `
    <div class="flex flex-wrap items-center gap-2 mt-2 rounded-xl border-2 border-dashed border-slate-300 p-2">
      <span class="w-full text-sm font-bold text-slate-600">🪜 依單位與位階（例如「一堂 主管以上」）</span>
      <select id="${key}-u" class="${SEL}" aria-label="哪個單位">
        <option value="">各單位</option>
        ${allowApplicantUnit ? '<option value="applicant_unit">申請人的單位</option>' : ''}
        ${units.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}
      </select>
      <select id="${key}-r" class="${SEL}" aria-label="哪個位階以上">
        <option value="">不限位階（全體）</option>
        ${ranksHighFirst.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}以上</option>`).join('')}
      </select>
      <button type="button" onclick="${onAdd}" class="min-h-[44px] px-3 rounded-xl border-2 border-blue-600 text-blue-800 font-bold hover:bg-blue-50">＋ 加入</button>
    </div>`;
}

/** 讀出選擇列的設定；兩個都沒選 → null */
export function readOrgPick(key) {
  const unitId = document.getElementById(`${key}-u`)?.value || '';
  const rankId = document.getElementById(`${key}-r`)?.value || '';
  return unitId || rankId ? { unitId, rankId } : null;
}
