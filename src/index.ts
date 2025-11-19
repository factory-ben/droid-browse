#!/usr/bin/env node
import { Stagehand } from '@browserbasehq/stagehand';
import { spawn, ChildProcess } from 'child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs';
import dotenv from 'dotenv';
import { loadConfig, resolveProjectPath, PROJECT_ROOT } from './config.js';
import { findLocalChrome, prepareChromeProfile, takeScreenshot } from './browser-utils.js';
import { z } from 'zod';

interface CommandResult {
  success: boolean;
  message?: string;
  data?: Record<string, unknown>;
  error?: string;
  screenshot?: string;
}

const config = loadConfig();

dotenv.config({ path: resolveProjectPath('.env'), override: false });

const PID_FILE = resolveProjectPath('.chrome-pid');
const SCREENSHOT_RELATIVE_DIR = config.browser.screenshots_dir;
const DOWNLOADS_DIR = resolveProjectPath(config.browser.downloads_dir);

let stagehandInstance: Stagehand | null = null;
let currentPage: any = null;
let chromeProcess: ChildProcess | null = null;
let weStartedChrome = false;

function ensureApiKey() {
  const key = process.env[config.anthropic.api_key_env];
  if (!key) {
    throw new Error(`Set ${config.anthropic.api_key_env} before running browser commands.`);
  }

  if (config.anthropic.api_key_env !== 'ANTHROPIC_API_KEY') {
    process.env.ANTHROPIC_API_KEY = key;
  }

  return key;
}

function ensureProjectDirectories() {
  for (const relPath of [config.browser.profile_dir, config.browser.downloads_dir, config.browser.screenshots_dir]) {
    const absPath = resolveProjectPath(relPath);
    if (!existsSync(absPath)) {
      mkdirSync(absPath, { recursive: true });
    }
  }
}

ensureProjectDirectories();
prepareChromeProfile(PROJECT_ROOT);

async function initBrowser() {
  if (stagehandInstance && currentPage) {
    return { stagehand: stagehandInstance, page: currentPage };
  }

  ensureApiKey();

  const chromePath = findLocalChrome();
  if (!chromePath) {
    throw new Error('Could not find Chrome installation');
  }

  const cdpPort = config.browser.cdp_port;
  const profileDir = resolveProjectPath(config.browser.profile_dir);
  let chromeReady = await isChromeListening(cdpPort);

  if (!chromeReady) {
    chromeProcess = spawn(chromePath, buildChromeArgs(cdpPort, profileDir), {
      detached: false,
      stdio: 'ignore',
    });

    if (chromeProcess.pid) {
      writeFileSync(PID_FILE, JSON.stringify({
        pid: chromeProcess.pid,
        startedAt: Date.now(),
      }));
    }

    chromeReady = await waitForChrome(cdpPort);
    weStartedChrome = true;
  }

  if (!chromeReady) {
    throw new Error('Chrome failed to start');
  }

  stagehandInstance = new Stagehand({
    env: config.stagehand.env,
    verbose: config.stagehand.verbose,
    modelName: config.anthropic.model,
    localBrowserLaunchOptions: {
      cdpUrl: `http://127.0.0.1:${cdpPort}`,
      headless: config.browser.headless,
    },
  });

  await stagehandInstance.init();
  currentPage = stagehandInstance.page;

  await configureDownloads();
  await waitForPageReady(currentPage);

  return { stagehand: stagehandInstance, page: currentPage };
}

function buildChromeArgs(port: number, profileDir: string) {
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--profile-directory=Default',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-breakpad',
    '--disable-component-extensions-with-background-pages',
    '--disable-extensions',
    '--disable-features=TranslateUI',
    '--disable-ipc-flooding-protection',
    '--disable-renderer-backgrounding',
    '--mute-audio',
    '--window-position=-9999,-9999',
    '--window-size=1250,900',
  ];

  if (config.browser.headless) {
    args.push('--headless=new');
  }

  return args;
}

async function waitForChrome(port: number, retries = 60, delay = 250) {
  for (let i = 0; i < retries; i++) {
    if (await isChromeListening(port)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return false;
}

async function isChromeListening(port: number) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(1000),
    });
    return response.ok;
  } catch (error) {
    return false;
  }
}

async function waitForPageReady(page: any) {
  for (let i = 0; i < 30; i++) {
    try {
      await page.evaluate('document.readyState');
      return;
    } catch (error) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

async function configureDownloads() {
  if (!currentPage) return;
  if (!existsSync(DOWNLOADS_DIR)) {
    mkdirSync(DOWNLOADS_DIR, { recursive: true });
  }

  const context = currentPage.context();
  const client = await context.newCDPSession(currentPage);
  await client.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: DOWNLOADS_DIR,
    eventsEnabled: true,
  });
}

async function closeBrowser() {
  const cdpPort = config.browser.cdp_port;

  if (stagehandInstance) {
    try {
      await stagehandInstance.close();
    } catch (error) {
      console.error('Error closing Stagehand:', error instanceof Error ? error.message : String(error));
    }
    stagehandInstance = null;
    currentPage = null;
  }

  if (chromeProcess && weStartedChrome) {
    try {
      chromeProcess.kill('SIGTERM');
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (chromeProcess.exitCode === null) {
        chromeProcess.kill('SIGKILL');
      }
    } catch (error) {
      console.error('Error killing Chrome process:', error instanceof Error ? error.message : String(error));
    }
    chromeProcess = null;
    weStartedChrome = false;
  }

  if (existsSync(PID_FILE)) {
    try {
      const raw = readFileSync(PID_FILE, 'utf8');
      const { pid } = JSON.parse(raw);
      if (await verifyIsChromeProcess(pid)) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {}
      }
    } catch {}

    try {
      unlinkSync(PID_FILE);
    } catch {}
  }

  if (await isChromeListening(cdpPort)) {
    console.warn('Chrome still appears to be running on the automation port. Close it manually if needed.');
  }

  return {
    success: true,
    message: 'Browser closed',
  } satisfies CommandResult;
}

async function verifyIsChromeProcess(pid: number): Promise<boolean> {
  try {
    const { exec } = await import('child_process');
    const { promisify } = await import('util');
    const execAsync = promisify(exec);

    if (process.platform === 'win32') {
      const { stdout } = await execAsync(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`);
      return stdout.toLowerCase().includes('chrome');
    }

    const { stdout } = await execAsync(`ps -p ${pid} -o comm=`);
    const command = stdout.trim().toLowerCase();
    return command.includes('chrome') || command.includes('chromium');
  } catch (error) {
    return false;
  }
}

async function navigate(url: string): Promise<CommandResult> {
  const { page } = await initBrowser();
  await page.goto(url, { waitUntil: 'networkidle', timeout: config.stagehand.navigation_timeout_ms });
  const screenshotPath = await takeScreenshot(page, PROJECT_ROOT, SCREENSHOT_RELATIVE_DIR);
  return {
    success: true,
    message: `Navigated to ${url}`,
    screenshot: screenshotPath,
  };
}

async function act(action: string): Promise<CommandResult> {
  const { page } = await initBrowser();
  await page.act(action);
  const screenshotPath = await takeScreenshot(page, PROJECT_ROOT, SCREENSHOT_RELATIVE_DIR);
  return {
    success: true,
    message: `Action executed: ${action}`,
    screenshot: screenshotPath,
  };
}

function parseSchemaType(typeStr: string): any {
  // Handle array types
  if (typeStr.startsWith('array') || typeStr.includes('[]')) {
    // For now, treat arrays as flexible arrays that can contain any objects
    return z.array(z.any());
  }
  
  // Handle basic types
  switch (typeStr.toLowerCase()) {
    case 'string':
      return z.string();
    case 'number':
      return z.number();
    case 'boolean':
      return z.boolean();
    case 'object':
      return z.object({});
    default:
      // If we don't recognize the type, use z.any() to let Stagehand handle it
      return z.any();
  }
}

async function extract(instruction: string, schemaArg?: string): Promise<CommandResult> {
  const { page } = await initBrowser();
  const extractOptions: any = { instruction };

  if (schemaArg) {
    try {
      const parsed = JSON.parse(schemaArg) as Record<string, any>;
      const zodSchema: Record<string, any> = {};

      Object.entries(parsed).forEach(([key, value]) => {
        if (typeof value === 'string') {
          zodSchema[key] = parseSchemaType(value);
        } else if (typeof value === 'object' && !Array.isArray(value)) {
          // Handle nested objects
          zodSchema[key] = z.object(
            Object.fromEntries(
              Object.entries(value).map(([k, v]) => [k, parseSchemaType(String(v))])
            )
          );
        } else {
          zodSchema[key] = z.any();
        }
      });

      if (Object.keys(zodSchema).length > 0) {
        extractOptions.schema = z.object(zodSchema);
      }
    } catch (error) {
      console.warn('Failed to parse schema. Proceeding without validation.');
    }
  }

  const result = await page.extract(extractOptions);
  const screenshotPath = await takeScreenshot(page, PROJECT_ROOT, SCREENSHOT_RELATIVE_DIR);
  return {
    success: true,
    message: 'Extraction completed',
    data: { result },
    screenshot: screenshotPath,
  };
}

async function observe(goal: string): Promise<CommandResult> {
  const { page } = await initBrowser();
  const actions = await page.observe(goal);
  const screenshotPath = await takeScreenshot(page, PROJECT_ROOT, SCREENSHOT_RELATIVE_DIR);
  return {
    success: true,
    message: 'Observation complete',
    data: { actions },
    screenshot: screenshotPath,
  };
}

async function captureScreenshot(): Promise<CommandResult> {
  const { page } = await initBrowser();
  const screenshotPath = await takeScreenshot(page, PROJECT_ROOT, SCREENSHOT_RELATIVE_DIR);
  return {
    success: true,
    message: 'Screenshot captured',
    screenshot: screenshotPath,
  };
}

async function status(): Promise<CommandResult> {
  const cdpPort = config.browser.cdp_port;
  const chromeRunning = await isChromeListening(cdpPort);
  const pidInfo = existsSync(PID_FILE) ? JSON.parse(readFileSync(PID_FILE, 'utf8')) : null;

  return {
    success: true,
    data: {
      chromeRunning,
      cdpPort,
      pidInfo,
      profileDir: resolveProjectPath(config.browser.profile_dir),
      downloadsDir: DOWNLOADS_DIR,
      screenshotsDir: resolveProjectPath(SCREENSHOT_RELATIVE_DIR),
    },
    message: chromeRunning ? 'Chrome debugging session detected' : 'Chrome session not detected',
  };
}

function printUsage() {
  console.log(`\nBrowser Skill CLI\n`);
  console.log('Usage:');
  console.log('  browser navigate <url>');
  console.log('  browser act "<action>"');
  console.log('  browser extract "<instruction>" "{\\"field\\":\\"type\\"}"');
  console.log('  browser observe "<goal>"');
  console.log('  browser screenshot');
  console.log('  browser status');
  console.log('  browser close');
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || ['-h', '--help', 'help'].includes(command)) {
    printUsage();
    process.exit(0);
  }

  let result: CommandResult;

  try {
    switch (command) {
      case 'navigate':
        if (args.length < 2) throw new Error('Usage: browser navigate <url>');
        result = await navigate(args[1]);
        break;
      case 'act':
        if (args.length < 2) throw new Error('Usage: browser act "<action>"');
        result = await act(args.slice(1).join(' '));
        break;
      case 'extract':
        if (args.length < 2) throw new Error('Usage: browser extract "<instruction>" [schema]');
        result = await extract(args[1], args[2]);
        break;
      case 'observe':
        if (args.length < 2) throw new Error('Usage: browser observe "<goal>"');
        result = await observe(args.slice(1).join(' '));
        break;
      case 'screenshot':
        result = await captureScreenshot();
        break;
      case 'status':
        result = await status();
        break;
      case 'close':
        result = await closeBrowser();
        break;
      default:
        throw new Error(`Unknown command: ${command}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result = {
      success: false,
      error: message,
    };
  }

  console.log(JSON.stringify(result, null, 2));

  if (!result.success && command !== 'close') {
    await closeBrowser();
    process.exit(1);
  }

  if (command === 'close') {
    process.exit(result.success ? 0 : 1);
  } else {
    process.exit(0);
  }
}

process.on('SIGINT', async () => {
  await closeBrowser();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await closeBrowser();
  process.exit(0);
});

main().catch((error) => {
  console.error(JSON.stringify({ success: false, error: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
});
