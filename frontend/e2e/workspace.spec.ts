import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const screenshotDirectory = fileURLToPath(new URL('../../docs/progress/screens/', import.meta.url));

test('live mock-builder backend loads the demo and saves welcome/workspace themes', async ({ page }) => {
  await mkdir(screenshotDirectory, { recursive: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  const projectResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/project' && response.request().method() === 'GET',
  );
  await page.goto('/');

  const projectResponse = await projectResponsePromise;
  expect(projectResponse.status()).toBe(200);
  const project = await projectResponse.json();
  expect(project.manifest.title).toBe('Electromagnetic Induction');
  expect(project.slides).toHaveLength(6);

  const health = await page.evaluate(async () => {
    const response = await fetch('/api/health');
    return { status: response.status, payload: await response.json() };
  });
  expect(health.status).toBe(200);
  expect(health.payload.builderMode).toBe('mock');
  const missingArtifactStatus = await page.evaluate(async () =>
    (await fetch('/artifacts/001-title/build/placeholder.pdf')).status,
  );
  expect(missingArtifactStatus).toBe(404);
  await expect(page.getByText('Live API')).toBeVisible();
  await expect(page.getByRole('button', { name: /Magnetic flux/i })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: `${screenshotDirectory}/workspace-dark.png`, fullPage: true });

  await page.getByRole('button', { name: 'Theme: dark. Change theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: `${screenshotDirectory}/workspace-light.png`, fullPage: true });

  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Welcome screen' }).click();
  await expect(page.getByText('SOURCE-FIRST PRESENTATION STUDIO')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Theme: light. Change theme' })).toBeVisible();
  await page.screenshot({ path: `${screenshotDirectory}/welcome-light.png`, fullPage: true });

  await page.getByRole('button', { name: 'Theme: light. Change theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: `${screenshotDirectory}/welcome-dark.png`, fullPage: true });
});

test('kitchen sink demonstrates the primitive set', async ({ page }) => {
  await page.goto('/kitchen-sink');
  await expect(page.getByRole('heading', { name: 'Component kitchen sink' })).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Resize panes' })).toBeVisible();
  await page.getByRole('button', { name: 'Open dialog' }).click();
  await expect(page.getByRole('dialog', { name: 'Accessible dialog' })).toBeVisible();
});
