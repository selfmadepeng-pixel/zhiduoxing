export class CaseWorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

import { ensureWorkOrderForCase } from "./work-order-workspace.mjs";

export async function seedCaseRecommendations(pool) {
  const [[teacher]] = await pool.execute("SELECT id,class_name FROM users WHERE username='T001' AND role='teacher' LIMIT 1");
  if (!teacher) return;
  const [cases] = await pool.execute("SELECT id,case_code FROM business_cases WHERE lifecycle_status='published' AND case_code IN ('CASE-WO-522','CASE-04') ORDER BY case_code='CASE-WO-522' DESC");
  for (const item of cases) {
    const reason = item.case_code === "CASE-WO-522" ? "当前主任务：国外复杂项目合同索赔，完成工期、费用与申请书闭环。" : "迁移案例：钢材价格异常波动，检验证据目的与合同风险分配。";
    await pool.execute("INSERT INTO case_recommendations (case_id,teacher_id,target_level,reason) VALUES (?,?,'all',?) ON DUPLICATE KEY UPDATE reason=VALUES(reason)", [item.id, teacher.id, reason]);
    const [[recommendation]] = await pool.execute("SELECT id FROM case_recommendations WHERE case_id=? AND teacher_id=? AND target_level='all'", [item.id, teacher.id]);
    await pool.execute("INSERT IGNORE INTO student_case_recommendations (recommendation_id,student_id) SELECT ?,id FROM users WHERE role='student' AND class_name=?", [recommendation.id, teacher.class_name]);
  }
  const primary = cases.find(item => item.case_code === "CASE-WO-522");
  if (primary) await pool.execute("INSERT IGNORE INTO student_case_selections (student_id,case_id) SELECT id,? FROM users WHERE role='student' AND class_name=?", [primary.id, teacher.class_name]);
}

function parseJson(value, fallback = []) {
  if (!value) return fallback;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function money(value) {
  return `${Number(value || 0).toLocaleString("zh-CN")} 万元`;
}

async function formatCase(pool, row) {
  if (!row) return null;
  const [evidenceRows] = await pool.execute(
    "SELECT evidence_code, name, source, purpose, status FROM case_evidence WHERE case_id = ? ORDER BY evidence_code",
    [row.id],
  );
  return {
    id: Number(row.id), code: row.case_code, unitCode: row.unit_code, lifecycleStatus: row.lifecycle_status,
    origin: row.origin, hotTopic: row.hot_topic, project: row.project_name, disputeTitle: row.dispute_title,
    contract: row.contract_name, contractAmount: money(row.contract_amount), claimAmount: money(row.claim_amount),
    role: row.role_title, background: row.background || "", deliverable: { name: row.deliverable_name, format: row.deliverable_format },
    deadline: row.deadline, status: row.status, reviewComment: row.review_comment,
    learningObjectives: parseJson(row.learning_objectives_json), parties: parseJson(row.parties_json),
    events: parseJson(row.events_json), tasks: parseJson(row.tasks_json), sourceNotes: parseJson(row.source_notes_json),
    evidence: evidenceRows.map(item => ({ code: item.evidence_code, name: item.name, source: item.source, purpose: item.purpose, status: item.status })),
    createdAt: row.created_at, reviewedAt: row.reviewed_at, publishedAt: row.published_at,
  };
}

export async function seedCaseWorkspace(pool) {
  const [[teacher]] = await pool.execute("SELECT id, class_name FROM users WHERE username = 'T001' AND role = 'teacher' LIMIT 1");
  if (!teacher) return;
  const background = "北岸会展中心二期工程采用固定总价模式实施钢结构专业分包。投标基准期至主体施工阶段，钢材综合价格上涨约18%，承包人据此提交146万元调价申请。合同专用条款约定一般市场波动由承包人承担，同时保留主要材料异常波动时协商调整的例外。发包人认为承包人未及时锁价且计算口径包含损耗扩大，监理人则指出现有材料无法同时证明异常波动、实际采购成本与合理减损。学生需站在发包方合约专员岗位，区分价格变化事实、合同风险边界、采购行为和计价结果，形成可被承包人反驳、也能经项目经理复核的审查意见。";
  const parties = [
    { role: "发包人", name: "北岸会展中心建设指挥部", stance: "主张固定总价风险已由承包人报价承担，除非满足异常波动例外。" },
    { role: "承包人", name: "东澜建设集团", stance: "认为18%涨幅明显超出一般商业风险，请求补偿实际采购价差。" },
    { role: "监理人", name: "中衡工程咨询", stance: "要求补齐采购锁价、数量口径和指数适用期间后再作判断。" },
  ];
  const events = [
    { date: "05.18", title: "合同签订", detail: "双方签订固定总价分包合同，专用条款11.1保留异常市场波动时的协商口径。" },
    { date: "06.26", title: "采购计划确认", detail: "承包人报送首批钢材采购计划，但未同步提交询价比选和远期锁价方案。" },
    { date: "07.08", title: "价格明显上涨", detail: "官方信息价显示钢材综合指数较投标基准期上涨约18%，双方对风险阈值产生分歧。" },
    { date: "07.20", title: "索赔申报", detail: "承包人提交146万元价差申请与计算书，部分采购发票和数量口径仍待复核。" },
    { date: "07.28", title: "限时研判", detail: "项目经理要求两日内形成书面审查意见，并准备与承包人开展第一轮协商。" },
  ];
  await pool.execute(
    `UPDATE business_cases SET lifecycle_status='published', origin='manual', hot_topic='大宗材料价格异常波动与固定总价风险分配',
      background=?, learning_objectives_json=?, parties_json=?, events_json=?, tasks_json=?, source_notes_json=?, created_by=?, reviewed_by=?, reviewed_at=COALESCE(reviewed_at,NOW()), published_at=COALESCE(published_at,NOW())
     WHERE case_code='CASE-04'`,
    [background, JSON.stringify(["识别固定总价与调价例外的边界", "构建可复核的四段证据链", "从相对方立场检验结论" ]), JSON.stringify(parties), JSON.stringify(events), JSON.stringify(["复核异常波动是否满足合同适用条件", "核验索赔数量、价格期间与计算公式", "形成审查意见并准备回应承包人质询"]), JSON.stringify(["省级工程造价信息钢材指数", "建设工程施工合同风险分配规则", "采购询价与锁价行为记录"]), teacher.id, teacher.id],
  );
  const [[businessCase]] = await pool.execute("SELECT id FROM business_cases WHERE case_code='CASE-04' LIMIT 1");
  if (businessCase) {
    await pool.execute(
      `INSERT IGNORE INTO case_assignments (case_id, student_id, teacher_id)
       SELECT ?, id, ? FROM users WHERE role='student' AND class_name=?`,
      [businessCase.id, teacher.id, teacher.class_name],
    );
  }
}

function normalizedManual(input) {
  const required = ["projectName", "disputeTitle", "background", "roleTitle", "deliverableName"];
  if (required.some(key => !String(input?.[key] || "").trim())) throw new CaseWorkspaceError(400, "请完整填写项目、争议、背景、学生岗位和交付成果");
  if (String(input.background).trim().length < 80) throw new CaseWorkspaceError(400, "案例背景至少需要80个字，确保学生获得足够信息");
  return {
    projectName: String(input.projectName).trim(), disputeTitle: String(input.disputeTitle).trim(),
    contractName: String(input.contractName || "建设工程施工合同").trim(), contractAmount: Number(input.contractAmount) || 1000,
    claimAmount: Number(input.claimAmount) || 0, roleTitle: String(input.roleTitle).trim(), background: String(input.background).trim(),
    deliverableName: String(input.deliverableName).trim(), deliverableFormat: String(input.deliverableFormat || "一页研判单 + 5分钟汇报").trim(),
    status: "待学生形成专业研判", hotTopic: String(input.hotTopic || "教师自建业务情境").trim(),
    learningObjectives: Array.isArray(input.learningObjectives) ? input.learningObjectives : ["识别争议事实", "构建条款证据链", "形成岗位化成果"],
    parties: Array.isArray(input.parties) ? input.parties : [], events: Array.isArray(input.events) ? input.events : [],
    tasks: Array.isArray(input.tasks) ? input.tasks : [], sourceNotes: Array.isArray(input.sourceNotes) ? input.sourceNotes : [],
    evidence: Array.isArray(input.evidence) ? input.evidence : [],
  };
}

export function createCaseWorkspace(pool, generator, teachingRunWorkspace = null) {
  async function insertCase(teacher, data, origin, lifecycleStatus) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const code = `CASE-${Date.now().toString(36).toUpperCase()}`;
      const deadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const [result] = await connection.execute(
        `INSERT INTO business_cases
          (case_code, unit_code, project_name, dispute_title, contract_name, contract_amount, claim_amount, role_title, deliverable_name, deliverable_format, deadline, status,
           lifecycle_status, origin, hot_topic, background, learning_objectives_json, parties_json, events_json, tasks_json, source_notes_json, created_by)
         VALUES (?, 'UNIT-CUSTOM', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [code, data.projectName, data.disputeTitle, data.contractName, data.contractAmount, data.claimAmount, data.roleTitle, data.deliverableName, data.deliverableFormat, deadline,
          data.status, lifecycleStatus, origin, data.hotTopic, data.background, JSON.stringify(data.learningObjectives || []), JSON.stringify(data.parties || []), JSON.stringify(data.events || []), JSON.stringify(data.tasks || []), JSON.stringify(data.sourceNotes || []), teacher.id],
      );
      const evidence = data.evidence?.length ? data.evidence : [
        { code: "E01", name: "合同关键条款", source: "合同文件", purpose: "确认风险分配与例外条件", status: "review" },
        { code: "E02", name: "争议事实记录", source: "项目过程文件", purpose: "核验事件时间与责任主体", status: "review" },
        { code: "E03", name: "金额计算材料", source: "索赔或结算附件", purpose: "复核数量、单价与计算公式", status: "review" },
      ];
      for (let index = 0; index < evidence.length; index += 1) {
        const item = evidence[index];
        await connection.execute(
          "INSERT INTO case_evidence (case_id,evidence_code,name,source,purpose,status) VALUES (?,?,?,?,?,?)",
          [result.insertId, item.code || `E${String(index + 1).padStart(2, "0")}`, item.name, item.source, item.purpose, ["verified", "review", "missing"].includes(item.status) ? item.status : "review"],
        );
      }
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,?,?,?)",
        [teacher.id, origin === "ai" ? "case_ai_generated" : "case_manual_created", `${origin === "ai" ? "AI生成" : "手工创建"}案例《${data.disputeTitle}》`, JSON.stringify({ caseId: result.insertId, code })],
      );
      await connection.commit();
      const [[row]] = await pool.execute("SELECT * FROM business_cases WHERE id=?", [result.insertId]);
      return await formatCase(pool, row);
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  async function listCases(teacher) {
    const [rows] = await pool.execute(
      `SELECT c.*, u.real_name AS creator_name,
        (SELECT COUNT(DISTINCT scr.student_id)
         FROM case_recommendations cr
         JOIN student_case_recommendations scr ON scr.recommendation_id=cr.id
         WHERE cr.case_id=c.id) AS recommended_count
       FROM business_cases c
       LEFT JOIN users u ON u.id=c.created_by
       WHERE (c.created_by IS NULL OR u.class_name=?)
       ORDER BY c.created_at DESC`, [teacher.class_name],
    );
    const cases = [];
    for (const row of rows) cases.push({ ...(await formatCase(pool, row)), creatorName: row.creator_name || "系统", recommendedCount:Number(row.recommended_count || 0) });
    return { cases };
  }

  async function createManualCase(teacher, input) {
    return { message: "案例草稿已保存，审核通过后才能发布", case: await insertCase(teacher, normalizedManual(input), "manual", "draft") };
  }

  async function updateCase(teacher, caseId, input) {
    const id = Number(caseId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new CaseWorkspaceError(400, "案例编号无效");
    const [[existing]] = await pool.execute("SELECT id FROM business_cases WHERE id=?", [id]);
    if (!existing) throw new CaseWorkspaceError(404, "案例不存在");
    const data = normalizedManual(input);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `UPDATE business_cases SET project_name=?, dispute_title=?, contract_name=?, contract_amount=?, claim_amount=?, role_title=?, deliverable_name=?, deliverable_format=?, background=?, hot_topic=?, learning_objectives_json=?, parties_json=?, events_json=?, tasks_json=?, source_notes_json=? WHERE id=?`,
        [data.projectName, data.disputeTitle, data.contractName, data.contractAmount, data.claimAmount, data.roleTitle, data.deliverableName, data.deliverableFormat, data.background, data.hotTopic, JSON.stringify(data.learningObjectives), JSON.stringify(data.parties), JSON.stringify(data.events), JSON.stringify(data.tasks), JSON.stringify(data.sourceNotes), id],
      );
      if (Array.isArray(input?.evidence)) {
        await connection.execute("DELETE FROM case_evidence WHERE case_id=?", [id]);
        for (let index = 0; index < input.evidence.length; index += 1) {
          const item = input.evidence[index];
          await connection.execute("INSERT INTO case_evidence (case_id,evidence_code,name,source,purpose,status) VALUES (?,?,?,?,?,?)", [id, item.code || `E${String(index + 1).padStart(2, "0")}`, item.name, item.source, item.purpose, ["verified", "review", "missing"].includes(item.status) ? item.status : "review"]);
        }
      }
      await connection.execute("INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,?,?,?)", [teacher.id, "case_updated", `编辑案例《${data.disputeTitle}》`, JSON.stringify({ caseId: id })]);
      await connection.commit();
      const [[row]] = await pool.execute("SELECT * FROM business_cases WHERE id=?", [id]);
      return { message: "案例内容已更新", case: await formatCase(pool, row) };
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  async function generateHotCase(teacher, input) {
    if (!generator) throw new CaseWorkspaceError(503, "AI 案例生成服务尚未配置");
    const generated = await generator.generate({ topic: input?.topic, focus: input?.focus });
    return { message: "热点案例已生成并进入待审队列", case: await insertCase(teacher, generated, "ai", "pending_review") };
  }

  async function reviewCase(teacher, caseId, decision, comment) {
    if (!["approve", "reject"].includes(decision)) throw new CaseWorkspaceError(400, "审核决定无效");
    const [[row]] = await pool.execute("SELECT * FROM business_cases WHERE id=? LIMIT 1", [caseId]);
    if (!row) throw new CaseWorkspaceError(404, "业务案例不存在");
    if (row.lifecycle_status === "published") throw new CaseWorkspaceError(409, "已发布案例不能重新审核");
    const next = decision === "approve" ? "approved" : "rejected";
    await pool.execute("UPDATE business_cases SET lifecycle_status=?,reviewed_by=?,review_comment=?,reviewed_at=NOW() WHERE id=?", [next, teacher.id, String(comment || (decision === "approve" ? "内容、证据与教学目标审核通过" : "内容需修改后重新提交")).slice(0, 500), caseId]);
    await pool.execute("INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,?,?,?)", [teacher.id, "case_reviewed", `${decision === "approve" ? "审核通过" : "退回"}案例《${row.dispute_title}》`, JSON.stringify({ caseId, decision })]);
    return { message: decision === "approve" ? "案例已审核通过，可以发布给学生" : "案例已退回修改" };
  }

  async function publishCase(teacher, caseId) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[row]] = await connection.execute("SELECT * FROM business_cases WHERE id=? FOR UPDATE", [caseId]);
      if (!row) throw new CaseWorkspaceError(404, "业务案例不存在");
      if (row.lifecycle_status !== "approved") throw new CaseWorkspaceError(409, "只有审核通过的案例才能发布");
      const [assignment] = await connection.execute(
        `INSERT IGNORE INTO case_assignments (case_id,student_id,teacher_id)
         SELECT ?,id,? FROM users WHERE role='student' AND class_name=?`, [caseId, teacher.id, teacher.class_name],
      );
      await connection.execute("UPDATE business_cases SET lifecycle_status='published',published_at=NOW() WHERE id=?", [caseId]);
      await connection.execute("INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,?,?,?)", [teacher.id, "case_published", `发布案例《${row.dispute_title}》给${assignment.affectedRows}名学生`, JSON.stringify({ caseId, assignedCount: assignment.affectedRows })]);
      await connection.commit();
      try { await ensureWorkOrderForCase(pool, row); } catch (e) { console.error("[WorkOrder] auto-create failed:", e.message); }
      return { message: `案例已发布给 ${assignment.affectedRows} 名学生`, assignedCount: assignment.affectedRows };
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  async function getStudentCase(student) {
    const currentRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentStudentRun(student) : null;
    if (currentRun?.case_id) {
      const [[currentCase]] = await pool.execute(
        "SELECT * FROM business_cases WHERE id=? AND lifecycle_status='published' LIMIT 1",
        [currentRun.case_id],
      );
      if (currentCase) return { businessCase: await formatCase(pool, currentCase) };
    }
    const [[row]] = await pool.execute(
      `SELECT c.* FROM student_case_selections s JOIN business_cases c ON c.id=s.case_id
       WHERE s.student_id=? AND c.lifecycle_status='published' LIMIT 1`, [student.id],
    );
    if (row) return { businessCase: await formatCase(pool, row) };
    const [[fallback]] = await pool.execute(`SELECT c.* FROM student_case_recommendations scr JOIN case_recommendations cr ON cr.id=scr.recommendation_id JOIN business_cases c ON c.id=cr.case_id WHERE scr.student_id=? AND c.lifecycle_status='published' ORDER BY cr.created_at DESC,cr.id DESC LIMIT 1`, [student.id]);
    if (!fallback) throw new CaseWorkspaceError(404, "教师尚未推荐业务案例");
    return { businessCase: await formatCase(pool, fallback) };
  }

  async function listStudentCases(student) {
    const currentRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentStudentRun(student) : null;
    const currentCaseId = Number(currentRun?.case_id || 0) || null;
    const [rows] = await pool.execute(`SELECT c.*,cr.reason,cr.target_level,cr.created_at recommended_at
      FROM student_case_recommendations scr JOIN case_recommendations cr ON cr.id=scr.recommendation_id
      JOIN business_cases c ON c.id=cr.case_id
      WHERE scr.student_id=? AND c.lifecycle_status='published' AND cr.id=(
        SELECT MAX(cr2.id) FROM student_case_recommendations scr2 JOIN case_recommendations cr2 ON cr2.id=scr2.recommendation_id
        WHERE scr2.student_id=scr.student_id AND cr2.case_id=c.id
      ) ORDER BY cr.created_at DESC,c.id DESC`, [student.id]);
    if (currentCaseId && !rows.some(row => Number(row.id) === currentCaseId)) {
      const [[currentCase]] = await pool.execute(
        "SELECT c.*,NULL reason,'all' target_level,NULL recommended_at FROM business_cases c WHERE c.id=? AND c.lifecycle_status='published' LIMIT 1",
        [currentCaseId],
      );
      if (currentCase) rows.unshift(currentCase);
    }
    const cases = [];
    for (const row of rows) cases.push({ ...(await formatCase(pool,row)), recommendationReason:row.reason, targetLevel:row.target_level, selected:Number(row.id) === currentCaseId, recommendedAt:row.recommended_at });
    cases.sort((left, right) => Number(Boolean(right.selected)) - Number(Boolean(left.selected)));
    return { cases, selectedCaseId: currentCaseId };
  }

  async function recommendCase(teacher,caseId,input) {
    const targetLevel=["all","foundation","growth","advanced"].includes(input?.targetLevel)?input.targetLevel:"all";
    const [[row]]=await pool.execute("SELECT id,dispute_title,lifecycle_status FROM business_cases WHERE id=?",[caseId]);
    if(!row)throw new CaseWorkspaceError(404,"业务案例不存在");
    if(row.lifecycle_status!=="published")throw new CaseWorkspaceError(409,"请先发布案例，再推荐给学生练习");
    const reason=String(input?.reason||"结合当前能力画像进行案例迁移练习。 ").trim().slice(0,500);
    await pool.execute("INSERT INTO case_recommendations (case_id,teacher_id,target_level,reason) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE reason=VALUES(reason),created_at=NOW()",[caseId,teacher.id,targetLevel,reason]);
    const [[rec]]=await pool.execute("SELECT id FROM case_recommendations WHERE case_id=? AND teacher_id=? AND target_level=?",[caseId,teacher.id,targetLevel]);
    const params=[rec.id,teacher.class_name];
    let levelSql="";
    if(targetLevel!=="all"){levelSql=" AND lp.diagnostic_level=?";params.push(targetLevel)}
    const [assigned]=await pool.execute(`INSERT IGNORE INTO student_case_recommendations (recommendation_id,student_id)
      SELECT ?,u.id FROM users u LEFT JOIN learning_progress lp ON lp.user_id=u.id AND lp.unit_code='UNIT-04'
      WHERE u.role='student' AND u.class_name=?${levelSql}`,params);
    await pool.execute("INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,?,?,?)",[teacher.id,"case_recommended",`按${targetLevel}层推荐案例《${row.dispute_title}》`,JSON.stringify({caseId,targetLevel,assignedCount:assigned.affectedRows})]);
    return {message:`案例已按层推荐，新增覆盖 ${assigned.affectedRows} 名学生`,assignedCount:assigned.affectedRows,targetLevel};
  }

  async function claimBadge(student, badgeCode) {
    const catalog = { "risk-scout": ["风险侦察员", "发现专业判断的风险边界入口", "◎"] };
    if (!catalog[badgeCode]) throw new CaseWorkspaceError(404, "徽章不存在");
    const badge = catalog[badgeCode];
    const [result] = await pool.execute("INSERT IGNORE INTO student_badges (student_id,badge_code,badge_name,badge_description) VALUES (?,?,?,?)", [student.id, badgeCode, badge[0], badge[1]]);
    await pool.execute("UPDATE learning_progress SET progress_percent=GREATEST(progress_percent,12),completed_stages=GREATEST(completed_stages,1) WHERE user_id=? AND unit_code='UNIT-04'",[student.id]);
    return { newlyEarned: result.affectedRows > 0, badge: { code: badgeCode, name: badge[0], description: badge[1], symbol: badge[2] }, message: result.affectedRows ? `获得新徽章：${badge[0]}` : `${badge[0]}已在成长画像中` };
  }

  return { listCases, createManualCase, updateCase, generateHotCase, reviewCase, publishCase, getStudentCase, listStudentCases, recommendCase, claimBadge };
}
