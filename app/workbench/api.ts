"use client";

/**
 * 统一请求层（需求文档 §16.1）
 * - 统一封装认证头、JSON 解析和错误转换
 * - 401：清理会话并返回登录页
 * - 403 / 404 / 409 分类错误，调用方可据此展示权限边界 / 资源缺失 / 状态冲突
 * - 支持 AbortSignal，页面卸载或切换上下文时取消无用请求
 */

export const SESSION_TOKEN_KEY = "qisi_session";

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }

  get isUnauthorized() { return this.status === 401; }
  get isForbidden() { return this.status === 403; }
  get isNotFound() { return this.status === 404; }
  get isConflict() { return this.status === 409; }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(SESSION_TOKEN_KEY);
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
}

function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  if (window.location.pathname !== "/login") {
    window.location.assign("/login");
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

const DEFAULT_MESSAGE: Record<number, string> = {
  400: "请求参数有误，请检查后重试",
  401: "登录状态已失效，请重新登录",
  403: "当前账号没有访问该数据的权限",
  404: "请求的内容不存在或尚未发布",
  409: "数据状态已变化，请刷新后重试",
  500: "服务暂时不可用，请稍后重试",
};

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal } = options;
  const token = getToken();

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      signal,
      headers: {
        Authorization: `Bearer ${token ?? ""}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "网络连接异常，请检查网络后重试");
  }

  if (response.status === 401) {
    clearSession();
    redirectToLogin();
    throw new ApiError(401, DEFAULT_MESSAGE[401]);
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // 非 JSON 响应，按状态码走统一错误
  }

  if (!response.ok) {
    const message =
      (payload as { message?: string } | null)?.message ??
      DEFAULT_MESSAGE[response.status] ??
      `请求失败（${response.status}）`;
    const code = (payload as { code?: string } | null)?.code;
    throw new ApiError(response.status, message, code);
  }

  return payload as T;
}

export const apiGet = <T>(path: string, signal?: AbortSignal) => apiFetch<T>(path, { signal });
export const apiPost = <T>(path: string, body?: unknown, signal?: AbortSignal) =>
  apiFetch<T>(path, { method: "POST", body, signal });
