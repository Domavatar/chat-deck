# STATE: central-de-chats
_Atualizado em: 31/12/2026_

## Objetivo atual
App próprio para Windows e Mac, com cards de chats ligados entre si, no lugar do nodeterm.

## Feito
- Leitura do nodeterm 0.5.3, medição de memória e provas com Claude real. Resultados no plano.
- Etapa 2: as quatro fatias (dados, terminais, canal, janela), juntas em `feat/juncao`.
- Etapa 3: orquestração (`src/principal/`), ponte, bandeja e E2E com um Claude de mentira (`e2e/`).
- Etapa 4: revisão de segurança (13 achados, todos tratados) e prova com o Claude real: mensagem entre chats, Esc, queda no meio da resposta, `/clear`, dormir e acordar.
- PR 1 na `main`. Ida e volta com o Claude real depois do merge: com o sonnet, a resposta voltou a quem perguntou 3 de 3 vezes, uma delas após queda.
- Guia de uso para o Claude: vai no `instructions` do servidor MCP (`GUIA` em `src/claude/canal.ts`), até 2 KB, e vale em qualquer pasta. Provado com o Claude real.
- Abas por projeto na janela: "Todos" e uma por pasta. Cada aba lembra os próprios terminais e, sem nenhum, abre um chat dela (`quemAbrir`). Fechar e renomear ficam em `config.abas`.
- Primeiro uso em 29/12/2026: app instalado, 29 chats importados. Correções: "Precisa de você" sai em até 2 s pela leitura de `status`, tamanho do terminal, modo automático como padrão.
- Permissão "Pode criar, ligar e fechar chats", por card e desligada de início: libera as ferramentas `criar` e `ligar`, só na pasta do card, com o modo dele e até 8 chats criados. Recusas em `src/claude/canal.ts`, limites em `criarPara` e `ligarPara` (`src/principal/central.ts`).
- A mesma permissão libera `fechar`: pausa um chat ligado da mesma pasta, e recusa se ele trabalha, espera a pessoa, tem mensagem na fila ou texto digitado (`fecharPara`).
- Uso do plano na barra lateral (`src/claude/uso.ts`): roda `claude -p /usage`, sem gastar tokens, ao abrir a janela e a cada 5 minutos com ela aberta. O formato do texto não é documentado; se mudar, o medidor some.
- "Ligar a..." lista só os chats da mesma pasta; arrastar um card sobre o outro liga pastas diferentes.
- Bolas na aba de cada projeto (em "Todos" não): verde piscando com chat rodando, azul com chat que terminou fora da tela (`terminou`, só na memória do app; some ao abrir o chat).
- A lista de ligados do card recolhe; com mais de 3 já começa recolhida, e a escolha fica no `localStorage` da janela.
- Em "Todos" cada projeto recolhe (e há recolher todos). O "+" da barra de abas escolhe a pasta e cria o projeto com o primeiro chat; pasta que já tem chat só abre a aba.
- Mensagem entre chats não aparece mais na tela: o terminal recebe só `[Mensagem <id> do chat "X"]`, e o texto vai na resposta do hook `UserPromptSubmit` (`additionalContext`). Provado com o Claude real em 29/12/2026, até com texto de 15 mil caracteres e depois de retomar. A mensagem só conta como entregue quando o hook chega.
- Link do terminal abre no navegador (só http e https); o endereço aparece ao passar o mouse.
- Atualização pela tela: `npm run instalador` entrega o instalador em `%APPDATA%\central-de-chats\atualizacao`, o app vê em até 30 s e mostra o botão. Só avisa se a versão do `package.json` subiu: subir a cada entrega.
- O guia também manda testar no Docker, sem venv, e limpar só o que o chat criou.
- Abas em qualquer ordem: arrastar, ou Ctrl+Shift+seta. A posição fica em `config.abas` e vale também em "Todos"; projeto novo entra no fim.
- Apagar em definitivo: a caixa do diálogo, desmarcada de início, apaga o `.jsonl` e a pasta de cada conversa do card, com o caminho montado pelo id (`apagarConversa`). Recusa se a conversa estiver aberta em outro programa. "Todos" tem Apagar por projeto. O histórico de prompts e as cópias de arquivos em `~/.claude` ficam.
- O guia pede nomes de uma ou duas palavras para chats e subagentes.
- Desempenho (medidas e propostas em `docs/planos/desempenho.md`): a bola pisca 3 vezes e fica acesa, os chats abrem sem esperar as últimas frases, a conversa é lida só pelo fim, a saída do terminal é juntada por até 16 ms (`src/principal/saida.ts`) e fechar o app usa um `taskkill` só. A pessoa decidiu manter o tempo de dormir em 30 minutos.
- Interface nova: projetos, chats e terminal em três colunas, só modo escuro, textos em inglês. Substitui as abas, os cards e o recolher descritos acima. Bolas: azul trabalhando, verde terminou.
- Old chats são os que dormem ou estão pausados (`ehAntigo`, em `src/nucleo/regras.ts`); Old projects são os de `config.abas` fechados, que reabrem se um chat deles chamar a pessoa. A ordem vem de `aberto_em`.
- Na subida, quem dormia continua dormindo (`dormindo` no banco); acordam os outros, os "Always awake" e quem tem mensagem na fila.
- Animação reduzida (`prefersReducedMotion` no arquivo de `--settings`, em `src/claude/canal.ts`), aprovada pela pessoa em 30/12/2026: cada quadro da animação gastava CPU do app em todos os terminais, até fora da tela. A tela cheia do Claude foi medida e descartada. Números em `docs/planos/desempenho.md`.
- Memória com 4 chats em 24/12/2026: 210 MB com a janela aberta, 158 MB na bandeja.

## Próximo passo exato
Versão 0.6.0 na `main` (PR 10) e instalada em 29/12/2026. Conferido no app de verdade: banco na versão 4, íntegro, com os mesmos 41 cards e 17 ligações; 24 dos 28 não pausados abriram em 74 s, e os outros 4 têm pasta que não existe mais. Com os chats abrindo, a janela usou 42% de um núcleo; parada, 0,3%.

Olhar com a pessoa: a bandeja, a notificação do Windows e o seletor de pasta na tela nova. Versão 0.6.1 na `main` (PR 11) e instalada em 30/12/2026: animação reduzida e o nome do projeto no topo da lista de chats. Banco íntegro, 32 cards e 17 ligações; 9 cards de pastas que não existem mais saíram desde 29/12. Com 14 Claudes e um chat escrevendo, em 40 s: principal 6% de um núcleo (eram 32%, com 25 Claudes), janela 25%, gpu 15%. A comparação não é igual por igual. Os próximos pedidos vão numa branch nova.

README em inglês, com as linguagens e a foto nova da tela, no PR da branch `docs/readme-ingles`.

Versão 0.7.0 na `main` (PR 13) desde 30/12/2026:
- O app passa a se chamar Chat Deck. `appId`, `name` do pacote, pasta dos dados e da instalação seguem com o nome antigo. Provado com dois instaladores falsos: atualiza por cima, sem duplicar registro nem atalhos. O repositório virou `Domavatar/chat-deck` em 30/12/2026; o endereço antigo redireciona. O atalho fixado na barra de tarefas pode sumir.
- Testes: 224 rápidos e 24 completos passando em 30/12/2026. Instalada no mesmo dia: banco íntegro na versão 5, com 33 cards e 18 ligações, e ajudas desligadas.
- Cinco ajudas para iniciantes com chaves em Settings, "Import chats" lendo `~/.claude/projects` no lugar do nodeterm, e seis paletas de cor. Plano em `docs/planos/ajudas-e-cores.md`. Desligadas para quem já usa.
- Sem prova: o botão "Sign in" com o Claude real (mexeria na conta em uso) e os bons hábitos num Claude Code antigo, que pode recusar `--system-prompt-snapshot`.
- Depois: 0.8 no Mac (na `main` pelo PR 14 e instalada em 30/12/2026, com tudo passando no Windows e num Mac do GitHub; falta um Mac de uso diário: `docs/planos/mac.md`), 0.9 no Linux, 1.0 nos três, um instalador por sistema e atualização pela internet. "iOS" era Mac, confirmado em 30/12/2026.

Repositório público desde 31/12/2026, com licença PolyForm Noncommercial: ninguém pode ganhar dinheiro com o app, e ele não pode ser chamado de open source. O anterior está em `Domavatar/chat-deck-arquivo`, privado e só para leitura, com os PRs 1 a 15. A `main` só recebe por PR, em squash, com a Verificação passando no Windows e no Mac. Ligados: secret scanning, CodeQL, alertas do Dependabot, aviso privado de falhas e aprovação das Actions de fora.
Lançar: subir a versão no `package.json`, escrever `docs/versao.md` em inglês, juntar na `main` e enviar a tag `v<versão>`. O fluxo Instaladores testa e monta os dois instaladores e cria a página em rascunho; a pessoa publica. Um envio para `prova/<nome>` faz o mesmo sem a página. O `overrides` do `package.json` troca `tar`, `minimatch` e `semver` por versões sem alerta: sai quando o electron-builder atualizar os dele.

Versão 0.8.1 na `main` (PR 2) e com a tag enviada em 31/12/2026: só empacotamento e página de download. Falta a pessoa publicar o rascunho.

Medir de novo com 20 ou mais chats abertos e vários trabalhando: o principal chegou a gastar de 18% a 55% de um núcleo em 29/12/2026, e não está provado que a animação explique tudo.

Aberto com a pessoa: se o chat parado 30 minutos deve mesmo descer sozinho para Old chats. Pedidos de aprovação ficam no chat gerente; mudança de desenho passa pelo chat do canvas.

Faltam as provas de 4 horas ligado e de volta após reiniciar o PC.

## Armadilhas
- Com a CPU em 100%, o `taskkill` leva 2 s sozinho e já passou de 20 s na disputa. O `encerrar` espera 9 s (eram 5) e segue; o teste da árvore ainda pode falhar com a máquina cheia. Trocar o método está com o chat de desempenho.
- O teste que encerra vários terminais juntos derrubou o Node uma vez em 14 rodadas, com falha de segmentação. Suspeita, sem prova: o node-pty 1.1 mexe numa lista comum sem trava quando um terminal sai.
- O nodeterm é BUSL-1.1: não copiar nem adaptar código dele.
- Claude aberto de dentro do Git Bash não acha o Git Bash, e os hooks com sintaxe de sh bloqueiam as ferramentas. Abrir pelo ambiente do Windows.
- `SessionStart` não chega por hook HTTP; usar hook de comando.
- O `kill()` do node-pty deu erro de console no Electron; usar `taskkill /T`.
- O Electron 45 baixa o binário na primeira execução. Rodar `npx install-electron` antes do E2E, senão os testes disputam o download.
- Com a CPU em 100%, o Windows leva dezenas de segundos para soltar um Electron que já saiu. Acontece até com um app vazio. Em 29/12/2026 o app saía em 0,6 s e o processo ficava de 14 s a mais de um minuto, mesmo encerrado à força; por isso o E2E do botão de atualizar, que espera 30 s, falhou 3 de 4 vezes.
- Briefing passado pelo nodeterm com `--prompt-file` no Windows chega cortado na primeira aspa dupla. Não usar aspas duplas nele.
- O `status` da sessão vai a `waiting` com uma pergunta na tela, mas fica em `busy` por alguns segundos antes; só vale como respondida depois de o app ter visto `waiting`.
- A thread do node-pty que lê a saída pode falhar com `EPIPE` ao fechar; sem ouvinte, o erro sobe ao processo principal. Pode explicar os fechamentos de 24/12, sem prova.
- O Claude não avisa quando a pessoa interrompe com Esc; o app lê `status` em `~/.claude/sessions/<pid>.json`, que não é documentado.
- O console do Windows passa texto colado aos poucos. Com a CPU cheia, 400 caracteres já levaram 31 s; por isso o app espera 90 s antes de colar de novo.
- Em 24/12/2026, com a máquina cheia, dois apps de teste fecharam juntos às 14:27 sem registro de quebra, e um abortou ao sair às 14:32 com o depurador do Playwright preso. Nenhum dos dois se repetiu. Se voltar, rodar o E2E com `DEBUG=pw:browser`, que mostra o código de saída.
- Texto digitado e não enviado num chat segura as mensagens que chegam para ele, de propósito. O card mostra quantas esperam.
- Em 24/12/2026 às 16:12 a janela de um teste fechou sem registro de quebra, com o app ainda vivo ao que tudo indica. `render-process-gone` destrói a janela sem anotar o motivo.
- As janelas do E2E aparecem na tela: clicar ou fechar uma delas muda o teste. Em 29/12/2026 "a mensagem acorda o chat que dorme" falhou uma vez com o card de novo acordado e passou 4 de 4 repetições; um clique explicaria, mas não foi provado.
- O app empacotado ignora `CENTRAL_TESTE`: abrir `dist/win-unpacked` usa `%APPDATA%` de verdade e o cadastra no início do Windows. Para testar, passar `--user-data-dir` com um banco em que `iniciaComWindows` é falso.
- Não gerar o instalador junto com o E2E: a carga estoura os prazos.
- O vitest usa no máximo 6 processos: com um por núcleo, os testes que leem disco passam do prazo (na branch, 3 de 7 rodadas completas passavam; com o limite e o teste lento dividido, 3 de 3).
- O vitest roda no Node da máquina, e o app no Node do Electron: o `node:sqlite` dos dois trata o caractere nulo de forma diferente. Por isso nome com caractere de controle é recusado no contrato.
- Antes de migrar, o banco é copiado para `central.db.v<versão>.bak`, ao lado do original.
- O chat criado por outro herda o modo gravado no card, e não o que a pessoa trocou com Shift+Tab no terminal.
