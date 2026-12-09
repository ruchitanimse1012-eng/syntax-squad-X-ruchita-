/**
 * Centralized typed error classes and formatting utilities.
 */

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, code = 'APP_ERROR', statusCode = 500) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR', 400);
    this.name = 'ValidationError';
  }
}

export class ProviderError extends AppError {
  public readonly provider: string;

  constructor(provider: string, message: string, statusCode = 502) {
    super(message, 'PROVIDER_ERROR', statusCode);
    this.name = 'ProviderError';
    this.provider = provider;
  }
}

export class TimeoutError extends AppError {
  constructor(provider: string, timeoutMs: number) {
    super(
      `${provider} request timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
      'TIMEOUT_ERROR',
      504
    );
    this.name = 'TimeoutError';
  }
}

export class AllProvidersFailedError extends AppError {
  constructor(message: string) {
    super(message, 'ALL_PROVIDERS_FAILED', 503);
    this.name = 'AllProvidersFailedError';
  }
}

/**
 * Normalizes unknown thrown values into user-safe error messages.
 */
export function toErrorMessage(err: unknown, fallback = 'Unexpected error.'): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}
