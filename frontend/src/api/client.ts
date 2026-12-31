const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '') ?? '/api/v1';

const enquiryTimeoutMs = 30_000;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorCode(value: unknown) {
  if (!isRecord(value) || !isRecord(value.error)) {
    return undefined;
  }

  return typeof value.error.code === 'string' ? value.error.code : undefined;
}

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super('API request failed');
    this.name = 'ApiClientError';
  }
}

// The enquiry endpoint returns a receipt for both new and replayed requests.
// A gateway or fallback page can also return 2xx without saving an enquiry.
function hasEnquiryReceipt(value: unknown): boolean {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return false;
  }
  const { enquiryId, notificationStatus } = value.data;
  return (
    typeof enquiryId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      enquiryId,
    ) &&
    (notificationStatus === 'pending' ||
      notificationStatus === 'sent' ||
      notificationStatus === 'failed' ||
      notificationStatus === 'not_configured')
  );
}

async function submitEnquiry(
  body: unknown,
  requestHeaders?: HeadersInit,
): Promise<void> {
  const headers = new Headers(requestHeaders);
  headers.set('Content-Type', 'application/json');

  const controller = new AbortController();
  // Include the receipt body in the deadline. A timed-out write may already
  // have reached the server, so report an unconfirmed outcome, not failure.
  const timeout = setTimeout(() => controller.abort(), enquiryTimeoutMs);
  let response: Response;
  try {
    try {
      response = await fetch(`${apiBaseUrl}/enquiries`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ApiClientError(0, 'UNCONFIRMED_ENQUIRY');
      }
      if (error instanceof TypeError) {
        throw new ApiClientError(0);
      }

      throw error;
    }

    if (response.ok) {
      let receipt: unknown;
      try {
        receipt = await response.json();
      } catch {
        throw new ApiClientError(response.status, 'UNCONFIRMED_ENQUIRY');
      }
      if (
        (response.status !== 200 && response.status !== 201) ||
        !hasEnquiryReceipt(receipt)
      ) {
        throw new ApiClientError(response.status, 'UNCONFIRMED_ENQUIRY');
      }
      return;
    }

    let code: string | undefined;
    try {
      code = getErrorCode(await response.json());
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ApiClientError(response.status, 'UNCONFIRMED_ENQUIRY');
      }
      if (!(error instanceof SyntaxError) && !(error instanceof TypeError)) {
        throw error;
      }
    }

    throw new ApiClientError(response.status, code);
  } finally {
    clearTimeout(timeout);
  }
}

export const apiClient = {
  submitEnquiry,
};
