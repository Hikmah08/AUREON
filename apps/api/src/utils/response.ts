import type { FastifyReply } from "fastify";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function sendSuccess<T>(
  reply: FastifyReply,
  data: T,
  options?: { statusCode?: number; meta?: Record<string, unknown> | PaginationMeta },
) {
  const payload: {
    success: true;
    data: T;
    meta?: Record<string, unknown> | PaginationMeta;
  } = {
    success: true,
    data,
  };

  if (options?.meta) {
    payload.meta = options.meta;
  }

  return reply.code(options?.statusCode ?? 200).send(payload);
}

export function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return reply.code(statusCode).send({
    success: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  });
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  total: number,
): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
