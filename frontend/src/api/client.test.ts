import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, apiClient } from './client';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const receipt = {
  success: true,
  data: {
    enquiryId: '00000000-0000-0000-0000-000000000001',
    notificationStatus: 'sent',
  },
};

describe('apiClient', () => {
  it('sends JSON requests with caller headers through the configured API base', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify(receipt), { status: 201 }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await apiClient.submitEnquiry(
      { contactName: 'Example Contact' },
      { 'Idempotency-Key': 'request-key' },
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0] ?? [];
    expect(url).toMatch(/\/enquiries$/);
    expect(options?.method).toBe('POST');
    expect(new Headers(options?.headers).get('Content-Type')).toBe(
      'application/json',
    );
    expect(new Headers(options?.headers).get('Idempotency-Key')).toBe(
      'request-key',
    );
    expect(options?.body).toBe('{"contactName":"Example Contact"}');
  });

  it.each(['pending', 'sent', 'failed', 'not_configured'] as const)(
    'accepts the stored receipt for a replay with notification %s',
    async (notificationStatus) => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(
          new Response(
            JSON.stringify({
              ...receipt,
              data: { ...receipt.data, notificationStatus },
            }),
            { status: 200 },
          ),
        ),
      );
      await expect(apiClient.submitEnquiry({})).resolves.toBeUndefined();
    },
  );

  it.each([
    [200, '<html>fallback</html>'],
    [204, null],
    [202, JSON.stringify(receipt)],
    [201, JSON.stringify({ success: false, data: receipt.data })],
    [201, JSON.stringify({ success: true, data: null })],
    [
      201,
      JSON.stringify({
        success: true,
        data: { ...receipt.data, enquiryId: 'not-a-receipt' },
      }),
    ],
    [
      200,
      JSON.stringify({
        success: true,
        data: { ...receipt.data, notificationStatus: 'unknown' },
      }),
    ],
    [
      201,
      JSON.stringify({
        success: true,
        data: { enquiryId: receipt.data.enquiryId },
      }),
    ],
  ] as const)(
    'rejects unconfirmed HTTP %s responses (%s)',
    async (status, body) => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status })),
      );
      await expect(apiClient.submitEnquiry({})).rejects.toMatchObject({
        status,
        code: 'UNCONFIRMED_ENQUIRY',
      });
    },
  );

  it('exposes safe server error codes without returning response details', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'INVALID_ENQUIRY',
            message: 'Sensitive response detail',
          },
        }),
        { status: 422 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const request = apiClient.submitEnquiry({});

    await expect(request).rejects.toBeInstanceOf(ApiClientError);
    await expect(request).rejects.toMatchObject({
      status: 422,
      code: 'INVALID_ENQUIRY',
      message: 'API request failed',
    });
  });

  it('unlocks an enquiry whose response never arrives after thirty seconds', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation((_url, options) => {
        return new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        });
      });
    vi.stubGlobal('fetch', fetchMock);

    const request = apiClient.submitEnquiry(
      {},
      { 'Idempotency-Key': 'same-key' },
    );
    const assertion = expect(request).rejects.toMatchObject({
      status: 0,
      code: 'UNCONFIRMED_ENQUIRY',
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also times out after response headers if the receipt body stalls', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (_url, options) => {
        const response = new Response('{}', { status: 201 });
        vi.spyOn(response, 'json').mockImplementation(
          () =>
            new Promise((_resolve, reject) => {
              options?.signal?.addEventListener('abort', () =>
                reject(new DOMException('Aborted', 'AbortError')),
              );
            }),
        );
        return response;
      });
    vi.stubGlobal('fetch', fetchMock);
    const assertion = expect(apiClient.submitEnquiry({})).rejects.toMatchObject(
      {
        status: 201,
        code: 'UNCONFIRMED_ENQUIRY',
      },
    );
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the timeout after a valid receipt without aborting the request', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify(receipt), { status: 201 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    await apiClient.submitEnquiry({});
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('converts network failures into a safe client error', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Network unavailable'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiClient.submitEnquiry({})).rejects.toMatchObject({
      status: 0,
      message: 'API request failed',
    });
  });
});
