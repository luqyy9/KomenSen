import { test, expect } from '@playwright/test';

test('renders the sign-in screen', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Housemate Hub' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
});
