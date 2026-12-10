import { describe, expect, it } from 'vitest';
import { decideBatchOutcome } from '../local/batch-outcome';

const ids = ['m1', 'm2', 'm3'];
const ok = (body: unknown) => ({ status: 200, body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('decideBatchOutcome (local poller delete rule)', () => {
  it('success with no failures deletes every message', () => {
    expect(decideBatchOutcome(ids, ok({ batchItemFailures: [] }))).toEqual({ kind: 'success', deleteIds: ids });
    expect(decideBatchOutcome(ids, ok({}))).toEqual({ kind: 'success', deleteIds: ids });
    expect(decideBatchOutcome(ids, ok('null'))).toEqual({ kind: 'success', deleteIds: ids });
    expect(decideBatchOutcome(ids, ok(''))).toEqual({ kind: 'success', deleteIds: ids });
    expect(decideBatchOutcome(ids, ok(' \n'))).toEqual({ kind: 'success', deleteIds: ids });
    expect(decideBatchOutcome(ids, ok({ batchItemFailures: null }))).toEqual({ kind: 'success', deleteIds: ids });
    // The edge of the 2xx range.
    expect(decideBatchOutcome(ids, { status: 299, body: '' })).toEqual({ kind: 'success', deleteIds: ids });
  });

  it('success with batchItemFailures deletes every message not listed', () => {
    const outcome = decideBatchOutcome(
      ids,
      ok({ batchItemFailures: [{ itemIdentifier: 'm2' }, { itemIdentifier: 'm3' }] }),
    );

    expect(outcome).toEqual({ kind: 'partial-failure', deleteIds: ['m1'], failedIds: ['m2', 'm3'] });
  });

  it('every message listed deletes none', () => {
    const outcome = decideBatchOutcome(ids, ok({ batchItemFailures: ids.map((itemIdentifier) => ({ itemIdentifier })) }));

    expect(outcome.deleteIds).toEqual([]);
  });

  it('a function error deletes none', () => {
    expect(decideBatchOutcome(ids, { status: 500, body: '' }).kind).toBe('function-error');
    expect(decideBatchOutcome(ids, { status: 199, body: '' })).toEqual({
      kind: 'function-error',
      deleteIds: [],
      reason: 'HTTP 199',
    });
    expect(decideBatchOutcome(ids, { status: 300, body: '' }).kind).toBe('function-error');
    expect(decideBatchOutcome(ids, { status: 502, body: ok({ batchItemFailures: [] }).body }).deleteIds).toEqual([]);

    // How the RIE reports a handler that threw: HTTP 200 with an error object.
    const thrown = decideBatchOutcome(ids, ok({ errorType: 'Error', errorMessage: 'boom', trace: [] }));
    expect(thrown).toEqual({ kind: 'function-error', deleteIds: [], reason: 'Error: boom' });
  });

  it('a response the event source mapping cannot use deletes none', () => {
    expect(decideBatchOutcome(ids, ok('not json')).deleteIds).toEqual([]);
    expect(decideBatchOutcome(ids, ok({ batchItemFailures: 'm1' })).deleteIds).toEqual([]);
    expect(decideBatchOutcome(ids, ok({ batchItemFailures: [{ itemIdentifier: 'other' }] })).deleteIds).toEqual([]);
    expect(decideBatchOutcome(ids, ok({ batchItemFailures: [{ itemIdentifier: '' }] })).deleteIds).toEqual([]);
    expect(decideBatchOutcome(ids, ok({ batchItemFailures: [{}] })).deleteIds).toEqual([]);
    expect(decideBatchOutcome(ids, ok({ batchItemFailures: [null] })).deleteIds).toEqual([]);
    // One bad ID spoils the batch, even beside a good one.
    const mixed = decideBatchOutcome(ids, ok({ batchItemFailures: [{ itemIdentifier: 'm1' }, { itemIdentifier: 'x' }] }));
    expect(mixed).toEqual({
      kind: 'function-error',
      deleteIds: [],
      reason: 'batchItemFailures names a message that is not in the batch',
    });
  });
});
