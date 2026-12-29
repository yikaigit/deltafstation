/* 统一请求层：fetch 封装 + 全局 loading 计数（顶部进度条） */
import type { ApiEnvelope } from './types';

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

let pending = 0;
const listeners = new Set<(n: number) => void>();

function emit() {
  listeners.forEach((fn) => fn(pending));
}

export function subscribeLoading(fn: (n: number) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getPending(): number {
  return pending;
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  pending += 1;
  emit();
  try {
    let res: Response;
    try {
      res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
      });
    } catch {
      throw new ApiError('无法连接服务，请确认后端已启动', 'network_error', 0);
    }
    let payload: ApiEnvelope<T>;
    try {
      payload = (await res.json()) as ApiEnvelope<T>;
    } catch {
      throw new ApiError(`接口返回异常（HTTP ${res.status}）`, 'bad_response', res.status);
    }
    if (!res.ok || payload.ok === false) {
      const message = payload.error?.message || `HTTP ${res.status}`;
      throw new ApiError(message, payload.error?.code || 'http_error', res.status);
    }
    return payload.data;
  } finally {
    pending -= 1;
    emit();
  }
}

export function get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  let query = '';
  if (params) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '') search.set(key, String(value));
    });
    const text = search.toString();
    if (text) query = `?${text}`;
  }
  return request<T>(path + query);
}

export function post<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
}

export function del<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' });
}
