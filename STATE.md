# STATE: central-de-chats
_Atualizado em: 24/12/2026_

## Objetivo atual
App próprio para Windows, com cards de chats ligados entre si, no lugar do nodeterm.

## Feito
- Leitura do nodeterm 0.5.3, medição de memória e provas com Claude real. Resultados no plano.
- Etapa 2: as quatro fatias (dados, terminais, canal, janela), juntas em `feat/juncao`.
- Etapa 3: orquestração (`src/principal/`), ponte, bandeja e E2E com um Claude de mentira (`e2e/`).

## Próximo passo exato
Etapa 4 do plano: provar com o Claude real, medir a memória e fazer a revisão de segurança.

## Armadilhas
- O nodeterm é BUSL-1.1: não copiar nem adaptar código dele.
- Claude aberto de dentro do Git Bash não acha o Git Bash, e os hooks com sintaxe de sh bloqueiam as ferramentas. Abrir pelo ambiente do Windows.
- `SessionStart` não chega por hook HTTP; usar hook de comando.
- O `kill()` do node-pty deu erro de console no Electron; usar `taskkill /T`.
- O Electron 45 baixa o binário na primeira execução. Rodar `npx install-electron` antes do E2E, senão os testes disputam o download.
- Com a CPU em 100%, o Windows leva dezenas de segundos para soltar um Electron que já saiu. Acontece até com um app vazio.
- Briefing passado pelo nodeterm com `--prompt-file` no Windows chega cortado na primeira aspa dupla. Não usar aspas duplas nele.
