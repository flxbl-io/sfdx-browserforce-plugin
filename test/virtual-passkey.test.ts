import assert from 'assert';
import { type CDPSession } from 'playwright';
import { createVirtualAuthenticator } from '../src/virtual-passkey.js';

describe('createVirtualAuthenticator', () => {
  it('creates a user-verified resident CTAP2 authenticator and disposes it', async () => {
    const calls: Array<{ method: string; params?: Record<string, unknown> }> = [];
    let detached = false;
    const session = {
      send: async (method: string, params?: Record<string, unknown>) => {
        calls.push({ method, params });
        return method === 'WebAuthn.addVirtualAuthenticator' ? { authenticatorId: 'virtual-authenticator' } : {};
      },
      detach: async () => {
        detached = true;
      },
    } as unknown as CDPSession;

    const authenticator = await createVirtualAuthenticator(session);
    assert.strictEqual(authenticator.authenticatorId, 'virtual-authenticator');
    assert.deepStrictEqual(calls[0], {
      method: 'WebAuthn.enable',
      params: { enableUI: false },
    });
    assert.deepStrictEqual(calls[1], {
      method: 'WebAuthn.addVirtualAuthenticator',
      params: {
        options: {
          protocol: 'ctap2',
          ctap2Version: 'ctap2_1',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    });

    await authenticator.dispose();
    assert.deepStrictEqual(calls.slice(2), [
      {
        method: 'WebAuthn.removeVirtualAuthenticator',
        params: { authenticatorId: 'virtual-authenticator' },
      },
      { method: 'WebAuthn.disable', params: undefined },
    ]);
    assert.strictEqual(detached, true);
  });

  it('fails when Chromium does not return an authenticator ID', async () => {
    const session = {
      send: async () => ({}),
    } as unknown as CDPSession;

    await assert.rejects(createVirtualAuthenticator(session), /did not return a virtual authenticator ID/);
  });
});
