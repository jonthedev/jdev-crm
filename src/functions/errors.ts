/**
 * Typed error taxonomy for the server-function boundary (architect spec,
 * Stage 4). Every failure the UI can see is one of these codes — the UI
 * branches on `error.code`, never on parsed strings (AGENTS.md: errors are
 * observable, never swallowed).
 *
 * Envelope: every server function returns
 *   { ok: true, data: T }
 *   { ok: false, error: { code, message, issues?, details? } }
 * All envelope members are JSON-serializable (TanStack Start requirement).
 */

import { ZodError } from 'zod'

export type AppErrorCode =
  | 'validation' // input failed its zod schema — UI shows field issues
  | 'domain' // a domain/query rule refused the operation — UI shows the message
  | 'not_found' // the row does not exist
  | 'conflict' // unique/FK violation — e.g. deleting a row something depends on
  | 'internal' // unexpected — message is deliberately vague, details are logged

export interface ValidationIssue {
  path: string
  message: string
}

export class AppError extends Error {
  readonly code: AppErrorCode
  readonly details?: string

  constructor(code: AppErrorCode, message: string, details?: string) {
    super(message)
    this.code = code
    this.details = details
  }
}

export interface ErrorPayload {
  code: AppErrorCode
  message: string
  issues?: ValidationIssue[]
  details?: string
}

export type Result<T> =
  { ok: true; data: T } | { ok: false; error: ErrorPayload }

export function ok<T>(data: T): { ok: true; data: T } {
  return { ok: true, data }
}

/** Map any thrown value to the typed envelope. Unexpected errors log and hide detail. */
export function toErrorPayload(error: unknown): ErrorPayload {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message, details: error.details }
  }
  if (error instanceof ZodError) {
    return {
      code: 'validation',
      message: 'validation failed',
      issues: error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    }
  }
  // Postgres constraint violations surface through driver/drizzle wrappers.
  const pgCode =
    (error as { code?: string } | null)?.code ??
    (error as { cause?: { code?: string } } | null)?.cause?.code ??
    null
  if (pgCode === '23505') {
    return { code: 'conflict', message: 'that value already exists' }
  }
  if (pgCode === '23503') {
    return {
      code: 'conflict',
      message: 'that record is referenced by other records',
    }
  }
  if (pgCode === '23514') {
    return { code: 'domain', message: 'a data rule refused that value' }
  }
  console.error('[server-function] internal error', error)
  return { code: 'internal', message: 'internal error' }
}

export async function toResult<T>(
  run: () => T | Promise<T>,
): Promise<Result<T>> {
  try {
    return ok(await run())
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) }
  }
}
