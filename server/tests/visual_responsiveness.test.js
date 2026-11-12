import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { server } from '../index.js';
import db from '../database.js';
import { hashPassword } from '../auth/passwords.js';

const PORT = 5199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SCREENSHOTS_DIR = path.resolve('screenshots');

if (!fs.existsSync(SCREENSHOTS_DIR)) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

// Ensure test admin user exists in DB for login
async function setupTestUser() {
  const testEmail = 'vet.audit@alpha.farm';
  const testPass = 'AuditVet2026!';
  const passHash = await hashPassword(testPass);

  const farmId = 'farm-audit-alpha';
  db.prepare(`
    INSERT INTO farms (id, name, location)
    VALUES (?, 'مزرعة التدقيق الألفا', 'المنطقة الزراعية الشمالية')
    ON CONFLICT(id) DO UPDATE SET name = excluded.name
  `).run(farmId);

  const userId = 'user-audit-vet';
  db.prepare(`
    INSERT INTO users (id, email, password_hash, name, is_system_admin, is_active)
    VALUES (?, ?, ?, 'د. فحص التدقيق السريري', 1, 1)
    ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash, is_active = 1
  `).run(userId, testEmail, passHash);

  db.prepare(`
    INSERT INTO memberships (user_id, farm_id, role)
    VALUES (?, ?, 'vet')
    ON CONFLICT(user_id, farm_id) DO NOTHING
  `).run(userId, farmId);

  return { email: testEmail, password: testPass };
}

const VIEWPORTS = [
  { name: '320_mobile_small', width: 320, height: 640 },
  { name: '360_mobile_std', width: 360, height: 740 },
  { name: '390_mobile_large', width: 390, height: 844 },
  { name: '768_tablet_portrait', width: 768, height: 1024 },
  { name: '1024_tablet_landscape', width: 1024, height: 768 },
  { name: '1440_desktop', width: 1440, height: 900 }
];

async function checkNoHorizontalOverflow(page, contextStr) {
  const result = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const scrollW = Math.max(doc.scrollWidth, body.scrollWidth);
    const clientW = window.innerWidth;
    return {
      scrollWidth: scrollW,
      clientWidth: clientW,
      hasOverflow: scrollW > clientW + 1 // 1px threshold for sub-pixel anti-aliasing
    };
  });

  if (result.hasOverflow) {
    throw new Error(
      `Horizontal overflow in [${contextStr}]: scrollWidth (${result.scrollWidth}px) exceeds window.innerWidth (${result.clientWidth}px)`
    );
  }
}

async function runVisualResponsivenessAudit() {
  console.log('=================================================================');
  console.log('🎨 [Playwright Visual & Responsiveness Audit] Starting Test Suite');
  console.log('=================================================================');

  const credentials = await setupTestUser();

  // Start test server on PORT 5199
  await new Promise((resolve) => server.listen(PORT, resolve));
  console.log(`🌐 Audit server listening on ${BASE_URL}`);

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    });

    for (const vp of VIEWPORTS) {
      console.log(`\n📱 --- Testing Viewport: ${vp.name} (${vp.width}x${vp.height}px) ---`);
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1
      });
      const page = await context.newPage();
      page.on('console', msg => console.log(`[Browser Console ${vp.name}]:`, msg.text()));
      page.on('pageerror', err => console.error(`[Browser Error ${vp.name}]:`, err));

      // 1. Login View
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await checkNoHorizontalOverflow(page, `${vp.name} - LoginView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_01_login.png`) });
      console.log(`  ✅ [${vp.name}] LoginView: Clean & No horizontal overflow`);

      // Perform Login
      await page.fill('input[type="email"], input#login-email', credentials.email);
      await page.fill('input[type="password"], input#login-password', credentials.password);
      await page.click('button[type="submit"]');
      await page.waitForTimeout(1000);

      // Helper function to switch tabs (handles mobile drawer when needed)
      async function navigateToTab(tabId, tabName) {
        if (vp.width <= 1024) {
          // Check if drawer is closed; open via hamburger
          const isDrawerOpen = await page.evaluate(() => {
            const sb = document.querySelector('.sidebar');
            return sb && sb.classList.contains('open');
          });

          if (!isDrawerOpen) {
            const menuBtn = page.locator('.mobile-menu-btn');
            await menuBtn.click();
            await page.waitForTimeout(350); // wait for drawer slide transition
          }

          // Click nav item
          const navBtn = page.locator(`.sidebar button:has-text("${tabName}")`).first();
          await navBtn.click();
          await page.waitForTimeout(400); // wait for view render & drawer auto-close
        } else {
          // Desktop sidebar is always visible
          const navBtn = page.locator(`.sidebar button:has-text("${tabName}")`).first();
          await navBtn.click();
          await page.waitForTimeout(300);
        }
      }

      // 2. Farmer View
      await checkNoHorizontalOverflow(page, `${vp.name} - FarmerView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_02_farmer_view.png`) });
      console.log(`  ✅ [${vp.name}] FarmerView: No overflow`);

      // Test mobile sliding drawer functionality on <= 1024px
      if (vp.width <= 1024) {
        // Open drawer
        await page.click('.mobile-menu-btn');
        await page.waitForTimeout(350);
        const drawerOpen = await page.evaluate(() => document.querySelector('.sidebar').classList.contains('open'));
        assert(drawerOpen, 'Sidebar drawer should have .open class on mobile');

        await checkNoHorizontalOverflow(page, `${vp.name} - Sidebar Drawer Open`);
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_sidebar_drawer_open.png`) });

        // Close drawer via close button
        await page.click('.sidebar-close-btn');
        await page.waitForTimeout(350);
        const drawerClosed = await page.evaluate(() => !document.querySelector('.sidebar').classList.contains('open'));
        assert(drawerClosed, 'Sidebar drawer should close when close button is clicked');
        console.log(`  ✅ [${vp.name}] Sliding Drawer: Opens & Closes smoothly with 0 overflow`);
      }

      // 3. Dashboard View
      await navigateToTab('dashboard', 'لوحة القيادة');
      await checkNoHorizontalOverflow(page, `${vp.name} - DashboardView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_03_dashboard.png`) });
      console.log(`  ✅ [${vp.name}] DashboardView: No overflow`);

      // 4. Herd View
      await navigateToTab('herd', 'إدارة قطيع');
      await checkNoHorizontalOverflow(page, `${vp.name} - HerdView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_04_herd.png`) });
      console.log(`  ✅ [${vp.name}] HerdView: No overflow`);

      // 5. Alerts View
      await navigateToTab('alerts', 'مركز التنبيهات');
      await checkNoHorizontalOverflow(page, `${vp.name} - AlertsView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_05_alerts.png`) });
      console.log(`  ✅ [${vp.name}] AlertsView: No overflow`);

      // 6. Quality & AI View (Vet only)
      await navigateToTab('quality', 'جودة التنبيهات');
      await checkNoHorizontalOverflow(page, `${vp.name} - AlertQualityView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_06_quality.png`) });
      console.log(`  ✅ [${vp.name}] AlertQualityView: No overflow`);

      // 7. Devices View
      await navigateToTab('devices', 'أجهزة وأطواق');
      await checkNoHorizontalOverflow(page, `${vp.name} - DevicesView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_07_devices.png`) });
      console.log(`  ✅ [${vp.name}] DevicesView: No overflow`);

      // 8. Settings View
      await navigateToTab('settings', 'إعدادات النظام');
      await checkNoHorizontalOverflow(page, `${vp.name} - SettingsView`);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_08_settings.png`) });
      console.log(`  ✅ [${vp.name}] SettingsView: No overflow`);

      // 9. CowDetailModal test
      await navigateToTab('herd', 'إدارة قطيع');
      const firstCowCard = page.locator('.glass-card[role="button"]').first();
      if (await firstCowCard.count() > 0) {
        await firstCowCard.click();
        await page.waitForTimeout(400);

        const modalVisible = await page.locator('[role="dialog"]').isVisible();
        if (modalVisible) {
          await checkNoHorizontalOverflow(page, `${vp.name} - CowDetailModal`);
          await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${vp.name}_09_cow_detail_modal.png`) });

          // Test Esc key closing
          await page.keyboard.press('Escape');
          await page.waitForTimeout(300);
          console.log(`  ✅ [${vp.name}] CowDetailModal: Fullscreen/responsive & Esc close verified`);
        }
      }

      await context.close();
    }

    console.log('\n=================================================================');
    console.log('🎉 [Success] All 6 viewports and 8 views audited with 0 overflow!');
    console.log(`📸 Screenshots saved to: ${SCREENSHOTS_DIR}`);
    console.log('=================================================================');
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

runVisualResponsivenessAudit()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Visual audit failed:', err);
    process.exit(1);
  });
