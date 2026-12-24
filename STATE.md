# STATE: central-de-chats
_Atualizado em: 24/12/2026_

## Objetivo atual
App próprio para Windows, com cards de chats ligados entre si, no lugar do nodeterm.

## Feito
- Leitura do nodeterm 0.5.3, medição de memória e provas com Claude real. Resultados no plano.

## Próximo passo exato
Etapa 2: executar as fatias (a) a (d) de `docs/planos/app-de-chats.md`.

## Armadilhas
- O nodeterm é BUSL-1.1: não copiar nem adaptar código dele.
- Claude aberto de dentro do Git Bash não acha o Git Bash, e os hooks com sintaxe de sh bloqueiam as ferramentas. Abrir pelo ambiente do Windows.
- `SessionStart` não chega por hook HTTP; usar hook de comando.
- O `kill()` do node-pty deu erro de console no Electron; usar `taskkill /T`.
