"use client";

import { useSessionContext } from "../hooks";
import type { AuthUser } from "../types";

export function AppHeader({ user, activeClassName }: { user: AuthUser; activeClassName?: string }) {
  const role = user.role;
  const { ctx } = useSessionContext(role === "student");
  const classLabel = activeClassName || (user.managedClasses?.length === 1
    ? user.managedClasses[0]
    : user.className);
  const studentRun = role === "student" ? ctx?.teachingRun : null;
  const termLabel = studentRun?.schoolYear && studentRun.schoolYear !== "legacy" ? studentRun.schoolYear : "当前学期";
  const docketClass = studentRun?.className || classLabel;
  const courseName = studentRun?.courseName || (role === "student" ? "等待教师发布课程" : "工程招标与合同管理实务");
  const projectName = studentRun?.projectName || (role === "student" ? "尚无当前课程项目" : "课程教学工作台");
  const activityName = studentRun?.activityName;
  return (
    <header className="topbar">
      <div className="topbar__docket">
        <span className="eyebrow">{termLabel} · {docketClass}</span>
        <div className="topbar__course">{courseName} <span>{projectName}{activityName ? ` · ${activityName}` : ""}</span></div>
        {role === "student" && <small className="topbar__sub">└─ 当前研判案例：{ctx?.activeCase?.title || "尚未选择案例"}</small>}
      </div>
    </header>
  );
}
