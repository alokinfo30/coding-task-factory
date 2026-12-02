import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { SecurityValidationError } from '../security/guards.ts';

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

export function createRateLimiter(options: { maxRequests: number; windowMs: number }) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (buckets.get(ip) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= options.maxRequests) {
      buckets.set(ip, recent);
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait before submitting another request.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    recent.push(now);
    buckets.set(ip, recent);
    next();
  };
}

export function centralizedErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: err.issues[0]?.message ?? 'Invalid request payload.',
      code: 'VALIDATION_ERROR',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  if (err instanceof SecurityValidationError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  const message = err instanceof Error ? err.message : 'Internal server error';
  console.error('[API Error]', { message, timestamp: new Date().toISOString() });
  res.status(500).json({
    error: message.includes('GEMINI_API_KEY')
      ? message
      : 'An unexpected server error occurred while processing the request.',
    code: 'INTERNAL_ERROR',
  });
}
