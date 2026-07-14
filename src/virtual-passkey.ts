import { Org, type Connection } from '@salesforce/core';
import { type BrowserContext, type CDPSession, type Page } from 'playwright';
import { waitForPageErrors } from './browserforce.js';

const ADD_PASSKEY_PATH = '/_ui/identity/webauthn/AddPasskeyUi';
const MAINTENANCE_PATH = '/msg/maintenanceandavailable.jsp';
const POST_LOGIN_PATH = '/setup/forcecomHomepage.apexp';

type AddVirtualAuthenticatorResponse = {
  authenticatorId?: string;
};

type GetCredentialsResponse = {
  credentials?: unknown[];
};

export type EnsureVirtualPasskeyResult = {
  passkeyCreated: boolean;
  finalPath: string;
};

export type VirtualAuthenticator = {
  authenticatorId: string;
  dispose: () => Promise<void>;
};

export async function createVirtualAuthenticator(session: CDPSession): Promise<VirtualAuthenticator> {
  await session.send('WebAuthn.enable', { enableUI: false });
  const response = (await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })) as AddVirtualAuthenticatorResponse;

  if (!response.authenticatorId) {
    throw new Error('Chromium did not return a virtual authenticator ID');
  }

  const authenticatorId = response.authenticatorId;
  return {
    authenticatorId,
    dispose: async () => {
      await session.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId }).catch(() => undefined);
      await session.send('WebAuthn.disable').catch(() => undefined);
      await session.detach().catch(() => undefined);
    },
  };
}

export async function ensureVirtualPasskey(
  connection: Connection,
  browserContext: BrowserContext,
): Promise<EnsureVirtualPasskeyResult> {
  const page = await browserContext.newPage();
  const session = await browserContext.newCDPSession(page);
  const authenticator = await createVirtualAuthenticator(session);

  try {
    const org = await Org.create({ connection });
    const frontDoorUrl = await org.getFrontDoorUrl(POST_LOGIN_PATH);
    await page.goto(frontDoorUrl);

    let currentUrl = await waitForLoginOutcome(page);
    if (currentUrl.pathname === MAINTENANCE_PATH) {
      await page.goto(currentUrl.origin + POST_LOGIN_PATH);
      currentUrl = await waitForLoginOutcome(page);
    }

    if (currentUrl.pathname !== ADD_PASSKEY_PATH) {
      await waitForPostLogin(page);
      return {
        passkeyCreated: false,
        finalPath: new URL(page.url()).pathname,
      };
    }

    await page.getByRole('button', { name: 'Create Passkey', exact: true }).click();
    await waitForPostLogin(page);

    const credentials = (await session.send('WebAuthn.getCredentials', {
      authenticatorId: authenticator.authenticatorId,
    })) as GetCredentialsResponse;
    if (!credentials.credentials?.length) {
      throw new Error('Salesforce completed passkey enrollment, but Chromium did not create a credential');
    }

    return {
      passkeyCreated: true,
      finalPath: new URL(page.url()).pathname,
    };
  } finally {
    await authenticator.dispose();
  }
}

async function waitForPostLogin(page: Page): Promise<void> {
  await Promise.race([page.waitForURL((url) => url.pathname === POST_LOGIN_PATH), waitForPageErrors(page)]);
}

async function waitForLoginOutcome(page: Page): Promise<URL> {
  const isLoginOutcome = (url: URL): boolean =>
    [ADD_PASSKEY_PATH, MAINTENANCE_PATH, POST_LOGIN_PATH].includes(url.pathname);
  const currentUrl = new URL(page.url());
  if (!isLoginOutcome(currentUrl)) {
    await Promise.race([page.waitForURL(isLoginOutcome), waitForPageErrors(page)]);
  }
  return new URL(page.url());
}
