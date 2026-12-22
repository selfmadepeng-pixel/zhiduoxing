export function createResourceEffectService(pool, teachingRunWorkspace = null) {
  async function getDeliveryStats(teacher, className) {
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher) : null;
    const managedClasses = className ? [className] : (teacher.managedClasses || [teacher.class_name]);
    const [result] = await pool.query(
      `SELECT rd.status, COUNT(*) as count
       FROM resource_deliveries rd
       JOIN users u ON u.id=rd.student_id
       WHERE u.class_name = ANY(?) ${teachingRun ? "AND rd.student_learning_run_id IN (SELECT id FROM student_learning_runs WHERE teaching_run_id=?)" : "AND rd.student_learning_run_id IS NULL"}
       GROUP BY rd.status`,
      teachingRun ? [managedClasses, teachingRun.id] : [managedClasses],
    );
    const stats = { assigned: 0, learning: 0, practice_failed: 0, transfer_pending: 0, remediation: 0, completed: 0, escalated: 0, expired: 0, cancelled: 0 };
    for (const row of result) { stats[row.status] = parseInt(row.count); }

    const [packages] = await pool.query(
      `SELECT rp.id, rp.title, rp.package_code, rp.diagnostic_level,
              COUNT(rd.id) as total_deliveries,
              COUNT(CASE WHEN rd.status='completed' THEN 1 END) as completed_count,
              COUNT(CASE WHEN rd.status='escalated' THEN 1 END) as escalated_count,
              AVG(CASE WHEN rd.status='completed' THEN lp.score ELSE NULL END) as avg_practice_score,
              AVG(e.evidence_score) as avg_evidence_score
       FROM resource_packages rp
       LEFT JOIN resource_deliveries rd ON rd.package_id=rp.id ${teachingRun ? "AND rd.student_learning_run_id IN (SELECT id FROM student_learning_runs WHERE teaching_run_id=?)" : "AND rd.student_learning_run_id IS NULL"}
       LEFT JOIN users u ON u.id=rd.student_id
       LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
       LEFT JOIN resource_capability_evidence e ON e.delivery_id=rd.id
       WHERE rd.id IS NULL OR u.class_name = ANY(?)
       GROUP BY rp.id, rp.title, rp.package_code, rp.diagnostic_level
       ORDER BY rp.id`,
      teachingRun ? [teachingRun.id, managedClasses] : [managedClasses],
    );

    const [escalations] = await pool.query(
      `SELECT rd.id AS delivery_id, rp.title AS package_title, rp.package_code,
              u.real_name AS student_name, u.username AS student_no, u.class_name,
              lp.score AS practice_score, lp.attempts,
              rd.status, rd.assigned_at
       FROM resource_deliveries rd
       JOIN resource_packages rp ON rp.id=rd.package_id
       JOIN users u ON u.id=rd.student_id
       LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
       WHERE rd.status='escalated' AND u.class_name = ANY(?) ${teachingRun ? "AND rd.student_learning_run_id IN (SELECT id FROM student_learning_runs WHERE teaching_run_id=?)" : "AND rd.student_learning_run_id IS NULL"}
       ORDER BY rd.assigned_at DESC`,
      teachingRun ? [managedClasses, teachingRun.id] : [managedClasses],
    );

    return {
      summary: {
        total: Object.values(stats).reduce((a, b) => a + b, 0),
        ...stats,
        completionRate: stats.assigned + stats.learning + stats.practice_failed + stats.transfer_pending + stats.remediation + stats.completed + stats.escalated > 0
          ? Math.round(stats.completed / (stats.assigned + stats.learning + stats.practice_failed + stats.transfer_pending + stats.remediation + stats.completed + stats.escalated) * 100)
          : 0,
        escalationCount: stats.escalated,
      },
      packages: packages.map(p => ({
        ...p,
        total_deliveries: parseInt(p.total_deliveries),
        completed_count: parseInt(p.completed_count),
        escalated_count: parseInt(p.escalated_count),
        avg_practice_score: p.avg_practice_score ? Math.round(parseFloat(p.avg_practice_score)) : null,
        avg_evidence_score: p.avg_evidence_score ? Math.round(parseFloat(p.avg_evidence_score)) : null,
      })),
      escalations: escalations,
    };
  }

  return { getDeliveryStats };
}
