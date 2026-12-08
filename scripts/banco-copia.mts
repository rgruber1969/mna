// Cópia diária do banco de PRODUÇÃO (ADR-0034, regra 3), criptografada com
// chave do AWS KMS e guardada no S3 São Paulo. Roda uma vez por dia, de
// madrugada, pelo agendador da máquina (docs/projeto/producao.md, seção 0).
//
// Uso:
//   pnpm banco:copia gerar                                   faz a cópia de hoje
//   pnpm banco:copia listar                                  mostra as cópias guardadas
//   pnpm banco:copia restaurar AAAA-MM-DD <url-destino> --confirmar
//        restaura a cópia do dia num banco VAZIO (teste de restauração)
//
// Variáveis: BACKUP_DATABASE_URL (papel com BYPASSRLS, só leitura basta),
// BACKUP_BUCKET, BACKUP_REGIAO (padrão sa-east-1), KMS_CHAVE_ID, KMS_REGIAO
// e, opcional, BACKUP_AVISO_URL (endereço chamado a cada cópia bem-feita, para
// um monitor avisar por e-mail se a cópia não acontecer).
// Credenciais da AWS pelo caminho padrão do SDK. Nada de dados vai para o log.
import { spawnSync } from "node:child_process";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { abrirCopia, clienteKms, nomeDaCopia, trancarCopia } from "@/server/services/cripto/copia-do-banco";

const [comando, ...resto] = process.argv.slice(2);
const exigir = (nome: string) => {
  const v = process.env[nome]?.trim();
  if (!v) {
    console.error(`Falta a variável ${nome}.`);
    process.exit(1);
  }
  return v;
};

const s3 = () => new S3Client({ region: process.env.BACKUP_REGIAO?.trim() || "sa-east-1" });
const kms = () => clienteKms(process.env.KMS_REGIAO);

async function gerar() {
  const url = exigir("BACKUP_DATABASE_URL");
  const bucket = exigir("BACKUP_BUCKET");
  const chave = exigir("KMS_CHAVE_ID");
  const inicio = Date.now();
  // Formato próprio do pg_dump (comprimido); sem dono nem privilégios, para restaurar em qualquer banco.
  const r = spawnSync("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", url], {
    maxBuffer: 2 * 1024 ** 3,
  });
  if (r.status !== 0) {
    // Só a primeira linha do erro (sem a URL, que tem senha).
    console.error(
      "pg_dump falhou:",
      String(r.stderr)
        .split("\n")[0]
        .replace(/postgres(ql)?:\/\/\S+/g, "<url>"),
    );
    process.exit(1);
  }
  const arquivo = await trancarCopia(r.stdout, chave, kms());
  const nome = nomeDaCopia();
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: nome,
      Body: arquivo,
      ContentType: "application/octet-stream",
    }),
  );
  console.log(
    `Cópia guardada: ${nome} (${(arquivo.length / 1024 ** 2).toFixed(1)} MB, ${Date.now() - inicio} ms).`,
  );
  const aviso = process.env.BACKUP_AVISO_URL?.trim();
  if (aviso) await fetch(aviso).catch(() => console.error("Não consegui avisar o monitor."));
}

async function listar() {
  const r = await s3().send(new ListObjectsV2Command({ Bucket: exigir("BACKUP_BUCKET"), Prefix: "banco/" }));
  for (const o of (r.Contents ?? []).sort((a, b) => String(a.Key).localeCompare(String(b.Key))))
    console.log(o.Key, `${((o.Size ?? 0) / 1024 ** 2).toFixed(1)} MB`);
}

async function restaurar() {
  const [dia, destino] = resto;
  if (!dia || !destino || !resto.includes("--confirmar")) {
    console.error("Uso: pnpm banco:copia restaurar AAAA-MM-DD <url-do-banco-vazio> --confirmar");
    process.exit(1);
  }
  const r = await s3().send(
    new GetObjectCommand({ Bucket: exigir("BACKUP_BUCKET"), Key: `banco/${dia}.dump.enc` }),
  );
  const dump = await abrirCopia(Buffer.from(await r.Body!.transformToByteArray()), kms());
  const p = spawnSync("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "-d", destino], {
    input: dump,
    maxBuffer: 64 * 1024 ** 2,
  });
  if (p.status !== 0) {
    console.error(
      "pg_restore falhou:",
      String(p.stderr)
        .split("\n")[0]
        .replace(/postgres(ql)?:\/\/\S+/g, "<url>"),
    );
    process.exit(1);
  }
  console.log(`Cópia de ${dia} restaurada. Anote o teste em docs/projeto/producao.md.`);
}

const comandos: Record<string, () => Promise<void>> = { gerar, listar, restaurar };
if (!comandos[comando]) {
  console.error("Uso: pnpm banco:copia gerar | listar | restaurar AAAA-MM-DD <url> --confirmar");
  process.exit(1);
}
await comandos[comando]();
process.exit(0);
