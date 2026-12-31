# Plano: 0.8.0, o app no Mac

Escrito em 30/12/2026. Estado: adaptação aprovada e feita em 30/12/2026; falta um Mac de uso diário. A ordem trocou com a do Linux, que fica para a 0.9.

## Limites

- No Windows nada muda de comportamento. O mesmo código serve aos dois, com um instalador para cada.
- Cada pessoa tem os próprios chats no próprio computador. Nada é compartilhado.
- Nesta versão o Mac é atualizado à mão, com um instalador novo. A atualização pela internet é da 1.0.
- Sem conta paga da Apple. A assinatura é ad-hoc, e a pessoa libera o app na primeira abertura.

## Primeiro, a prova

Não há Mac aqui. A prova roda num Mac do GitHub Actions e vem antes do resto, porque um "não" muda o plano:

1. O node-pty 1.1 abre um terminal dentro do app empacotado. O `spawn-helper` pode vir sem permissão de execução, falha conhecida que aparece como `posix_spawnp failed`.
2. O app abre, e o aviso `SessionStart` chega pelo `/usr/bin/curl`. O comando usa `--variable` e `--expand-header`, que um curl antigo não tem: isso decide a versão mínima do macOS.
3. Encerrar um chat leva os processos filhos, e derrubar o app não deixa Claude vivo.
4. O instalador sai montado, com assinatura ad-hoc.

### Resultado, em 30/12/2026

macOS 15.8 em Apple Silicon, app empacotado e Claude de mentira (`e2e/prova-mac.mjs`, hoje no fluxo `instaladores.yml`, que roda a cada envio para `prova/<nome>`):

1. Passou. O `spawn-helper` do node-pty vem sem permissão de execução: a montagem precisa do `chmod +x`.
2. Passou, com o curl 8.7.1 do sistema. A versão mínima do macOS ainda não foi medida.
3. Dormir encerra a árvore inteira. Derrubar o app à força encerra o Claude, mas sobrou um comando que ele tinha posto em outro grupo de processos. Falta ver se o Claude de verdade, avisado do fim do terminal, encerra os dele.
4. Passou: DMG de 117 MB, assinatura ad-hoc válida. O Gatekeeper recusa, como esperado.

Testes rápidos: 218 de 224. Os 6 que falham dependem do Windows (`tasklist`, `taskkill`, `cmd.exe`, `conhost`, o nome `claude.exe` e a resposta do ConPTY ao mudar de tamanho).
O `package-lock.json` gerado pelo npm 11.6 não servia ao npm mais novo: faltavam dois pacotes opcionais. Corrigido com o npm 11.21.
Gasto: 3 rodadas, cerca de 50 minutos da cota.

### Rodada completa, em 30/12/2026

Com a adaptação junta, em `feat/mac`: `npm run check` inteiro, 25 dos 26 casos do E2E (o do instalador do Windows é pulado) e o app empacotado passaram.
O app abriu com o PATH mínimo do Finder e achou um programa que só o shell de login conhece. Reabrir pelo sistema e sair com Cmd+Q também passaram. Gasto: cerca de 30 minutos da cota.

### Só num Mac de uso diário

- Claude de verdade, "Sign in" e notificações.
- Liberar o app na primeira abertura.
- Iniciar com o sistema, e se abre sem janela.
- Desligar e reiniciar com o app aberto. O E2E só simula o aviso.
- Cmd+C e Cmd+V no terminal, F6 (muitos teclados pedem Fn), selecionar texto com o mouse capturado, fontes e ícones.
- Queda do app: se o Claude encerra os comandos que pôs em outro grupo.
- Acento em comandos do Claude: aberto pelo Finder, o app não tem LANG.

## O que muda

| Onde | Windows hoje | Mac |
| :-- | :-- | :-- |
| `comando.ts` | `claude.exe`, PATH com `;` | `claude`, PATH com `:`, também em `~/.local/bin` e nas pastas do Homebrew |
| ambiente dos chats | herda o da pessoa | aberto pelo Finder, o app recebe um PATH mínimo: ler uma vez o do shell de login |
| `terminal.ts` | partes internas do ConPTY, argumentos citados, `taskkill /T` | argumentos em lista, sem as partes do ConPTY, sinal à árvore achada pelo `ps` |
| `importacao.ts` | `tasklist` | `ps` |
| `canal.ts` | `System32\curl.exe`, saída em `NUL` | `/usr/bin/curl`, saída em `/dev/null` |
| `regras.ts`, `mesmaPasta` | as duas barras, sem distinguir maiúsculas | só `/`; maiúsculas também não distinguem no disco padrão |
| `index.ts` | bandeja, `--bandeja` no início | barra de menus, clique no Dock reabre a janela, Cmd+Q encerra os chats, início sem janela por outro meio |
| `atualizacao.ts` | instalador `.exe` deixado na pasta | desligada |
| janela | Ctrl+clique, Ctrl+B, Ctrl+Shift+setas, Ctrl+C e V, "Start with Windows" | Cmd no lugar do Ctrl, porque Ctrl+clique é o botão direito; "Start at login" |
| `electron-builder.yml` | NSIS x64 | DMG para chip Apple, ícone de 512 px ou mais |

O que difere fica junto em `src/claude/sistema.ts`, sem uma camada de classes. O banco, as mensagens e as regras não mudam.

## Fatias

- **A, prova:** um fluxo do GitHub Actions acionado à mão e o mínimo de código para as quatro perguntas acima.
- **B, por trás da janela:** `src/claude`, `src/nucleo` e `src/principal`.
- **C, janela:** atalhos e textos por sistema.

B e C correm juntas depois da A.

## Testes

- Vários testes usam caminhos `C:\`, `node.exe` e `taskkill`. Na prova, só 6 falharam. Os do Windows continuam iguais e são pulados no Mac; os do Mac são novos. Mudar um teste antigo depende da permissão da pessoa.
- No Mac do GitHub: `npm run check`, o E2E com o Claude de mentira e o instalador.
- Só num Mac de uso diário: Claude de verdade, "Sign in", notificações, barra de menus, liberar o app na primeira abertura e um dia de uso.

## Custo

A documentação do GitHub dá 2.000 minutos por mês a repositório privado no plano grátis, e o Mac conta 10 por 1: perto de 200 minutos. O fluxo é acionado à mão para não gastar a cada envio. Conferir a cota da conta antes de começar, e o instalador fica guardado só por 1 dia.

## Falta saber

- Versões do macOS anteriores à 15.
- Se o Claude Code já está instalado e com a conta dele.
