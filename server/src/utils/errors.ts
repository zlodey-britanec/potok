export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;

  public constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export const roomErrors = {
  notFound: () => new AppError(404, "ROOM_NOT_FOUND", "Комната не найдена"),
  closed: () => new AppError(410, "ROOM_CLOSED", "Комната закрыта"),
  locked: () => new AppError(423, "ROOM_LOCKED", "Комната заблокирована"),
  full: () => new AppError(409, "ROOM_FULL", "В комнате достигнуто максимальное количество участников"),
  unauthorized: () => new AppError(401, "UNAUTHORIZED", "Сессия недействительна"),
  forbidden: () => new AppError(403, "FORBIDDEN", "Недостаточно прав для этого действия"),
  blocked: () => new AppError(403, "SESSION_BLOCKED", "Доступ в эту комнату заблокирован")
};
