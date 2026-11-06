// Configuração de demonstração para avaliação.
// Sem Supabase: os dados ficam salvos no próprio navegador (localStorage).
// Login: usuário "professor", senha "professor123".
window.APP_CONFIG = {
  supabaseUrl:     '',
  supabaseAnonKey: '',
  users: [
    {
      username: 'professor',
      hash: 'bc1f12dae4eded5bc6a976a10aff2b93f36b5b26dcdd22da485b2fecd4b3b119',
      role: 'Dono',
    },
  ],
};
