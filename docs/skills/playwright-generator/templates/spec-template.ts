// {{MODULE}} · {{FEATURE}} | {{EXECUTION_MODE}} | {{GENERATE_TIME}}
// 来源 {{SOURCE_FILE}}
import { test, expect as baseExpect, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 10_000 });
test.use({ navigationTimeout: 30_000, actionTimeout: 10_000 });

// {{SELECTORS}}

async function navigateToModule(page: Page) {
  const target = new URL('{{MODULE_URL}}', '{{BASE_URL}}').href;
  const response = await page.goto(target, { waitUntil: 'domcontentloaded' });
  expect(response?.ok(), '目标页面加载失败').toBe(true);
  await expect(page.getByTestId('{{READY_TEST_ID}}')).toBeVisible();
}

test.describe('{{MODULE}} - {{FEATURE}}', () => {
  test.describe.configure({ retries: 0, timeout: 90_000 });
  // {{TEST_SUITES}}
});
