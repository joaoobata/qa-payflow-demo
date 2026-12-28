import { test, expect } from '@playwright/test';

test.describe('PayFlow Security Checks — OWASP API Top 10', () => {
  test.beforeAll(async ({ request }) => {
    await request.post('/api/test/reset');
  });

  test('1. Auth Bypass — deve negar acesso a /api/orders sem token ou com token forjado (401)', async ({ request }) => {
    const noToken = await request.get('/api/orders');
    expect(noToken.status()).toBe(401);

    const fakeToken = await request.get('/api/orders', {
      headers: { Authorization: 'Bearer pf_token_forjado_invalido' }
    });
    expect(fakeToken.status()).toBe(401);
  });

  test('2. Price Tampering — servidor deve ignorar preço manipulado enviado pelo cliente', async ({ request }) => {
    const login = await request.post('/api/auth/login', {
      data: { email: 'qa@payflow.dev', password: 'QaPassword@2026' }
    });
    const { authorization } = await login.json();

    // Cliente tenta manipular unitCents para 1 centavo e totalCents para 1
    const orderRes = await request.post('/api/orders', {
      headers: { Authorization: authorization },
      data: {
        totalCents: 1,
        items: [{ productId: 1, qty: 1, unitCents: 1, priceCents: 1 }]
      }
    });
    expect(orderRes.status()).toBe(201);
    const order = await orderRes.json();
    // Servidor obrigatoriamente usa o preço real do banco (35000 centavos)
    expect(order.totalCents).toBe(35000);
  });

  test('3. Security Headers — deve expor headers defensivos e ocultar X-Powered-By', async ({ request }) => {
    const res = await request.get('/api/health');
    const headers = res.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('4. Malformed JSON — não deve vazar stack trace interno (400 limpo)', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      data: '{"email": "quebrado"'
    });
    expect(res.status()).toBe(400);
    const raw = await res.text();
    expect(raw.toLowerCase()).not.toContain('syntaxerror');
    expect(raw.toLowerCase()).not.toContain('node_modules');
  });
});
