
import { test, expect } from '@playwright/test';

test.describe('EduQuestAI Prep E2E', () => {
  test('should load the model selector', async ({ page }) => {
    await page.goto('http://localhost:3000');
    await expect(page.locator('h1')).toContainText('Configure AI Core');
  });

  test('should navigate through setup', async ({ page }) => {
    await page.goto('http://localhost:3000');
    
    // Select Google Gemini (it's the first one, but let's be explicit)
    await page.click('button[aria-label*="Google Gemini"]');
    
    // Fill a dummy key
    await page.fill('input[placeholder="Secret value"] >> nth=0', 'dummy-key');
    
    // Click "Initialize Intelligence Core"
    await page.click('text=Initialize Intelligence Core');
    
    // Should be on Setup Screen - wait for it
    await expect(page.locator('h1')).toContainText('EduQuestAI Pro', { timeout: 10000 });
    
    // Click "Research My Syllabus"
    await page.click('text=Research My Syllabus');
    
    // Should show loading - wait for it
    await expect(page.locator('h2')).toContainText('AI Research in Progress', { timeout: 10000 });
  });
});
