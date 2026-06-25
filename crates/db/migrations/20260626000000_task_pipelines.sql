CREATE TABLE task_pipelines (
    task_id             BLOB PRIMARY KEY,
    flow_key            TEXT NOT NULL,
    flow_version        INTEGER NOT NULL CHECK (flow_version > 0),
    current_stage_index INTEGER NOT NULL DEFAULT 0 CHECK (current_stage_index >= 0),
    flow_template       TEXT NOT NULL,
    gate_results        TEXT NOT NULL DEFAULT '{}',
    created_at          TEXT NOT NULL DEFAULT (datetime('now', 'subsec')),
    updated_at          TEXT NOT NULL DEFAULT (datetime('now', 'subsec')),
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);
