const fs = require('fs');
const vm = require('vm');

const FILES = ['index.html', 'app.js', 'style.css'];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function read(file) {
  assert(fs.existsSync(file), `Arquivo ausente: ${file}`);
  return fs.readFileSync(file, 'utf8');
}

function checkStaticFiles() {
  const html = read('index.html');
  const js = read('app.js');
  const css = read('style.css');

  const localRefs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(match => match[1])
    .filter(ref => !/^https?:\/\//.test(ref));

  const missingRefs = localRefs.filter(ref => !fs.existsSync(ref));
  assert(!missingRefs.length, `Referencias locais ausentes: ${missingRefs.join(', ')}`);

  const ids = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
  const duplicatedIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  assert(!duplicatedIds.length, `IDs duplicados no HTML: ${duplicatedIds.join(', ')}`);

  const onclicks = [...html.matchAll(/onclick="([^"]+)"/g)].map(match => match[1]);
  const keywords = new Set(['if', 'for', 'while', 'switch', 'return', 'function']);
  const calledFunctions = [];

  for (const code of onclicks) {
    for (const match of code.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      const previousChar = code[match.index - 1];
      if (previousChar === '.' || keywords.has(match[1])) continue;
      calledFunctions.push(match[1]);
    }
  }

  const hasGlobalFunction = name => {
    const pattern = new RegExp(`\\bfunction\\s+${name}\\s*\\(|(?:const|let|var)\\s+${name}\\s*=`);
    return pattern.test(js);
  };

  const missingFunctions = [...new Set(calledFunctions.filter(name => !hasGlobalFunction(name)))];
  assert(!missingFunctions.length, `Funcoes usadas no HTML nao encontradas no app.js: ${missingFunctions.join(', ')}`);

  let cssBraceBalance = 0;
  let cssWentNegative = false;
  for (const char of css) {
    if (char === '{') cssBraceBalance += 1;
    if (char === '}') cssBraceBalance -= 1;
    if (cssBraceBalance < 0) cssWentNegative = true;
  }
  assert(cssBraceBalance === 0 && !cssWentNegative, 'Chaves do CSS parecem desbalanceadas');

  const mojibakePattern = new RegExp('.{0,25}(?:\\u00c3.|\\u00e2..|\\ufffd).{0,25}', 'gu');
  const mojibakeSamples = FILES.flatMap(file => [...read(file).matchAll(mojibakePattern)].map(match => `${file}: ${match[0]}`));
  assert(!mojibakeSamples.length, `Possivel problema de codificacao:\n${mojibakeSamples.slice(0, 10).join('\n')}`);
}

function makeClassList() {
  const classes = new Set();
  return {
    add: (...items) => items.forEach(item => classes.add(item)),
    remove: (...items) => items.forEach(item => classes.delete(item)),
    toggle: (item, force) => {
      const shouldAdd = force === undefined ? !classes.has(item) : force;
      if (shouldAdd) classes.add(item);
      else classes.delete(item);
      return shouldAdd;
    },
    contains: item => classes.has(item),
  };
}

function createDomStub() {
  const elements = new Map();

  function el(id = '') {
    if (elements.has(id)) return elements.get(id);
    const element = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      style: {},
      dataset: {},
      open: false,
      className: '',
      classList: makeClassList(),
      children: [],
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      remove() {},
      focus() {},
      scrollIntoView() {},
      addEventListener() {},
      removeEventListener() {},
      contains() {
        return false;
      },
      querySelectorAll() {
        return [];
      },
      querySelector() {
        return el(`nested-${id}`);
      },
    };
    elements.set(id, element);
    return element;
  }

  return {
    body: el('body'),
    createElement: tag => el(`created-${tag}-${elements.size}`),
    getElementById: id => el(id),
    querySelector: selector => el(`qs-${selector}`),
    querySelectorAll: () => [],
    addEventListener() {},
  };
}

async function checkAppSmoke() {
  const store = new Map();
  const context = {
    console,
    setTimeout,
    clearTimeout,
    TextEncoder,
    crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key),
    },
    document: createDomStub(),
    window: {
      APP_CONFIG: {
        supabaseUrl: '',
        supabaseAnonKey: '',
        users: [{ username: 'test', hash: 'abc', role: 'Dono' }],
      },
      supabase: {
        createClient: () => ({
          from: () => ({
            select() { return this; },
            eq() { return this; },
            maybeSingle: async () => ({ data: null, error: null }),
            upsert: async () => ({ error: null }),
          }),
        }),
      },
    },
  };

  context.window.window = context.window;
  vm.createContext(context);
  vm.runInContext(read('app.js'), context, { filename: 'app.js' });

  await new Promise(resolve => setTimeout(resolve, 50));

  const renders = [
    'renderFinanceiro',
    'renderEstoque',
    'renderFiados',
    'renderProdutos',
    'renderRelatorio',
    'renderVendas',
  ];

  for (const fn of renders) {
    vm.runInContext(`${fn}()`, context, { filename: fn });
  }
}

async function main() {
  checkStaticFiles();
  await checkAppSmoke();
  console.log('Smoke test OK');
}

main().catch(error => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
