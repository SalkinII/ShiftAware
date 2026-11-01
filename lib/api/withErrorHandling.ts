import { ZodError } from "zod";
import {
  createErrorResponse,
  createNotFoundResponse,
  createConflictResponse,
  createUnauthorizedResponse,
  createForbiddenResponse,
} from "@/lib/api-errors";
import { RepositoryError } from "@/lib/repositories/base.repository";

type AnyHandler = (...args: any[]) => Promise<Response>;

export function withErrorHandling(handler: AnyHandler): AnyHandler {
  return async (...args: any[]) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof RepositoryError) {
        if (error.code === "NOT_FOUND") return createNotFoundResponse();
        if (error.code === "DUPLICATE") return createConflictResponse(error.message);
        return createErrorResponse(error, error.message);
      }
      // StatusGuardError — check by name so no circular import needed
      if (error instanceof Error && error.name === "StatusGuardError") {
        return createConflictResponse(error.message);
      }
      // Access errors from lib/auth/access, also by name
      if (error instanceof Error && error.name === "UnauthorizedError") {
        return createUnauthorizedResponse(error.message);
      }
      if (error instanceof Error && error.name === "ForbiddenError") {
        return createForbiddenResponse(error.message);
      }
      if (error instanceof Error && error.name === "NotFoundError") {
        return createNotFoundResponse();
      }
      if (error instanceof Error && error.name === "BadRequestError") {
        return createErrorResponse(error, error.message, 400);
      }
      // Domain conflicts from lib/domain/overlap, also by name
      if (error instanceof Error && error.name === "ConflictError") {
        return createConflictResponse(error.message);
      }
      // Password errors from lib/auth/passwords, also by name
      if (error instanceof Error && error.name === "PasswordInUseError") {
        return createConflictResponse(error.message);
      }
      if (error instanceof Error && error.name === "PasswordTooShortError") {
        return createErrorResponse(error, error.message, 400);
      }
      if (error instanceof ZodError) {
        return createErrorResponse(error);
      }
      return createErrorResponse(error, "Internal server error");
    }
  };
}
