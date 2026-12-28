const express = require('express');
const path = require('path');
const { createStore } = require('./store');

function createApp() {
  const app = express();
  const store = createStore();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Security headers middleware
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.static(path.join(__dirname, '../public')));

  function requireAuth(req, res, next) {
    const session = store.verifyToken(req.headers.authorization);
    if (!session) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Token de acesso ausente ou inválido.' });
    }
    req.user = session;
    return next();
  }

  // Health & Data Integrity Audit endpoint (simula auditoria QA de integridade)
  app.get('/api/health', (req, res) => {
    const negativeStock = store.state.products.filter((p) => p.stockQty < 0);
    const paidWithoutPayment = store.state.orders.filter(
      (o) => o.status === 'PAID' && !store.state.payments.some((p) => p.orderId === o.id && p.status === 'APPROVED')
    );
    const totalMismatch = store.state.orders.filter((o) => {
      const calc = o.items.reduce((acc, it) => acc + it.qty * it.unitCents, 0);
      return calc !== o.totalCents;
    });

    res.status(200).json({
      status: 'ok',
      integrity: {
        negativeStockCount: negativeStock.length,
        paidWithoutPaymentCount: paidWithoutPayment.length,
        totalMismatchCount: totalMismatch.length,
        ordersCount: store.state.orders.length,
        webhooksProcessed: store.state.webhookEvents.length
      }
    });
  });

  // Reset controlado apenas para ambiente de testes/demo
  app.post('/api/test/reset', (req, res) => {
    store.reset();
    res.status(200).json({ message: 'Estado de demonstração reiniciado.' });
  });

  // 1. Autenticação
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password.trim()) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'E-mail e senha são obrigatórios.' });
    }

    const user = store.state.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user || user.password !== password) {
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'E-mail ou senha inválidos.' });
    }

    if (user.status === 'BLOCKED') {
      return res.status(403).json({ error: 'USER_BLOCKED', message: 'Usuário bloqueado. Contate o suporte.' });
    }

    const authorization = store.issueToken(user);
    return res.status(200).json({
      message: 'Login realizado com sucesso',
      authorization,
      user: { id: user.id, name: user.name, email: user.email }
    });
  });

  // 2. Catálogo de Produtos
  app.get('/api/products', (req, res) => {
    res.status(200).json({
      count: store.state.products.length,
      products: store.state.products
    });
  });

  // 3. Pedidos (cálculo 100% server-side — ignora qualquer preço enviado pelo cliente!)
  app.post('/api/orders', requireAuth, (req, res) => {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'EMPTY_CART', message: 'Informe ao menos 1 item no pedido.' });
    }

    const normalizedItems = [];
    let totalCents = 0;

    for (const reqItem of items) {
      const productId = Number(reqItem?.productId);
      const qty = Number(reqItem?.qty);

      if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ error: 'INVALID_ITEM', message: 'Item ou quantidade inválida.' });
      }

      const product = store.state.products.find((p) => p.id === productId);
      if (!product) {
        return res.status(404).json({ error: 'PRODUCT_NOT_FOUND', message: `Produto ${productId} não encontrado.` });
      }

      if (qty > product.stockQty) {
        return res.status(409).json({
          error: 'OUT_OF_STOCK',
          message: `Estoque insuficiente para ${product.name} (disponível: ${product.stockQty}).`
        });
      }

      normalizedItems.push({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        qty,
        unitCents: product.priceCents
      });
      totalCents += qty * product.priceCents;
    }

    const order = {
      id: store.state.nextOrderId++,
      userId: req.user.userId,
      status: 'PENDING',
      totalCents,
      items: normalizedItems,
      pixCode: `00020126580014br.gov.bcb.pix0136payflow-order-${Date.now()}`,
      createdAt: new Date().toISOString()
    };

    store.state.orders.push(order);
    return res.status(201).json(order);
  });

  app.get('/api/orders', requireAuth, (req, res) => {
    const userOrders = store.state.orders.filter((o) => o.userId === req.user.userId);
    res.status(200).json({ count: userOrders.length, orders: userOrders });
  });

  app.get('/api/orders/:id', requireAuth, (req, res) => {
    const order = store.state.orders.find((o) => o.id === Number(req.params.id));
    if (!order) {
      return res.status(404).json({ error: 'ORDER_NOT_FOUND', message: 'Pedido não encontrado.' });
    }
    return res.status(200).json(order);
  });

  // 4. Webhook Pix Idempotente
  app.post('/api/webhooks/pix', (req, res) => {
    const { eventId, eventType, orderId, amountCents } = req.body || {};
    if (typeof eventId !== 'string' || !eventId.trim() || eventType !== 'payment.approved') {
      return res.status(400).json({ error: 'INVALID_WEBHOOK', message: 'Payload de webhook inválido.' });
    }

    // Idempotência: se eventId já foi processado, retorna 200 sem duplicar baixa de estoque
    const existing = store.state.webhookEvents.find((e) => e.eventId === eventId);
    if (existing) {
      return res.status(200).json({
        status: 'ignored',
        idempotent: true,
        message: 'Evento já processado anteriormente.',
        eventId
      });
    }

    const order = store.state.orders.find((o) => o.id === Number(orderId));
    if (!order) {
      return res.status(404).json({ error: 'ORDER_NOT_FOUND', message: 'Pedido não encontrado para este webhook.' });
    }

    // Conciliação financeira rigorosa
    if (Number(amountCents) !== order.totalCents) {
      return res.status(422).json({
        error: 'AMOUNT_MISMATCH',
        message: `Valor pago (${amountCents}) diverge do total do pedido (${order.totalCents}).`
      });
    }

    // Valida e debita estoque de forma atômica
    for (const item of order.items) {
      const product = store.state.products.find((p) => p.id === item.productId);
      if (!product || product.stockQty < item.qty) {
        return res.status(409).json({ error: 'STOCK_CONFLICT', message: 'Estoque insuficiente na confirmação do pagamento.' });
      }
    }
    for (const item of order.items) {
      const product = store.state.products.find((p) => p.id === item.productId);
      product.stockQty -= item.qty;
    }

    order.status = 'PAID';
    const payment = {
      id: store.state.nextPaymentId++,
      orderId: order.id,
      eventId,
      amountCents: order.totalCents,
      status: 'APPROVED',
      paidAt: new Date().toISOString()
    };
    store.state.payments.push(payment);
    store.state.webhookEvents.push({ eventId, eventType, orderId: order.id, processedAt: new Date().toISOString() });

    return res.status(200).json({
      status: 'processed',
      idempotent: false,
      orderId: order.id,
      orderStatus: order.status,
      paymentId: payment.id
    });
  });

  // Fallback para erros JSON malformados sem vazar stack trace
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'MALFORMED_JSON', message: 'Corpo JSON malformado.' });
    }
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Erro interno inesperado.' });
  });

  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3333;
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`PayFlow QA Demo running at http://localhost:${PORT}`);
  });
}

module.exports = { createApp };
