-- 審核用草案，未在 Floot 執行。請先在分支測試，搭配 DTO / schema / API / UI 變更。
-- 不得以 reminder_at 反填 deadline_at。
BEGIN;
ALTER TABLE problem_cases ADD COLUMN IF NOT EXISTS deadline_at timestamptz NULL;
CREATE INDEX IF NOT EXISTS problem_cases_owner_deadline_open_idx
 ON problem_cases (owner_user_id, deadline_at)
 WHERE status <> 'completed' AND deadline_at IS NOT NULL;
-- case_id / owner_user_id 的實際型別請由 Floot schema 確認後決定，以下依既有 number ID 用 integer。
CREATE TABLE IF NOT EXISTS desktop_notification_claims (
 owner_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 case_id integer NOT NULL REFERENCES problem_cases(id) ON DELETE CASCADE,
 event_key text NOT NULL CHECK (length(event_key) <= 300),
 claimed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (owner_user_id, case_id, event_key)
);
CREATE INDEX IF NOT EXISTS desktop_notification_claims_case_idx
 ON desktop_notification_claims (case_id);
COMMIT;
-- 回復可先讓用戶端忽略新欄位；正式資料一旦寫入，不應直接 DROP 欄位或領取紀錄。
