import crypto from "node:crypto";

const schema = [
  ["learning_work_order_templates", `CREATE TABLE IF NOT EXISTS learning_work_order_templates (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    activity_id BIGINT NOT NULL REFERENCES curriculum_activities(id) ON DELETE RESTRICT,
    template_code VARCHAR(60) NOT NULL UNIQUE,
    name VARCHAR(200) NOT NULL,
    work_order_type VARCHAR(50) NOT NULL,
    current_version_id BIGINT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`],
  ["learning_work_order_template_versions", `CREATE TABLE IF NOT EXISTS learning_work_order_template_versions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    template_id BIGINT NOT NULL REFERENCES learning_work_order_templates(id) ON DELETE RESTRICT,
    version_no INTEGER NOT NULL CHECK (version_no > 0),
    role_schema JSONB NOT NULL,
    objectives_schema JSONB NOT NULL,
    stages_schema JSONB NOT NULL,
    deliverable_schema JSONB NOT NULL,
    rubric_schema JSONB NOT NULL,
    case_requirement_schema JSONB NOT NULL,
    support_rule_schema JSONB NOT NULL,
    postclass_rule_schema JSONB NOT NULL,
    created_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (template_id, version_no)
  )`],
  ["business_case_versions", `CREATE TABLE IF NOT EXISTS business_case_versions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_id BIGINT NOT NULL REFERENCES business_cases(id) ON DELETE RESTRICT,
    version_no INTEGER NOT NULL CHECK (version_no > 0),
    content_snapshot JSONB NOT NULL,
    review_status VARCHAR(20) NOT NULL CHECK (review_status IN ('pending_review','approved','rejected')),
    reviewed_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (case_id, version_no)
  )`],
  ["case_activity_links", `CREATE TABLE IF NOT EXISTS case_activity_links (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_version_id BIGINT NOT NULL REFERENCES business_case_versions(id) ON DELETE CASCADE,
    activity_id BIGINT NOT NULL REFERENCES curriculum_activities(id) ON DELETE CASCADE,
    recommended_role VARCHAR(20) NOT NULL DEFAULT 'primary' CHECK (recommended_role IN ('primary','backup','transfer')),
    compatibility_status VARCHAR(20) NOT NULL DEFAULT 'unchecked' CHECK (compatibility_status IN ('unchecked','compatible','incomplete')),
    compatibility_result JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (case_version_id, activity_id, recommended_role)
  )`],
];

const indexes = [
  `CREATE INDEX IF NOT EXISTS idx_learning_work_order_templates_activity_status ON learning_work_order_templates (activity_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_case_versions_case_review ON business_case_versions (case_id, review_status, version_no DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_case_activity_links_activity ON case_activity_links (activity_id, compatibility_status)`,
];

const seedStatements = [
  `INSERT INTO learning_work_order_templates (activity_id, template_code, name, work_order_type, status)
   SELECT a.id, 'CLAIM-COMPREHENSIVE', '索赔综合任务工单', 'claim_comprehensive', 'active'
   FROM curriculum_activities a
   WHERE a.activity_code='P4-CLAIM-MANAGEMENT'
   ON CONFLICT (template_code) DO UPDATE SET name=EXCLUDED.name, activity_id=EXCLUDED.activity_id, status='active'`,
  `INSERT INTO learning_work_order_template_versions (
     template_id, version_no, role_schema, objectives_schema, stages_schema,
     deliverable_schema, rubric_schema, case_requirement_schema,
     support_rule_schema, postclass_rule_schema, created_by
   )
   SELECT t.id, 1,
     JSONB_BUILD_OBJECT('roleName', c.role_title),
     COALESCE(w.objectives_json::jsonb, '{}'::jsonb),
     JSONB_BUILD_OBJECT(
       'stages', COALESCE(w.stages_json::jsonb, '[]'::jsonb),
       'implementation', COALESCE(w.implementation_json::jsonb, '[]'::jsonb),
       'warmup', COALESCE(w.warmup_json::jsonb, '[]'::jsonb),
       'eventTasks', COALESCE(w.event_tasks_json::jsonb, '[]'::jsonb),
       'procedure', COALESCE(w.claim_procedure_json::jsonb, '[]'::jsonb),
       'extension', COALESCE(w.extension_json::jsonb, '{}'::jsonb)
     ),
     JSONB_BUILD_OBJECT('name', c.deliverable_name, 'format', c.deliverable_format),
     COALESCE(w.rubric_json::jsonb, '[]'::jsonb),
     JSONB_BUILD_OBJECT(
       'requiredCaseFields', JSONB_BUILD_ARRAY('background','parties','events','tasks'),
       'requiredEvidenceFields', JSONB_BUILD_ARRAY('name','source','purpose','status')
     ),
     JSONB_BUILD_OBJECT(
       'foundation', JSONB_BUILD_ARRAY('steps','concept_card','error_warning'),
       'standard', JSONB_BUILD_ARRAY('checklist','evidence_chain'),
       'challenge', JSONB_BUILD_ARRAY('condition_change','counter_question')
     ),
     JSONB_BUILD_OBJECT('maxAutomaticAttempts', 2, 'teacherAttentionAfterLimit', true),
     c.created_by
   FROM learning_work_order_templates t
   JOIN LATERAL (
     SELECT source.* FROM teaching_work_orders source ORDER BY source.updated_at DESC, source.id DESC LIMIT 1
   ) w ON true
   JOIN business_cases c ON c.id=w.case_id
   WHERE t.template_code='CLAIM-COMPREHENSIVE'
   ON CONFLICT (template_id, version_no) DO NOTHING`,
  `UPDATE learning_work_order_templates t
   SET current_version_id=v.id
   FROM learning_work_order_template_versions v
   WHERE v.template_id=t.id AND v.version_no=1 AND t.template_code='CLAIM-COMPREHENSIVE'`,
  `UPDATE curriculum_activities a
   SET capability_codes=COALESCE((
     SELECT JSONB_AGG(n.capability_code ORDER BY n.sort_order)
     FROM capability_nodes n
   ), '[]'::jsonb)
   WHERE a.activity_code='P4-CLAIM-MANAGEMENT'`,
  `INSERT INTO business_case_versions (case_id, version_no, content_snapshot, review_status, reviewed_by, reviewed_at)
   SELECT c.id, 1,
     JSONB_BUILD_OBJECT(
       'caseCode', c.case_code,
       'unitCode', c.unit_code,
       'projectName', c.project_name,
       'disputeTitle', c.dispute_title,
       'contractName', c.contract_name,
       'contractAmount', c.contract_amount,
       'claimAmount', c.claim_amount,
       'roleTitle', c.role_title,
       'deliverableName', c.deliverable_name,
       'deliverableFormat', c.deliverable_format,
       'deadline', c.deadline,
       'background', c.background,
       'learningObjectives', COALESCE(c.learning_objectives_json::jsonb, '[]'::jsonb),
       'parties', COALESCE(c.parties_json::jsonb, '[]'::jsonb),
       'events', COALESCE(c.events_json::jsonb, '[]'::jsonb),
       'tasks', COALESCE(c.tasks_json::jsonb, '[]'::jsonb),
       'sourceNotes', COALESCE(c.source_notes_json::jsonb, '[]'::jsonb),
       'evidence', COALESCE((
         SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
           'code', e.evidence_code,
           'name', e.name,
           'source', e.source,
           'purpose', e.purpose,
           'status', e.status
         ) ORDER BY e.evidence_code)
         FROM case_evidence e WHERE e.case_id=c.id
       ), '[]'::jsonb)
     ),
     CASE WHEN c.lifecycle_status IN ('approved','published') THEN 'approved'
          WHEN c.lifecycle_status='rejected' THEN 'rejected'
          ELSE 'pending_review' END,
     c.reviewed_by,
     c.reviewed_at
   FROM business_cases c
   ON CONFLICT (case_id, version_no) DO NOTHING`,
  `INSERT INTO case_activity_links (case_version_id, activity_id, recommended_role, compatibility_status, compatibility_result)
   SELECT cv.id, a.id, 'primary',
     CASE
       WHEN COALESCE(JSONB_ARRAY_LENGTH(cv.content_snapshot->'events'), 0) > 0
        AND COALESCE(JSONB_ARRAY_LENGTH(cv.content_snapshot->'evidence'), 0) > 0
       THEN 'compatible' ELSE 'incomplete'
     END,
     JSONB_BUILD_OBJECT(
       'eventCount', COALESCE(JSONB_ARRAY_LENGTH(cv.content_snapshot->'events'), 0),
       'evidenceCount', COALESCE(JSONB_ARRAY_LENGTH(cv.content_snapshot->'evidence'), 0),
       'checkedBy', 'migration-005'
     )
   FROM business_case_versions cv
   CROSS JOIN curriculum_activities a
   WHERE cv.version_no=1 AND a.activity_code='P4-CLAIM-MANAGEMENT'
   ON CONFLICT (case_version_id, activity_id, recommended_role) DO NOTHING`,
];

const constraints = [
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_work_order_template_current_version') THEN
       ALTER TABLE learning_work_order_templates
       ADD CONSTRAINT fk_work_order_template_current_version
       FOREIGN KEY (current_version_id) REFERENCES learning_work_order_template_versions(id) ON DELETE SET NULL;
     END IF;
   END $$`,
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_activity_default_template') THEN
       ALTER TABLE curriculum_activities ADD COLUMN IF NOT EXISTS default_work_order_template_id BIGINT NULL;
       ALTER TABLE curriculum_activities
       ADD CONSTRAINT fk_activity_default_template
       FOREIGN KEY (default_work_order_template_id) REFERENCES learning_work_order_templates(id) ON DELETE SET NULL;
     END IF;
   END $$`,
  `UPDATE curriculum_activities a
   SET default_work_order_template_id=t.id
   FROM learning_work_order_templates t
   WHERE t.activity_id=a.id AND t.template_code='CLAIM-COMPREHENSIVE'`,
];

const checksumSource = JSON.stringify({ schema, indexes, seedStatements, constraints });
const checksum = "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1";

export const workOrderTemplatesAndCaseVersionsMigration = {
  version: 7,
  name: "work_order_templates_and_case_versions",
  checksum,
  async up(db) {
    for (const [, statement] of schema) await db.query(statement);
    for (const statement of indexes) await db.query(statement);
    for (const statement of seedStatements) await db.query(statement);
    for (const statement of constraints) await db.query(statement);
  },
};
