"use client";

import { useState } from "react";

import type { AuthUser } from "../types";
import { TeacherDiagnostics } from "./diagnostics";
import { TeacherQuestionBank } from "./question-bank";
import { TeacherPostclassExercises } from "./postclass-exercises";
import { TeacherResourceCenter } from "./resource-center";
import { TeacherCases } from "./teacher-cases";

type ContentTab = "cases" | "questions" | "diagnostics" | "postclass" | "resources";

const contentTabs = [
  { id: "cases", label: "案例", detail: "案例版本与证据" },
  { id: "questions", label: "题目生成", detail: "通用题库 · 统一审核" },
  { id: "diagnostics", label: "诊断组卷", detail: "3—5 道快速诊断" },
  { id: "postclass", label: "课后习题", detail: "多题型深入练习" },
  { id: "resources", label: "学习资源", detail: "按用途维护资源" },
] as const;

export function TeacherContentCenter({ notify, user }: { notify: (text: string) => void; user: AuthUser }) {
  const [activeTab, setActiveTab] = useState<ContentTab>("cases");

  return (
    <div className="teacher-content-center">
      <header className="teacher-content-heading">
        <div>
          <span>CONTENT ASSETS · 内容中心</span>
          <h1>先维护可复用内容，再放进教学实例。</h1>
          <p>案例不按学生层级拆分；题目和资源通过难度、用途及知识点适配学生。</p>
        </div>
      </header>

      <nav className="teacher-content-tabs" aria-label="内容中心分类">
        {contentTabs.map(tab => (
          <button key={tab.id} type="button" className={activeTab === tab.id ? "active" : ""} onClick={() => setActiveTab(tab.id)}>
            <strong>{tab.label}</strong><small>{tab.detail}</small>
          </button>
        ))}
      </nav>

      <section className="teacher-content-body">
        {activeTab === "cases" && <TeacherCases notify={notify} />}
        {activeTab === "questions" && <TeacherQuestionBank notify={notify} />}
        {activeTab === "diagnostics" && <TeacherDiagnostics notify={notify} />}
        {activeTab === "postclass" && <TeacherPostclassExercises notify={notify} />}
        {activeTab === "resources" && <TeacherResourceCenter notify={notify} user={user} />}
      </section>
    </div>
  );
}
