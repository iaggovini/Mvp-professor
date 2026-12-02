// Testes de requisitos do Econpel (Avaliação 2).
// Cada teste cobre um ou mais requisitos da SRS (RF, RNF, RN) e tem o ID do
// caso de teste (CT-xx) usado no Plano e Relatório de Testes.
const { test, expect } = require('@playwright/test');

const emptyData = {
  lancamentos: [], produtos: [], movEstoque: [], fiados: [], clientes: [], vendas: [], lixeira: [],
};

// Produtos de apoio usados em vários testes.
const caderno = { id: 501, nome: 'Caderno 10 materias', cat: 'Papelaria', custo: 10, venda: 15, min: 2, estoqueInicial: 5 };
const borracha = { id: 502, nome: 'Borracha', cat: 'Papelaria', custo: 0.5, venda: 1, min: 3, estoqueInicial: 3 };
const cola = { id: 503, nome: 'Cola branca', cat: 'Papelaria', custo: 2, venda: 4, min: 1, estoqueInicial: 0 };

// Substitui as bibliotecas da CDN por versões simuladas: o teste não depende
// de internet nem do banco real.
async function mockExternalDependencies(page) {
  await page.route('https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.44.0/tabler-icons.min.css',
    route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js',
    route => route.fulfill({
      contentType: 'application/javascript',
      body: `window.supabase = { createClient() { return { from() { return {
        select() { return this; }, eq() { return this; },
        maybeSingle: async () => ({ data: null, error: null }),
        upsert: async () => ({ error: null }) }; } }; } };`,
    }));
  await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    route => route.fulfill({ contentType: 'application/javascript', body: 'window.jspdf = { jsPDF: function () {} };' }));
  await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js',
    route => route.fulfill({ contentType: 'application/javascript', body: '' }));
}

// Abre o app já logado como o usuário de demonstração, com os dados informados.
async function openLogged(page, storageData = emptyData) {
  await page.addInitScript(({ s }) => {
    localStorage.clear();
    localStorage.setItem('loja_auth_user', JSON.stringify({ username: 'professor', role: 'Dono' }));
    localStorage.setItem('loja_data_v2', JSON.stringify(s));
  }, { s: storageData });
  await mockExternalDependencies(page);
  await page.goto('/');
  await page.locator('#loading-overlay').waitFor({ state: 'hidden' });
}

const nav = (page, section) => page.locator(`.sidebar .nav button[onclick*="'${section}'"]`).click();
const lastToast = page => page.locator('#toast-container .toast').last();
const appData = page => page.evaluate(() => data);

// Coloca um produto no carrinho do PDV.
async function addAoCarrinho(page, busca, qty) {
  await page.locator('#venda-produto-busca').fill(busca);
  await page.locator('#venda-produto-dropdown .pdv-item').first().click();
  await page.locator('#venda-qty').fill(String(qty));
  await page.locator('button[onclick="addItemCarrinho()"]').click();
}

test('CT-01 RF01: login com usuario e senha corretos abre o sistema', async ({ page }) => {
  await mockExternalDependencies(page);
  await page.goto('/');
  await page.locator('#loading-overlay').waitFor({ state: 'hidden' });
  await page.locator('#login-user').fill('professor');
  await page.locator('#login-pass').fill('professor123');
  await page.locator('button[onclick="doLogin()"]').click();
  await expect(page.locator('#login-screen')).toBeHidden();
  await expect(page.locator('#logged-user-info')).toContainText('professor (Dono)');
});

test('CT-02 RF01/US02: cinco senhas erradas bloqueiam o login', async ({ page }) => {
  await mockExternalDependencies(page);
  await page.goto('/');
  await page.locator('#loading-overlay').waitFor({ state: 'hidden' });
  await page.locator('#login-user').fill('professor');
  for (let i = 1; i <= 4; i++) {
    await page.locator('#login-pass').fill('errada');
    await page.locator('button[onclick="doLogin()"]').click();
    await expect(page.locator('#login-error')).toContainText(`(${i}/5 tentativas)`);
  }
  await page.locator('#login-pass').fill('errada');
  await page.locator('button[onclick="doLogin()"]').click();
  await expect(page.locator('#login-error')).toContainText('bloqueado por 5 minutos');
  // Mesmo com a senha certa, continua bloqueado.
  await page.locator('#login-pass').fill('professor123');
  await page.locator('button[onclick="doLogin()"]').click();
  await expect(page.locator('#login-error')).toContainText('Login bloqueado');
  await expect(page.locator('#login-screen')).toBeVisible();
});

test('CT-03 RN02: produto com preco de venda zero nao e cadastrado', async ({ page }) => {
  await openLogged(page);
  await nav(page, 'produtos');
  await page.locator('#prod-nome').fill('Produto sem preco');
  await page.locator('#prod-venda').fill('0');
  await page.locator('#prod-submit-button').click();
  await expect(lastToast(page)).toContainText('maior que zero');
  expect((await appData(page)).produtos).toHaveLength(0);
});

test('CT-04 RN01: nome de produto repetido e recusado sem diferenciar maiusculas', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'produtos');
  await page.locator('#prod-nome').fill('CADERNO 10 MATERIAS');
  await page.locator('#prod-venda').fill('20');
  await page.locator('#prod-submit-button').click();
  await expect(lastToast(page)).toContainText('Já existe um produto');
  expect((await appData(page)).produtos).toHaveLength(1);
});

test('CT-05 RF06: margem de lucro calculada sobre o custo', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'produtos');
  // (15 - 10) / 10 x 100 = 50%
  await expect(page.locator('#tabela-produtos')).toContainText('50.0%');
});

test('CT-06 RF09/RN09: situacao do estoque Ok, Baixo e Zerado', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno, borracha, cola] });
  await nav(page, 'estoque');
  const linha = nome => page.locator('#tabela-estoque tr', { hasText: nome });
  await expect(linha('Caderno')).toContainText('Ok');      // 5 > minimo 2
  await expect(linha('Borracha')).toContainText('Baixo');  // 3 <= minimo 3
  await expect(linha('Cola')).toContainText('Zerado');     // 0
});

test('CT-07 RF08/RN10: entrada soma ao estoque e saida acima do disponivel e bloqueada', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'estoque');
  await page.locator('#est-produto').selectOption(String(caderno.id));
  await page.locator('#est-tipo').selectOption('entrada');
  await page.locator('#est-qty').fill('10');
  await page.locator('button[onclick="addMovEstoque()"]').click();
  await expect(page.locator('#tabela-estoque tr', { hasText: 'Caderno' })).toContainText('15');

  await page.locator('#est-produto').selectOption(String(caderno.id));
  await page.locator('#est-tipo').selectOption('saida');
  await page.locator('#est-qty').fill('16');
  await page.locator('button[onclick="addMovEstoque()"]').click();
  await expect(lastToast(page)).toContainText('Estoque insuficiente');
  expect((await appData(page)).movEstoque).toHaveLength(1);
});

test('CT-08 RN03: carrinho nao aceita quantidade maior que o estoque', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'vendas');
  await addAoCarrinho(page, 'Caderno', 6);
  await expect(lastToast(page)).toContainText('Estoque insuficiente');
  await expect(page.locator('#carrinho-itens')).not.toContainText('Caderno');
});

test('CT-09 RF13/RN05: troco calculado e venda bloqueada com valor recebido menor', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'vendas');
  await addAoCarrinho(page, 'Caderno', 2); // total R$ 30,00
  await page.locator('#venda-recebido').fill('50');
  await expect(page.locator('#troco-valor')).toContainText('20,00');

  await page.locator('#venda-recebido').fill('20');
  await expect(page.locator('#troco-valor')).toContainText('Valor insuficiente');
  await page.locator('button[onclick="finalizarVenda()"]').click();
  await expect(lastToast(page)).toContainText('menor que o total');
  expect((await appData(page)).vendas).toHaveLength(0);
});

test('CT-10 RF14: venda em dinheiro baixa o estoque e gera entrada no financeiro', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'vendas');
  await addAoCarrinho(page, 'Caderno', 2);
  await page.locator('#venda-recebido').fill('30');
  await page.locator('button[onclick="finalizarVenda()"]').click();

  const d = await appData(page);
  expect(d.vendas).toHaveLength(1);
  expect(d.movEstoque).toEqual([expect.objectContaining({ prodId: caderno.id, tipo: 'saida', qty: 2 })]);
  expect(d.lancamentos).toEqual([expect.objectContaining({ tipo: 'Entrada', cat: 'Venda', valor: 30 })]);
});

test('CT-11 RN04: desconto maior que o subtotal deixa o total em zero, nunca negativo', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [borracha] });
  await nav(page, 'vendas');
  await addAoCarrinho(page, 'Borracha', 1); // subtotal R$ 1,00
  await page.locator('#venda-pagamento').selectOption('PIX');
  await page.locator('#venda-desconto').fill('5');
  await page.locator('button[onclick="finalizarVenda()"]').click();
  expect((await appData(page)).vendas[0].total).toBe(0);
});

test('CT-12 RN06: venda no fiado exige cliente e gera fiado em aberto, nao entrada', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'vendas');
  await addAoCarrinho(page, 'Caderno', 1);
  await page.locator('#venda-pagamento').selectOption('Fiado');
  await page.locator('button[onclick="finalizarVenda()"]').click();
  await expect(lastToast(page)).toContainText('Informe o nome do cliente');

  await page.locator('#venda-cliente').fill('Maria');
  await page.locator('button[onclick="finalizarVenda()"]').click();
  const d = await appData(page);
  expect(d.fiados).toEqual([expect.objectContaining({ cliente: 'Maria', valor: 15, pago: false })]);
  expect(d.lancamentos).toHaveLength(0);
});

test('CT-13 RF17/RN07: cancelar venda devolve o estoque e remove o lancamento', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'vendas');
  await addAoCarrinho(page, 'Caderno', 3);
  await page.locator('#venda-pagamento').selectOption('PIX');
  await page.locator('button[onclick="finalizarVenda()"]').click();
  await page.evaluate(() => fecharComprovante()); // fecha o comprovante que abre após a venda

  await page.locator('#tabela-vendas button[onclick^="deleteVenda"]').click();
  await page.locator('#confirm-ok-button').click();

  const d = await appData(page);
  expect(d.vendas).toHaveLength(0);
  expect(d.movEstoque).toHaveLength(0);
  expect(d.lancamentos).toHaveLength(0);
  expect(d.lixeira).toEqual([expect.objectContaining({ tipo: 'venda' })]);
});

test('CT-14 RF18: telefone de cliente com menos de 10 digitos e recusado', async ({ page }) => {
  await openLogged(page);
  await nav(page, 'clientes');
  await page.locator('#cli-nome').fill('Joao');
  await page.locator('#cli-tel').fill('86 9999-999');
  await page.locator('#cli-submit-button').click();
  await expect(lastToast(page)).toContainText('Telefone inválido');

  await page.locator('#cli-tel').fill('(86) 99999-0000');
  await page.locator('#cli-submit-button').click();
  await expect(page.locator('#tabela-clientes')).toContainText('Joao');
});

test('CT-15 RF23: lancamento com valor zero nao e registrado', async ({ page }) => {
  await openLogged(page);
  await nav(page, 'financeiro');
  await page.locator('#fin-desc').fill('Conta de luz');
  await page.locator('#fin-valor').fill('0');
  await page.locator('button[onclick="addLancamento()"]').click();
  await expect(lastToast(page)).toContainText('Preencha descrição e valor');
  expect((await appData(page)).lancamentos).toHaveLength(0);
});

test('CT-16 RF07: importa produtos de CSV e ignora duplicados e linhas invalidas', async ({ page }) => {
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await nav(page, 'produtos');
  const csv = 'nome;categoria;custo;venda;estoque_minimo;estoque_inicial\n'
    + 'Lapis HB;Papelaria;0,50;1,50;5;20\n'
    + 'Caderno 10 materias;Papelaria;10;15;2;5\n'   // duplicado
    + 'Sem preco;Papelaria;1;0;1;1\n';               // invalido
  await page.locator('#csv-produtos-input').setInputFiles({ name: 'produtos.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('#tabela-produtos')).toContainText('Lapis HB');
  const nomes = (await appData(page)).produtos.map(p => p.nome);
  expect(nomes).toEqual(['Caderno 10 materias', 'Lapis HB']);
});

test('CT-17 RNF03: sistema utilizavel em tela de celular (360 px)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openLogged(page, { ...emptyData, produtos: [caderno] });
  await expect(page.locator('#sec-financeiro')).toBeVisible();
  const largura = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(largura).toBeLessThanOrEqual(360);
});
