// Copie este arquivo para config.js e preencha com seus dados.
// config.js NÃO deve ser commitado no repositório.
//
// Para gerar o hash da senha:
//   1. Abra o console do navegador
//   2. Execute: await crypto.subtle.digest('SHA-256', new TextEncoder().encode('SUA_SENHA'))
//      .then(buf => Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join(''))
window.APP_CONFIG = {
  supabaseUrl:     'COLOQUE_SUA_URL_AQUI',
  supabaseAnonKey: 'COLOQUE_SUA_CHAVE_AQUI',
  users: [
    {
      username: 'SEU_USUARIO',
      hash: 'SHA256_DA_SUA_SENHA',
      role: 'Dono',
    },
  ],
};
