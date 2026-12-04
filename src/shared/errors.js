/**
 * 統一錯誤格式。status 對應 HTTP 狀態碼，local 與 api 兩種資料來源丟出相同的錯誤，
 * UI 只需判斷 err.status / err.code，不必知道資料從哪裡來。
 */
export class AppError extends Error {
  constructor(message, status = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details; // 例：表單欄位錯誤 { item: '請填寫「領取品項」' }
  }
}

export const Errors = {
  unauthorized: (msg = '請先登入') => new AppError(msg, 401, 'UNAUTHORIZED'),
  forbidden: (msg = '您沒有執行此動作的權限') => new AppError(msg, 403, 'FORBIDDEN'),
  notFound: (msg = '找不到資料') => new AppError(msg, 404, 'NOT_FOUND'),
  conflict: (msg, details = null) => new AppError(msg, 409, 'CONFLICT', details),
  invalid: (msg, details = null) => new AppError(msg, 422, 'VALIDATION_ERROR', details),
  /** 用暫時密碼登入後，要先設定新密碼才能做別的事 */
  passwordChangeRequired: () => new AppError('請先設定新密碼才能繼續使用', 403, 'PASSWORD_CHANGE_REQUIRED'),
};
