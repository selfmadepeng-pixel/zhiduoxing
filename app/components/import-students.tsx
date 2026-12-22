"use client";

import { useRef, useState } from "react";
import * as XLSX from "xlsx";
import { useTeacherContext } from "../teacher-context";

export function ImportStudents({ notify }: { notify: (text: string) => void }) {
  const teacherContext = useTeacherContext();
  const classOptions = (teacherContext?.classes || []).map(item => item.name);
  const scopeClass = teacherContext?.scope.className || "";
  const [mode,setMode]=useState<"direct"|"batch">("direct");
  const [single,setSingle]=useState({studentNo:"",name:"",className:""});
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Array<{ studentNo: string; name: string; className: string }>>([]);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [result, setResult] = useState<{ insertedCount: number; skippedCount: number; inserted: Array<{ studentNo: string; name: string; className: string }>; skipped: Array<{ studentNo: string; name: string; reason: string }>; message: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const handleFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer);
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      const parsed = data.map(row => ({
        studentNo: String(row["学号"] ?? row["studentNo"] ?? "").trim(),
        name: String(row["姓名"] ?? row["name"] ?? "").trim(),
        className: String(row["班级"] ?? row["className"] ?? "").trim(),
      })).filter(r => r.studentNo && r.name);
      setRows(parsed);
      setFileName(file.name);
      setFileSize(`${(file.size / 1024).toFixed(1)} KB`);
      setResult(null);
      if (!parsed.length) notify("未从表格中识别到「学号 / 姓名」列，请检查表头或下载模板");
      else notify(`已解析 ${parsed.length} 名学生`);
    } catch (cause) {
      setRows([]); setFileName(""); setFileSize("");
      notify("Excel 解析失败，请确认文件为 .xlsx 格式");
    }
  };
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  };
  const downloadTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([
      { "学号": "20260101", "姓名": "示例学生一", "班级": "工程管理 2401 班" },
      { "学号": "20260102", "姓名": "示例学生二", "班级": "工程管理 2401 班" },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "学生导入");
    XLSX.writeFile(wb, "学生导入模板.xlsx");
  };
  const submitImport = async () => {
    if (!rows.length || busy) return;
    setBusy(true);
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const response = await fetch("/api/teacher/students/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${token || ""}`, "Content-Type": "application/json" },
        body: JSON.stringify({ students: rows }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "导入失败");
      setResult(payload);
      notify(payload.message);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "导入失败");
    } finally {
      setBusy(false);
    }
  };
  const submitSingle=async()=>{const targetClass=single.className||scopeClass;if(!single.studentNo.trim()||!single.name.trim()){notify("请填写学号和姓名");return}if(!targetClass){notify("请选择班级");return}setBusy(true);try{const token=window.sessionStorage.getItem("qisi_session");const response=await fetch("/api/teacher/students/import",{method:"POST",headers:{Authorization:`Bearer ${token||""}`,"Content-Type":"application/json"},body:JSON.stringify({students:[{...single,className:targetClass}]})});const payload=await response.json();if(!response.ok)throw new Error(payload.message||"添加失败");setResult(payload);if(payload.insertedCount){setSingle({studentNo:"",name:"",className:single.className});notify("学生已添加，可继续录入下一位")}else notify(payload.message)}catch(error){notify(error instanceof Error?error.message:"添加失败")}finally{setBusy(false)}};
  const downloadErrorReport = () => {
    if (!result?.skipped?.length) return;
    const ws = XLSX.utils.json_to_sheet(result.skipped.map(item => ({ "学号": item.studentNo, "姓名": item.name, "原因": item.reason })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "跳过名单");
    XLSX.writeFile(wb, "导入跳过名单.xlsx");
  };
  const clearFile = () => { setRows([]); setFileName(""); setFileSize(""); setResult(null); };
  return (
    <div className={`page-stack import-students-page mode-${mode}`}>
      <div className="page-title"><div><span className="section-kicker">STUDENT ROSTER · 学生管理</span><h1>添加学生</h1><p>直接录入单个学生，或用 Excel 一次导入整班名单。</p></div></div>
      <nav className="student-add-tabs"><button className={mode==="direct"?"active":""} onClick={()=>setMode("direct")}>直接添加</button><button className={mode==="batch"?"active":""} onClick={()=>setMode("batch")}>Excel 批量导入</button></nav>
      {mode==="direct"&&<section className="student-direct-add"><header><div><span className="section-kicker">ONE STUDENT · 单条模式</span><h2>学号、姓名、班级</h2></div><small>复用批量导入的去重与默认账号规则</small></header><div><label><span>学号 *</span><input value={single.studentNo} onChange={event=>setSingle({...single,studentNo:event.target.value})} placeholder="作为登录账号"/></label><label><span>姓名 *</span><input value={single.name} onChange={event=>setSingle({...single,name:event.target.value})} placeholder="学生真实姓名"/></label><label><span>班级 *</span><select value={single.className||scopeClass} onChange={event=>setSingle({...single,className:event.target.value})}>{scopeClass?null:<option value="">选择班级</option>}{classOptions.map(name=><option key={name} value={name}>{name}</option>)}</select></label><button className="primary-button" disabled={busy} onClick={()=>void submitSingle()}>{busy?"正在添加…":"添加学生"}</button></div><p>初始密码统一为 123456，学生登录后可自行修改；重复学号不会创建第二个账号。</p></section>}

      <section className="import-rules">
        <div className="import-rules-icon">i</div>
        <div className="import-rules-body"><strong>数据格式要求</strong><ul><li><b>学号</b>：必填，作为登录账号</li><li><b>姓名</b>：必填</li><li><b>班级</b>：可选，留空则自动归入你当前班级；须为你名下班级</li><li><b>初始密码</b>：统一为 123456（表格含「密码」列时按列值设置）</li></ul></div>
        <button type="button" className="import-template-btn" onClick={downloadTemplate}>下载导入模板 .xlsx</button>
      </section>

      <section className={`import-dropzone ${dragOver ? "dragging" : ""} ${fileName ? "has-file" : ""}`}
        onDragOver={event => { event.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
      >
        <input ref={inputRef} type="file" accept=".xlsx,.xls" className="import-file-input" onChange={event => { const file = event.target.files?.[0]; if (file) void handleFile(file); }} />
        {fileName ? (<>
          <div className="import-file-icon">📄</div>
          <div className="import-file-name">{fileName}</div>
          <div className="import-file-meta">{fileSize} · {rows.length} 名学生已解析</div>
          <button type="button" className="import-file-remove" onClick={event => { event.stopPropagation(); clearFile(); }} aria-label="移除文件">✕</button>
        </>) : (
          <div className="import-dropzone-icon">↑</div>
        )}
        {!fileName && <div className="import-dropzone-text"><strong>点击上传或将文件拖拽到此处</strong><span>支持 .xlsx 格式</span></div>}
      </section>

      {rows.length > 0 && (
        <section className="import-table-wrap">
          <header><h2>预览（{rows.length} 名学生）</h2><button type="button" className="primary-button" disabled={busy} onClick={submitImport}>{busy ? "导入中…" : `确认导入 ${rows.length} 名学生`}</button></header>
          <div className="import-table"><table><thead><tr><th>学号</th><th>姓名</th><th>班级</th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td>{r.studentNo}</td><td>{r.name}</td><td>{r.className || "（默认班级）"}</td></tr>)}</tbody></table></div>
        </section>
      )}

      {result && (
        <section className="import-result-summary">
          <div className="import-result-message">{result.message}</div>
          {result.skipped.length > 0 && <button type="button" className="import-more" onClick={downloadErrorReport}>下载跳过名单 .xlsx</button>}
        </section>
      )}
    </div>
  );
}
