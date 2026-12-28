const crypto = require('crypto');

function createStore() {
  const state = {
    users: [
      { id: 1, email: 'qa@payflow.dev', password: 'QaPassword@2026', name: 'João Obata', status: 'ACTIVE' },
      { id: 2, email: 'bloqueado@payflow.dev', password: 'QaPassword@2026', name: 'Usuário Bloqueado', status: 'BLOCKED' }
    ],
    products: [
      { id: 1, sku: 'QA-KBD-01', name: 'Teclado Mecânico Pro', priceCents: 35000, stockQty: 10 },
      { id: 2, sku: 'QA-MSE-02', name: 'Mouse Wireless Precision', priceCents: 18000, stockQty: 8 },
      { id: 3, sku: 'QA-HST-03', name: 'Headset Studio USB', priceCents: 42000, stockQty: 5 },
      { id: 4, sku: 'QA-HUB-04', name: 'Hub USB-C 8-em-1', priceCents: 21000, stockQty: 2 }
    ],
    orders: [],
    payments: [],
    webhookEvents: [],
    tokens: new Map(),
    nextOrderId: 1001,
    nextPaymentId: 5001
  };

  function reset() {
    state.products[0].stockQty = 10;
    state.products[1].stockQty = 8;
    state.products[2].stockQty = 5;
    state.products[3].stockQty = 2;
    state.orders.length = 0;
    state.payments.length = 0;
    state.webhookEvents.length = 0;
    state.tokens.clear();
    state.nextOrderId = 1001;
    state.nextPaymentId = 5001;
  }

  function issueToken(user) {
    const token = 'Bearer pf_' + crypto.randomBytes(24).toString('hex');
    state.tokens.set(token, { userId: user.id, email: user.email, name: user.name });
    return token;
  }

  function verifyToken(authHeader) {
    if (!authHeader || typeof authHeader !== 'string') return null;
    return state.tokens.get(authHeader) || null;
  }

  return { state, reset, issueToken, verifyToken };
}

module.exports = { createStore };
