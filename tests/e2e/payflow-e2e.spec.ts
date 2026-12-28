import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('PayFlow E2E Web & Acessibilidade WCAG 2.1 (Chromium)', () => {
  test.beforeEach(async ({ request }) => {
    await request.post('/api/test/reset');
  });

  test('1. deve impedir login de usuário bloqueado e exibir alerta acessível', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('email-input').fill('bloqueado@payflow.dev');
    await page.getByTestId('password-input').fill('QaPassword@2026');
    await page.getByTestId('login-submit').click();

    await expect(page.getByTestId('login-error')).toBeVisible();
    await expect(page.getByTestId('login-error')).toContainText('Usuário bloqueado');
  });

  test('2. jornada completa: Login -> Carrinho -> Pedido Pix -> Webhook -> PAID + baixa de estoque', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('email-input').fill('qa@payflow.dev');
    await page.getByTestId('password-input').fill('QaPassword@2026');
    await page.getByTestId('login-submit').click();

    await expect(page.getByTestId('user-badge')).toContainText('João Obata');
    await expect(page.getByTestId('stock-1')).toHaveText('10');

    // Adiciona 1x Teclado (R$ 350,00) + 1x Mouse (R$ 180,00) = R$ 530,00
    await page.getByTestId('add-product-1').click();
    await page.getByTestId('add-product-2').click();
    await expect(page.getByTestId('cart-summary')).toContainText('2 itens');

    // Gera Pedido Pix (PENDING)
    await page.getByTestId('checkout-btn').click();
    const statusBadge = page.getByTestId('order-status-1001');
    await expect(statusBadge).toHaveText('PENDING');

    // Dispara Webhook Pix pela UI e valida atualização para PAID + baixa de estoque
    await page.getByTestId('pay-webhook-1001').click();
    await expect(statusBadge).toHaveText('PAID');
    await expect(page.getByTestId('stock-1')).toHaveText('9');
    await expect(page.getByTestId('stock-2')).toHaveText('7');
  });

  test('3. auditoria WCAG 2.1 A/AA (axe-core) — 0 violações críticas ou sérias na UI', async ({ page }) => {
    await page.goto('/');
    const loginScan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const criticalLogin = loginScan.violations.filter((v) =>
      ['critical', 'serious'].includes(v.impact || '')
    );
    expect(criticalLogin, JSON.stringify(criticalLogin, null, 2)).toEqual([]);

    // Loga e audita também a tela interna do catálogo
    await page.getByTestId('email-input').fill('qa@payflow.dev');
    await page.getByTestId('password-input').fill('QaPassword@2026');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('products-grid')).toBeVisible();

    const appScan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const criticalApp = appScan.violations.filter((v) =>
      ['critical', 'serious'].includes(v.impact || '')
    );
    expect(criticalApp, JSON.stringify(criticalApp, null, 2)).toEqual([]);
  });
});
