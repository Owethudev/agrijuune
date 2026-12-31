// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { translations } from '../content/translations';

vi.mock('./config', () => ({
  enquiryApiBaseUrl: 'https://api.example.test/api/v1',
  enquiryPrivacyNoticeUrl: 'https://example.test/privacy',
}));

import { EnquiryForm } from './EnquiryForm';

const idempotencyKey = '7e5dfc21-574c-4c33-9f7e-477cb2f79ca3';
const formCopy = translations.en.home.interest.form;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText('Your name'), {
    target: { value: 'Example Contact' },
  });
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'contact@example.com' },
  });
  fireEvent.change(screen.getByLabelText('Cell number'), {
    target: { value: '+27 00 000 0000' },
  });
  fireEvent.click(screen.getByLabelText('Farm Management Technology'));
  fireEvent.click(screen.getByLabelText(/By submitting this enquiry/));
}

describe('EnquiryForm', () => {
  it('sends the approved fields with a stable idempotency key across retry', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Network unavailable'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              enquiryId: '00000000-0000-0000-0000-000000000001',
              notificationStatus: 'not_configured',
            },
          }),
          {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    const randomUUID = vi.fn(() => idempotencyKey);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', { randomUUID });

    render(<EnquiryForm copy={formCopy} />);
    fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: 'Send enquiry' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      formCopy.errorMessage,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send enquiry' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      formCopy.successMessage,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(randomUUID).toHaveBeenCalledOnce();

    const firstRequest = fetchMock.mock.calls[0]?.[1];
    const retryRequest = fetchMock.mock.calls[1]?.[1];
    expect(new Headers(firstRequest?.headers).get('Idempotency-Key')).toBe(
      idempotencyKey,
    );
    expect(new Headers(retryRequest?.headers).get('Idempotency-Key')).toBe(
      idempotencyKey,
    );
    expect(JSON.parse(String(firstRequest?.body))).toEqual({
      contactName: 'Example Contact',
      email: 'contact@example.com',
      cellNumber: '+27 00 000 0000',
      servicesOfInterest: ['farm_management_technology'],
      privacyNoticeAcknowledged: true,
    });
  });

  it.each([
    ['en', 'home', '<html>Unexpected gateway page</html>', 200],
    ['en', 'services', JSON.stringify({ success: false }), 201],
    ['af', 'home', JSON.stringify({ success: true, data: null }), 201],
    ['af', 'services', null, 204],
  ] as const)(
    'preserves the enquiry and retry key for an unconfirmed receipt (%s, %s)',
    async (language, surface, body, status) => {
      const copy =
        surface === 'home'
          ? translations[language].home.interest.form
          : translations[language].services.enquiry.form;
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(body, { status }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                enquiryId: '00000000-0000-0000-0000-000000000001',
                notificationStatus: 'pending',
              },
            }),
            { status: 200 },
          ),
        );
      const randomUUID = vi.fn(() => idempotencyKey);
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal('crypto', { randomUUID });
      render(<EnquiryForm copy={copy} />);
      const name = screen.getByLabelText(copy.contactNameLabel);
      fireEvent.change(name, { target: { value: 'Example Contact' } });
      fireEvent.change(screen.getByLabelText(copy.emailLabel), {
        target: { value: 'contact@example.test' },
      });
      fireEvent.change(screen.getByLabelText(copy.cellNumberLabel), {
        target: { value: '+27000000000' },
      });
      const service = screen.getByLabelText(copy.technologyOptionLabel);
      fireEvent.click(service);
      fireEvent.click(screen.getByLabelText(copy.privacyAcknowledgement));
      fireEvent.click(screen.getByRole('button', { name: copy.submitLabel }));
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: copy.submitLabel }),
        ).toBeEnabled(),
      );
      expect(name).toHaveValue('Example Contact');
      expect(service).toBeChecked();
      expect(screen.getByRole('alert')).toHaveTextContent(
        copy.unconfirmedMessage,
      );
      expect(screen.queryByText(copy.successMessage)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: copy.submitLabel }));
      expect(await screen.findByRole('status')).toHaveTextContent(
        copy.successMessage,
      );
      expect(name).toHaveValue('');
      expect(service).not.toBeChecked();
      expect(randomUUID).toHaveBeenCalledOnce();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(
        new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get(
          'Idempotency-Key',
        ),
      ).toBe(idempotencyKey);
      expect(
        new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get(
          'Idempotency-Key',
        ),
      ).toBe(idempotencyKey);
      expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
        fetchMock.mock.calls[0]?.[1]?.body,
      );
    },
  );

  it('does not send two requests when two submissions occur before React renders', async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(pending);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', { randomUUID: () => idempotencyKey });
    render(<EnquiryForm copy={formCopy} />);
    fillRequiredFields();
    const name = screen.getByLabelText(formCopy.contactNameLabel);
    const form = name.closest('form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(name).toHaveAttribute('readonly');
    const submit = screen.getByRole('button', {
      name: formCopy.submittingLabel,
    });
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    await act(async () => {
      finish(new Response(null, { status: 503 }));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      formCopy.errorMessage,
    );
    expect(name).not.toHaveAttribute('readonly');
    expect(name).toHaveValue('Example Contact');
    expect(submit).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('recovers from an unexpected request rejection without losing the retry key', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(
        new DOMException('Request interrupted', 'AbortError'),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              enquiryId: '00000000-0000-0000-0000-000000000001',
              notificationStatus: 'pending',
            },
          }),
          { status: 200 },
        ),
      );
    const randomUUID = vi.fn(() => idempotencyKey);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', { randomUUID });
    render(<EnquiryForm copy={formCopy} />);
    fillRequiredFields();
    const name = screen.getByLabelText(formCopy.contactNameLabel);
    const submit = screen.getByRole('button', { name: formCopy.submitLabel });
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      formCopy.errorMessage,
    );
    expect(name).toHaveValue('Example Contact');
    expect(name).not.toHaveAttribute('readonly');
    fireEvent.click(submit);
    expect(await screen.findByRole('status')).toHaveTextContent(
      formCopy.successMessage,
    );
    expect(randomUUID).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
      fetchMock.mock.calls[0]?.[1]?.body,
    );
  });

  it.each([
    ['en', 'af', 'home'],
    ['af', 'en', 'home'],
    ['en', 'af', 'services'],
    ['af', 'en', 'services'],
  ] as const)(
    'localizes a visible service error from %s to %s (%s)',
    (from, to, surface) => {
      const copyFor = (language: 'en' | 'af') =>
        surface === 'home'
          ? translations[language].home.interest.form
          : translations[language].services.enquiry.form;
      const firstCopy = copyFor(from);
      const nextCopy = copyFor(to);
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal('fetch', fetchMock);
      const { rerender } = render(<EnquiryForm copy={firstCopy} />);
      const name = screen.getByLabelText(firstCopy.contactNameLabel);
      fireEvent.change(name, { target: { value: 'Example Contact' } });
      fireEvent.submit(name.closest('form')!);
      expect(screen.getByRole('alert')).toHaveTextContent(
        firstCopy.servicesRequiredMessage,
      );
      expect(document.activeElement).toBe(
        screen.getByRole('group', { name: firstCopy.servicesLabel }),
      );
      rerender(<EnquiryForm copy={nextCopy} />);
      expect(screen.getByRole('alert')).toHaveTextContent(
        nextCopy.servicesRequiredMessage,
      );
      expect(screen.getByLabelText(nextCopy.contactNameLabel)).toHaveValue(
        'Example Contact',
      );
      fireEvent.click(screen.getByLabelText(nextCopy.technologyOptionLabel));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('requires at least one approved service before making a request', () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', { randomUUID: () => idempotencyKey });

    render(<EnquiryForm copy={formCopy} />);
    fireEvent.change(screen.getByLabelText('Your name'), {
      target: { value: 'Example Contact' },
    });
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'contact@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Cell number'), {
      target: { value: '+27 00 000 0000' },
    });
    fireEvent.click(screen.getByLabelText(/By submitting this enquiry/));
    const form = screen.getByLabelText('Your name').closest('form');
    expect(form).not.toBeNull();
    if (!form) {
      throw new Error('Enquiry form was not rendered.');
    }
    fireEvent.submit(form);

    expect(screen.getByRole('alert')).toHaveTextContent(
      formCopy.servicesRequiredMessage,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
