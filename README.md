# Central de chats

App para Windows que reúne os chats do [Claude Code](https://code.claude.com/docs) em três colunas: projetos, chats e terminal. Os chats se ligam entre si e trocam mensagens. A interface é em inglês. Se o app fechar ou o computador cair, os chats voltam sozinhos, com a conversa e as ligações.

![Um projeto, com os chats à esquerda e um terminal aberto](docs/imagens/tela.png)

## Sumário

- [Recursos](#recursos)
- [Requisitos](#requisitos)
- [Instalação](#instalação)
- [Como usar](#como-usar)
- [Desenvolvimento](#desenvolvimento)
- [Arquitetura](#arquitetura)
- [Dados e segurança](#dados-e-segurança)
- [Limitações](#limitações)
- [Contribuição](#contribuição)
- [Licença](#licença)

## Recursos

- **Chats por projeto.** Cada pasta vira um projeto, que pode ser renomeado, fechado e arrastado para outra posição. **All** mostra os chats de todos os projetos abertos, com quem precisa de você no topo.
- **Antigos à parte.** Chat que dorme ou está pausado vai para **Old chats**, e projeto fechado, para **Old projects**. De lá eles reabrem ou são apagados.
- **Chats ligados.** Um chat lê o andamento do outro e manda pedidos. A mensagem espera se o destino estiver ocupado ou dormindo.
- **Equipe de chats.** Com a sua permissão, dada card a card, um chat abre, liga e fecha outros na mesma pasta.
- **Recuperação.** Cards, ligações e mensagens ficam gravados. Ao abrir, o app retoma de onde pararam as conversas que estavam abertas; quem dormia continua dormindo.
- **Economia de memória.** Chat parado dorme depois de 30 minutos e acorda com um clique ou uma mensagem. O tempo é configurável.
- **Sinais na tela.** Dá para ver quem trabalha, quem terminou, quem precisa de você e quanto do plano do Claude já foi usado.
- **Até quatro terminais lado a lado.**

## Requisitos

- Windows 10 ou 11, 64 bits.
- [Claude Code](https://code.claude.com/docs/en/setup) instalado pelo instalador para Windows, com a sua conta conectada.
- Para gerar o instalador ou desenvolver: [Node.js](https://nodejs.org) 24 ou mais novo e [Git](https://git-scm.com).

## Instalação

Ainda não há instalador publicado para baixar. Gere o seu:

```powershell
git clone https://github.com/Domavatar/central-de-chats.git
cd central-de-chats
npm ci
npm run instalador
```

Depois, execute `dist\Central de chats Setup <versão>.exe`. O instalador não é assinado, e o Windows pode pedir confirmação.

### Atualização

Suba a versão no `package.json` e rode `npm run instalador` de novo. O app instalado na mesma máquina percebe a versão nova em até 30 segundos e mostra o botão de atualizar. A atualização fecha o app e interrompe respostas em curso; os chats voltam em seguida.

## Como usar

| Para | Faça |
| :-- | :-- |
| Criar um chat | **New chat**, ou **New project** para começar por uma pasta nova |
| Abrir o terminal | Clique no chat; com Ctrl, abre ao lado dos que já estão na tela |
| Ligar dois chats | Arraste um chat sobre o outro, ou use **Link to...** |
| Conversar entre chats | Peça no terminal, por exemplo: "pergunte ao Backend se a rota está pronta" |
| Deixar um chat abrir outros | **More**, **Can create, link and close chats** |
| Mudar a ordem dos projetos | Arraste o projeto, ou use Ctrl+Shift+seta com ele em foco |
| Encolher os projetos para siglas | Ctrl+B fora do terminal, ou o botão no alto da coluna |
| Voltar do terminal para a lista | F6 |
| Apagar um chat | **More**, **Delete**. Marque a opção se quiser apagar também a conversa |
| Apagar um projeto | **...** ao lado do nome, **Delete project**. A pasta do projeto não é alterada |
| Apagar vários antigos | **Clean up...**, em **Old chats** ou **Old projects** |

Fechar a janela mantém os chats rodando na bandeja do Windows. Para encerrar tudo, use **Quit and close chats** no ícone da bandeja.

## Desenvolvimento

```powershell
npm ci
npx install-electron
npm run dev
```

Sem a variável `CENTRAL_TESTE`, o app em desenvolvimento usa os mesmos dados do instalado. Para separar os dois:

```powershell
$env:CENTRAL_TESTE = "$env:TEMP\central-dev"
npm run dev
```

| Comando | O que faz |
| :-- | :-- |
| `npm run dev` | Abre o app em modo de desenvolvimento |
| `npm run check` | Lint, tipos e testes de unidade |
| `npm run e2e` | Compila e testa o app de ponta a ponta, com um Claude simulado. Abre janelas na tela |
| `npm run instalador` | Gera o instalador e o entrega ao app desta máquina |

### Estrutura

```
src/
  nucleo/      contratos e regras puras, sem Node nem Electron
  dados/       SQLite e migrações
  claude/      terminais, hooks e ferramentas MCP
  principal/   processo principal do Electron e orquestração
  preload/     ponte entre a janela e o processo principal
  janela/      interface em React
e2e/           testes de ponta a ponta
docs/planos/   decisões de arquitetura e medidas
```

## Arquitetura

O processo principal é dono de tudo: banco, terminais e entrega de mensagens. A janela pode ser fechada e recriada sem afetar os chats.

```mermaid
flowchart LR
  J[Janela: React e xterm.js] <-->|IPC validado| P[Processo principal]
  P <--> B[(SQLite)]
  P <-->|node-pty| C1[Claude Code: chat A]
  P <-->|node-pty| C2[Claude Code: chat B]
  C1 <-->|hooks e MCP em 127.0.0.1| P
  C2 <-->|hooks e MCP em 127.0.0.1| P
```

- Os processos do Claude encerram junto com o app. Toda abertura é uma recuperação, a partir do SQLite e do `claude --resume`.
- As ligações apontam para o card, e não para a sessão do Claude. Por isso continuam valendo depois de um `/clear`.
- A mensagem é gravada antes de ser entregue, e só conta como entregue quando o Claude confirma.

Os motivos de cada escolha estão em [`docs/planos/app-de-chats.md`](docs/planos/app-de-chats.md), e as medidas de desempenho em [`docs/planos/desempenho.md`](docs/planos/desempenho.md).

**Tecnologias:** Electron, TypeScript, React, Vite, xterm.js, node-pty, SQLite (`node:sqlite`), Zod, Vitest e Playwright.

## Dados e segurança

- Os dados do app ficam em `%APPDATA%\central-de-chats`. As conversas continuam nos arquivos do próprio Claude Code.
- O app não tem telemetria nem chamada de rede própria. Quem acessa a internet é o Claude Code.
- O canal entre os chats e o app só atende em `127.0.0.1`, com um token por card, renovado a cada abertura.
- A janela roda isolada do Node, e todo pedido dela é validado por schema.
- O app não responde pedidos de permissão por você. Chats novos nascem no modo automático do Claude, que age sem perguntar na maioria dos casos; o modo pode ser trocado em cada card.
- Uma mensagem de outro chat chega identificada como tal, com o aviso de que não vale como autorização sua.

## Limitações

- Só funciona no Windows.
- O estado dos chats e o medidor de uso leem formatos do Claude Code que não são documentados e podem mudar em uma versão nova.
- Desinstalar o app não apaga `%APPDATA%\central-de-chats`.

## Contribuição

Projeto pessoal. Para propor uma mudança:

1. Crie uma branch a partir da `main`, como `feat/nome-curto` ou `fix/nome-curto`.
2. Escreva código e textos em português, e commits com o tipo em inglês: `feat: a fila de mensagens`.
3. Cubra o comportamento novo com teste e rode `npm run check`.
4. Abra um pull request contando o que mudou, por quê e como foi verificado.

As regras do código estão em [`CLAUDE.md`](CLAUDE.md).

## Licença

Nenhuma licença foi definida. Sem ela, todos os direitos são reservados ao autor.
