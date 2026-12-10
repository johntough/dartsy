/*
 * Which messages the local poller deletes after invoking the function: the same rule Lambda's SQS event source
 * mapping applies with ReportBatchItemFailures enabled. Kept free of I/O so it can be unit-tested.
 */

export interface InvokeResult {
  /** HTTP status from the Runtime Interface Emulator (RIE). */
  status: number;
  /** Response body: the handler's return value as JSON, or an error object if it threw. */
  body: string;
}

export type BatchOutcome =
  | { kind: 'success'; deleteIds: string[] }
  | { kind: 'partial-failure'; deleteIds: string[]; failedIds: string[] }
  | { kind: 'function-error'; deleteIds: []; reason: string };

/**
 * - Function error (non-2xx, or an errorType in the body, which is how the RIE reports a thrown error): delete none.
 * - Success with batchItemFailures: delete every record not listed.
 * - Success with no failures (including an empty or null response): delete all.
 * - A response the event source mapping can't use (not JSON, or a failure naming an ID that isn't in the batch, or
 *   an empty ID): treated as a whole-batch failure, as AWS does.
 */
export function decideBatchOutcome(messageIds: readonly string[], result: InvokeResult): BatchOutcome {
  if (result.status < 200 || result.status > 299) {
    return functionError(`HTTP ${result.status}`);
  }

  // An empty body is a handler that returned nothing; JSON null (handled below) is the same.
  const trimmed = result.body.trim();
  if (trimmed === '') {
    return { kind: 'success', deleteIds: [...messageIds] };
  }

  let response: unknown;
  try {
    response = JSON.parse(trimmed);
  } catch {
    return functionError('response is not JSON');
  }

  const { errorType, errorMessage, batchItemFailures: failures } = fieldsOf(response);
  if (typeof errorType === 'string') {
    return functionError(`${errorType}: ${String(errorMessage ?? '')}`);
  }

  if (failures === undefined || failures === null || (Array.isArray(failures) && failures.length === 0)) {
    return { kind: 'success', deleteIds: [...messageIds] };
  }
  if (!Array.isArray(failures)) {
    return functionError('batchItemFailures is not a list');
  }

  // A batch's message IDs are non-empty strings, so this also rejects a missing, empty or non-string ID.
  const failedIds = failures.map((failure) => fieldsOf(failure).itemIdentifier);
  const batch = new Set<unknown>(messageIds);
  if (failedIds.some((id) => !batch.has(id))) {
    return functionError('batchItemFailures names a message that is not in the batch');
  }

  const failed = new Set(failedIds as string[]);
  return {
    kind: 'partial-failure',
    deleteIds: messageIds.filter((id) => !failed.has(id)),
    failedIds: messageIds.filter((id) => failed.has(id)),
  };
}

function functionError(reason: string): BatchOutcome {
  return { kind: 'function-error', deleteIds: [], reason };
}

/** A parsed JSON value's fields; none for null. A number or string has none of the fields read here either. */
function fieldsOf(value: unknown): Record<string, unknown> {
  return (value ?? {}) as Record<string, unknown>;
}
