import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

/**
 * Última cópia diária do banco no bucket de cópias (scripts/banco-copia.mts),
 * para a situação das rotinas no console. Só lista nomes, datas e tamanhos;
 * nunca abre a cópia. Sem BACKUP_BUCKET (local), devolve null.
 */
export async function ultimaCopiaDoBanco(
  ambiente: Record<string, string | undefined> = process.env,
): Promise<{ nome: string; em: Date; bytes: number } | null | "sem-configuracao"> {
  const bucket = ambiente.BACKUP_BUCKET?.trim();
  if (!bucket) return "sem-configuracao";
  const s3 = new S3Client({ region: ambiente.BACKUP_REGIAO?.trim() || "sa-east-1" });
  let token: string | undefined;
  let ultima: { nome: string; em: Date; bytes: number } | null = null;
  do {
    const r = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: "banco/", ContinuationToken: token }),
    );
    for (const o of r.Contents ?? []) {
      if (o.Key && o.LastModified && (!ultima || o.LastModified > ultima.em))
        ultima = { nome: o.Key.replace(/^banco\//, ""), em: o.LastModified, bytes: o.Size ?? 0 };
    }
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return ultima;
}
