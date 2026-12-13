import type { Instrumentation } from 'next';
import { logError } from './lib/error-line.ts';

// Never pass request.path (workspace/account IDs, month) or request.headers (cookies).
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  logError('server_error', error, { route: context.routePath, routeType: context.routeType, method: request.method });
};
