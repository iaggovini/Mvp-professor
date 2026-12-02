const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const emptyData = {
  lancamentos: [],
  produtos: [],
  movEstoque: [],
  fiados: [],
  clientes: [],
  vendas: [],
  lixeira: [],
};

async function mockExternalDependencies(page) {
  await page.route('https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.44.0/tabler-icons.min.css', route => {
    route.fulfill({ contentType: 'text/css', body: '' });
  });

  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js', route => {
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        window.supabase = {
          createClient() {
            return {
              from() {
                return {
                  select() { return this; },
                  eq() { return this; },
                  maybeSingle: async () => ({ data: null, error: null }),
                  upsert: async () => ({ error: null })
                };
              }
            };
          }
        };
      `,
    });
  });

  await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', route => {
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        window.__pdfSaves = [];
        window.jspdf = {
          jsPDF: function () {
            this.text = function () {};
            this.setFontSize = function () {};
            this.setTextColor = function () {};
            this.lastAutoTable = { finalY: 42 };
            this.autoTable = function () {
              this.lastAutoTable = { finalY: 42 };
            };
            this.save = function (name) { window.__pdfSaves.push(name); };
          }
        };
      `,
    });
  });

  await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js', route => {
    route.fulfill({ contentType: 'application/javascript', body: '' });
  });
}

async function loginBySession(page, data = emptyData) {
  await page.addInitScript(({ authUser, storageData }) => {
    localStorage.clear();
    localStorage.setItem('loja_auth_user', JSON.stringify(authUser));
    localStorage.setItem('loja_data_v2', JSON.stringify(storageData));
  }, {
    authUser: { username: 'professor', role: 'Dono' },
    storageData: data,
  });
}

async function openApp(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await mockExternalDependencies(page);
  await page.goto('/');
  await page.locator('#loading-overlay').waitFor({ state: 'hidden' });

  return errors;
}

function navButton(page, section) {
  return page.locator(`.sidebar .nav button[onclick*="'${section}'"]`);
}

test('abre a tela de login quando nao ha sessao', async ({ page }) => {
  const errors = await openApp(page);

  await expect(page.locator('#login-screen')).toBeVisible();
  await expect(page.locator('#login-user')).toBeVisible();
  expect(errors).toEqual([]);
});

test('carrega o app autenticado e navega pelas secoes principais', async ({ page }) => {
  await loginBySession(page);
  const errors = await openApp(page);

  await expect(page.locator('#login-screen')).toBeHidden();
  await expect(page.locator('.top-header')).toBeVisible();

  for (const section of ['vendas', 'estoque', 'fiados', 'produtos', 'relatorio', 'financeiro']) {
    await navButton(page, section).click();
    await expect(page.locator(`#sec-${section}`)).toHaveClass(/active/);
  }

  expect(errors).toEqual([]);
});

test('cadastra produto e registra lancamento financeiro', async ({ page }) => {
  await loginBySession(page);
  const errors = await openApp(page);

  await navButton(page, 'produtos').click();
  await page.locator('#prod-nome').fill('Caneta Teste');
  await page.locator('#prod-cat').fill('Papelaria');
  await page.locator('#prod-custo').fill('1.50');
  await page.locator('#prod-venda').fill('3.00');
  await page.locator('#prod-min').fill('2');
  await page.locator('#prod-ini').fill('10');
  await page.locator('#prod-submit-button').click();
  await expect(page.locator('#tabela-produtos')).toContainText('Caneta Teste');

  await navButton(page, 'financeiro').click();
  await page.locator('#fin-desc').fill('Lancamento Teste');
  await page.locator('#fin-valor').fill('25.90');
  await page.locator('button[onclick="addLancamento()"]').click();
  await expect(page.locator('#tabela-lancamentos')).toContainText('Lancamento Teste');

  expect(errors).toEqual([]);
});

test('finaliza uma venda com produto em estoque', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    produtos: [{
      id: 101,
      nome: 'Lapis Teste',
      cat: 'Papelaria',
      custo: 1,
      venda: 2.5,
      min: 1,
      estoqueInicial: 5,
    }],
  });
  const errors = await openApp(page);

  await navButton(page, 'vendas').click();
  await page.locator('#venda-produto-busca').fill('Lapis');
  await page.locator('#venda-produto-dropdown .pdv-item').first().click();
  await page.locator('button[onclick="addItemCarrinho()"]').click();
  await expect(page.locator('#carrinho-itens')).toContainText('Lapis Teste');

  await page.locator('#venda-recebido').fill('5');
  await page.locator('button[onclick="finalizarVenda()"]').click();
  await expect(page.locator('#tabela-vendas')).toContainText('Lapis Teste');

  expect(errors).toEqual([]);
});

test('exporta e importa backup JSON', async ({ page }, testInfo) => {
  await loginBySession(page, {
    ...emptyData,
    produtos: [{ id: 301, nome: 'Produto Exportado', cat: 'Teste', custo: 1, venda: 2, min: 1, estoqueInicial: 3 }],
  });
  const errors = await openApp(page);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('button[onclick="exportarDados()"]').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^loja_backup_\d{8}\.json$/);

  const importFile = path.join(testInfo.outputDir, 'backup-import.json');
  fs.mkdirSync(testInfo.outputDir, { recursive: true });
  fs.writeFileSync(importFile, JSON.stringify({
    produtos: [{ id: 302, nome: 'Produto Importado', categoria: 'Importado', preco_venda: 9.9, stock: 4 }],
    lancamentos: [{ id: 303, data: '2026-06-02', tipo: 'Entrada', cat: 'Venda', desc: 'Lancamento Importado', valor: 12, pag: 'Pix' }],
    fiados: [{ id: 304, cliente: 'Cliente Importado', desc: 'Fiado Importado', valor: 7, data: '2026-06-02', pago: false }],
  }, null, 2));

  await page.locator('#importar-input').setInputFiles(importFile);
  await expect(page.locator('#modal-confirm')).toBeVisible();
  await page.locator('#confirm-ok-button').click();

  await navButton(page, 'produtos').click();
  await expect(page.locator('#tabela-produtos')).toContainText('Produto Importado');
  await navButton(page, 'financeiro').click();
  await expect(page.locator('#tabela-lancamentos')).toContainText('Lancamento Importado');
  await navButton(page, 'fiados').click();
  await expect(page.locator('#tabela-fiados')).toContainText('Cliente Importado');

  expect(errors).toEqual([]);
});

test('gera PDFs dos relatorios principais', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    produtos: [{ id: 401, nome: 'Produto PDF', cat: 'Teste', custo: 2, venda: 5, min: 1, estoqueInicial: 2 }],
    lancamentos: [{ id: 402, data: '2026-06-02', tipo: 'Entrada', cat: 'Venda', desc: 'Venda PDF', valor: 10, pag: 'Pix' }],
    vendas: [{ id: 403, data: '2026-06-02', itens: [{ prodId: 401, nome: 'Produto PDF', qty: 1, precoUnit: 5, total: 5 }], pagamento: 'PIX', desconto: 0, total: 5 }],
  });
  const errors = await openApp(page);

  const exports = [
    ['financeiro', 'financeiro.pdf'],
    ['estoque', 'estoque.pdf'],
    ['produtos', 'produtos.pdf'],
    ['relatorio', 'relatorio-geral.pdf'],
    ['vendas', 'vendas.pdf'],
  ];

  for (const [section, filename] of exports) {
    await navButton(page, section === 'estoque' ? 'estoque' : section).click();
    await page.locator(`#sec-${section} button[onclick="exportarPDF('${section}')"]`).click();
    await expect.poll(() => page.evaluate(name => window.__pdfSaves.includes(name), filename)).toBe(true);
  }

  expect(errors).toEqual([]);
});

test('edita, exclui, restaura e esvazia item pela lixeira', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    produtos: [{ id: 501, nome: 'Produto Editavel', cat: 'Teste', custo: 1, venda: 3, min: 1, estoqueInicial: 2 }],
  });
  const errors = await openApp(page);

  await navButton(page, 'produtos').click();
  await page.locator('button[onclick="editProduto(501)"]').click();
  await page.locator('#prod-nome').fill('Produto Editado');
  await page.locator('#prod-submit-button').click();
  await expect(page.locator('#tabela-produtos')).toContainText('Produto Editado');

  await page.locator('button[onclick="deleteProduto(501)"]').click();
  await page.locator('#confirm-ok-button').click();
  await expect(page.locator('#tabela-produtos')).not.toContainText('Produto Editado');

  await page.locator('button[onclick="abrirLixeira()"]').click();
  await expect(page.locator('#modal-lixeira')).toBeVisible();
  await expect(page.locator('#lixeira-lista')).toContainText('Produto Editado');
  await page.locator('#lixeira-lista button[onclick^="restaurarItem"]').click();
  await expect(page.locator('#lixeira-lista')).not.toContainText('Produto Editado');
  await page.locator('button[onclick="fecharLixeira()"]').click();
  await expect(page.locator('#tabela-produtos')).toContainText('Produto Editado');

  await page.locator('button[onclick="deleteProduto(501)"]').click();
  await page.locator('#confirm-ok-button').click();
  await page.locator('button[onclick="abrirLixeira()"]').click();
  await page.locator('button[onclick="esvaziarLixeira()"]').click();
  await page.locator('#confirm-ok-button').click();
  await expect(page.locator('#lixeira-lista')).toContainText('A lixeira');

  expect(errors).toEqual([]);
});

test('registra fiado com produto, edita, marca pago e exclui', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    produtos: [{ id: 601, nome: 'Caderno Fiado', cat: 'Papelaria', custo: 4, venda: 8, min: 1, estoqueInicial: 5 }],
  });
  const errors = await openApp(page);

  await navButton(page, 'fiados').click();
  await page.locator('#fiado-cliente').fill('Cliente Fiado');
  await page.locator('#fiado-produto-busca').fill('Caderno');
  await page.locator('#fiado-produto-dropdown .pdv-item').first().click();
  await page.locator('button[onclick="addItemFiadoCarrinho()"]').click();
  await expect(page.locator('#fiado-carrinho-display')).toContainText('Caderno Fiado');
  await page.locator('#fiado-submit-button').click();
  await expect(page.locator('#tabela-fiados')).toContainText('Cliente Fiado');

  await page.getByText('Ver compras').click();
  await page.locator('#tabela-fiados button', { hasText: 'Editar' }).click();
  await page.locator('#fiado-cliente').fill('Cliente Fiado Editado');
  await page.locator('#fiado-submit-button').click();
  await expect(page.locator('#tabela-fiados')).toContainText('Cliente Fiado Editado');

  await page.getByText('Ver compras').click();
  await page.locator('#tabela-fiados button', { hasText: 'Marcar pago' }).click();
  await expect(page.locator('#cards-fiados')).toContainText('Pagos');

  await page.locator('#tabela-fiados details').evaluate(details => {
    details.open = true;
  });
  await page.locator('#tabela-fiados .btn-danger').click();
  await page.locator('#confirm-ok-button').click();
  await expect(page.locator('#tabela-fiados')).not.toContainText('Cliente Fiado Editado');

  await page.locator('button[onclick="abrirLixeira()"]').click();
  await expect(page.locator('#lixeira-lista')).toContainText('Cliente Fiado Editado');

  expect(errors).toEqual([]);
});

test('busca de clientes filtra a lista de fiados', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    fiados: [
      { id: 701, cliente: 'Ana Silva', desc: 'Compra 1', valor: 20, data: '2026-06-01', pago: false, itens: [] },
      { id: 702, cliente: 'Carlos Souza', desc: 'Compra 2', valor: 35, data: '2026-06-01', pago: false, itens: [] },
    ],
  });
  const errors = await openApp(page);

  await navButton(page, 'fiados').click();
  await expect(page.locator('#tabela-fiados')).toContainText('Ana Silva');
  await expect(page.locator('#tabela-fiados')).toContainText('Carlos Souza');

  await page.locator('#fiado-filtro-cliente').fill('ana');
  await expect(page.locator('#tabela-fiados')).toContainText('Ana Silva');
  await expect(page.locator('#tabela-fiados')).not.toContainText('Carlos Souza');

  await page.locator('#fiado-filtro-cliente').fill('');
  await expect(page.locator('#tabela-fiados')).toContainText('Carlos Souza');

  expect(errors).toEqual([]);
});

test('excluir cliente com fiados exibe contagem de fiados em aberto', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    clientes: [{ id: 801, nome: 'Maria Costa', telefone: '', criado_em: '2026-01-01' }],
    fiados: [
      { id: 802, clienteId: 801, cliente: 'Maria Costa', desc: 'Compra', valor: 50, data: '2026-06-01', pago: false, itens: [] },
      { id: 803, clienteId: 801, cliente: 'Maria Costa', desc: 'Compra 2', valor: 30, data: '2026-06-01', pago: true, itens: [] },
    ],
  });
  const errors = await openApp(page);

  await navButton(page, 'clientes').click();
  await page.locator('button[onclick="deleteCliente(801)"]').click();

  await expect(page.locator('#modal-confirm')).toBeVisible();
  await expect(page.locator('#confirm-text')).toContainText('2 fiado');
  await expect(page.locator('#confirm-text')).toContainText('1 em aberto');

  await page.locator('#confirm-ok-button').click();
  await expect(page.locator('#tabela-clientes')).not.toContainText('Maria Costa');

  expect(errors).toEqual([]);
});

test('marcar fiado pago sem lancamento exibe aviso no toast', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    fiados: [
      { id: 901, cliente: 'Pedro Lima', desc: 'Compra', valor: 45, data: '2026-06-01', pago: false, itens: [] },
    ],
    lancamentos: [],
  });
  const errors = await openApp(page);

  await navButton(page, 'fiados').click();
  await page.getByText('Ver compras').click();
  await page.locator('#tabela-fiados button', { hasText: 'Marcar pago' }).click();

  await expect(page.locator('.toast')).toContainText('Financeiro');

  expect(errors).toEqual([]);
});

test('operacoes em lote: selecionar e excluir multiplos produtos', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    produtos: [
      { id: 1001, nome: 'Produto Lote A', cat: 'Teste', custo: 1, venda: 2, min: 1, estoqueInicial: 5 },
      { id: 1002, nome: 'Produto Lote B', cat: 'Teste', custo: 1, venda: 2, min: 1, estoqueInicial: 3 },
      { id: 1003, nome: 'Produto Lote C', cat: 'Teste', custo: 1, venda: 2, min: 1, estoqueInicial: 2 },
    ],
  });
  const errors = await openApp(page);

  await navButton(page, 'produtos').click();

  await expect(page.locator('#btn-excluir-lote')).toBeHidden();

  await page.locator('.prod-sel-cb[data-id="1001"]').check();
  await page.locator('.prod-sel-cb[data-id="1002"]').check();
  await expect(page.locator('#btn-excluir-lote')).toBeVisible();
  await expect(page.locator('#btn-excluir-lote')).toContainText('2');

  await page.locator('#btn-excluir-lote').click();
  await expect(page.locator('#modal-confirm')).toBeVisible();
  await expect(page.locator('#confirm-text')).toContainText('2 produto');
  await page.locator('#confirm-ok-button').click();

  await expect(page.locator('#tabela-produtos')).not.toContainText('Produto Lote A');
  await expect(page.locator('#tabela-produtos')).not.toContainText('Produto Lote B');
  await expect(page.locator('#tabela-produtos')).toContainText('Produto Lote C');
  await expect(page.locator('#btn-excluir-lote')).toBeHidden();

  expect(errors).toEqual([]);
});

test('selecionar todos os produtos via checkbox do cabecalho', async ({ page }) => {
  await loginBySession(page, {
    ...emptyData,
    produtos: [
      { id: 1101, nome: 'Item Alpha', cat: 'T', custo: 1, venda: 2, min: 0, estoqueInicial: 1 },
      { id: 1102, nome: 'Item Beta',  cat: 'T', custo: 1, venda: 2, min: 0, estoqueInicial: 1 },
    ],
  });
  const errors = await openApp(page);

  await navButton(page, 'produtos').click();
  await page.locator('#prod-sel-all').check();

  const cbs = page.locator('.prod-sel-cb');
  await expect(cbs.nth(0)).toBeChecked();
  await expect(cbs.nth(1)).toBeChecked();
  await expect(page.locator('#btn-excluir-lote')).toContainText('2');

  await page.locator('#prod-sel-all').uncheck();
  await expect(cbs.nth(0)).not.toBeChecked();
  await expect(page.locator('#btn-excluir-lote')).toBeHidden();

  expect(errors).toEqual([]);
});
