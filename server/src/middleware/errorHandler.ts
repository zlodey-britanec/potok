import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/errors";

export const notFoundHandler: RequestHandler = (_request, response) => {
  response.status(404).json({ error: { code: "NOT_FOUND", message: "Страница не найдена" } });
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
  if (error instanceof AppError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof ZodError) {
    response.status(400).json({
      error: { code: "VALIDATION_ERROR", message: error.issues[0]?.message ?? "Некорректные данные" }
    });
    return;
  }
  console.error("Unhandled server error", error);
  response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Внутренняя ошибка сервера" } });
};
