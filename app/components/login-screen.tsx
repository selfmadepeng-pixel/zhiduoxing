"use client";

import { useState, type FormEvent } from "react";
import styles from "./login-screen.module.css";

type LoginScreenProps = {
  onLogin: (username: string, password: string) => Promise<void>;
  loading: boolean;
  error: string;
};

const features = [
  { digit: "01", title: "课前唤醒诊断", desc: "唤醒经验 + 诊断分层" },
  { digit: "02", title: "AI 质询伴学", desc: "动态问题链对话" },
  { digit: "03", title: "在线成果交付", desc: "投标文件提交" },
  { digit: "04", title: "教师干预看板", desc: "进度与精准干预" },
] as const;

const digits = ["零", "一", "两", "三", "四", "五", "六", "七", "八", "九"] as const;

function BrandMark() {
  return (
    <span className={styles.brandMark} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function UserIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24">
      <circle cx="12" cy="8.2" r="3.6" />
      <path d="M5.2 19.4c.9-3.4 3.6-5.1 6.8-5.1s5.9 1.7 6.8 5.1" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24">
      <rect x="5" y="10.5" width="14" height="9.5" rx="2.2" />
      <path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" />
      <path d="M12 14.4v2" />
    </svg>
  );
}

function EyeIcon({ visible }: { visible: boolean }) {
  if (visible) {
    return (
      <svg aria-hidden viewBox="0 0 24 24">
        <path d="M3.5 12S6.8 5.8 12 5.8 20.5 12 20.5 12 17.2 18.2 12 18.2 3.5 12 3.5 12Z" />
        <circle cx="12" cy="12" r="2.8" />
      </svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 24 24">
      <path d="M4 4.8 20 19.2" />
      <path d="M9.9 6.2A8.9 8.9 0 0 1 12 5.8c5.2 0 8.5 6.2 8.5 6.2a15.8 15.8 0 0 1-2.7 3.6M6.3 8.2A15 15 0 0 0 3.5 12s3.3 6.2 8.5 6.2c.9 0 1.7-.2 2.4-.5" />
      <path d="M9.7 9.9a2.8 2.8 0 0 0 3.9 4" />
    </svg>
  );
}

export function LoginScreen({ onLogin, loading, error }: LoginScreenProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void onLogin(username.trim(), password);
  };

  const busy = loading;

  return (
    <main className={styles.page}>
      <section className={styles.story}>
        <header className={styles.brand}>
          <BrandMark />
          <span>
            <strong>智多星</strong>
            <small>工程造价教学能力闭环系统</small>
          </span>
        </header>

        <div className={styles.storyContent}>
          <h1>
            教·学·评·育
            <em>四位一体全流程闭环</em>
          </h1>
          <p>
            以真实工程合同纠纷为主线，串联课前唤醒、课中研判、AI 质询与成果交付。
            学生一步一策完成造价任务，教师全程精准干预护航。
          </p>
          <div className={styles.features}>
            {features.map((item) => (
              <article key={item.digit}>
                <i aria-hidden="true">{item.digit}</i>
                <strong>{item.title}</strong>
                <small>{item.desc}</small>
              </article>
            ))}
          </div>
        </div>

        <footer className={styles.storyFooter}>
          <span>
            <i aria-hidden />
            课前唤醒 15 分钟完成
          </span>
          <small>SMART COMPANION · 2026</small>
        </footer>
      </section>

      <section className={styles.panel}>
        <span className={styles.slogan}>
          <i aria-hidden />
          智多星 · 让每一次学习被精准护航
        </span>

        <div className={styles.access}>
          <article className={styles.card}>
            <header className={styles.cardHeader}>
              <h2>欢迎进入智多星</h2>
              <p>使用学校分配的账号登录教学空间</p>
            </header>

            <form className={styles.form} onSubmit={handleLogin}>
                <label>
                  <span>账号</span>
                  <div className={styles.field}>
                    <UserIcon />
                    <input
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="请输入学号 / 工号"
                      autoComplete="username"
                      required
                      disabled={busy}
                    />
                  </div>
                </label>

                <label>
                  <span>密码</span>
                  <div className={styles.field}>
                    <LockIcon />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="请输入登录密码"
                      autoComplete="current-password"
                      required
                      disabled={busy}
                    />
                    <button
                      type="button"
                      className={styles.passwordToggle}
                      aria-label={showPassword ? "隐藏密码" : "显示密码"}
                      onClick={() => setShowPassword((prev) => !prev)}
                      disabled={busy}
                    >
                      <EyeIcon visible={showPassword} />
                    </button>
                  </div>
                </label>

                {error ? (
                  <div className={styles.error} role="alert">
                    <span aria-hidden>!</span>
                    <p>{error}</p>
                  </div>
                ) : null}

                <button type="submit" className={styles.submit} disabled={busy}>
                  {loading ? "正在登录…" : "进入学习空间"}
                  <b aria-hidden>→</b>
                </button>

                <p className={styles.switchMode}>新生账号由任课教师统一创建，请联系教师获取。</p>
              </form>

            <div className={styles.trust}>
              <span>
                <i aria-hidden />
                学校统一身份认证
              </span>
              <span>已保护 {digits[4]}0 余个教学班级的学习数据</span>
            </div>
          </article>

          <p className={styles.policy}>登录即代表同意《教学平台使用协议》与《隐私政策》</p>
        </div>

        <footer className={styles.panelFooter}>ENGINEERING COST EDUCATION</footer>
      </section>
    </main>
  );
}
