# Plano: app de chats para Windows

Escrito em 24/12/2026. Estado: aprovado em 24/12/2026. Projeto pessoal, repositório privado `Domavatar/central-de-chats`.

## O que vamos entregar

Um app só para Windows com uma tela: os cards dos chats, sempre visíveis, e o terminal do card aberto ao lado. Os cards
se ligam entre si nessa mesma tela. Sem canvas e sem kanban.

Está pronto quando estas cinco afirmações passarem em teste:

1. Com 4 chats e um terminal aberto, o app usa até 250 MB, e até 160 MB na bandeja (o nodeterm usa hoje cerca de 790 MB).
2. Depois de ligar o computador, os chats voltam sozinhos, com a conversa, sem abrir projeto por projeto.
   Decisão da pessoa em 29/12/2026: quem dormia continua dormindo. Acordam os que estavam abertos, os marcados como "Always awake" e os que têm mensagem esperando.
3. Uma ligação feita entre dois chats continua valendo depois de fechar o app, reiniciar o PC, dar `/clear` ou dormir.
4. Uma mensagem enviada a um chat ocupado, dormindo ou fechado é entregue quando ele puder receber.
5. Derrubar o app no meio do uso não perde card, ligação nem mensagem.

## Decisão principal: app novo, e não um fork

O nodeterm não é open source. A licença é a BUSL-1.1, que permite uso interno desde que os mecanismos de limite de uso não
sejam "moved, changed, disabled or circumvented". A trava do limite de projetos é aplicada dentro do `Canvas.tsx`, o arquivo
que queremos tirar. Remover o canvas tiraria a trava junto. A versão atual só vira MIT quatro anos depois de publicada.

O custo técnico aponta para o mesmo lado: o `Canvas.tsx` tem 20.831 linhas e concentra também a retomada dos chats, as
ligações e o disparo dos agentes.

Regra do projeto: nenhum código do nodeterm é copiado ou adaptado. Usamos o que aprendemos sobre o comportamento e as
bibliotecas MIT que ele também usa (Electron, node-pty, xterm.js). Isto é leitura nossa da licença, não parecer jurídico.
Alternativa descartada: pedir uma licença ao autor e manter o fork.

## Por que o nodeterm falha hoje

| Queixa | Causa | Como sabemos |
| :-- | :-- | :-- |
| Muita RAM | GPU 327 MB, renderer 168, principal 135, host 134. Cada `claude.exe` soma mais 214 a 231 MB | medido nesta máquina |
| Chats não iniciam ao ligar | não existe início com o Windows no código, e não há entrada dele no Windows | código e registro |
| Chats não iniciam ao reabrir | só o projeto ativo é retomado; os outros esperam a aba ser aberta | código (`Canvas.tsx`) |
| Ligações caem | ao reabrir o app com os terminais ainda vivos, ele perde a prova de quem é dono de cada terminal e recusa as mensagens até a sessão ser recriada | código (`pane-ownership.ts`), que documenta o comportamento |
| Ligações somem | fechar ou mover um card apaga a ligação | código |

A ligação da queixa com a penúltima linha é a explicação mais provável, e não foi reproduzida ao vivo.

## O que já foi provado

Testes descartáveis de 24/12/2026, com o Claude Code 2.1.358 real:

| Pergunta | Resultado |
| :-- | :-- |
| Memória, 4 terminais (`cmd.exe`) no Electron sem aceleração de GPU | 180 MB com a janela aberta, 127 MB na bandeja |
| O mesmo com aceleração de GPU | 336 MB e 189 MB |
| Janela em modo app do Edge, no lugar do Electron | 315 MB, mais 92 MB do servidor: descartado |
| Hooks próprios por `--settings`, sem editar o `settings.json` da pessoa | funciona; o `SessionStart` só chega por hook de comando, não por HTTP |
| Mensagem escrita no terminal de um chat parado | recebida, confirmada pelo `UserPromptSubmit` |
| Matar o Claude e voltar com `--resume` e a mensagem junto | mesmo id, lembrou da conversa, pronto em 3,5 s |
| `/clear` | troca o id da sessão, e o hook avisa o id novo |
| Chat chamando uma ferramenta MCP do app, com token | funciona |
| SQLite embutido no Electron 45 | funciona, sem dependência nova |

Falta provar: o app com Claude real nos 4 terminais por horas, e a digitação com muita saída sem GPU.

## Arquitetura

Um processo dono de tudo e uma janela descartável. Não há serviço separado nem porta fixa.

```
Windows inicia -> app na bandeja (processo principal)
                    |- nucleo   regras puras: quem retoma, quem dorme, quando entrega
                    |- dados    SQLite
                    |- claude   terminais (node-pty), hooks e ferramentas MCP em 127.0.0.1
                    '- janela   cards + terminal aberto; fechar a janela a destrói
```

**Os Claudes morrem junto com o app, de propósito.** O nodeterm os mantém vivos em outro processo, e daí vem a queda das
ligações: terminal antigo, app novo. Aqui toda subida é uma recuperação.
Limite conhecido: fechar de verdade ou atualizar o app interrompe a resposta em curso. A conversa volta, o card mostra
"interrompido" e nada é refeito sozinho. Fechar a janela só manda para a bandeja e não interrompe nada.

### Frontend

- React e TypeScript, uma tela: cards agrupados por projeto à esquerda, terminal à direita, até 4 lado a lado.
- O card mostra nome, projeto, estado (trabalhando, precisa de você, parado, dormindo, interrompido), última frase e ligações.
- Ligar: arrastar um card sobre outro, ou o botão "Ligar a...", que também atende o teclado.
- Só o terminal aberto existe na memória da janela. Os demais são texto.
- Visual próprio e neutro. Avisos do Windows quando um chat precisa de você.

### Backend

- **Ciclo do chat:** criar, retomar, dormir, acordar, encerrar. Ao subir, retoma todos os não pausados, dois por vez.
- **Ligações:** cada chat recebe três ferramentas: listar os ligados, ler a conversa de um ligado e enviar mensagem a um ligado.
  A ligação é a permissão. A mensagem chega marcada como vinda de outro chat, e não da pessoa.
- **Entrega:** grava primeiro, entrega depois. Chat parado recebe no terminal; ocupado, ao terminar; dormindo, ao ser acordado.
  Se houver texto digitado e não enviado, a mensagem espera.
- **Ambiente:** o Claude nasce do ambiente normal do Windows, sem os marcadores de sessão de outro Claude (`CLAUDECODE`,
  `CLAUDE_CODE_SESSION_ID` e parecidos) e sem os do nodeterm. O encerramento usa `taskkill /T`: o do node-pty falhou no teste.

### Dados

SQLite em `%APPDATA%`, com backup diário e migrações numeradas.

| Tabela | Guarda |
| :-- | :-- |
| `cards` | id permanente, nome, pasta, modelo, modo de permissão, pausado, ordem |
| `sessoes` | histórico dos ids do Claude de cada card; o `/clear` acrescenta, nunca apaga |
| `ligacoes` | par de cards; só sai por ação da pessoa |
| `mensagens` | origem, destino, texto, estado, tentativas |

A ligação aponta para o card, e não para a sessão. A conversa continua nos arquivos do Claude e não é copiada.
Uma importação única traz do nodeterm os chats com nome, pasta e id da sessão.

### Memória e processamento

- Sem aceleração de GPU, janela destruída ao fechar, histórico de 3.000 linhas por terminal.
- Chat parado há 30 minutos dorme: o `claude.exe` encerra e volta em cerca de 4 s, ao clicar ou ao receber mensagem. É o maior
  ganho, porque cada um pesa mais de 200 MB. Nunca dorme quem está trabalhando, esperando resposta, com subagente ou tarefa em
  segundo plano. Dá para marcar "sempre acordado" no card.
- Conta para 4 chats: hoje, cerca de 1.670 MB no total. Com 2 dormindo, cerca de 690 MB. É cálculo, a confirmar no piloto.

### Segurança

- Janela com `sandbox`, `contextIsolation`, CSP sem script externo, navegação bloqueada e todo pedido validado por schema.
- Canal local só em 127.0.0.1, com um token por card, novo a cada subida, passado por variável de ambiente e nunca gravado.
  Conferência de `Host` e `Origin`, teto de tamanho e limite de mensagens por par, contra dois chats em laço.
- O app nunca responde pedido de permissão pela pessoa, e respeita os hooks e as regras que ela já tem.
- Log sem conteúdo de conversa. Sem telemetria e sem chamada de rede própria.
- Limite: outro programa rodando com o mesmo usuário do Windows pode ler o que o usuário lê. Vale para qualquer app assim.

## Etapas

Eu gerencio, divido, reviso e integro; quem escreve são subagentes, cada um em seu worktree. As da mesma linha rodam juntas.

| Etapa | Fatias | Passa quando |
| :-- | :-- | :-- |
| 1. Base | repositório, contratos entre as partes, checks | build, lint, tipos e testes verdes |
| 2. Partes | (a) dados · (b) terminais e ciclo · (c) hooks, ferramentas e entrega · (d) tela | cada parte com os testes dela |
| 3. Junção | ligar tudo, bandeja, início com o Windows, importação | os 5 critérios em E2E com um Claude de mentira |
| 4. Prova | Claude real, matar no meio, `/clear`, dormir, 4 horas ligado, revisão de segurança | critérios medidos e achados altos corrigidos |
| 5. Piloto | instalador e seu uso por um dia ao lado do nodeterm, com chats diferentes | você aprova |

Os testes seguem a casa: unidade e integração em todo PR; o E2E roda na máquina, no fim de cada leva. Teste que já existe não
é afrouxado. O reinício real do PC é o único passo que depende de você.

Estimativa: 2 a 3 horas de execução minha até a etapa 4, sem contar as 4 horas do teste de resistência nem o seu dia de piloto.

## Riscos

| Risco | Resposta |
| :-- | :-- |
| Atualização do Claude Code muda hooks ou o terminal | um teste de contato com o Claude real, rodado antes de cada versão nossa |
| Mensagem entregue duas vezes após queda | id em cada mensagem, visível ao chat que recebe |
| O mesmo chat aberto no nodeterm e aqui | a importação avisa, e o app não retoma sessão já aberta em outro lugar |
| Terminal lento sem GPU | medir na etapa 2; se travar, ligar a GPU custa cerca de 60 MB na bandeja e 155 MB com a janela aberta |
| Instalador sem assinatura | o Windows mostra um aviso na primeira vez; certificado só se for para o time |

## Fora da primeira versão

Outros agentes (Codex, Gemini), SSH, celular, editor, navegador, quadro, ditado, atualização automática e integração com o ClickUp.
