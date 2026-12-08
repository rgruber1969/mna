/**
 * Conferências de partida (Next.js chama `register` uma vez, ao iniciar o
 * servidor): a aplicação recusa iniciar em produção com a entrada de
 * desenvolvimento ligada, com alguma funcionalidade simulada ou com o Inngest
 * sem assinatura; e, na produção com dados reais (AMBIENTE=producao), sem
 * e-mail autenticado com TLS, sem cofre de chaves e sem antivírus real.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { conferirFuncionalidadesSimuladas } = await import("@/config/funcionalidades");
  const { conferirEntradaDeDesenvolvimento } = await import("@/server/auth/entrada-de-desenvolvimento");
  const { conferirInngest } = await import("@/server/tarefas/conferencia");
  conferirFuncionalidadesSimuladas();
  conferirInngest();
  conferirEntradaDeDesenvolvimento();
  const { conferirSmtp } = await import("@/server/email/transporte");
  conferirSmtp();
  const { conferirCofre } = await import("@/server/services/cripto/cofre-kms");
  conferirCofre();
  const { conferirAntivirus } = await import("@/server/services/antivirus");
  conferirAntivirus();
}
