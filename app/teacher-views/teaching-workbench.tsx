import type { AuthUser, View } from "../types";
import { TeacherTeachingRuns } from "./teaching-runs";

export function TeacherTeachingWorkbench({
  notify,
  user,
  selectedClass,
  setSelectedClass,
  go,
}: {
  notify: (text: string) => void;
  user: AuthUser;
  selectedClass: string;
  setSelectedClass: (value: string) => void;
  go: (view: View) => void;
}) {
  return (
    <div className="teacher-workbench-shell">
      <header className="teacher-workbench-heading">
        <div>
          <span>TEACHING PACKAGE · 备课与发布</span>
          <h1>围绕一个案例，准备完整的一轮教学。</h1>
          <p>按教学包顺序完成设置；课堂运行和成果审核可从左侧进入。</p>
        </div>
        <strong>{selectedClass || user.className || "未选择班级"}</strong>
      </header>

      <section className="teacher-workbench-content">
        <TeacherTeachingRuns
          notify={notify}
          selectedClass={selectedClass}
          setSelectedClass={setSelectedClass}
          go={go}
        />
      </section>
    </div>
  );
}
