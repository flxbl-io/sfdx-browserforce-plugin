import { Flags, SfCommand } from '@salesforce/sf-plugins-core';
import { chromium } from 'playwright';
import { ensureVirtualPasskey } from '../../../virtual-passkey.js';

type BrowserforcePasskeyEnsureResponse = {
  success: boolean;
  passkeyCreated: boolean;
  finalPath: string;
};

export class BrowserforcePasskeyEnsure extends SfCommand<BrowserforcePasskeyEnsureResponse> {
  public static summary =
    'ensure a Salesforce passkey is registered for an ephemeral UI automation user using a virtual authenticator';

  public static description = `Opens an authenticated Salesforce frontdoor session in Chromium. If Salesforce requires
passkey enrollment, the command creates a user-verified virtual passkey and waits for Setup to load.

The virtual authenticator and its private key are discarded when the command exits. Use this only with
disposable automation users in validation sandboxes.`;

  public static examples = [
    '<%= config.bin %> <%= command.id %> --target-org validation-org',
    '<%= config.bin %> <%= command.id %> --target-org validation-org --json',
  ];

  public static flags = {
    ...SfCommand.baseFlags,
    'target-org': Flags.requiredOrg(),
    headless: Flags.boolean({
      helpGroup: 'Browser Configuration',
      summary: 'run in headless mode (default: true)',
      allowNo: true,
      env: 'BROWSERFORCE_HEADLESS',
      default: !(process.env.BROWSER_DEBUG === 'true'),
    }),
    'slow-mo': Flags.integer({
      helpGroup: 'Browser Configuration',
      summary: 'slow motion in milliseconds (default: 0)',
      env: 'BROWSERFORCE_SLOWMO',
      default: Number(process.env.BROWSER_SLOWMO ?? '0'),
    }),
    timeout: Flags.integer({
      helpGroup: 'Browser Configuration',
      summary: 'the default navigation timeout in milliseconds',
      env: 'BROWSERFORCE_NAVIGATION_TIMEOUT_MS',
      default: 90_000,
    }),
    'browser-executable-path': Flags.string({
      helpGroup: 'Browser Configuration',
      summary: 'the path to a browser executable',
      env: 'BROWSERFORCE_BROWSER_EXECUTABLE_PATH',
      default: process.env.CHROME_BIN?.length ? process.env.CHROME_BIN : undefined,
    }),
    'browser-channel': Flags.string({
      helpGroup: 'Browser Configuration',
      summary: 'the browser channel (for example, chromium or chrome)',
      env: 'BROWSERFORCE_BROWSER_CHANNEL',
    }),
  };

  public async run(): Promise<BrowserforcePasskeyEnsureResponse> {
    const { flags } = await this.parse(BrowserforcePasskeyEnsure);
    const browser = await chromium.launch({
      ...(flags['browser-channel'] ? { channel: flags['browser-channel'] } : {}),
      ...(flags['browser-executable-path'] ? { executablePath: flags['browser-executable-path'] } : {}),
      headless: flags.headless,
      slowMo: flags['slow-mo'],
    });
    const browserContext = await browser.newContext({
      viewport: { width: 1280, height: 1536 },
    });
    browserContext.setDefaultNavigationTimeout(flags.timeout);

    try {
      this.spinner.start('checking Salesforce passkey requirement');
      const result = await ensureVirtualPasskey(flags['target-org'].getConnection(), browserContext);
      this.spinner.stop(result.passkeyCreated ? 'passkey created' : 'passkey already satisfied');
      return {
        success: true,
        ...result,
      };
    } finally {
      this.spinner.stop();
      await browser.close();
    }
  }
}
