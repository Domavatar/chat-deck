import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Ajudas, Card, Config, Ligacao, Mensagem, MudancaDeCard, NovoCard } from '../nucleo/contratos'

const TENTATIVAS_MAXIMAS = 5
const todasAsAjudas = (liga: boolean): Ajudas => ({ preparar: liga, habitos: liga, comecos: liga, abertura: liga, dicas: liga })

// Só acrescente no fim: a posição na lista é o número gravado em user_version.
const MIGRACOES = [
  `
  CREATE TABLE cards (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    pasta TEXT NOT NULL,
    modelo TEXT,
    modo_permissao TEXT NOT NULL,
    pausado INTEGER NOT NULL DEFAULT 0,
    sempre_acordado INTEGER NOT NULL DEFAULT 0,
    ordem INTEGER NOT NULL,
    sessao_id TEXT,
    em_turno INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE sessoes (
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    sessao_id TEXT NOT NULL,
    transcricao TEXT,
    PRIMARY KEY (card_id, sessao_id)
  );
  CREATE TABLE ligacoes (
    a TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    b TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    PRIMARY KEY (a, b),
    CHECK (a < b)
  );
  CREATE TABLE mensagens (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    origem TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    destino TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    texto TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'pendente',
    tentativas INTEGER NOT NULL DEFAULT 0,
    criada_em INTEGER NOT NULL
  );
  CREATE TABLE config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  `,
  // O automático virou o padrão a pedido da pessoa, e vale também para os chats que ela já tinha.
  "UPDATE cards SET modo_permissao = 'auto' WHERE modo_permissao = 'default'",
  `
  ALTER TABLE cards ADD COLUMN pode_criar_chats INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cards ADD COLUMN criado_por TEXT REFERENCES cards(id) ON DELETE SET NULL;
  `,
  `
  ALTER TABLE cards ADD COLUMN aberto_em INTEGER;
  ALTER TABLE cards ADD COLUMN dormindo INTEGER NOT NULL DEFAULT 0;
  `,
  // Quem já usa o app não pediu as ajudas: só a instalação nova começa com elas.
  `
  INSERT INTO config (chave, valor) SELECT 'ajudas', '${JSON.stringify(todasAsAjudas(false))}' WHERE EXISTS (SELECT 1 FROM cards);
  CREATE TABLE IF NOT EXISTS primeiros_pedidos (
    card_id TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
    texto TEXT NOT NULL
  );
  `,
]

const COLUNAS_MUDAVEIS: Record<keyof MudancaDeCard, string> = {
  nome: 'nome',
  modelo: 'modelo',
  modoPermissao: 'modo_permissao',
  pausado: 'pausado',
  sempreAcordado: 'sempre_acordado',
  podeCriarChats: 'pode_criar_chats',
  ordem: 'ordem',
}

const CARDS = `
  SELECT c.id, c.nome, c.pasta, c.modelo, c.modo_permissao AS modoPermissao, c.pausado,
    c.sempre_acordado AS sempreAcordado, c.pode_criar_chats AS podeCriarChats, c.ordem, c.aberto_em AS abertoEm, c.dormindo, c.sessao_id AS sessaoId, s.transcricao, c.em_turno AS emTurno
  FROM cards c LEFT JOIN sessoes s ON s.card_id = c.id AND s.sessao_id = c.sessao_id`

const MENSAGENS = 'SELECT id, origem, destino, texto, estado, tentativas, criada_em AS criadaEm FROM mensagens'

function paraCard(linha: Record<string, unknown>): Card {
  return {
    ...(linha as unknown as Card),
    pausado: linha.pausado === 1,
    sempreAcordado: linha.sempreAcordado === 1,
    podeCriarChats: linha.podeCriarChats === 1,
    emTurno: linha.emTurno === 1,
    dormindo: linha.dormindo === 1,
  }
}

export type Banco = ReturnType<typeof abrirBanco>

export function abrirBanco(caminho: string) {
  const db = new DatabaseSync(caminho)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL')

  function emTransacao<T>(fazer: () => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const retorno = fazer()
      db.exec('COMMIT')
      return retorno
    } catch (erro) {
      db.exec('ROLLBACK')
      throw erro
    }
  }

  const { user_version: versao } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (versao > 0 && versao < MIGRACOES.length) {
    const copia = `${caminho}.v${versao}.bak`
    rmSync(copia, { force: true })
    db.prepare('VACUUM INTO ?').run(copia)
  }
  for (let i = versao; i < MIGRACOES.length; i++) {
    emTransacao(() => db.exec(`${MIGRACOES[i]}; PRAGMA user_version = ${i + 1}`))
  }

  function obterCard(id: string): Card | null {
    const linha = db.prepare(`${CARDS} WHERE c.id = ?`).get(id)
    return linha ? paraCard(linha) : null
  }

  function registrarNoHistorico(cardId: string, sessaoId: string, transcricao: string | null) {
    db.prepare(
      `INSERT INTO sessoes (card_id, sessao_id, transcricao) VALUES (?, ?, ?)
       ON CONFLICT (card_id, sessao_id) DO UPDATE SET transcricao = COALESCE(excluded.transcricao, transcricao)`,
    ).run(cardId, sessaoId, transcricao)
  }

  return {
    listarCards(): Card[] {
      return db.prepare(`${CARDS} ORDER BY c.ordem, c.rowid`).all().map(paraCard)
    },
    obterCard,
    criarCard(novo: NovoCard, criadoPor: string | null = null): Card {
      const id = randomUUID()
      emTransacao(() => {
        db.prepare(
          `INSERT INTO cards (id, nome, pasta, modelo, modo_permissao, sessao_id, criado_por, pode_criar_chats, ordem)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(ordem) + 1, 0) FROM cards))`,
        ).run(id, novo.nome, novo.pasta, novo.modelo, novo.modoPermissao, novo.sessaoId, criadoPor, Number(novo.podeCriarChats ?? false))
        if (novo.sessaoId) registrarNoHistorico(id, novo.sessaoId, null)
        if (novo.primeiroPedido) db.prepare('INSERT INTO primeiros_pedidos (card_id, texto) VALUES (?, ?)').run(id, novo.primeiroPedido)
      })
      return obterCard(id)!
    },
    /** Fica guardado até o Claude avisar que o recebeu. */
    primeiroPedido(cardId: string): string | undefined {
      return db.prepare('SELECT texto FROM primeiros_pedidos WHERE card_id = ?').get(cardId)?.texto as string | undefined
    },
    esquecerPrimeiroPedido(cardId: string) {
      db.prepare('DELETE FROM primeiros_pedidos WHERE card_id = ?').run(cardId)
    },
    /** Conta também as conversas de antes de um /clear. */
    conversaDeAlgum(sessaoId: string): boolean {
      return db.prepare('SELECT 1 FROM sessoes WHERE sessao_id = ?').get(sessaoId) !== undefined
    },
    conversaDeOutro(sessaoId: string, id: string): boolean {
      return db.prepare('SELECT 1 FROM sessoes WHERE sessao_id = ? AND card_id <> ?').get(sessaoId, id) !== undefined
    },
    /** Todas as conversas do card, também as de antes de um /clear. */
    conversasDe(id: string): string[] {
      return db.prepare('SELECT sessao_id FROM sessoes WHERE card_id = ?').all(id).map((linha) => linha.sessao_id as string)
    },
    quantosCriou(id: string): number {
      return (db.prepare('SELECT COUNT(*) AS total FROM cards WHERE criado_por = ?').get(id) as { total: number }).total
    },
    mudarCard(id: string, mudanca: MudancaDeCard) {
      const campos = (Object.keys(COLUNAS_MUDAVEIS) as (keyof MudancaDeCard)[]).filter((campo) => mudanca[campo] !== undefined)
      if (!campos.length) return
      const valores = campos.map((campo) => {
        const valor = mudanca[campo]!
        return typeof valor === 'boolean' ? Number(valor) : valor
      })
      db.prepare(`UPDATE cards SET ${campos.map((campo) => `${COLUNAS_MUDAVEIS[campo]} = ?`).join(', ')} WHERE id = ?`).run(...valores, id)
    },
    apagarCard(id: string) {
      db.prepare('DELETE FROM cards WHERE id = ?').run(id)
    },
    registrarSessao(cardId: string, sessaoId: string, transcricao: string | null) {
      emTransacao(() => {
        registrarNoHistorico(cardId, sessaoId, transcricao)
        db.prepare('UPDATE cards SET sessao_id = ? WHERE id = ?').run(sessaoId, cardId)
      })
    },
    marcarTurno(cardId: string, emTurno: boolean) {
      db.prepare('UPDATE cards SET em_turno = ? WHERE id = ?').run(Number(emTurno), cardId)
    },
    marcarDormindo(cardId: string, dormindo: boolean) {
      db.prepare('UPDATE cards SET dormindo = ? WHERE id = ?').run(Number(dormindo), cardId)
    },
    marcarAberto(cardId: string, quando = Date.now()) {
      db.prepare('UPDATE cards SET aberto_em = ? WHERE id = ?').run(quando, cardId)
    },

    ligar(a: string, b: string) {
      if (a === b) throw new Error('Um card não se liga a ele mesmo.')
      db.prepare('INSERT OR IGNORE INTO ligacoes (a, b) VALUES (?, ?)').run(...([a, b].sort() as [string, string]))
    },
    desligar(a: string, b: string) {
      emTransacao(() => {
        db.prepare('DELETE FROM ligacoes WHERE a = ? AND b = ?').run(...([a, b].sort() as [string, string]))
        // A ligação é a permissão: sem ela, o que esperava não chega mais.
        db.prepare("DELETE FROM mensagens WHERE estado IN ('pendente', 'falhou') AND ((origem = ? AND destino = ?) OR (origem = ? AND destino = ?))").run(a, b, b, a)
      })
    },
    ligacoes(): Ligacao[] {
      return db.prepare('SELECT a, b FROM ligacoes').all().map((linha) => ({ ...(linha as unknown as Ligacao) }))
    },
    ligadosDe(id: string): string[] {
      return db
        .prepare('SELECT b AS outro FROM ligacoes WHERE a = ? UNION ALL SELECT a FROM ligacoes WHERE b = ?')
        .all(id, id)
        .map((linha) => linha.outro as string)
    },

    guardarMensagem(origem: string, destino: string, texto: string): Mensagem {
      const mensagem: Mensagem = { id: randomUUID(), origem, destino, texto, estado: 'pendente', tentativas: 0, criadaEm: Date.now() }
      db.prepare('INSERT INTO mensagens (id, origem, destino, texto, criada_em) VALUES (?, ?, ?, ?, ?)').run(
        mensagem.id,
        origem,
        destino,
        texto,
        mensagem.criadaEm,
      )
      return mensagem
    },
    proximaMensagem(destino: string): Mensagem | null {
      return emTransacao(() => {
        if (db.prepare("SELECT 1 FROM mensagens WHERE destino = ? AND estado = 'entregando'").get(destino)) return null
        const linha = db.prepare(`${MENSAGENS} WHERE destino = ? AND estado = 'pendente' ORDER BY seq LIMIT 1`).get(destino)
        if (!linha) return null
        const pendente = linha as unknown as Mensagem
        db.prepare("UPDATE mensagens SET estado = 'entregando', tentativas = tentativas + 1 WHERE id = ?").run(pendente.id)
        return { ...pendente, estado: 'entregando' as const, tentativas: pendente.tentativas + 1 }
      })
    },
    mensagemPara(id: string, destino: string): Mensagem | null {
      const linha = db.prepare(`${MENSAGENS} WHERE id = ? AND destino = ?`).get(id, destino)
      return linha ? { ...(linha as unknown as Mensagem) } : null
    },
    /** Com `destino`, só vale para mensagem daquele card: quem envia conhece o id e poderia citá-lo em outro. */
    confirmarMensagem(id: string, destino: string | null = null) {
      db.prepare("UPDATE mensagens SET estado = 'entregue' WHERE id = ?1 AND (?2 IS NULL OR destino = ?2)").run(id, destino)
    },
    /** Devolve `true` quando as tentativas acabaram. */
    devolverMensagem(id: string): boolean {
      db.prepare(
        "UPDATE mensagens SET estado = CASE WHEN tentativas >= ? THEN 'falhou' ELSE 'pendente' END WHERE id = ? AND estado = 'entregando'",
      ).run(TENTATIVAS_MAXIMAS, id)
      return db.prepare("SELECT 1 FROM mensagens WHERE id = ? AND estado = 'falhou'").get(id) !== undefined
    },
    tentarFalhasDeNovo(destino: string) {
      db.prepare("UPDATE mensagens SET estado = 'pendente', tentativas = 0 WHERE destino = ? AND estado = 'falhou'").run(destino)
    },
    mensagensEmEntrega(): Mensagem[] {
      return db.prepare(`${MENSAGENS} WHERE estado = 'entregando'`).all().map((linha) => ({ ...(linha as unknown as Mensagem) }))
    },
    mensagensEsperando(): Map<string, number> {
      const linhas = db
        .prepare("SELECT destino, COUNT(*) AS total FROM mensagens WHERE estado IN ('pendente', 'entregando') GROUP BY destino")
        .all()
      return new Map(linhas.map((linha) => [linha.destino as string, linha.total as number]))
    },
    recuperar() {
      db.exec("UPDATE mensagens SET estado = 'pendente' WHERE estado = 'entregando'")
    },

    lerConfig(): Config & Required<Omit<Config, 'abas'>> {
      const gravada = db
        .prepare('SELECT chave, valor FROM config')
        .all()
        .map((linha) => [linha.chave as string, JSON.parse(linha.valor as string)])
      return { iniciaComWindows: true, minutosParaDormir: 30, ajudas: todasAsAjudas(true), dicasVistas: [], cor: 'blue', ...Object.fromEntries(gravada) }
    },
    gravarConfig(config: Config) {
      const gravar = db.prepare('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor')
      emTransacao(() => {
        for (const [chave, valor] of Object.entries(config)) {
          if (valor !== undefined) gravar.run(chave, JSON.stringify(valor))
        }
      })
    },

    copiarPara(destino: string) {
      db.prepare('VACUUM INTO ?').run(destino)
    },
    fechar() {
      db.close()
    },
  }
}
