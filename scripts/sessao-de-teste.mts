// Sessão do usuário fictício para a simulação de ataque (skill simular-ataque).
// Uso: pnpm sessao:teste            → imprime só "app.session_token=..." (cookie)
//      pnpm sessao:teste --encerrar → lê o cookie da entrada padrão e encerra a sessão
// Usa a mesma entrada de desenvolvimento da tela /entrar, com as mesmas travas
// (DEV_ENTRAR_SO_COM_EMAIL=sim, fora de produção, só *.localhost), e registra
// a entrada na auditoria. Só aceita e-mails @exemplo.test no tenant "exemplo".
import { auth } from "@/server/auth/auth";
import { registrarEntrada } from "@/server/services/acesso";

const HOST = "exemplo.localhost:3000";
const EMAIL = "demo@exemplo.test";

function sair(msg: string): never {
  console.error(msg);
  process.exit(1);
}

if (process.argv.includes("--encerrar")) {
  let cookie = "";
  for await (const parte of process.stdin) cookie += parte;
  cookie = cookie.trim();
  if (!cookie) sair("Sem cookie na entrada padrão.");
  await auth.api.signOut({ headers: new Headers({ host: HOST, cookie }) }).catch(() => null);
  console.error("Sessão de teste encerrada.");
  process.exit(0);
}

const headers = new Headers({ host: HOST, "user-agent": "simular-ataque" });
const r = await auth.api
  .entrarSoComEmail({ body: { email: EMAIL }, headers, returnHeaders: true })
  .catch(() => null);
if (!r?.response.ok || !r.response.usuarioId)
  sair("A entrada de desenvolvimento recusou (confira DEV_ENTRAR_SO_COM_EMAIL=sim e pnpm demo:criar).");

const cookie = (r.headers.getSetCookie?.() ?? [r.headers.get("set-cookie") ?? ""])
  .map((c) => c.split(";")[0])
  .find((c) => /^(__Secure-)?app\.session_token=/.test(c));
if (!cookie) sair("A entrada não devolveu o cookie de sessão.");

await registrarEntrada(headers, r.response.usuarioId, "desenvolvimento-so-email");
process.stdout.write(cookie + "\n");
process.exit(0);
