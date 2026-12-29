# STATE: central-de-chats
_Atualizado em: 29/12/2026_

## Objetivo atual
App próprio para Windows, com cards de chats ligados entre si, no lugar do nodeterm.

## Feito
- Leitura do nodeterm 0.5.3, medição de memória e provas com Claude real. Resultados no plano.
- Etapa 2: as quatro fatias (dados, terminais, canal, janela), juntas em `feat/juncao`.
- Etapa 3: orquestração (`src/principal/`), ponte, bandeja e E2E com um Claude de mentira (`e2e/`).
- Etapa 4: revisão de segurança (13 achados, todos tratados) e prova com o Claude real: mensagem entre chats, Esc, queda no meio da resposta, `/clear`, dormir e acordar.
- PR 1 na `main`. Ida e volta com o Claude real depois do merge: com o sonnet, a resposta voltou a quem perguntou 3 de 3 vezes, uma delas após queda.
- Guia de uso para o Claude: vai no `instructions` do servidor MCP (`GUIA` em `src/claude/canal.ts`), até 2 KB, e vale em qualquer pasta. Provado com o Claude real.
- Abas por projeto na janela: "Todos" e uma por pasta. Cada aba lembra os próprios terminais; trocar de aba não acorda chat.
- Memória com 4 chats em 24/12/2026: 210 MB com a janela aberta, 158 MB na bandeja.

## Próximo passo exato
Piloto: instalar, importar os chats do nodeterm e usar por um dia. Falta a prova de 4 horas ligado.

## Armadilhas
- O nodeterm é BUSL-1.1: não copiar nem adaptar código dele.
- Claude aberto de dentro do Git Bash não acha o Git Bash, e os hooks com sintaxe de sh bloqueiam as ferramentas. Abrir pelo ambiente do Windows.
- `SessionStart` não chega por hook HTTP; usar hook de comando.
- O `kill()` do node-pty deu erro de console no Electron; usar `taskkill /T`.
- O Electron 45 baixa o binário na primeira execução. Rodar `npx install-electron` antes do E2E, senão os testes disputam o download.
- Com a CPU em 100%, o Windows leva dezenas de segundos para soltar um Electron que já saiu. Acontece até com um app vazio.
- Briefing passado pelo nodeterm com `--prompt-file` no Windows chega cortado na primeira aspa dupla. Não usar aspas duplas nele.
- O Claude não avisa quando a pessoa interrompe com Esc; o app lê `status` em `~/.claude/sessions/<pid>.json`, que não é documentado.
- O console do Windows passa texto colado aos poucos. Com a CPU cheia, 400 caracteres já levaram 31 s; por isso o app espera 90 s antes de colar de novo.
- Em 24/12/2026, com a máquina cheia, dois apps de teste fecharam juntos às 14:27 sem registro de quebra, e um abortou ao sair às 14:32 com o depurador do Playwright preso. Nenhum dos dois se repetiu. Se voltar, rodar o E2E com `DEBUG=pw:browser`, que mostra o código de saída.
- Texto digitado e não enviado num chat segura as mensagens que chegam para ele, de propósito. O card mostra quantas esperam.
- Em 24/12/2026 às 16:12 a janela de um teste fechou sem registro de quebra, com o app ainda vivo ao que tudo indica. `render-process-gone` destrói a janela sem anotar o motivo.
- As janelas do E2E aparecem na tela: clicar ou fechar uma delas muda o teste. Em 29/12/2026 "a mensagem acorda o chat que dorme" falhou uma vez com o card de novo acordado e passou 4 de 4 repetições; um clique explicaria, mas não foi provado.
- O app empacotado ignora `CENTRAL_TESTE`: abrir `dist/win-unpacked` usa `%APPDATA%` de verdade e o cadastra no início do Windows. Para testar, passar `--user-data-dir` com um banco em que `iniciaComWindows` é falso.
- Não gerar o instalador junto com o E2E: a carga estoura os prazos.
