"use client";

import { useState } from "react";

import type { AuthUser } from "../types";

export function SettingsPanel({ user, onUpdated, notify }: { user: AuthUser; onUpdated: () => void; notify: (text: string) => void }) {
  const isTeacher = user.role === "teacher";
  const [activeSettings, setActiveSettings] = useState<"profile" | "classes" | "security">("profile");
  const managedClasses = user.managedClasses || [];
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showOldPwd, setShowOldPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);

  const pwdStrength = (() => {
    if (!newPassword) return { level: 0, label: "", color: "#e3e5e8", width: "0%" };
    let s = 0;
    if (newPassword.length >= 6) s++;
    if (newPassword.length >= 10) s++;
    if (/[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword)) s++;
    if (/\d/.test(newPassword) && /[^a-zA-Z\d]/.test(newPassword)) s++;
    if (s <= 1) return { level: 1, label: "弱", color: "#e5484d", width: "25%" };
    if (s === 2) return { level: 2, label: "中", color: "#f59e0b", width: "50%" };
    if (s === 3) return { level: 3, label: "较强", color: "#3b82f6", width: "75%" };
    return { level: 4, label: "强", color: "#24b47e", width: "100%" };
  })();

  const pwdMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const canSubmitPwd = oldPassword && newPassword.length >= 6 && confirmPassword && !pwdMismatch && !savingPwd;

  const submitPwd = async () => {
    if (!canSubmitPwd) return;
    setSavingPwd(true);
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const res = await fetch("/api/auth/update-profile", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "修改失败");
      await onUpdated();
      setShowPwdModal(false);
      setOldPassword(""); setNewPassword(""); setConfirmPassword("");
      notify("密码修改成功");
    } catch (e) { notify(e instanceof Error ? e.message : "修改失败"); }
    finally { setSavingPwd(false); }
  };

  const courseName = "工程招标与合同管理实务";

  return (
    <div className="settings-page">
      <section className="settings-hero" aria-label="当前身份">
        <div className="settings-hero-left">
          <div className="settings-hero-avatar">{user.realName.charAt(0)}</div>
          <div className="settings-hero-info">
            <span className="settings-hero-tag">{isTeacher ? "教师账号" : "学生账号"}</span>
            <h2>{user.realName}</h2>
          </div>
        </div>
        <div className="settings-hero-status">
          <span className="settings-breath-dot" />
          <span>账号状态正常</span>
        </div>
      </section>

      <section className="settings-unified-panel">
        <nav className="settings-side-nav" aria-label="设置分类" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeSettings === "profile"}
            className={activeSettings === "profile" ? "is-active" : ""}
            onClick={() => setActiveSettings("profile")}
          >
            <span>个人资料</span>
            {activeSettings === "profile" && <span className="settings-nav-arrow" aria-hidden="true">›</span>}
          </button>
          {isTeacher && <button
            type="button"
            role="tab"
            aria-selected={activeSettings === "classes"}
            className={activeSettings === "classes" ? "is-active" : ""}
            onClick={() => setActiveSettings("classes")}
          >
            <span>授课班级</span>
            {activeSettings === "classes" && <span className="settings-nav-arrow" aria-hidden="true">›</span>}
          </button>}
          <button
            type="button"
            role="tab"
            aria-selected={activeSettings === "security"}
            className={activeSettings === "security" ? "is-active" : ""}
            onClick={() => setActiveSettings("security")}
          >
            <span>账户安全</span>
            {activeSettings === "security" && <span className="settings-nav-arrow" aria-hidden="true">›</span>}
          </button>
          <p className="settings-nav-footer">数据来源于学籍系统</p>
        </nav>

        <div className="settings-main-content">
          {activeSettings === "profile" && (
            <div role="tabpanel" className="settings-tab-content">
              <header className="settings-tab-head">
                <h3>基本资料</h3>
                <span className="settings-lock-badge"><span aria-hidden="true">🔒</span> 系统锁定</span>
              </header>
              <div className="settings-meta-grid">
                <div className="settings-meta-card">
                  <span className="settings-meta-label">姓名</span>
                  <strong className="settings-meta-value">{user.realName}</strong>
                </div>
                <div className="settings-meta-card">
                  <span className="settings-meta-label">{isTeacher ? "工号" : "学号"}</span>
                  <strong className="settings-meta-value">{user.studentNo || user.username}</strong>
                </div>
                <div className="settings-meta-card">
                  <span className="settings-meta-label">账号角色</span>
                  <strong className="settings-meta-value">{isTeacher ? "教师" : "学生"}</strong>
                </div>
                <div className="settings-meta-card">
                  <span className="settings-meta-label">{isTeacher ? "授课班级" : "所在班级"}</span>
                  <strong className="settings-meta-value">{isTeacher ? (managedClasses.join("、") || "未设置") : (user.className || "未设置")}</strong>
                </div>
                <div className="settings-meta-card">
                  <span className="settings-meta-label">当前课程</span>
                  <strong className="settings-meta-value">{courseName}</strong>
                </div>
              </div>
              <div className="settings-info-box">
                <span className="settings-info-icon" aria-hidden="true">i</span>
                <div className="settings-info-text">
                  <p>身份信息由学校账号系统提供，如姓名、工号或学号有误，请联系课程管理员统一修正。</p>
                  <a href="mailto:admin@zhiduoxing.edu" className="settings-contact-link">联系课程管理员</a>
                </div>
              </div>
            </div>
          )}

          {activeSettings === "classes" && (
            <div role="tabpanel" className="settings-tab-content">
              <header className="settings-tab-head">
                <h3>{isTeacher ? "授课班级" : "所在班级"}</h3>
                {isTeacher && <span className="settings-lock-badge"><span aria-hidden="true">🔒</span> 管理员设置</span>}
              </header>
              {isTeacher && (
                <>
                  <div className="settings-class-summary">
                    <span>当前共负责</span><strong>{managedClasses.length}</strong><span>个班级</span>
                  </div>
                  <div className="settings-class-list">
                    {managedClasses.map(cls => (
                      <span key={cls} className="settings-class-tag">
                        <span>{cls}</span>
                      </span>
                    ))}
                    {!managedClasses.length && (
                      <div className="settings-empty-state">
                        <strong>暂未分配负责班级</strong>
                        <p>请联系管理员分配负责班级，分配后才能查看对应学生信息。</p>
                      </div>
                    )}
                  </div>
                  <div className="settings-info-box">
                    <span className="settings-info-icon" aria-hidden="true">i</span>
                    <div className="settings-info-text"><p>负责班级由管理员统一设置。教师端只能查看已分配班级的学生、学习进度、作答和成果。</p></div>
                  </div>
                </>
              )}
            </div>
          )}

          {activeSettings === "security" && (
            <div role="tabpanel" className="settings-tab-content">
              <header className="settings-tab-head">
                <h3>账户安全</h3>
              </header>
              <div className="settings-security-summary">
                <span className="settings-shield" aria-hidden="true">✓</span>
                <div><strong>账号保护正常</strong><p>登录密码已启用，当前账号可以正常使用。</p></div>
              </div>
              <div className="settings-security-list">
                <div>
                  <div><strong>登录密码</strong><p>建议使用至少 6 位且不易被猜测的密码。</p></div>
                  <button type="button" className="settings-primary-action" onClick={() => setShowPwdModal(true)}>修改密码</button>
                </div>
                <div>
                  <div><strong>当前登录</strong><p>会话有效，退出账号后需要重新验证身份。</p></div>
                  <span className="settings-safe-label">安全</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {showPwdModal && (
        <div className="pc-modal-overlay" onClick={() => setShowPwdModal(false)}>
          <div className="pc-modal" role="dialog" aria-modal="true" aria-labelledby="password-modal-title" onClick={e => e.stopPropagation()}>
            <h3 id="password-modal-title">修改登录密码</h3>
            <p>请输入原密码验证身份，然后设置新密码</p>
            <div className="pc-modal-field">
              <label>原密码</label>
              <div className="pc-pwd-toggle">
                <input type={showOldPwd ? "text" : "password"} value={oldPassword} onChange={e => setOldPassword(e.target.value)} placeholder="请输入原密码" />
                <button type="button" onClick={() => setShowOldPwd(v => !v)}>{showOldPwd ? "隐藏" : "显示"}</button>
              </div>
            </div>
            <div className="pc-modal-field">
              <label>新密码</label>
              <div className="pc-pwd-toggle">
                <input type={showNewPwd ? "text" : "password"} value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="至少 6 位" />
                <button type="button" onClick={() => setShowNewPwd(v => !v)}>{showNewPwd ? "隐藏" : "显示"}</button>
              </div>
              {newPassword && (
                <div className="pc-strength">
                  <div className="pc-strength-bar"><span style={{ width: pwdStrength.width, background: pwdStrength.color }} /></div>
                  <span style={{ color: pwdStrength.color }}>{pwdStrength.label}</span>
                  <span style={{ color: "var(--text-dim)" }}>· 至少 6 位，建议包含字母、数字和符号</span>
                </div>
              )}
            </div>
            <div className="pc-modal-field">
              <label>确认新密码</label>
              <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="再次输入新密码" />
              {pwdMismatch && <div className="pc-modal-error">两次输入的密码不一致</div>}
            </div>
            <div className="pc-modal-actions">
              <button type="button" className="pc-cancel" onClick={() => setShowPwdModal(false)}>取消</button>
              <button type="button" className="pc-confirm" disabled={!canSubmitPwd} onClick={() => void submitPwd()}>{savingPwd ? "提交中…" : "确认修改"}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
