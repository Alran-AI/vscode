import { describe, expect, it } from 'vitest';

import { describeFailure, describeStartupFailure, stripFailurePrefixes, type FailureView } from '../../src/shared/errors';
import { germanFailure } from '../../src/shared/errorsDe';

const byok = (detail: string) =>
  `Internal error: Alran Code Runtime failed: BYOK provider custom_provider:fixture upstream error: ${detail}`;

describe('describeFailure', () => {
  it('strips the runtime prefixes and names the provider', () => {
    expect(stripFailurePrefixes(byok('500 boom'))).toEqual({ text: '500 boom', provider: 'fixture' });
    expect(stripFailurePrefixes('Internal error: Alran Code Runtime failed: socket hang up')).toEqual({
      text: 'socket hang up',
    });
  });

  it('says that Claude needs the customer\'s own Anthropic key, and where to add it', () => {
    const view = describeFailure(
      'Internal error: Alran Code Runtime failed: 403 {"error":{"code":"byok_key_required","message":"Anthropic models run on your own Anthropic API key. Add it under Settings → Provider keys."}}',
    );
    expect(view).toMatchObject({ kind: 'model-restricted', title: 'Claude needs your Anthropic key', retryable: false });
    expect(view.actions).toEqual(['add-provider-key', 'use-werk']);
    expect(view.detail).toContain('Ottili charges nothing');
    expect(JSON.stringify(view)).not.toMatch(/purchased credit|service fee|4\.5/iu);
  });

  it('says when Anthropic does not accept the stored key', () => {
    for (const code of ['byok_key_invalid', 'byok_key_rejected']) {
      const view = describeFailure(`Alran Code Runtime failed: 403 {"error":{"code":"${code}","message":"Anthropic rejected your API key."}}`);
      expect(view).toMatchObject({ kind: 'model-restricted', title: 'Anthropic does not accept your API key' });
      expect(view.actions).toEqual(['add-provider-key', 'use-werk']);
    }
  });

  it('points an Anthropic account without credit at Anthropic, not at Ottili credit', () => {
    const view = describeFailure(
      'Alran Code Runtime failed: 402 {"error":{"code":"byok_provider_billing","message":"Your Anthropic account cannot pay for this request."}}',
    );
    expect(view).toMatchObject({ kind: 'credits', title: 'Your Anthropic account cannot pay for this request' });
    expect(view.actions).toEqual(['use-werk', 'switch-model']);
    expect(view.actions).not.toContain('add-credits');
  });

  it('still understands a gateway from before Claude ran on the customer\'s own key', () => {
    const view = describeFailure(
      'Internal error: Alran Code Runtime failed: 402 {"error":{"code":"free_credit_model_restricted","message":"Welcome credit covers Ottili Werk only."}}',
    );
    expect(view.kind).toBe('model-restricted');
    expect(view.actions).toEqual(['use-werk', 'add-credits']);
    expect(view.retryable).toBe(false);
  });

  it('separates exhausted Ottili credit from a provider without credit', () => {
    const ottili = describeFailure('Alran Code Runtime failed: 402 Payment Required');
    expect(ottili).toMatchObject({ kind: 'credits', actions: ['add-credits', 'show-usage'] });
    const provider = describeFailure(byok('402 insufficient balance'));
    expect(provider).toMatchObject({ kind: 'credits', provider: 'fixture' });
    expect(provider.actions).toContain('provider-settings');
  });

  it('asks for a sign-in on an ended Ottili session, and for the key on a provider', () => {
    expect(describeFailure('Alran Code Runtime failed: 401 Unauthorized')).toMatchObject({
      kind: 'auth',
      actions: ['sign-in', 'retry'],
    });
    expect(describeFailure(byok('401 The session has ended.'))).toMatchObject({
      kind: 'provider-auth',
      title: 'fixture rejected the API key',
    });
  });

  it('offers a retry for rate limits, outages and network errors', () => {
    expect(describeFailure(byok('429 Too many requests.'))).toMatchObject({ kind: 'rate-limit', retryable: true });
    expect(describeFailure(byok('500 The upstream model failed.'))).toMatchObject({
      kind: 'unavailable',
      retryable: true,
      status: 500,
    });
    expect(describeFailure('Alran Code Runtime failed: fetch failed (ECONNREFUSED)')).toMatchObject({
      kind: 'network',
      title: 'Cannot reach the Ottili AI Gateway',
    });
  });

  it('keeps the provider\'s rate-limit retry guidance instead of hiding it', () => {
    const view = describeFailure(byok('429 Too many requests. Wait 30 seconds and try again.'));
    expect(view).toMatchObject({ kind: 'rate-limit', retryable: true });
    expect(view.detail).toContain('Wait a moment, then try again.');
    expect(view.detail).toContain('Wait 30 seconds and try again.');
  });

  it('suggests compacting when the context is full', () => {
    expect(
      describeFailure(byok("400 This model's maximum context length is 32768 tokens.")),
    ).toMatchObject({ kind: 'context-limit', actions: ['compact', 'new-session'] });
  });

  it('keeps the reason of an unknown failure readable', () => {
    const view = describeFailure('Internal error: Alran Code Runtime failed: something odd happened');
    expect(view).toMatchObject({ kind: 'unknown', detail: 'something odd happened.', retryable: true });
  });
});

describe('describeStartupFailure', () => {
  it('recognises an old Node.js', () => {
    expect(describeStartupFailure('error: Alran Code requires Node.js 22.19 or newer').hint).toBe('node');
    expect(describeStartupFailure('SyntaxError: Unexpected token ?').hint).toBe('node');
  });

  it('recognises a broken installation', () => {
    expect(describeStartupFailure("Error: Cannot find module '/x/dist/cli.js'").hint).toBe('reinstall');
  });

  it('falls back to the last line', () => {
    expect(describeStartupFailure('line one\nfinal words').detail).toContain('final words');
  });
});

describe('German failure texts', () => {
  it('names every situation the errors can be', () => {
    const view = describeFailure('HTTP 429 too many requests');
    expect(view.code).toBe('rateLimit');
    expect(germanFailure(view).title).toBe('Gerade zu viele Anfragen');
    expect(germanFailure(describeFailure('something odd')).title).toBe('Die Antwort ist fehlgeschlagen');
  });

  it('gives every situation a German detail instead of leaving it in English', () => {
    const codes: FailureView['code'][] = [
      'anthropicBilling',
      'anthropicKeyRejected',
      'anthropicKeyMissing',
      'purchasedCredit',
      'providerCredit',
      'ottiliCredit',
      'providerAuth',
      'sessionEnded',
      'accessDenied',
      'rateLimit',
      'contextLimit',
      'outputLimit',
      'safety',
      'network',
      'unavailable',
      'invalidRequest',
      'unknown',
    ];
    for (const code of codes) {
      const view = describeFailure(`Internal error: Alran Code Runtime failed: something odd for ${code}`);
      const german = germanFailure(view);
      expect(german.title, code).not.toBe(view.title);
      expect(german.detail, code).toBeTruthy();
    }
  });

  it('gives provider out of credit a German explanation', () => {
    const view = describeFailure(byok('402 insufficient balance'));
    expect(view.code).toBe('providerCredit');
    expect(germanFailure(view).detail).toContain('Guthaben');
  });

  it('gives an invalid request a German explanation', () => {
    const view = describeFailure(byok('400 bad request'));
    expect(view.code).toBe('invalidRequest');
    expect(germanFailure(view).detail).toContain('ungültig');
  });

  it('gives an unknown failure a German explanation', () => {
    const view = describeFailure('Internal error: Alran Code Runtime failed: something odd');
    expect(view.code).toBe('unknown');
    expect(germanFailure(view).detail).toContain('Protokolle');
  });
});
