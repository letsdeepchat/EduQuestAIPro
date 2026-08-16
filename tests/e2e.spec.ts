import { test, expect } from '@playwright/test';

test.describe('EduQuestAI Prep E2E', () => {
  test('should load the dashboard setup homepage directly', async ({ page }) => {
    await page.goto('http://localhost:3000');
    await expect(page.locator('h1')).toContainText('EduQuestAI Dashboard');
  });

  test('should navigate to AI core settings when cog is clicked', async ({ page }) => {
    await page.goto('http://localhost:3000');
    
    // Click on the settings cog icon button
    await page.click('button[title="AI model & Token settings"]');
    
    // Should now be on the model selector
    await expect(page.locator('h1')).toContainText('Configure AI Core');
  });

  test('should trigger research flow from homepage', async ({ page }) => {
    await page.goto('http://localhost:3000');
    
    // Click "Research & Create Exam Paper"
    await page.click('text=Research & Create Exam Paper');
    
    // Should show loading - wait for it
    await expect(page.locator('h2')).toContainText('AI Research in Progress', { timeout: 10000 });
  });
});
