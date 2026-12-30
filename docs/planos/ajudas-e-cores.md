# Plano: 0.7.0, ajudas, importação e cores

Aprovado pela pessoa em 30/12/2026. Desenho: canvas da pessoa, área "Proposal: help for beginners". Os
quadros `GuideSpec` e `ColorSpec` têm regras, medidas, cores e textos exatos. O contrato entre as fatias está em `src/nucleo/contratos.ts`.

## Decisões da pessoa

- As ajudas começam desligadas para quem já usa o app e ligadas em instalação nova. Todas se desligam em Settings.
- O texto dos bons hábitos é só para ler.
- O chat de preparo abre no modo `default`, que pede o sim antes de gravar cada arquivo.
- A importação lê `~/.claude/projects` e substitui a do nodeterm.
- Seis paletas prontas, sem seletor livre. A azul não muda.

## Fatia A: por trás da janela (`feat/ajudas-principal`)

1. Migração 5: grava `ajudas` com tudo desligado se já houver card. Sem linha gravada, `lerConfig` devolve tudo ligado, nenhuma dica vista e `blue`.
2. `criarCard` aceita `primeiroPedido`, enviado uma vez, na primeira abertura, e `podeCriarChats`.
3. Bons hábitos por `--append-system-prompt`, quando ligados. O texto fica em `src/nucleo/`, e a janela mostra o mesmo.
4. `listarConversas` e `importarConversas`. Título de `custom-title`, depois `ai-title`, depois o primeiro pedido. Fora: as que já são de um
   card, em qualquer sessão dele, e as sem mensagem. `abertoEm` recebe a última atividade. Sai `importarDoNodeterm`.
5. `conferirPreparo`, `conferirClaude` (`claude auth status`) e `entrarNaConta` (`claude auth login`). O app passa a abrir sem o Claude instalado.
6. `conversaLonga`, pelo consumo gravado no fim da conversa.
7. `backgroundColor` da janela conforme a cor salva.

## Fatia B: janela (`feat/ajudas-janela`)

As telas do canvas: paletas, Settings, New chat, faixa de preparo e dicas, importação, primeira abertura. Testes com a central de mentira.

## Junção

O gerente junta as duas em `feat/chat-deck`, revisa e confere na tela. E2E, instalador e lançamento só quando a pessoa avisar.

O que falar com o sistema operacional fica isolado e sem suposição nova de Windows: a 0.8 leva o app ao Linux e a 0.9, ao Mac.
