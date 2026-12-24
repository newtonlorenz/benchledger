/**
 * The tables old installations had, as far as the migration reads them.
 * The repository holds no database files, so tests build theirs from this.
 */

/** What the first public version created, in August 2026. */
export const AUGUST = `
CREATE TABLE forge_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE forge_runtime_metadata (entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, payload_json TEXT NOT NULL, updated_at TEXT, PRIMARY KEY (entity_type, entity_id));
CREATE TABLE inventory_items (
  id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, variant TEXT, purchased_quantity REAL NOT NULL, unit TEXT NOT NULL, source_status TEXT NOT NULL,
  reuse_policy TEXT NOT NULL, confidence TEXT NOT NULL, reported_quantity REAL, manufacturer TEXT, model TEXT, dimensions_json TEXT, source_json TEXT, notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, retired_at TEXT
);
CREATE TABLE stock_events (
  id TEXT PRIMARY KEY NOT NULL, item_id TEXT NOT NULL, kind TEXT NOT NULL, semantics TEXT NOT NULL, quantity REAL NOT NULL, unit TEXT NOT NULL, reason TEXT NOT NULL, actor_json TEXT,
  source TEXT, evidence_json TEXT, correlation_id TEXT, idempotency_key TEXT UNIQUE, occurred_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, description TEXT, status TEXT NOT NULL, visibility TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE project_revisions (
  id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, revision_number INTEGER NOT NULL, label TEXT NOT NULL, status TEXT NOT NULL, machine_id TEXT, material TEXT, notes TEXT,
  created_at TEXT NOT NULL, supersedes_revision_id TEXT
);
CREATE TABLE work_items (id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, description TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, retired_at TEXT);
CREATE TABLE work_item_revisions (
  id TEXT PRIMARY KEY NOT NULL, work_item_id TEXT NOT NULL, revision_number INTEGER NOT NULL, label TEXT NOT NULL, status TEXT NOT NULL, source_path TEXT, created_at TEXT NOT NULL
);
CREATE TABLE bom_lines (
  id TEXT PRIMARY KEY NOT NULL, revision_id TEXT NOT NULL, name TEXT NOT NULL, quantity REAL NOT NULL, unit TEXT NOT NULL, required INTEGER NOT NULL, optional INTEGER NOT NULL, item_id TEXT,
  alternative_item_ids_json TEXT, constraints_json TEXT, notes TEXT
);
CREATE TABLE reservations (
  id TEXT PRIMARY KEY NOT NULL, project_revision_id TEXT NOT NULL, bom_line_id TEXT, item_id TEXT NOT NULL, quantity REAL NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, released_at TEXT
);
CREATE TABLE suppliers (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, website TEXT, created_at TEXT NOT NULL);
CREATE TABLE offer_snapshots (
  id TEXT PRIMARY KEY NOT NULL, item_id TEXT NOT NULL, supplier_id TEXT NOT NULL, url TEXT NOT NULL, title TEXT, package_quantity REAL NOT NULL, package_unit TEXT NOT NULL,
  price_minor INTEGER NOT NULL, currency TEXT NOT NULL, observed_at TEXT NOT NULL, availability TEXT, notes TEXT
);
CREATE TABLE audit_log (id TEXT PRIMARY KEY NOT NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, actor_json TEXT NOT NULL, occurred_at TEXT NOT NULL, metadata_json TEXT);
`;

/** What later versions added, on top of the tables above. */
export const SINCE_AUGUST = `
ALTER TABLE projects ADD COLUMN retired_at TEXT;
ALTER TABLE projects ADD COLUMN removed_at TEXT;
ALTER TABLE project_revisions ADD COLUMN fabrication_route TEXT NOT NULL DEFAULT 'undecided';
ALTER TABLE project_revisions ADD COLUMN intended_printer_item_id TEXT;
ALTER TABLE bom_lines ADD COLUMN role TEXT;
ALTER TABLE bom_lines ADD COLUMN retired_at TEXT;
CREATE TABLE inventory_categories (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, parent_id TEXT, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE inventory_item_category_assignments (item_id TEXT PRIMARY KEY NOT NULL, category_node_id TEXT NOT NULL, assigned_at TEXT);
CREATE TABLE catalog_products (id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, payload_json TEXT NOT NULL);
CREATE TABLE inventory_product_profiles (id TEXT PRIMARY KEY NOT NULL, item_id TEXT NOT NULL, catalog_product_id TEXT NOT NULL, profile_type TEXT NOT NULL, link_state TEXT NOT NULL, details_json TEXT NOT NULL);
CREATE TABLE inventory_images (id TEXT PRIMARY KEY NOT NULL, item_id TEXT NOT NULL, metadata_json TEXT NOT NULL, content BLOB);
CREATE TABLE build_configuration_snapshots (id TEXT PRIMARY KEY NOT NULL, project_revision_id TEXT NOT NULL, payload_json TEXT NOT NULL, supersedes_snapshot_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE artifact_build_configuration_bindings (id TEXT PRIMARY KEY NOT NULL, artifact_id TEXT NOT NULL, build_configuration_snapshot_id TEXT NOT NULL, project_revision_id TEXT NOT NULL);
CREATE TABLE reconciliation_drafts (id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, project_revision_id TEXT NOT NULL, status TEXT NOT NULL, payload_json TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE reconciliation_commits (id TEXT PRIMARY KEY NOT NULL, draft_id TEXT NOT NULL, project_id TEXT NOT NULL, project_revision_id TEXT NOT NULL, payload_json TEXT NOT NULL, committed_at TEXT NOT NULL);
CREATE TABLE inspection_evidence (
  id TEXT PRIMARY KEY NOT NULL, project_revision_id TEXT NOT NULL, action_id TEXT NOT NULL, item_id TEXT NOT NULL, kind TEXT NOT NULL, result TEXT NOT NULL, payload_json TEXT NOT NULL, recorded_at TEXT NOT NULL
);
CREATE TABLE maker_workflow_records (
  kind TEXT NOT NULL, id TEXT NOT NULL, project_id TEXT NOT NULL, revision_id TEXT, version INTEGER NOT NULL DEFAULT 1, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE TABLE maker_team_members (id TEXT PRIMARY KEY NOT NULL, username TEXT NOT NULL, public_json TEXT NOT NULL, password_hash TEXT NOT NULL);
CREATE TABLE forge_workspace_security (singleton_id INTEGER PRIMARY KEY NOT NULL, mode TEXT NOT NULL, password_hash TEXT);
CREATE TABLE forge_workspace_preferences (singleton_id INTEGER PRIMARY KEY NOT NULL, stock_receiving_policy TEXT NOT NULL);
`;
