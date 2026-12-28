# PayFlow QA Demo — Aplicação Real (Checkout & Webhooks Pix) + Pirâmide Completa de Testes

Projeto **demonstrativo real Full-Stack** criado especificamente para avaliação técnica de **Quality Assurance (QA) & Quality Engineering**: uma plataforma funcional de **Checkout e Pagamentos Pix com Webhooks Idempotentes** (Node.js/Express + UI Web acessível) acompanhada de sua **pirâmide completa de testes automatizados** (**API REST + JSON Schema + Segurança OWASP + E2E Web Chromium + Acessibilidade WCAG 2.1**), rodando automaticamente no **GitHub Actions**.

[![PayFlow Full QA CI](https://github.com/joaoobata/qa-payflow-demo/actions/workflows/payflow-qa-ci.yml/badge.svg)](https://github.com/joaoobata/qa-payflow-demo/actions/workflows/payflow-qa-ci.yml)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-João%20Obata-0A66C2?style=flat&logo=linkedin)](https://www.linkedin.com/in/joao-obata/)

---

## O que este projeto demonstra na prática

### 1. Aplicação Real (`src/server.js` + `public/index.html`)
- **Autenticação com Bearer Token** (usuário ativo e bloqueado `403`).
- **Catálogo com controle de estoque** e cálculo de total **100% server-side** (imune a manipulação de preço no front-end).
- **Webhook Pix Idempotente (`POST /api/webhooks/pix`):** garante que reenvios duplicados do mesmo `eventId` sejam ignorados sem baixar estoque duas vezes e valida conciliação financeira (`422` se valor divergir).
- **Endpoint de Auditoria de Integridade (`GET /api/health`):** verifica em tempo real estoque negativo, pedidos `PAID` sem pagamento aprovado e divergências de soma.
- **Interface Web pronta para demonstração ao vivo (`http://localhost:3333`):** login, carrinho, geração de pedido Pix e simulador de webhook com atualização de status e estoque.

### 2. Pirâmide de Testes Automatizados (**14 testes reais**)

| Camada | Arquivo | O que é validado |
| :--- | :--- | :--- |
| **API REST & Contratos (7 testes)** | `tests/api/payflow-api.spec.ts` | Login `200`/`403`, JSON Schema (AJV), estoque insuficiente (`409`), valor divergente no webhook (`422`), **idempotência de webhook duplicado** e auditoria `/api/health` |
| **Segurança OWASP (4 testes)** | `tests/security/payflow-security.spec.ts` | Auth bypass (`401`), tentativa de **manipulação de preço no cliente (Price Tampering)**, headers defensivos (`nosniff`, `DENY`, sem `X-Powered-By`) e JSON malformado sem stack trace |
| **E2E Web & WCAG A11y (3 testes)** | `tests/e2e/payflow-e2e.spec.ts` | Fluxo completo no Chromium (Login → Carrinho → Pedido Pix → Webhook → `PAID` + baixa de estoque) + **auditoria WCAG 2.1 A/AA com `@axe-core/playwright` (0 violações críticas)** |

---

## Como Executar em 2 Comandos

```bash
# 1. Instalar dependências e o navegador Chromium do Playwright
npm install
npx playwright install chromium

# 2. Rodar toda a pirâmide de testes (sobe o servidor PayFlow automaticamente!)
npm test

# Ou subir a aplicação real para testar manualmente no navegador (http://localhost:3333)
npm start
```

---

## Evidência Real de Execução (**14/14 aprovados em 2.7s**)

```text
Running 14 tests using 1 worker

  ✓  1 API: bloqueio de usuário BLOCKED (403)
  ✓  2 API: autenticação Bearer token (200)
  ✓  3 API: bloqueio de quantidade acima do estoque (409 Conflict)
  ✓  4 API: criação de pedido PENDING + contrato JSON Schema AJV (201)
  ✓  5 API: rejeição de valor divergente no webhook Pix (422)
  ✓  6 API: aprovação Pix + baixa de estoque 1x + IDEMPOTÊNCIA no reenvio duplicado (200)
  ✓  7 API: auditoria de integridade /api/health com 0 divergências
  ✓  8 E2E: alerta acessível para usuário bloqueado no Chromium
  ✓  9 E2E: jornada completa Login -> Carrinho -> Pedido Pix -> Webhook -> PAID + estoque
  ✓ 10 A11y: auditoria WCAG 2.1 A/AA (@axe-core/playwright) com 0 violações críticas/sérias
  ✓ 11 Security: bloqueio de Auth Bypass sem token ou com token forjado (401)
  ✓ 12 Security: proteção contra Price Tampering (cálculo 100% server-side)
  ✓ 13 Security: headers defensivos (nosniff, DENY, sem X-Powered-By)
  ✓ 14 Security: rejeição de JSON malformado (400) sem vazamento de stack trace

  14 passed (2.7s)
```
