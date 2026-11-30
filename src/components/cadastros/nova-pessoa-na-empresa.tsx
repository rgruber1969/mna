"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { criarPessoaNaEmpresaAcao, type EstadoPessoaNaEmpresa } from "@/app/acoes/cadastros";
import { Aviso, Botao, Campo } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";

const estiloCampo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none";

type Tipo = { id: string; nome: string; comPercentual: boolean };

/**
 * "Nova pessoa" na tela de uma empresa: formulário curto numa janela (nome,
 * e-mail, telefone, tipo de vínculo e cargo) que cadastra a pessoa e já a
 * vincula à empresa. E-mail já cadastrado: oferece vincular a existente, como
 * no cadastro normal. A página só recarrega ao fechar a janela.
 */
export function NovaPessoaNaEmpresa({
  empresaId,
  empresa,
  tipos,
}: {
  empresaId: string;
  empresa: string;
  tipos: Tipo[];
}) {
  const t = useTranslations("cadastros.novaPessoaNaEmpresa");
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [vez, setVez] = useState(0);
  const [salvou, setSalvou] = useState(false);
  const fechar = () => {
    setAberta(false);
    if (salvou) router.refresh();
    setSalvou(false);
    setVez((v) => v + 1); // a próxima abertura começa do zero
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        className="border-primary text-primary mt-4 rounded-md border px-3 py-1.5 text-sm font-medium"
      >
        {t("botao")}
      </button>
      {aberta && (
        <Janela
          titulo={t("titulo", { empresa })}
          rotuloFechar={t("fechar")}
          fechar={fechar}
          largura="max-w-md"
        >
          <Formulario
            key={vez}
            empresaId={empresaId}
            tipos={tipos}
            aoSalvar={() => setSalvou(true)}
            fechar={fechar}
          />
        </Janela>
      )}
    </>
  );
}

function Formulario({
  empresaId,
  tipos,
  aoSalvar,
  fechar,
}: {
  empresaId: string;
  tipos: Tipo[];
  aoSalvar: () => void;
  fechar: () => void;
}) {
  const t = useTranslations("cadastros.novaPessoaNaEmpresa");
  const tf = useTranslations("cadastros.formularios");
  const [emailEnviado, setEmailEnviado] = useState("");
  const [estado, enviar, enviando] = useActionState(
    async (anterior: EstadoPessoaNaEmpresa, dados: FormData) => {
      setEmailEnviado(String(dados.get("email") ?? ""));
      const r = await criarPessoaNaEmpresaAcao(anterior, dados);
      if (r?.ok) aoSalvar();
      return r;
    },
    undefined,
  );
  // Campos controlados: o React limpa o formulário a cada envio, e num erro
  // (ex.: e-mail repetido) o que foi digitado precisa continuar ali.
  const [v, setV] = useState({ nome: "", email: "", telefone: "", tipoId: "", cargo: "", percentual: "" });
  const mudar = (campo: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [campo]: e.target.value }));
  const comPercentual = tipos.find((x) => x.id === v.tipoId)?.comPercentual;
  // "Vincular a existente" só vale enquanto o e-mail for o mesmo que deu repetido.
  const existenteId = estado?.existenteId && v.email === emailEnviado ? estado.existenteId : null;

  if (estado?.ok)
    return (
      <>
        <Aviso tipo="ok">{estado.ok}</Aviso>
        <div className="flex flex-wrap items-center gap-4">
          <span className="w-40">
            <Botao type="button" onClick={fechar}>
              {t("fechar")}
            </Botao>
          </span>
          {estado.pessoaId && (
            <Link href={`/pessoas/${estado.pessoaId}`} className="text-primary text-sm font-medium">
              {t("abrirPessoa")}
            </Link>
          )}
        </div>
      </>
    );

  return (
    <form action={enviar}>
      <p className="text-muted mb-4 text-sm">{t("explicacao")}</p>
      <input type="hidden" name="empresaId" value={empresaId} />
      <Campo
        rotulo={t("nome")}
        name="nome"
        required
        minLength={2}
        maxLength={200}
        value={v.nome}
        onChange={mudar("nome")}
      />
      <Campo
        rotulo={t("emailOpcional")}
        name="email"
        type="email"
        maxLength={200}
        value={v.email}
        onChange={mudar("email")}
      />
      <Campo
        rotulo={t("telefone")}
        name="telefone"
        type="tel"
        maxLength={40}
        value={v.telefone}
        onChange={mudar("telefone")}
      />
      <div className="mb-4 grid gap-2 sm:grid-cols-2">
        <select
          name="tipoId"
          aria-label={tf("tipoDeVinculo")}
          required
          value={v.tipoId}
          onChange={mudar("tipoId")}
          className={estiloCampo}
        >
          <option value="" disabled>
            {tf("tipoDeVinculo")}
          </option>
          {tipos.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nome}
            </option>
          ))}
        </select>
        <input
          name="cargo"
          aria-label={tf("cargo")}
          placeholder={tf("cargoOpcional")}
          maxLength={120}
          value={v.cargo}
          onChange={mudar("cargo")}
          className={estiloCampo}
        />
        {comPercentual && (
          <input
            name="percentual"
            aria-label={tf("percentualAria")}
            placeholder={tf("percentualPlaceholder")}
            inputMode="decimal"
            value={v.percentual}
            onChange={mudar("percentual")}
            className={estiloCampo}
          />
        )}
      </div>
      {estado?.erro && <Aviso>{estado.erro}</Aviso>}
      {existenteId ? (
        <Botao type="submit" name="existenteId" value={existenteId} disabled={enviando}>
          {enviando ? t("salvando") : t("vincularExistente")}
        </Botao>
      ) : (
        <Botao disabled={enviando}>{enviando ? t("salvando") : t("cadastrarEVincular")}</Botao>
      )}
    </form>
  );
}
