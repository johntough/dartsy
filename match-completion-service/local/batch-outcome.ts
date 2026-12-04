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

  const trimmed = result.body.trim();
  if (trimmed === '' || trimmed === 'null') {
    return { kind: 'success', deleteIds: [...messageIds] };
  }

  let response: unknown;
  try {
    response = JSON.parse(trimmed);
  } catch {
    return functionError('response is not JSON');
  }

  if (isObject(response) && typeof response.errorType === 'string') {
    return functionError(`${response.errorType}: ${String(response.errorMessage ?? '')}`);
  }

  const failures = isObject(response) ? response.batchItemFailures : undefined;
  if (failures === undefined || failures === null || (Array.isArray(failures) && failures.length === 0)) {
    return { kind: 'success', deleteIds: [...messageIds] };
  }
  if (!Array.isArray(failures)) {
    return functionError('batchItemFailures is not a list');
  }

  const failedIds = failures.map((failure) => (isObject(failure) ? failure.itemIdentifier : undefined));
  const batch = new Set(messageIds);
  if (failedIds.some((id) => typeof id !== 'string' || id === '' || !batch.has(id))) {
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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
