import { test, expect } from '@playwright/test';
import Ajv from 'ajv';

const ajv = new Ajv({ allErrors: true });

const orderSchema = {
  type: 'object',
  required: ['id', 'userId', 'status', 'totalCents', 'items', 'pixCode', 'createdAt'],
  properties: {
    id: { type: 'integer' },
    userId: { type: 'integer' },
    status: { type: 'string', enum: ['PENDING', 'PAID', 'CANCELLED'] },
    totalCents: { type: 'integer', minimum: 1 },
    pixCode: { type: 'string', minLength: 10 },
    items: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['productId', 'sku', 'name', 'qty', 'unitCents'],
        properties: {
          productId: { type: 'integer' },
          sku: { type: 'string' },
          name: { type: 'string' },
          qty: { type: 'integer', minimum: 1 },
          unitCents: { type: 'integer', minimum: 1 }
        }
      }
    }
  }
};

test.describe.serial('PayFlow API REST — Contratos, Regras de Negócio & Webhook Pix Idempotente', () => {
  let token = '';
  let orderId = 0;

  test.beforeAll(async ({ request }) => {
    await request.post('/api/test/reset');
  });

  test('1. POST /api/auth/login — deve bloquear usuário com status BLOCKED (403)', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      data: { email: 'bloqueado@payflow.dev', password: 'QaPassword@2026' }
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).error).toBe('USER_BLOCKED');
  });

  test('2. POST /api/auth/login — deve autenticar usuário ativo e retornar Bearer token (200)', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      data: { email: 'qa@payflow.dev', password: 'QaPassword@2026' }
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.authorization).toMatch(/^Bearer pf_/);
    token = body.authorization;
  });

  test('3. POST /api/orders — deve bloquear quantidade acima do estoque (409 Conflict)', async ({ request }) => {
    const res = await request.post('/api/orders', {
      headers: { Authorization: token },
      data: { items: [{ productId: 4, qty: 99 }] }
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toBe('OUT_OF_STOCK');
  });

  test('4. POST /api/orders — deve criar pedido PENDING validando contrato JSON Schema (201)', async ({ request }) => {
    const res = await request.post('/api/orders', {
      headers: { Authorization: token },
      data: {
        items: [
          { productId: 1, qty: 1 }, // R$ 350,00
          { productId: 2, qty: 2 }  // 2x R$ 180,00 = R$ 360,00
        ]
      }
    });
    expect(res.status()).toBe(201);
    const order = await res.json();
    const validate = ajv.compile(orderSchema);
    expect(validate(order), JSON.stringify(validate.errors)).toBe(true);
    expect(order.totalCents).toBe(71000);
    expect(order.status).toBe('PENDING');
    orderId = order.id;
  });

  test('5. POST /api/webhooks/pix — deve rejeitar valor divergente do pedido (422 Unprocessable)', async ({ request }) => {
    const res = await request.post('/api/webhooks/pix', {
      data: {
        eventId: 'evt_mismatch_001',
        eventType: 'payment.approved',
        orderId,
        amountCents: 1000 // Divergente de 71000
      }
    });
    expect(res.status()).toBe(422);
    expect((await res.json()).error).toBe('AMOUNT_MISMATCH');
  });

  test('6. POST /api/webhooks/pix — deve aprovar pagamento, baixar estoque 1x e ser IDEMPOTENTE no reenvio', async ({ request }) => {
    // 1º disparo do webhook
    const first = await request.post('/api/webhooks/pix', {
      data: {
        eventId: 'evt_pix_idemp_1001',
        eventType: 'payment.approved',
        orderId,
        amountCents: 71000
      }
    });
    expect(first.status()).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.status).toBe('processed');
    expect(firstBody.idempotent).toBe(false);
    expect(firstBody.orderStatus).toBe('PAID');

    // 2º disparo duplicado (simula retry do gateway!)
    const replay = await request.post('/api/webhooks/pix', {
      data: {
        eventId: 'evt_pix_idemp_1001',
        eventType: 'payment.approved',
        orderId,
        amountCents: 71000
      }
    });
    expect(replay.status()).toBe(200);
    const replayBody = await replay.json();
    expect(replayBody.status).toBe('ignored');
    expect(replayBody.idempotent).toBe(true);

    // Verifica que o estoque só foi baixado UMA vez (prod 1: 10->9, prod 2: 8->6)
    const prodRes = await request.get('/api/products');
    const { products } = await prodRes.json();
    expect(products.find((p: { id: number }) => p.id === 1).stockQty).toBe(9);
    expect(products.find((p: { id: number }) => p.id === 2).stockQty).toBe(6);
  });

  test('7. GET /api/health — auditoria de integridade deve acusar 0 divergências financeiras ou de estoque', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    const { integrity } = await res.json();
    expect(integrity.negativeStockCount).toBe(0);
    expect(integrity.paidWithoutPaymentCount).toBe(0);
    expect(integrity.totalMismatchCount).toBe(0);
  });
});
