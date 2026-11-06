const https = require('https');

// Lê as credenciais do ambiente em vez de deixá-las no código-fonte.
// Uso: SUPABASE_URL=... SUPABASE_ANON_KEY=... npm run test:supabase
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('Defina SUPABASE_URL e SUPABASE_ANON_KEY antes de rodar este teste.');
  process.exit(1);
}

const url = new URL('/rest/v1/app_data?id=eq.default&select=id', SUPABASE_URL);

const req = https.request(url, {
  method: 'GET',
  headers: {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  },
  timeout: 15000,
}, res => {
  let body = '';
  res.setEncoding('utf8');
  res.on('data', chunk => { body += chunk; });
  res.on('end', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      console.log(`Supabase OK (${res.statusCode})`);
      return;
    }
    console.error(`Supabase falhou (${res.statusCode}): ${body.slice(0, 300)}`);
    process.exitCode = 1;
  });
});

req.on('timeout', () => req.destroy(new Error('Timeout ao consultar Supabase')));
req.on('error', error => { console.error(error.message); process.exitCode = 1; });
req.end();
