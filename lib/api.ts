export type ApiError = { code: string; message: string; details?: unknown };

export class ApiFailure extends Error {
  code: string;
  status: number;
  constructor(status: number, error: ApiError) {
    super(error.message || "Something went wrong.");
    this.code = error.code;
    this.status = status;
  }
}

async function parse(res: Response) {
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    throw new ApiFailure(res.status, body || { code: "error", message: "Request failed." });
  }
  return body;
}

// The backend can be hosted behind a catch-all rewrite that collapses the path;
// sending the real API path in a header lets it route there too.
const pathHeader = (path: string) => ({ "x-pp-path": `/api/v1${path}` });

export const api = {
  get: (path: string) =>
    fetch(`/api/v1${path}`, { credentials: "include", cache: "no-store", headers: pathHeader(path) }).then(parse),
  post: (path: string, body?: unknown) =>
    fetch(`/api/v1${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", ...pathHeader(path) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(parse),
  patch: (path: string, body?: unknown) =>
    fetch(`/api/v1${path}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json", ...pathHeader(path) },
      body: JSON.stringify(body ?? {}),
    }).then(parse),
  del: (path: string) =>
    fetch(`/api/v1${path}`, { method: "DELETE", credentials: "include", headers: pathHeader(path) }).then(parse),
  upload: (path: string, form: FormData) =>
    fetch(`/api/v1${path}`, { method: "POST", credentials: "include", body: form, headers: pathHeader(path) }).then(parse),
};
