# Chat Deck

App pessoal, para Windows e Mac com chip Apple (antes "Central de chats"; a pasta dos dados, o `appId` e o `name` do pacote seguem `central-de-chats`), com cards de chats do Claude Code ligados entre si. Plano: `docs/planos/app-de-chats.md`. Estado: `STATE.md`.

## Comandos
- `npm run check`: lint, tipos e testes. `npm run e2e`: build e ponta a ponta, na máquina, no fim de cada leva.

## Mapa
- `src/nucleo/`: contratos e regras puras. Não importa Node, Electron nem as outras pastas; o lint barra.
- `src/dados/`: SQLite (`node:sqlite`). `src/claude/`: terminais, hooks, ferramentas MCP.
- `src/principal/`: Electron e a orquestração. `src/preload/`: a ponte. `src/janela/`: React.

## Regras
- O que a pessoa lê no app, o `README.md` e os arquivos para quem visita o repositório (`CONTRIBUTING.md`, `SECURITY.md`, modelos do GitHub) ficam em inglês; código, nomes, comentários, os outros docs e o que só o Claude lê (guia e ferramentas), em português; tipos dos commits em inglês (`feat: a fila de mensagens`).
- Nenhum código do nodeterm (BUSL-1.1), nem copiado nem adaptado.
- Os Claudes morrem com o app, de propósito. Toda subida é uma recuperação: o que importa está no SQLite antes de acontecer.
- A ligação e a mensagem apontam para o id do card, nunca para a sessão do Claude.
- Teste que já existe não muda sem permissão de uma pessoa.
- Teste não abre o Claude de verdade nem toca em `%APPDATA%`, `~/.claude` ou processos que não criou.
