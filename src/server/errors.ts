export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}
export const badRequest = (m: string, fields?: Record<string, string>) => new AppError(400, "BAD_REQUEST", m, fields);
export const unauthorized = (m = "Authentication required") => new AppError(401, "UNAUTHORIZED", m);
export const forbidden = (m = "You do not have permission to do that") => new AppError(403, "FORBIDDEN", m);
// Used instead of 403 for resources a user may not know exist (prevents ID probing / IDOR oracle).
export const notFound = (m = "Not found") => new AppError(404, "NOT_FOUND", m);
export const conflict = (m: string) => new AppError(409, "CONFLICT", m);
export const tooMany = (m = "Too many requests. Please try again later.") => new AppError(429, "RATE_LIMITED", m);
