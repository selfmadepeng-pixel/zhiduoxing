import crypto from "node:crypto";

const schema = [
  ["curriculum_courses", `CREATE TABLE IF NOT EXISTS curriculum_courses (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    total_hours NUMERIC(5,1) NOT NULL CHECK (total_hours > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`],
  ["curriculum_projects", `CREATE TABLE IF NOT EXISTS curriculum_projects (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id BIGINT NOT NULL REFERENCES curriculum_courses(id) ON DELETE RESTRICT,
    sequence_no SMALLINT NOT NULL CHECK (sequence_no > 0),
    name VARCHAR(200) NOT NULL,
    planned_hours NUMERIC(5,1) NOT NULL CHECK (planned_hours > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    UNIQUE (course_id, sequence_no)
  )`],
  ["curriculum_activities", `CREATE TABLE IF NOT EXISTS curriculum_activities (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id BIGINT NOT NULL REFERENCES curriculum_projects(id) ON DELETE RESTRICT,
    activity_code VARCHAR(50) NOT NULL UNIQUE,
    sequence_no SMALLINT NOT NULL CHECK (sequence_no > 0),
    name VARCHAR(200) NOT NULL,
    planned_hours NUMERIC(5,1) NOT NULL CHECK (planned_hours > 0),
    capability_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    deliverable_type VARCHAR(40) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (project_id, sequence_no)
  )`],
  ["teaching_classes", `CREATE TABLE IF NOT EXISTS teaching_classes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    class_code VARCHAR(60) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    school_year VARCHAR(20) NOT NULL DEFAULT 'legacy',
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (name, school_year)
  )`],
  ["class_memberships", `CREATE TABLE IF NOT EXISTS class_memberships (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    class_id BIGINT NOT NULL REFERENCES teaching_classes(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_role VARCHAR(20) NOT NULL CHECK (member_role IN ('student','teacher')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    left_at TIMESTAMPTZ NULL,
    UNIQUE (class_id, user_id, member_role)
  )`],
];

const indexes = [
  `CREATE INDEX IF NOT EXISTS idx_curriculum_projects_course_status ON curriculum_projects (course_id, status, sequence_no)`,
  `CREATE INDEX IF NOT EXISTS idx_curriculum_activities_project_status ON curriculum_activities (project_id, status, sequence_no)`,
  `CREATE INDEX IF NOT EXISTS idx_class_memberships_user_active ON class_memberships (user_id, member_role) WHERE left_at IS NULL`,
];

const seedStatements = [
  `INSERT INTO curriculum_courses (course_code, name, total_hours, status)
   VALUES ('BID-CONTRACT-64H', '工程招投标与合同管理', 64, 'active')
   ON CONFLICT (course_code) DO UPDATE SET name=EXCLUDED.name, total_hours=EXCLUDED.total_hours`,
  `INSERT INTO curriculum_projects (course_id, sequence_no, name, planned_hours)
   SELECT c.id, seed.sequence_no, seed.name, seed.planned_hours
   FROM curriculum_courses c
   CROSS JOIN (VALUES
     (1, '工程招投标与合同管理入门', 4.0),
     (2, '项目一：传统项目招标', 18.0),
     (3, '项目二：数智建造项目投标', 18.0),
     (4, '项目三：数智双碳项目合同监控与价款调整', 16.0),
     (5, '项目四：一带一路项目索赔', 8.0)
   ) AS seed(sequence_no, name, planned_hours)
   WHERE c.course_code='BID-CONTRACT-64H'
   ON CONFLICT (course_id, sequence_no) DO UPDATE SET name=EXCLUDED.name, planned_hours=EXCLUDED.planned_hours`,
  `INSERT INTO curriculum_activities (project_id, activity_code, sequence_no, name, planned_hours, capability_codes, deliverable_type)
   SELECT p.id, 'P4-CLAIM-MANAGEMENT', 2, '索赔管理显风采', 6, '[]'::jsonb, 'claim_application'
   FROM curriculum_projects p
   JOIN curriculum_courses c ON c.id=p.course_id
   WHERE c.course_code='BID-CONTRACT-64H' AND p.sequence_no=5
   ON CONFLICT (activity_code) DO UPDATE SET name=EXCLUDED.name, planned_hours=EXCLUDED.planned_hours, deliverable_type=EXCLUDED.deliverable_type`,
  `INSERT INTO teaching_classes (class_code, name, school_year)
   SELECT 'LEGACY-' || UPPER(SUBSTRING(MD5(class_name), 1, 12)), class_name, 'legacy'
   FROM users
   WHERE NULLIF(TRIM(class_name), '') IS NOT NULL
   GROUP BY class_name
   ON CONFLICT (name, school_year) DO NOTHING`,
  `INSERT INTO class_memberships (class_id, user_id, member_role)
   SELECT c.id, u.id, u.role
   FROM users u
   JOIN teaching_classes c ON c.name=u.class_name AND c.school_year='legacy'
   WHERE u.role IN ('student','teacher')
   ON CONFLICT (class_id, user_id, member_role) DO NOTHING`,
  `INSERT INTO class_memberships (class_id, user_id, member_role)
   SELECT c.id, u.id, 'teacher'
   FROM users u
   CROSS JOIN LATERAL UNNEST(CASE
     WHEN COALESCE(CARDINALITY(u.managed_classes), 0) > 0 THEN u.managed_classes
     ELSE ARRAY[u.class_name]
   END) AS managed(class_name)
   JOIN teaching_classes c ON c.name=managed.class_name AND c.school_year='legacy'
   WHERE u.role='teacher'
   ON CONFLICT (class_id, user_id, member_role) DO NOTHING`,
];

const checksumSource = JSON.stringify({ schema, indexes, seedStatements });
const checksum = "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1";

export const curriculumCatalogMigration = {
  version: 6,
  name: "curriculum_catalog",
  checksum,
  async up(db) {
    for (const [, statement] of schema) await db.query(statement);
    for (const statement of indexes) await db.query(statement);
    for (const statement of seedStatements) await db.query(statement);
  },
};
