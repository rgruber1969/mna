"use client";

import { BotaoDeAssinatura } from "@/components/negocios/assinatura";
import { pedirAba } from "@/components/ui/abas";
import { BotaoDeIcone, EspacoDeIcone, LinkDeIcone } from "@/components/ui/icone-de-acao";
import { Fragment, useMemo, useState, useTransition, type ReactNode } from "react";
import { Atualizando } from "@/components/ui/atualizando";
import { marcarEdicaoNoEditor, useAtualizarAposEditor } from "@/components/negocios/atualizar-apos-editor";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { pedirConfirmacao } from "@/components/acesso/confirmacao-recente";
import { CONFIRMACAO_NECESSARIA } from "@/config/confirmacao";
import {
  acessoDaUltimaVersaoAcao,
  acessoDoUltimoEnvioAcao,
  alterarAcessoDaVersaoAcao,
  editarComentarioDaVersaoAcao,
  editarDocumentoAcao,
  concluirEnvioAcao,
  excluirVersaoAcao,
  iniciarEnvioAcao,
  linkDeDownloadAcao,
  linkDoOriginalAcao,
  decidirLiberacaoAcao,
} from "@/app/acoes/documentos";
import { converterEmPdfAcao } from "@/app/acoes/templates";
import {
  CaixaGravarComoTemplate,
  NovoTemplateDaTela,
  TransformarEmTemplate,
} from "@/components/templates/novo-template";
import { RevisaoDeAnonimizacao } from "@/components/negocios/revisao-de-anonimizacao";
import { BotaoDeAcao } from "@/components/usuarios/formularios";
import { temPrevia, Visualizar } from "@/components/cadastros/previa-do-anexo";
import { usePaginacao } from "@/components/ui/paginacao-local";
import { ResumoDeDocumento } from "@/components/mensagens/resumo";
import { Ajuda, Aviso, estiloTabela } from "@/components/ui/basicos";

/**
 * Data room do negócio (item 11): documentos com versões, pastas por etapa e
 * lista de acesso por versão. O arquivo vai do navegador direto ao
 * armazenamento (com barra de progresso) e só fica disponível depois da
 * verificação no servidor.
 */

type Versao = {
  id: string;
  numero: number;
  nomeArquivo: string;
  tamanho: number;
  tipo: string | null;
  situacao: "enviando" | "disponivel" | "bloqueado" | "anonimizacao";
  enviadoPor: string | null;
  criadoEm: Date;
  comentario: string | null;
  acesso: string[];
  acessoIds: { todos: boolean; perfis: string[]; usuarios: string[] };
  podeAlterarAcesso: boolean;
  podeEditarComentario: boolean;
  podeBaixar: boolean;
  podeExcluir: boolean;
  anonimizada: boolean;
  podeBaixarOriginal: boolean;
  podeVerEmRevisao?: boolean;
  podeRevisarAnonimizacao: boolean;
  templateOrigem?: string | null;
  acessoRestrito?: boolean;
  liberacao?: "pendente" | "aprovada" | "recusada" | null;
  podeDecidirLiberacao?: boolean;
};
type Documento = {
  id: string;
  titulo: string;
  categoria: string | null;
  etapaId: string | null;
  etapa: string | null;
  versoes: Versao[];
  podeNovaVersao: boolean;
  categoriaId: string | null;
  podeEditar: boolean;
};
type Opcao = { id: string; nome: string };
type DataRoom = {
  documentos: Documento[];
  destinos: { id: string | null; nome: string }[];
  categorias: Opcao[];
  etapas: (Opcao & { paiId?: string | null })[];
  opcoesDeAcesso: { perfis: Opcao[]; usuarios: (Opcao & { lado: string | null })[] };
  meuLado: string[];
  fechado: boolean;
  editorDocx?: boolean;
  horasExclusao?: number;
};

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-2 py-1.5 text-sm outline-none";
/** Tem prévia na tela: PDF ou imagem, até 50 MB, para quem pode baixar. */
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** Ícones que alguma versão do documento mostra: as outras reservam o espaço (ícones alinhados). */
function colunasDasVersoes(d: Documento, editor?: boolean) {
  const vs = d.versoes;
  return {
    baixar: vs.some((v) => v.podeBaixar),
    editor:
      Boolean(editor) &&
      vs.some((v) => v.tipo === DOCX && ((d.podeEditar && v.podeBaixar) || v.podeVerEmRevisao)),
    // Mesma coluna: assinar (PDF) ou converter em PDF (Word, com o editor ligado).
    assinar: vs.some(
      (v) =>
        (v.podeBaixar && v.tipo === "application/pdf") ||
        (Boolean(editor) && d.podeNovaVersao && v.situacao === "disponivel" && v.tipo === DOCX),
    ),
    original: vs.some((v) => v.podeBaixarOriginal),
    comentar: vs.some((v) => v.podeEditarComentario),
    acesso: vs.some((v) => v.podeAlterarAcesso),
    excluir: vs.some((v) => v.podeExcluir),
  };
}
const podeVer = (v: {
  podeBaixar: boolean;
  podeVerEmRevisao?: boolean;
  tipo: string | null;
  tamanho: number;
}) =>
  (v.podeBaixar || Boolean(v.podeVerEmRevisao)) &&
  Boolean(v.tipo && temPrevia(v.tipo)) &&
  v.tamanho <= 50 * 1024 * 1024;
const tamanho = (b: number) =>
  b < 1024 * 1024
    ? `${Math.max(1, Math.round(b / 1024))} KB`
    : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
const data = (d: Date) =>
  new Date(d).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });

/** Envia o arquivo direto ao armazenamento, com progresso. */
function enviarArquivo(url: string, arquivo: File, progresso: (p: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && progresso(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(arquivo);
  });
}

type Escolha = { todos: boolean; perfis: Set<string>; usuarios: Set<string> };
type ListaInicial = { todos?: boolean; perfis: string[]; usuarios: string[] };
/** Lista de acesso da última versão que a pessoa enviou no negócio, com os nomes. */
type UltimoEnvio = {
  documentoId: string;
  titulo: string;
  numero: number;
  todos: boolean;
  perfis: Opcao[];
  usuarios: Opcao[];
};
const paraEscolha = (l: ListaInicial): Escolha => ({
  todos: l.todos ?? false,
  perfis: new Set(l.perfis),
  usuarios: new Set(l.usuarios),
});

/**
 * Atalho "Usar as mesmas permissões do último documento que você enviou neste
 * negócio": mostra a lista (todos, perfis e pessoas, por nome) antes de
 * aplicar. Na nova versão, o padrão continua sendo a lista da versão anterior.
 */
function OrigemDoAcesso({
  ultimo,
  novaVersao,
  origem,
  mudar,
}: {
  ultimo: UltimoEnvio;
  novaVersao: boolean;
  origem: "padrao" | "ultimo";
  mudar: (o: "padrao" | "ultimo") => void;
}) {
  const t = useTranslations("documentos.permissoes");
  const tp = useTranslations("documentos");
  const partes = ultimo.todos
    ? [tp("todosParticipantes")]
    : [
        ...(ultimo.perfis.length
          ? [t("perfis", { lista: ultimo.perfis.map((p) => p.nome).join(", ") })]
          : []),
        ...(ultimo.usuarios.length
          ? [t("pessoas", { lista: ultimo.usuarios.map((u) => u.nome).join(", ") })]
          : []),
      ];
  return (
    <fieldset className="border-border mt-4 rounded-md border p-3">
      <legend className="text-text px-1 text-sm font-medium">{t("titulo")}</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" checked={origem === "padrao"} onChange={() => mudar("padrao")} />
        {novaVersao ? t("daVersaoAnterior") : t("escolherAgora")}
      </label>
      <label className="mt-1 flex items-start gap-2 text-sm">
        <input type="radio" className="mt-1" checked={origem === "ultimo"} onChange={() => mudar("ultimo")} />
        <span>
          {t("doUltimoEnvio")}
          <span className="text-muted block text-xs">
            {t("origem", { titulo: ultimo.titulo, n: ultimo.numero })}
          </span>
          <span className="text-text block text-xs">
            {t("quemVe", { lista: partes.join(" · ") || tp("soQuemEnviou") })}
          </span>
        </span>
      </label>
    </fieldset>
  );
}

/**
 * "Quem pode ver": todos os participantes (os dois lados) ou uma lista de
 * perfis e pessoas, com atalhos por lado.
 */
function EscolhaDeAcesso({
  dr,
  escolha,
  mudar,
}: {
  dr: DataRoom;
  escolha: Escolha;
  mudar: (e: Escolha) => void;
}) {
  const t = useTranslations("documentos");
  const tl = useTranslations("documentos.liberacao");
  const alternar = (campo: "perfis" | "usuarios", id: string) => {
    const n = new Set(escolha[campo]);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    mudar({ ...escolha, [campo]: n });
  };
  const doLado = (lado: string) => dr.opcoesDeAcesso.usuarios.filter((u) => u.lado === lado).map((u) => u.id);
  const atalho = (rotulo: string, ids: string[] | null) => (
    <button
      type="button"
      disabled={escolha.todos}
      onClick={() =>
        mudar({
          ...escolha,
          perfis: ids ? escolha.perfis : new Set(),
          usuarios: ids ? new Set([...escolha.usuarios, ...ids]) : new Set(),
        })
      }
      className="border-border text-muted hover:text-primary rounded-full border px-2 py-0.5 text-xs disabled:opacity-50"
    >
      {rotulo}
    </button>
  );
  return (
    <fieldset className="mt-4">
      <legend className="text-text flex items-center gap-2 text-sm font-medium">
        {t("quemVe")}
        <Ajuda texto={tl("ajuda")} />
      </legend>
      <p className="text-muted mb-1 text-xs">{t("quemVeAjuda")}</p>
      <div className="mb-2 flex items-center gap-2">
        <label className="text-text flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={escolha.todos}
            onChange={(e) => mudar({ ...escolha, todos: e.target.checked })}
          />
          {t("todosParticipantes")}
        </label>
        <Ajuda texto={t("todosParticipantesAjuda")} />
      </div>
      <div className={escolha.todos ? "pointer-events-none opacity-50" : ""}>
        <div className="mb-2 flex flex-wrap gap-2">
          {atalho(t("meuLado"), dr.meuLado)}
          {atalho(t("ladoVendedor"), doLado("vendedor"))}
          {atalho(t("ladoComprador"), doLado("comprador"))}
          {atalho(t("limpar"), null)}
        </div>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <div>
            <p className="text-muted text-xs font-semibold">{t("porPerfil")}</p>
            {dr.opcoesDeAcesso.perfis.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={escolha.perfis.has(p.id)}
                  onChange={() => alternar("perfis", p.id)}
                />
                {p.nome}
              </label>
            ))}
          </div>
          <div>
            <p className="text-muted text-xs font-semibold">{t("porPessoa")}</p>
            {dr.opcoesDeAcesso.usuarios.map((u) => (
              <label key={u.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={escolha.usuarios.has(u.id)}
                  onChange={() => alternar("usuarios", u.id)}
                />
                {u.nome}
                {u.lado && <span className="text-muted text-xs">({t(`lados.${u.lado}`)})</span>}
              </label>
            ))}
          </div>
        </div>
        <p className="text-muted mt-1 text-xs">{t("soQuemTemUsuario")}</p>
      </div>
    </fieldset>
  );
}

/** "Alterar quem vê" de uma versão já enviada (ex.: liberar ao outro lado). */
function AlterarAcesso({
  dr,
  versao,
  fechar,
}: {
  dr: DataRoom;
  versao: Versao;
  fechar: (mudou: boolean) => void;
}) {
  const t = useTranslations("documentos");
  const [escolha, setEscolha] = useState<Escolha>({
    todos: versao.acessoIds.todos,
    perfis: new Set(versao.acessoIds.perfis),
    usuarios: new Set(versao.acessoIds.usuarios),
  });
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  return (
    <div className="border-border bg-background mt-2 rounded-md border p-4">
      {erro && <Aviso>{erro}</Aviso>}
      <EscolhaDeAcesso dr={dr} escolha={escolha} mudar={setEscolha} />
      <div className="mt-4 flex gap-4">
        <button
          type="button"
          disabled={salvando}
          onClick={async () => {
            setSalvando(true);
            const r = await alterarAcessoDaVersaoAcao(versao.id, {
              todos: escolha.todos,
              perfis: [...escolha.perfis],
              usuarios: [...escolha.usuarios],
            });
            setSalvando(false);
            if (r.erro) return setErro(r.erro);
            fechar(true);
          }}
          className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium"
        >
          {t("salvarAcesso")}
        </button>
        <button type="button" onClick={() => fechar(false)} className="text-muted text-sm">
          {t("cancelar")}
        </button>
      </div>
    </div>
  );
}

/** Título e categoria do documento (quem criou, administradores ou quem edita na etapa). */
function EditarDocumento({
  documento,
  categorias,
  fechar,
}: {
  documento: Documento;
  categorias: { id: string; nome: string }[];
  fechar: (mudou: boolean) => void;
}) {
  const t = useTranslations("documentos");
  const [titulo, setTitulo] = useState(documento.titulo);
  const [categoriaId, setCategoriaId] = useState(documento.categoriaId ?? "");
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="border-border mb-4 flex flex-wrap items-end gap-4 rounded-md border p-4">
      <label className="min-w-56 flex-1">
        <span className="text-muted mb-0.5 block text-xs">{t("titulo")}</span>
        <input value={titulo} maxLength={200} onChange={(e) => setTitulo(e.target.value)} className={campo} />
      </label>
      <label>
        <span className="text-muted mb-0.5 block text-xs">{t("categoria")}</span>
        <select
          value={categoriaId}
          onChange={(e) => setCategoriaId(e.target.value)}
          className={`${campo} w-auto`}
        >
          <option value="">{t("semCategoria")}</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={async () => {
          const r = await editarDocumentoAcao(documento.id, { titulo, categoriaId });
          if (r.erro) return setErro(r.erro);
          fechar(true);
        }}
        className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium"
      >
        {t("salvar")}
      </button>
      <button type="button" onClick={() => fechar(false)} className="text-muted text-sm">
        {t("cancelar")}
      </button>
      {erro && <p className="text-danger basis-full text-xs">{erro}</p>}
    </div>
  );
}

/** Comentário da versão (quem enviou ou administradores). */
function EditarComentario({
  versaoId,
  inicial,
  fechar,
}: {
  versaoId: string;
  inicial: string;
  fechar: (mudou: boolean) => void;
}) {
  const t = useTranslations("documentos");
  const [texto, setTexto] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      <input
        value={texto}
        maxLength={2000}
        onChange={(e) => setTexto(e.target.value)}
        aria-label={t("comentario")}
        className={`${campo} w-72 py-1 text-xs`}
      />
      <button
        type="button"
        onClick={async () => {
          const r = await editarComentarioDaVersaoAcao(versaoId, texto);
          if (r.erro) return setErro(r.erro);
          fechar(true);
        }}
        className="text-primary font-medium"
      >
        {t("salvar")}
      </button>
      <button type="button" onClick={() => fechar(false)} className="text-muted">
        {t("cancelar")}
      </button>
      {erro && <span className="text-danger">{erro}</span>}
    </span>
  );
}

function FormEnvio({
  dealId,
  dr,
  documento,
  etapaInicial,
  inicial,
  ultimo,
  fechar,
  aoEnviar,
}: {
  aoEnviar?: (gravados: number, paraRevisar: string[], comoTemplate?: File) => void;
  dealId: string;
  dr: DataRoom;
  documento?: Documento;
  etapaInicial: string;
  inicial: ListaInicial;
  /** Última versão que a pessoa enviou no negócio (atalho de permissões). */
  ultimo?: UltimoEnvio | null;
  fechar: () => void;
}) {
  const t = useTranslations("documentos");
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [atual, setAtual] = useState<{ n: number; total: number; nome: string } | null>(null);
  const [varios, setVarios] = useState(false);
  const [nomes, setNomes] = useState<string[]>([]);
  /** "Gravar também como template" (destino Negócio, 2026-11-30). */
  const [comoTemplate, setComoTemplate] = useState(false);
  const [escolha, setEscolha] = useState<Escolha>(() => paraEscolha(inicial));
  const [origem, setOrigem] = useState<"padrao" | "ultimo">("padrao");
  function mudarOrigem(o: "padrao" | "ultimo") {
    setOrigem(o);
    setEscolha(
      o === "ultimo" && ultimo
        ? paraEscolha({
            todos: ultimo.todos,
            perfis: ultimo.perfis.map((p) => p.id),
            usuarios: ultimo.usuarios.map((u) => u.id),
          })
        : paraEscolha(inicial),
    );
  }
  async function enviar(f: FormData) {
    const arquivos = f.getAll("arquivo").filter((x): x is File => x instanceof File && x.size > 0);
    if (arquivos.length === 0) return setErro(t("erros.escolhaArquivo"));
    // Nova versão: um arquivo só. Documento novo: cada arquivo vira um documento.
    const lista = documento ? arquivos.slice(0, 1) : arquivos;
    setErro(null);
    const etapa = String(f.get("etapaId") ?? "");
    const tituloDigitado = String(f.get("titulo") ?? "").trim();
    const falhas: string[] = [];
    let gravados = 0;
    const paraRevisar: string[] = [];
    for (let i = 0; i < lista.length; i++) {
      const arquivo = lista[i];
      setAtual({ n: i + 1, total: lista.length, nome: arquivo.name });
      setProgresso(0);
      const titulo =
        lista.length === 1 && tituloDigitado
          ? tituloDigitado
          : arquivo.name.replace(/\.[^.]+$/, "").slice(0, 200);
      const inicio = await iniciarEnvioAcao(dealId, {
        documentoId: documento?.id,
        titulo,
        etapaId: etapa === "geral" ? null : etapa || null,
        categoriaId: String(f.get("categoriaId") ?? ""),
        nomeArquivo: arquivo.name,
        tamanho: arquivo.size,
        comentario: String(f.get("comentario") ?? ""),
        perfis: [...escolha.perfis],
        usuarios: [...escolha.usuarios],
        todos: escolha.todos,
      });
      if (inicio.erro || !inicio.url || !inicio.versaoId) {
        falhas.push(`${arquivo.name}: ${inicio.erro ?? t("erros.envio")}`);
        continue;
      }
      if (!(await enviarArquivo(inicio.url, arquivo, setProgresso))) {
        await concluirEnvioAcao(inicio.versaoId);
        falhas.push(`${arquivo.name}: ${t("erros.envio")}`);
        continue;
      }
      const concluido = await concluirEnvioAcao(inicio.versaoId);
      if (concluido.erro) falhas.push(`${arquivo.name}: ${concluido.erro}`);
      else if (concluido.anonimizacao) paraRevisar.push(inicio.versaoId);
      else gravados++;
    }
    setProgresso(null);
    setAtual(null);
    const modelo = comoTemplate ? lista.find((x) => /\.(docx|pdf)$/i.test(x.name)) : undefined;
    aoEnviar?.(gravados, paraRevisar, modelo);
    if (falhas.length) return setErro(falhas.join(" · "));
    fechar();
  }
  return (
    <form action={enviar} className="border-border bg-background mb-4 rounded-md border p-4">
      <p className="text-text mb-2 text-sm font-medium">
        {documento ? t("novaVersaoDe", { titulo: documento.titulo }) : t("novoDocumento")}
      </p>
      {erro && <Aviso>{erro}</Aviso>}
      <div className="grid gap-2 sm:grid-cols-2">
        {!documento && (
          <>
            <label className="block sm:col-span-2">
              <span className="text-muted mb-0.5 block text-xs">{t("titulo")}</span>
              <input
                name="titulo"
                required={!varios}
                disabled={varios}
                maxLength={200}
                placeholder={varios ? t("tituloPeloArquivo") : undefined}
                className={campo}
              />
            </label>
            <label className="block">
              <span className="text-muted mb-0.5 block text-xs">{t("etapa")}</span>
              <select name="etapaId" defaultValue={etapaInicial} className={campo}>
                {dr.destinos.map((d) => (
                  <option key={d.id ?? "geral"} value={d.id ?? "geral"}>
                    {d.id ? d.nome : t("geral")}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-muted mb-0.5 block text-xs">{t("categoria")}</span>
              <select name="categoriaId" defaultValue="" className={campo}>
                <option value="">{t("semCategoria")}</option>
                {dr.categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="block sm:col-span-2">
          <span className="text-muted mb-0.5 block text-xs">{t("arquivo")}</span>
          <span className="flex flex-wrap items-center gap-4">
            <span className="bg-primary text-primary-foreground inline-flex cursor-pointer items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold shadow-sm hover:opacity-90">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="h-4 w-4"
                aria-hidden
              >
                <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
              </svg>
              {documento ? t("escolherArquivo") : t("escolherArquivos")}
            </span>
            <span className="text-text text-sm">
              {nomes.length === 0
                ? t("nenhumArquivo")
                : nomes.length === 1
                  ? nomes[0]
                  : t("arquivosEscolhidos", { n: nomes.length })}
            </span>
            <input
              name="arquivo"
              type="file"
              required
              multiple={!documento}
              onChange={(e) => {
                const lista = [...(e.target.files ?? [])].map((f) => f.name);
                setNomes(lista);
                setVarios(lista.length > 1);
              }}
              className="sr-only"
            />
          </span>
          {nomes.length > 1 && (
            <ul className="text-muted mt-1 list-disc pl-5 text-xs">
              {nomes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <span className="text-muted block text-xs">{t("arquivoAjuda")}</span>
        </label>
        <label className="block sm:col-span-2">
          <span className="text-muted mb-0.5 block text-xs">{t("comentario")}</span>
          <input name="comentario" maxLength={2000} className={campo} />
        </label>
      </div>
      {ultimo && (
        <OrigemDoAcesso ultimo={ultimo} novaVersao={Boolean(documento)} origem={origem} mudar={mudarOrigem} />
      )}
      <EscolhaDeAcesso dr={dr} escolha={escolha} mudar={setEscolha} />
      {progresso !== null && (
        <div
          className="mt-4"
          role="progressbar"
          aria-valuenow={progresso}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="bg-border h-2 rounded">
            <div className="bg-primary h-2 rounded" style={{ width: `${progresso}%` }} />
          </div>
          <span className="text-muted text-xs">
            {atual && atual.total > 1
              ? t("enviandoVarios", { n: atual.n, total: atual.total, nome: atual.nome, p: progresso })
              : t("enviando", { p: progresso })}
          </span>
        </div>
      )}
      <div className="mt-3">
        <CaixaGravarComoTemplate marcado={comoTemplate} mudar={setComoTemplate} />
      </div>
      <div className="mt-4 flex gap-4">
        <button
          type="submit"
          disabled={progresso !== null}
          className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60"
        >
          {t("enviar")}
        </button>
        <button type="button" onClick={fechar} className="text-muted text-sm">
          {t("cancelar")}
        </button>
      </div>
    </form>
  );
}

/** Versões de um documento, paginadas (podem ser muitas). */
function VersoesPaginadas<T>({ versoes, children }: { versoes: T[]; children: (v: T) => ReactNode }) {
  const { atual, controles } = usePaginacao(versoes, 10);
  return (
    <>
      <ul className="border-border ml-4 border-l text-xs">{atual.map(children)}</ul>
      {versoes.length > 10 && controles}
    </>
  );
}

type CampoDeOrdem = "documento" | "categoria" | "etapa" | "ultimaVersao";
const CAMPOS_DE_ORDEM: CampoDeOrdem[] = ["documento", "categoria", "etapa", "ultimaVersao"];

export function DataRoomDoNegocio({
  dealId,
  dr,
  etapaFiltro,
  aoMudar,
  noEndereco = false,
  podeEnviarFora = false,
}: {
  dealId: string;
  dr: DataRoom;
  etapaFiltro: string;
  /** Chamado depois de enviar (ex.: o painel do kanban recarrega a lista). */
  aoMudar?: () => void;
  /** Filtro de etapa e ordem no endereço (tela do negócio; o painel do kanban não usa). */
  noEndereco?: boolean;
  /** "Documentos × enviar para fora" no negócio (lado vendedor): mostra o botão de envio externo. */
  podeEnviarFora?: boolean;
}) {
  const t = useTranslations("documentos");
  const tc = useTranslations("confirmacao");
  const tb = useTranslations("busca");
  const tl = useTranslations("comum.lista");
  const parametros = useSearchParams();
  const [filtro, setFiltro] = useState(etapaFiltro);
  // Padrão (pedido de 2026-12-16): última versão, da mais recente para a mais antiga.
  // Datas começam da mais recente; textos, de A a Z.
  const ascDoCampo = (campo: CampoDeOrdem) => campo !== "ultimaVersao";
  const [ordem, setOrdem] = useState<{ campo: CampoDeOrdem; asc: boolean }>(() => {
    const p = noEndereco ? parametros.get("docOrdem") : null;
    const campo = CAMPOS_DE_ORDEM.includes(p as CampoDeOrdem) ? (p as CampoDeOrdem) : "ultimaVersao";
    const direcao = noEndereco ? parametros.get("docDirecao") : null;
    return { campo, asc: direcao === "asc" ? true : direcao === "desc" ? false : ascDoCampo(campo) };
  });
  /** Filtro e ordem no endereço, sem recarregar a página (voltar mantém a lista como estava). */
  const gravarNoEndereco = (mudancas: Record<string, string | null>) => {
    if (!noEndereco) return;
    const u = new URL(window.location.href);
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) u.searchParams.set(k, v);
      else u.searchParams.delete(k);
    }
    window.history.replaceState(null, "", u.toString());
  };
  const mudarFiltro = (f: string) => {
    setFiltro(f);
    gravarNoEndereco({ etapa: f || null });
  };
  const ordenar = (campo: CampoDeOrdem) => {
    const asc = ordem.campo === campo ? !ordem.asc : ascDoCampo(campo);
    setOrdem({ campo, asc });
    const padrao = campo === "ultimaVersao" && !asc;
    gravarNoEndereco({
      docOrdem: padrao ? null : campo,
      docDirecao: padrao ? null : asc ? "asc" : "desc",
    });
  };
  const [aberto, setAberto] = useState<string | null>(null);
  const [envio, setEnvio] = useState<{
    documento?: Documento;
    inicial: ListaInicial;
    ultimo: UltimoEnvio | null;
  } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [editandoAcesso, setEditandoAcesso] = useState<string | null>(null);
  /** Versões que citam clientes de uma anonimização, esperando a decisão de quem enviou. */
  const [revisar, setRevisar] = useState<string[]>([]);
  const [templateDe, setTemplateDe] = useState<File | null>(null);
  const router = useRouter();
  // A lista nova demora alguns segundos para chegar (teste de 2026-12-21): enquanto isso,
  // mostra "Gravado. Atualizando a tela…" para não parecer que nada aconteceu.
  const [atualizando, iniciarAtualizacao] = useTransition();
  const atualizar = () => iniciarAtualizacao(() => router.refresh());
  // Volta do "Editar no navegador": a versão nova aparece sem recarregar a página.
  useAtualizarAposEditor(() => router.refresh());
  const etapas = dr.etapas.map((e) => [e.id, e.nome] as const);
  // Etapa que a pessoa não vê (endereço antigo ou de outra pessoa) vale como "Todas".
  const filtroValido = filtro === "geral" || dr.etapas.some((e) => e.id === filtro) ? filtro : "";
  const lista = useMemo(() => {
    const paiDe = new Map(dr.etapas.map((e) => [e.id, e.paiId ?? null]));
    const posicao = new Map(dr.etapas.map((e, i) => [e.id, i + 1]));
    const texto = (a: string, b: string) =>
      a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
    const comparar = (x: Documento, y: Documento) => {
      switch (ordem.campo) {
        case "categoria":
          return texto(x.categoria ?? "", y.categoria ?? "");
        case "etapa":
          return (
            (x.etapaId ? (posicao.get(x.etapaId) ?? 0) : 0) - (y.etapaId ? (posicao.get(y.etapaId) ?? 0) : 0)
          );
        case "ultimaVersao":
          return new Date(x.versoes[0].criadoEm).getTime() - new Date(y.versoes[0].criadoEm).getTime();
        default:
          return texto(x.titulo, y.titulo);
      }
    };
    return dr.documentos
      .filter((d) =>
        filtroValido === ""
          ? true
          : filtroValido === "geral"
            ? d.etapaId === null
            : // A etapa inclui as suas subetapas.
              d.etapaId === filtroValido || (d.etapaId !== null && paiDe.get(d.etapaId) === filtroValido),
      )
      .sort((x, y) => (ordem.asc ? 1 : -1) * (comparar(x, y) || texto(x.titulo, y.titulo)));
  }, [dr.documentos, dr.etapas, filtroValido, ordem]);
  const cabecalho = (campo: CampoDeOrdem, rotulo: string) => (
    <th
      className={estiloTabela.th}
      aria-sort={ordem.campo === campo ? (ordem.asc ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => ordenar(campo)}
        title={tl("ordenarPor", { coluna: rotulo })}
        className="hover:text-primary inline-flex items-center gap-1"
      >
        {rotulo}
        <span aria-hidden="true" className={ordem.campo === campo ? "text-primary" : "opacity-30"}>
          {ordem.campo === campo && !ordem.asc ? "▼" : "▲"}
        </span>
      </button>
    </th>
  );
  const { atual: paginaDeDocs, controles: controlesDeDocs } = usePaginacao(lista);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [zipando, setZipando] = useState(false);
  const alternarSelecao = (id: string) =>
    setSelecionados((x) => {
      const n = new Set(x);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const baixaveisDaPagina = paginaDeDocs.filter((d) => d.versoes[0]?.podeBaixar).map((d) => d.versoes[0].id);
  async function baixarZip(versoes: string[] = [...selecionados]) {
    setZipando(true);
    setErro(null);
    const pedir = () =>
      fetch("/api/documentos/zip", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ versoes }),
      });
    let r = await pedir();
    let e: { erro?: string } | null = null;
    if (!r.ok) {
      e = (await r
        .clone()
        .json()
        .catch(() => null)) as { erro?: string } | null;
      // Baixar em lote pede a confirmação recente: abre "Confirme que é você" e repete (uma vez).
      if (e?.erro === CONFIRMACAO_NECESSARIA && (await pedirConfirmacao())) {
        r = await pedir();
        e = r.ok
          ? null
          : ((await r
              .clone()
              .json()
              .catch(() => null)) as { erro?: string } | null);
      }
    }
    setZipando(false);
    if (!r.ok) {
      if (e?.erro === CONFIRMACAO_NECESSARIA) return setErro(tc("erros.necessaria"));
      return setErro(e?.erro ? t(`erros.${e.erro.split(".").pop()}` as never) : t("erros.download"));
    }
    const url = URL.createObjectURL(await r.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download =
      /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "documentos.zip";
    link.click();
    URL.revokeObjectURL(url);
    setSelecionados(new Set());
    atualizar();
  }
  const [editandoDoc, setEditandoDoc] = useState<string | null>(null);
  const [editandoComentario, setEditandoComentario] = useState<string | null>(null);
  const depoisDeEditar = () => {
    setEditandoDoc(null);
    setEditandoComentario(null);
    atualizar();
    aoMudar?.();
  };
  async function baixar(versaoId: string) {
    const r = await linkDeDownloadAcao(versaoId);
    if (r.erro || !r.url) return setErro(r.erro ?? t("erros.download"));
    window.location.assign(r.url);
  }
  async function baixarOriginal(versaoId: string) {
    const r = await linkDoOriginalAcao(versaoId);
    if (r.erro || !r.url) return setErro(r.erro ?? t("erros.download"));
    window.location.assign(r.url);
  }
  async function novaVersao(d: Documento) {
    const [inicial, ultimo] = await Promise.all([
      acessoDaUltimaVersaoAcao(d.id),
      acessoDoUltimoEnvioAcao(dealId),
    ]);
    setEnvio({ documento: d, inicial, ultimo });
  }
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <label className="flex items-center gap-2 text-sm">
          <Ajuda texto={t("ajudaDaTela", { horas: dr.horasExclusao ?? 24 })} />
          <span className="text-muted">{t("filtrarEtapa")}</span>
          <select
            value={filtroValido}
            onChange={(e) => mudarFiltro(e.target.value)}
            className={`${campo} w-auto`}
          >
            <option value="">{t("todas")}</option>
            <option value="geral">{t("geral")}</option>
            {etapas.map(([id, nome]) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </select>
        </label>
        <form method="get" action="/busca" className="flex items-center gap-2">
          <input type="hidden" name="negocio" value={dealId} />
          <input
            name="q"
            type="search"
            minLength={2}
            required
            placeholder={tb("buscarNoNegocio")}
            aria-label={tb("buscarNoNegocio")}
            className={`${campo} w-64`}
          />
          <button
            type="submit"
            className="border-primary text-primary rounded-md border px-3 py-1.5 text-sm font-medium"
          >
            {tb("buscar")}
          </button>
        </form>
        {selecionados.size > 0 && (
          <button
            type="button"
            disabled={zipando}
            onClick={() => baixarZip()}
            className="border-primary text-primary rounded-md border px-3 py-1.5 text-sm font-medium"
          >
            {zipando ? t("preparandoZip") : `${t("baixarSelecionados")} (${selecionados.size})`}
          </button>
        )}
        {podeEnviarFora && !dr.fechado && selecionados.size > 0 && (
          <button
            type="button"
            onClick={() => {
              // A URL pode já dizer "aba=envios" (troca de aba não navega): pede a troca direto.
              // Antes da navegação: a troca regrava a URL e, depois, apagava o "incluir" no
              // meio da navegação (o formulário só abria no segundo clique, teste de 2026-12-19).
              pedirAba("envios");
              router.push(`/negocios/${dealId}?aba=envios&incluir=${[...selecionados].join(",")}`);
            }}
            className="border-primary text-primary rounded-md border px-3 py-1.5 text-sm font-medium"
          >
            {t("enviarParaFora", { n: selecionados.size })}
          </button>
        )}
        {podeEnviarFora && !dr.fechado && selecionados.size > 0 && <Ajuda texto={t("enviarParaForaAjuda")} />}
        {!dr.fechado && dr.destinos.length > 0 && !envio && (
          <button
            type="button"
            onClick={async () => {
              setOk(null);
              const ultimo = await acessoDoUltimoEnvioAcao(dealId);
              setEnvio({ inicial: { perfis: [], usuarios: dr.meuLado }, ultimo });
            }}
            className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium"
          >
            {t("enviarDocumento")}
          </button>
        )}
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {atualizando && (
        <div className="mb-3">
          <Atualizando />
        </div>
      )}
      {envio && (
        <FormEnvio
          dealId={dealId}
          dr={dr}
          documento={envio.documento}
          etapaInicial={
            filtroValido && filtroValido !== "geral" && dr.destinos.some((d) => d.id === filtroValido)
              ? filtroValido
              : "geral"
          }
          inicial={envio.inicial}
          ultimo={envio.ultimo}
          fechar={() => setEnvio(null)}
          aoEnviar={(gravados, paraRevisar, comoTemplate) => {
            setErro(null);
            setOk(gravados > 0 ? t("gravados", { n: gravados }) : null);
            setRevisar(paraRevisar);
            if (comoTemplate) setTemplateDe(comoTemplate);
            atualizar();
            aoMudar?.();
          }}
        />
      )}
      {templateDe && (
        <NovoTemplateDaTela
          arquivo={templateDe}
          alvo="negocio"
          fechar={(m) => {
            setTemplateDe(null);
            if (m) setOk(m);
          }}
        />
      )}
      {revisar.length > 0 && (
        <RevisaoDeAnonimizacao
          key={revisar[0]}
          versaoId={revisar[0]}
          fechar={() => setRevisar((x) => x.slice(1))}
          aoDecidir={(mensagem) => {
            setOk(mensagem);
            setRevisar((x) => x.slice(1));
            atualizar();
            aoMudar?.();
          }}
        />
      )}
      {lista.length === 0 ? (
        <p className="text-muted text-sm">{t("nenhum")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={`${estiloTabela.th} w-8`}>
                  <input
                    type="checkbox"
                    aria-label={t("selecionarTodos")}
                    disabled={baixaveisDaPagina.length === 0}
                    checked={
                      baixaveisDaPagina.length > 0 && baixaveisDaPagina.every((id) => selecionados.has(id))
                    }
                    onChange={(e) =>
                      setSelecionados((x) => {
                        const n = new Set(x);
                        for (const id of baixaveisDaPagina) {
                          if (e.target.checked) n.add(id);
                          else n.delete(id);
                        }
                        return n;
                      })
                    }
                  />
                </th>
                {cabecalho("documento", t("documento"))}
                {cabecalho("categoria", t("categoria"))}
                {cabecalho("etapa", t("etapa"))}
                {cabecalho("ultimaVersao", t("ultimaVersao"))}
                <th className={estiloTabela.th}>{t("acoes")}</th>
              </tr>
            </thead>
            <tbody>
              {paginaDeDocs.map((d) => {
                const ultima = d.versoes[0];
                return (
                  <Fragment key={d.id}>
                    <tr className={estiloTabela.linha}>
                      <td className={`${estiloTabela.td} w-8`}>
                        {ultima.podeBaixar && (
                          <input
                            type="checkbox"
                            aria-label={t("selecionar", { titulo: d.titulo })}
                            checked={selecionados.has(ultima.id)}
                            onChange={() => alternarSelecao(ultima.id)}
                          />
                        )}
                      </td>
                      <td className={estiloTabela.td}>
                        <button
                          type="button"
                          aria-expanded={aberto === d.id}
                          onClick={() => setAberto((x) => (x === d.id ? null : d.id))}
                          className="text-text text-left font-medium"
                        >
                          {aberto === d.id ? "▾" : "▸"} {d.titulo}
                        </button>
                        <span className="text-muted block text-xs">
                          {ultima.nomeArquivo}
                          {ultima.anonimizada && (
                            <span className="bg-primary-soft text-primary ml-2 rounded px-2 py-0.5 text-xs font-medium">
                              {t("anonimizacao.selo")}
                            </span>
                          )}
                          {ultima.templateOrigem && (
                            <span className="bg-primary-soft text-primary ml-2 rounded px-2 py-0.5 text-xs font-medium">
                              {t("origemTemplate", { nome: ultima.templateOrigem })}
                            </span>
                          )}
                          {ultima.acessoRestrito && (
                            <span
                              className="bg-warning-soft text-warning ml-2 rounded px-2 py-0.5 text-xs font-medium"
                              title={t("seloRestritoExplica")}
                            >
                              {t("seloRestrito")}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className={`${estiloTabela.td} text-muted text-xs`}>{d.categoria ?? "—"}</td>
                      <td className={`${estiloTabela.td} text-xs`}>{d.etapa ?? t("geral")}</td>
                      <td className={`${estiloTabela.td} text-muted text-xs whitespace-nowrap`}>
                        {t("versaoResumo", {
                          n: ultima.numero,
                          data: data(ultima.criadoEm),
                          autor: ultima.enviadoPor ?? "—",
                        })}
                        {ultima.situacao !== "disponivel" && (
                          <span className="text-warning block">{t(`situacoes.${ultima.situacao}`)}</span>
                        )}
                        {ultima.podeRevisarAnonimizacao && (
                          <button
                            type="button"
                            onClick={() => setRevisar([ultima.id])}
                            // Botão com borda: em texto solto, parecia só um aviso (teste de 2026-12-16).
                            className="border-primary text-primary mt-1 block rounded-md border px-2 py-0.5 font-medium"
                          >
                            {t("anonimizacao.revisar")}
                          </button>
                        )}
                        <LiberacaoAoComprador versao={ultima} />
                      </td>
                      <td className={`${estiloTabela.td} whitespace-nowrap`}>
                        <span className="flex items-center gap-1">
                          {podeVer(ultima) ? (
                            <Visualizar
                              id={ultima.id}
                              tipo={ultima.tipo!}
                              nome={ultima.nomeArquivo}
                              endereco={`/api/documentos/versoes/${ultima.id}/previa`}
                            />
                          ) : (
                            <EspacoDeIcone />
                          )}
                          {ultima.podeBaixar ? (
                            <BotaoDeIcone
                              tipo="baixar"
                              rotulo={t("baixar")}
                              onClick={() => baixar(ultima.id)}
                            />
                          ) : (
                            <EspacoDeIcone />
                          )}
                          {d.podeEditar ? (
                            <BotaoDeIcone
                              tipo="editar"
                              rotulo={t("editar")}
                              onClick={() => {
                                setAberto(d.id);
                                setEditandoDoc(d.id);
                              }}
                            />
                          ) : (
                            <EspacoDeIcone />
                          )}
                          {d.podeNovaVersao && !envio ? (
                            <BotaoDeIcone
                              tipo="novaVersao"
                              rotulo={t("novaVersao")}
                              onClick={() => novaVersao(d)}
                            />
                          ) : (
                            <EspacoDeIcone />
                          )}
                        </span>
                      </td>
                    </tr>
                    {aberto === d.id && (
                      <tr>
                        <td colSpan={6} className="bg-background px-4 py-2">
                          {editandoDoc === d.id && (
                            <EditarDocumento
                              documento={d}
                              categorias={dr.categorias}
                              fechar={(mudou) => (mudou ? depoisDeEditar() : setEditandoDoc(null))}
                            />
                          )}
                          <ResumoDeDocumento documentoId={d.id} />
                          {d.versoes.filter((v) => v.podeBaixar).length > 1 && (
                            <button
                              type="button"
                              disabled={zipando}
                              onClick={() =>
                                baixarZip(d.versoes.filter((v) => v.podeBaixar).map((v) => v.id))
                              }
                              className="border-primary text-primary mb-2 rounded-md border px-3 py-1 text-xs font-medium"
                            >
                              {zipando ? t("preparandoZip") : t("baixarTodasAsVersoes")}
                            </button>
                          )}
                          <VersoesPaginadas versoes={d.versoes}>
                            {(v) => (
                              <li
                                key={v.id}
                                className="before:border-border relative flex flex-wrap items-start justify-between gap-2 py-2 pl-6 before:absolute before:top-4 before:left-0 before:w-4 before:border-t"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="text-text font-medium">
                                    {t("versaoN", { n: v.numero })} · {v.nomeArquivo} · {tamanho(v.tamanho)}
                                    {v.templateOrigem && (
                                      <span className="bg-primary-soft text-primary ml-2 rounded px-2 py-0.5 text-xs font-medium">
                                        {t("origemTemplate", { nome: v.templateOrigem })}
                                      </span>
                                    )}
                                    {v.acessoRestrito && (
                                      <span
                                        className="bg-warning-soft text-warning ml-2 rounded px-2 py-0.5 text-xs font-medium"
                                        title={t("seloRestritoExplica")}
                                      >
                                        {t("seloRestrito")}
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-muted block">
                                    {[v.enviadoPor, data(v.criadoEm)].filter(Boolean).join(" · ")}
                                  </span>
                                  {editandoComentario === v.id ? (
                                    <EditarComentario
                                      versaoId={v.id}
                                      inicial={v.comentario ?? ""}
                                      fechar={(mudou) =>
                                        mudou ? depoisDeEditar() : setEditandoComentario(null)
                                      }
                                    />
                                  ) : (
                                    v.comentario && (
                                      <span className="text-text block italic">“{v.comentario}”</span>
                                    )
                                  )}
                                  {v.situacao === "anonimizacao" && (
                                    <span className="text-warning block">{t("versaoEmRevisao")}</span>
                                  )}
                                  <span className="text-muted block">
                                    {t("acessoDaVersao", {
                                      lista:
                                        v.acesso
                                          .map((x) => (x === "__todos__" ? t("todosParticipantes") : x))
                                          .join(", ") || t("soQuemEnviou"),
                                    })}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1">
                                  {podeVer(v) ? (
                                    <Visualizar
                                      id={v.id}
                                      tipo={v.tipo!}
                                      nome={v.nomeArquivo}
                                      endereco={`/api/documentos/versoes/${v.id}/previa`}
                                    />
                                  ) : (
                                    <EspacoDeIcone />
                                  )}
                                  {v.podeBaixar ? (
                                    <BotaoDeIcone
                                      tipo="baixar"
                                      rotulo={t("baixar")}
                                      onClick={() => baixar(v.id)}
                                    />
                                  ) : (
                                    colunasDasVersoes(d, dr.editorDocx).baixar && <EspacoDeIcone />
                                  )}
                                  {dr.editorDocx && v.podeVerEmRevisao && v.tipo === DOCX ? (
                                    <LinkDeIcone
                                      tipo="visualizar"
                                      rotulo={t("verNoEditor")}
                                      href={`/documentos/editar/${v.id}?modo=ver`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    />
                                  ) : dr.editorDocx && d.podeEditar && v.podeBaixar && v.tipo === DOCX ? (
                                    <LinkDeIcone
                                      tipo="editarDocumento"
                                      rotulo={t("editarNoNavegador")}
                                      href={`/documentos/editar/${v.id}`}
                                      onClick={marcarEdicaoNoEditor}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    />
                                  ) : (
                                    colunasDasVersoes(d, dr.editorDocx).editor && <EspacoDeIcone />
                                  )}
                                  {v.tipo === "application/pdf" && v.podeBaixar ? (
                                    <BotaoDeAssinatura
                                      versaoId={v.id}
                                      documento={`${d.titulo} (v${v.numero})`}
                                    />
                                  ) : dr.editorDocx &&
                                    d.podeNovaVersao &&
                                    v.situacao === "disponivel" &&
                                    v.tipo === DOCX ? (
                                    // Word (gerado de template ou enviado): "Converter em PDF" cria nova versão em PDF.
                                    <BotaoDeIcone
                                      tipo="converterPdf"
                                      rotulo={t("converterEmPdf")}
                                      onClick={async () => {
                                        setErro(null);
                                        const r = await converterEmPdfAcao({ tipo: "versao", id: v.id });
                                        if (r.erro) return setErro(r.erro);
                                        setOk(t("convertidoEmPdf"));
                                        atualizar();
                                        aoMudar?.();
                                      }}
                                    />
                                  ) : (
                                    colunasDasVersoes(d, dr.editorDocx).assinar && <EspacoDeIcone />
                                  )}
                                  {v.podeBaixar && (v.tipo === DOCX || v.tipo === "application/pdf") && (
                                    <TransformarEmTemplate origem={{ tipo: "versao", id: v.id }} />
                                  )}
                                  {v.podeBaixarOriginal ? (
                                    <BotaoDeIcone
                                      tipo="original"
                                      rotulo={t("anonimizacao.baixarOriginal")}
                                      onClick={() => baixarOriginal(v.id)}
                                    />
                                  ) : (
                                    colunasDasVersoes(d, dr.editorDocx).original && <EspacoDeIcone />
                                  )}
                                  <LinkDeIcone
                                    tipo="conversa"
                                    rotulo={t("conversa")}
                                    href={`/negocios/${dealId}?aba=mensagens&conversa=versao:${v.id}`}
                                  />
                                  {v.podeEditarComentario && editandoComentario !== v.id ? (
                                    <BotaoDeIcone
                                      tipo="comentar"
                                      rotulo={v.comentario ? t("editarComentario") : t("incluirComentario")}
                                      onClick={() => setEditandoComentario(v.id)}
                                    />
                                  ) : (
                                    colunasDasVersoes(d, dr.editorDocx).comentar && <EspacoDeIcone />
                                  )}
                                  {v.podeAlterarAcesso && editandoAcesso !== v.id ? (
                                    <BotaoDeIcone
                                      tipo="acesso"
                                      rotulo={t("alterarQuemVe")}
                                      onClick={() => setEditandoAcesso(v.id)}
                                    />
                                  ) : (
                                    colunasDasVersoes(d, dr.editorDocx).acesso && <EspacoDeIcone />
                                  )}
                                  {v.podeExcluir ? (
                                    <BotaoDeAcao
                                      acao={excluirVersaoAcao}
                                      campos={{ id: v.id }}
                                      rotulo={t("excluir")}
                                      icone="excluir"
                                      confirmar={t("confirmarExcluir", { n: v.numero })}
                                      perigo
                                    />
                                  ) : (
                                    colunasDasVersoes(d, dr.editorDocx).excluir && <EspacoDeIcone />
                                  )}
                                </span>
                                {editandoAcesso === v.id && (
                                  <div className="basis-full">
                                    <AlterarAcesso
                                      dr={dr}
                                      versao={v}
                                      fechar={(mudou) => {
                                        setEditandoAcesso(null);
                                        if (mudou) {
                                          atualizar();
                                          aoMudar?.();
                                        }
                                      }}
                                    />
                                  </div>
                                )}
                              </li>
                            )}
                          </VersoesPaginadas>
                          <button
                            type="button"
                            onClick={() => setAberto(null)}
                            className="text-primary mt-1 text-xs font-medium"
                          >
                            ▴ {t("recolher")}
                          </button>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {controlesDeDocs}
        </div>
      )}
    </div>
  );
}

/**
 * Dupla checagem da liberação ao lado comprador: situação para o lado vendedor
 * e, para quem é aprovador (e não pediu), os botões Aprovar e Recusar.
 */
function LiberacaoAoComprador({ versao }: { versao: Versao }) {
  const t = useTranslations("documentos.liberacao");
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [atualizando, iniciarAtualizacao] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  if (!versao.liberacao || versao.liberacao === "aprovada") return null;
  const decidir = async (aprovar: boolean) => {
    if (!aprovar && !window.confirm(t("confirmarRecusa"))) return;
    setOcupado(true);
    setErro(null);
    const r = await decidirLiberacaoAcao(versao.id, aprovar);
    setOcupado(false);
    if (r.erro) return setErro(r.erro);
    iniciarAtualizacao(() => router.refresh());
  };
  return (
    <span className="block whitespace-normal">
      <span
        className={
          versao.liberacao === "recusada"
            ? "text-danger flex items-center gap-1"
            : "text-warning flex items-center gap-1"
        }
      >
        {t(versao.liberacao)}
        <Ajuda texto={t("ajuda")} />
      </span>
      {versao.podeDecidirLiberacao && (
        <span className="flex items-center gap-3">
          <button
            type="button"
            disabled={ocupado || atualizando}
            onClick={() => decidir(true)}
            className="text-primary font-medium"
          >
            {t("aprovar")}
          </button>
          <button
            type="button"
            disabled={ocupado || atualizando}
            onClick={() => decidir(false)}
            className="text-danger font-medium"
          >
            {t("recusar")}
          </button>
          <Ajuda texto={t("ajudaRecusar")} />
        </span>
      )}
      {atualizando && <Atualizando />}
      {erro && <span className="text-danger block">{erro}</span>}
    </span>
  );
}
