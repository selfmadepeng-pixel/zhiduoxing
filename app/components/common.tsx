"use client";

import { useEffect, useRef } from "react";

export function ProgressRing({ value, size = 112 }: { value: number; size?: number }) {
  return (
    <div className="progress-ring" style={{ width: size, height: size, background: `conic-gradient(var(--orange) ${value * 3.6}deg, #e8e5dc 0deg)` }}>
      <div className="progress-ring__inner"><strong>{value}%</strong><span>课程进度</span></div>
    </div>
  );
}

export function RadarChart({ values }: { values: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const size = 280;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const cx = 140, cy = 140, r = 88, axes = values.length;
    const point = (i: number, ratio: number) => {
      const a = -Math.PI / 2 + (Math.PI * 2 * i) / axes;
      return [cx + Math.cos(a) * r * ratio, cy + Math.sin(a) * r * ratio];
    };
    ctx.clearRect(0, 0, size, size);
    for (let level = 1; level <= 4; level++) {
      ctx.beginPath();
      for (let i = 0; i < axes; i++) {
        const [x, y] = point(i, level / 4);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath(); ctx.strokeStyle = "#d9d7cf"; ctx.lineWidth = 1; ctx.stroke();
    }
    for (let i = 0; i < axes; i++) {
      const [x, y] = point(i, 1); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.strokeStyle = "#dedbd3"; ctx.stroke();
    }
    ctx.beginPath();
    values.forEach((v, i) => { const [x, y] = point(i, v / 100); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath(); ctx.fillStyle = "rgba(44, 92, 255, .16)"; ctx.strokeStyle = "#2c5cff"; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
    values.forEach((v, i) => { const [x, y] = point(i, v / 100); ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = "#f16922"; ctx.fill(); });
  }, [values]);
  return <canvas ref={canvasRef} aria-label="能力雷达图" />;
}

export function MascotAvatar({ size = 42, className = "" }: { size?: number; className?: string }) {
  return (
    <svg className={`mascot-avatar ${className}`} width={size} height={size} viewBox="46 16 148 144" aria-hidden="true">
      <rect x="50" y="98" width="16" height="24" rx="8" fill="#ffd3b0" stroke="#13243f" strokeWidth="3" />
      <rect x="174" y="98" width="16" height="24" rx="8" fill="#ffd3b0" stroke="#13243f" strokeWidth="3" />
      <rect x="62" y="46" width="116" height="106" rx="48" fill="#ffdec3" stroke="#13243f" strokeWidth="3" />
      <path d="M58 106C52 38 86 22 120 22C154 22 188 38 182 106C176 88 168 79 158 76C157 88 150 93 143 93C142 80 135 73 128 73C122 86 111 90 101 88C99 78 92 73 86 75C76 82 66 92 62 106Z" fill="#152741" stroke="#13243f" strokeWidth="3" strokeLinejoin="round" />
      <ellipse cx="94" cy="116" rx="8.2" ry="10.5" fill="#17233c" />
      <ellipse cx="146" cy="116" rx="8.2" ry="10.5" fill="#17233c" />
      <circle cx="91.4" cy="112.4" r="2.6" fill="#fff" />
      <circle cx="143.4" cy="112.4" r="2.6" fill="#fff" />
      <path d="M106 135Q120 146 134 135" fill="none" stroke="#b85c54" strokeWidth="3.4" strokeLinecap="round" />
      <ellipse cx="80" cy="130" rx="7.5" ry="4.6" fill="#ff9d8a" opacity=".5" />
      <ellipse cx="160" cy="130" rx="7.5" ry="4.6" fill="#ff9d8a" opacity=".5" />
    </svg>
  );
}

export function BadgeCelebration({ badge, onClose }: { badge: { name: string; description: string; symbol: string }; onClose: () => void }) {
  return <div className="badge-celebration" role="dialog" aria-modal="true" aria-label={`获得徽章：${badge.name}`}><div className="badge-confetti"><i /><i /><i /><i /><i /><i /></div><article><button className="badge-close" onClick={onClose} aria-label="关闭">×</button><span className="badge-kicker">ACHIEVEMENT UNLOCKED</span><div className="badge-medal"><i>{badge.symbol}</i><b>UNIT 04</b></div><h2>获得新徽章</h2><h3>{badge.name}</h3><p>{badge.description}</p><button className="primary-button" onClick={onClose}>收入成长画像</button></article></div>;
}

export function TeacherDataState({ loading, error, retry }: { loading: boolean; error: string; retry: () => void }) {
  const noTeachingRun = Boolean(error && /教学实例|教学轮次/.test(error));
  if (noTeachingRun) {
    return <div className="teacher-data-state teacher-data-empty"><span>○</span><h2>该班级暂无教学轮次</h2><p>请先在「备课与发布」中为本班发布教学包，创建教学轮次之后，这里才会出现对应的学情数据。</p></div>;
  }
  return <div className={`teacher-data-state ${error ? "error" : ""}`}><span>{error ? "!" : "↻"}</span><h2>{error ? "教师数据暂时无法加载" : "正在汇总课堂数据"}</h2><p>{error || "正在连接后端，请稍候…"}</p>{error && <button className="primary-button" onClick={retry}>重新加载</button>}{loading && !error && <i />}</div>;
}
