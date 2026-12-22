import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
function load(file, dependency) {
  const source = readFileSync(file, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const moduleShim = { exports: {} };
  vm.runInNewContext(output, { module: moduleShim, exports: moduleShim.exports, require: id => id === "../navigation" ? dependency : require(id) });
  return moduleShim.exports;
}
const navigation = load("app/navigation.ts");
const { PrimaryNavigation, LearningTools } = load("app/components/primary-navigation.tsx", navigation);
const css = readFileSync("app/globals.css", "utf8").replace('@import "tailwindcss";', "");
const escape = text => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const samples = [];
for (const width of [390, 768, 1440]) for (const role of ["student", "teacher"]) {
  const id = `${role}-${width}`;
  const nav = renderToStaticMarkup(React.createElement(PrimaryNavigation, { role, view: role === "student" ? "path" : "runs", go() {}, onHelp() {} }));
  const tools = role === "student" ? renderToStaticMarkup(React.createElement(LearningTools, { view: "path", go() {} })) : '<section class="teacher-context-bar"><label>班级 <select><option>工程管理一班 · 2026–2027</option></select></label><label>轮次 <select><option>合同研判 · 当前轮次</option></select></label></section>';
  const body = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><main class="app-shell learning-shell role-${role}"><section class="workspace">${nav}${tools}</section></main><script>window.onload=()=>{const bad=[...document.querySelectorAll('button,select')].filter(el=>{const r=el.getBoundingClientRect();return r.left<0||r.right>innerWidth+1});parent.postMessage({id:'${id}',result:document.documentElement.scrollWidth<=innerWidth&&bad.length===0?'通过：无横向溢出，全部操作可见':'未通过：存在溢出'},'*')};</script></html>`;
  samples.push(`<section><h2>${role === "student" ? "学生" : "教师"} · ${width}px</h2><p id="${id}">等待浏览器测量</p><iframe title="${id}" style="width:${width}px;height:260px;border:1px solid #bbcbd6" srcdoc="${escape(body)}"></iframe></section>`);
}
mkdirSync("output/navigation-preview", { recursive: true });
writeFileSync("output/navigation-preview/index.html", `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>师生导航布局验证</title><style>body{font:15px 'Microsoft YaHei',sans-serif;padding:24px;background:#e7eef2;color:#102f46}h2{margin-bottom:6px}section{margin-bottom:28px}</style><h1>师生顶部导航 · 布局验证</h1><p>使用实际组件与样式渲染；仅验证导航布局，不代表业务联调完成。</p>${samples.join("")}<script>addEventListener('message',e=>{const row=document.getElementById(e.data?.id);if(row)row.textContent=e.data.result})</script></html>`);
console.log("output/navigation-preview/index.html");
