import type { DatabaseSync } from "node:sqlite"

export function ensureDelegationSchema(db: DatabaseSync) {
  const table = "CREATE TABLE IF NOT EXISTS delegations(id TEXT PRIMARY KEY, child_id TEXT NOT NULL, parent_thread_id TEXT NOT NULL, data TEXT NOT NULL)"
  db.exec(table)
  // Earlier hubs created one child chat per receipt. A follow-up has its own receipt in the same chat.
  if (db.prepare("PRAGMA index_list(delegations)").all().some(index => index.origin === "u" &&
    db.prepare("SELECT group_concat(name) AS columns FROM pragma_index_info(?)").get(index.name)?.columns === "child_id")) {
    db.exec("BEGIN IMMEDIATE")
    try {
      db.exec("ALTER TABLE delegations RENAME TO delegations_previous")
      db.exec(table)
      db.exec(`INSERT INTO delegations(rowid,id,child_id,parent_thread_id,data)
        SELECT rowid,id,child_id,parent_thread_id,data FROM delegations_previous`)
      db.exec("DROP TABLE delegations_previous")
      db.exec("COMMIT")
    } catch (error) { db.exec("ROLLBACK"); throw error }
  }
  // Settled tasks (result recorded, follow-up sent or discarded) need no more processing; the hub skips them in SQL.
  if (!db.prepare("SELECT 1 FROM pragma_table_xinfo('delegations') WHERE name='open'").get()) {
    db.exec(`ALTER TABLE delegations ADD COLUMN open INTEGER GENERATED ALWAYS AS (
      json_extract(data,'$.result') IS NULL OR COALESCE(json_extract(data,'$.continuation'),'') NOT IN ('sent','discarded')) VIRTUAL`)
  }
  db.exec("CREATE INDEX IF NOT EXISTS delegations_open ON delegations(open)")
  db.exec("CREATE INDEX IF NOT EXISTS delegations_child ON delegations(child_id)")
  db.exec("CREATE INDEX IF NOT EXISTS delegations_parent ON delegations(parent_thread_id)")
}
