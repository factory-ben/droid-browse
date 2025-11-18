import { Page } from '@browserbasehq/stagehand';
import { existsSync, cpSync, mkdirSync } from 'fs';
import { platform } from 'os';
import { join } from 'path';

export function findLocalChrome(): string | undefined {
  const systemPlatform = platform();
  const chromePaths: string[] = [];

  if (systemPlatform === 'darwin') {
    chromePaths.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      `${process.env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
      `${process.env.HOME}/Applications/Chromium.app/Contents/MacOS/Chromium`
    );
  } else if (systemPlatform === 'win32') {
    chromePaths.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
      `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
      `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
      'C:\\Program Files\\Chromium\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Chromium\\Application\\chrome.exe'
    );
  } else {
    chromePaths.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
      '/usr/local/bin/google-chrome',
      '/usr/local/bin/chromium',
      '/opt/google/chrome/chrome',
      '/opt/google/chrome/google-chrome'
    );
  }

  for (const path of chromePaths) {
    if (path && existsSync(path)) {
      return path;
    }
  }

  return undefined;
}

export function getChromeUserDataDir(): string | undefined {
  const systemPlatform = platform();

  if (systemPlatform === 'darwin') {
    return `${process.env.HOME}/Library/Application Support/Google/Chrome`;
  }
  if (systemPlatform === 'win32') {
    return `${process.env.LOCALAPPDATA}\\Google\\Chrome\\User Data`;
  }
  return `${process.env.HOME}/.config/google-chrome`;
}

export function prepareChromeProfile(projectRoot: string) {
  const sourceUserDataDir = getChromeUserDataDir();
  if (!sourceUserDataDir) return;

  const tempUserDataDir = join(projectRoot, '.chrome-profile');

  if (!existsSync(tempUserDataDir)) {
    const dim = '\x1b[2m';
    const reset = '\x1b[0m';

    console.log(`${dim}Copying Chrome profile to .chrome-profile/ (this may take a minute)...${reset}`);
    mkdirSync(tempUserDataDir, { recursive: true });

    const sourceDefaultProfile = join(sourceUserDataDir, 'Default');
    const destDefaultProfile = join(tempUserDataDir, 'Default');

    if (existsSync(sourceDefaultProfile)) {
      cpSync(sourceDefaultProfile, destDefaultProfile, { recursive: true });
      console.log(`${dim}✓ Profile copied successfully${reset}\n`);
    } else {
      console.log(`${dim}No existing profile found, using fresh profile${reset}\n`);
    }
  }
}

export async function takeScreenshot(page: Page, projectRoot: string, relativeDir = 'agent/browser_screenshots') {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const screenshotDir = join(projectRoot, relativeDir);
  const screenshotPath = join(screenshotDir, `screenshot-${timestamp}.png`);

  if (!existsSync(screenshotDir)) {
    mkdirSync(screenshotDir, { recursive: true });
  }

  const context = page.context();
  const client = await context.newCDPSession(page);
  const screenshotResult = await client.send('Page.captureScreenshot', {
    format: 'png',
    quality: 100,
    fromSurface: false,
  });

  const fs = await import('fs');
  const sharp = (await import('sharp')).default;
  const buffer = Buffer.from(screenshotResult.data, 'base64');

  const image = sharp(buffer);
  const metadata = await image.metadata();
  const { width, height } = metadata;

  let finalBuffer: Buffer = buffer;

  if (width && height && (width > 2000 || height > 2000)) {
    finalBuffer = await sharp(buffer)
      .resize(2000, 2000, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png()
      .toBuffer();
  }

  fs.writeFileSync(screenshotPath, finalBuffer);
  return screenshotPath;
}
