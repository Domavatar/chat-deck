# Plano: desempenho

Escrito em 29/12/2026. Estado: fase 1 (medir e pesquisar) pronta. As fatias 1, 3, 4, 5, 6 (passo A) e 8 estão em
`feat/desempenho`; as medidas de depois estão em "Depois das mudanças". As linhas citadas são as de antes delas.

## Em resumo

1. **A tela gasta quase um núcleo sem ninguém mexer.** As bolas verdes que piscam nas abas obrigam a janela a redesenhar sem parar.
   No teste isolado, duas bolas de 8 px custam 0,30 núcleo; sem a animação, 0,007. É a causa mais provável dos dois processos com 0,79 e
   0,5 núcleo.
2. **A memória está nos Claudes, não no app.** Os processos `claude` somam 4,9 GB privados; o app soma cerca de 0,47 GB.
3. **A subida espera à toa.** O app lê o fim de todas as conversas, uma a uma, antes de abrir o primeiro chat: 2,9 s.

Banco, envio do estado, leitura das sessões e a passada de 5 s pesam pouco. Mexer neles dá pouco retorno hoje.

Das 100 formas pedidas, há **85 distintas**. Só 10 merecem entrar agora. As que faltam para 100 repetiriam estas ou não se aplicam ao app.

## Como foi medido

- Máquina em uso normal (i5-1235U, 12 threads), com outros chats trabalhando. Os números variam; vale a ordem de grandeza.
- "Núcleo" é tempo de CPU dividido pelo tempo de relógio: 1,0 é um núcleo inteiro.
- App em uso (0.2.0): lido de fora, sem tocar nele.
- Tela: a página extraída do app instalado, com 39 cards e um principal falso, aberta no Edge 159 (Chromium) sem GPU. O Electron de
  teste não carregava nem página vazia a partir deste terminal, e a causa não foi achada. Por isso IPC e digitação ficaram sem medida.
- Banco: cópia descartável tirada em somente leitura, usando o `banco.ts` do repositório no Node 24.
- Quase tudo na tela é uma amostra de 3 a 4 s. A animação foi repetida em quatro rodadas. Em duas delas a janela mudou no meio, e o que
  veio depois foi descartado.
- As linhas citadas são as do dia, com mudanças ainda sem commit; podem andar.

## O que foi medido

### App em uso

| Processo | Amostra de 18 s | Amostra de 20 s | Memória privada |
| :-- | --: | --: | --: |
| Janela (renderizador) | 0,36 | 0,48 | 108 a 114 MB |
| GPU (desenha por software) | 0,34 | 0,40 | 24 MB |
| Principal | 0,07 | 0,14 | 323 a 335 MB, 75 a 81 threads |
| Rede | 0 | 0 | 11 MB |

Os processos `claude` usavam 1,28 núcleo numa amostra de 12 s, com 3,59 em uso na máquina toda. Depois, 25 processos somavam 4.890 MB
privados. A conta inclui alguns que não são do app.

### Tela sem GPU

| Situação | Janela | GPU | Observação |
| :-- | --: | --: | :-- |
| Parada, sem bolas | 0,010 | 0,008 | |
| 2 bolas piscando, janela visível | 0,10 e 0,11 | 0,21 e 0,19 | duas medidas |
| 2 bolas, sem janela (headless) | 0,06 e 0,05 | 0,06 e 0,04 | headless desenha menos; vale só para comparar entre si |
| Bolas sem animação | 0,006 | 0,001 | |
| Bolas com `steps(1)` | 0,05 | 0,07 | pouco mais de um terço do custo |
| 2 bolas, **com GPU** | 0,12 | 0,57 | ligar a GPU não resolve |
| Estado inteiro 5 vezes por segundo | 0,14 | 0,01 | headless; 9 ms de trabalho por envio |
| O mesmo, cards com `content-visibility` | 0,07 | 0,01 | headless |
| Terminal parado, cursor piscando | perto de 0 | 0 | 12 ms por segundo |
| Spinner do Claude, 10 vezes por segundo | 0,12 | 0,02 | headless; na janela visível, 0,22 e 0,08 |
| O mesmo, com `contain: strict` na tela | 0,07 | 0,02 | headless |
| O mesmo, sem piscar o cursor | 0,07 | 0,02 | headless |
| Saída intensa, perto de 290 KB/s pedidos | 1,71 | 0,10 | headless; a thread da janela fica 91% ocupada |
| Mesmo volume, em blocos 4 vezes maiores | 1,24 | 0,07 | headless; 76% ocupada |

Abrir terminal: 313 ms com histórico vazio e 355 a 428 ms com 512 KB. O histórico não é gargalo.
Trocar de aba: de 2 a 171 ms até o primeiro quadro.

### Principal

| Operação | Mediana | p95 |
| :-- | --: | --: |
| `estado()`, 39 cards (JSON de 26 KB) | 8,2 ms | 27 ms |
| `listarCards()` | 1,7 ms | 7,9 ms |
| `obterCard()`, preparando a consulta | 0,17 ms | 0,9 ms |
| Consulta parecida, já preparada | 0,03 ms | 0,06 ms |
| `marcarTurno()`, `synchronous = FULL` | 2,2 ms | 3,3 ms |
| Escrita parecida, com `NORMAL` | 0,08 ms | 0,3 ms |
| Serializar o estado para a janela | 0,16 ms | 0,5 ms |
| Ler o status de uma sessão | 6,1 ms | 26 ms |

- Última frase de todas as conversas: 2.895 ms, com trava de até 148 ms no laço de eventos. As três maiores têm 167, 165 e 83 MB.
- `lerConversa(…, 1)`, feita a cada vez que um chat acorda: 123 a 184 ms nas três maiores.
- `acharTranscricao`: 67 e 140 ms, em 38 pastas de projeto.
- `tasklist`: 0,8 a 8,7 s. Só roda quando a conversa já aparece aberta em outro processo.
- Histórico do terminal: 16 MB de saída custam 0,5 s; o pior corte trava 56 ms.
- 15 threads como as do node-pty: 172 MB. Com limite de memória por thread: 70 MB. Medido no Node, não no Electron.
- Ferramentas usadas por todos os Claudes na última hora: 344, com pico de 22 num minuto. Dá cerca de 0,2 evento por segundo. Com 8 ms
  cada, o `estado()` ocupa perto de 0,2% de um núcleo.

### Encerrar terminais

Medido a pedido do chat que coordena, com a CPU em 100%, em árvores de 3 processos criadas pelo teste: raiz, filho com janela oculta e neto
solto do console. O tempo vai até o último processo sumir. Não passou pelo ConPTY nem pelo Claude de verdade.

| Forma | 1 árvore, 5 rodadas | 6 árvores juntas, 2 rodadas | Sobreviventes |
| :-- | --: | --: | --: |
| `taskkill /T /F`, um por árvore (hoje) | mediana 1.778 ms (1.570 a 2.090) | 2.380 e 8.532 ms | 0 |
| Um `taskkill` só, com todos os `/PID` | não se aplica | 2.339 e 2.751 ms | 0 |
| Programa auxiliar que percorre a árvore (Toolhelp) | mediana 344 ms (247 a 511) | sem medida | 0 |
| Job object: encerrar o dono com `process.kill` | mediana 32 ms (25 a 88) | 39 e 233 ms | 0 |
| Só `process.kill` na raiz | não encerra a árvore | sem medida | 1 por rodada |

**Sem medida:** digitação de ponta a ponta, consumo do `/usage` a cada 5 minutos, janela na bandeja, e quanto do principal é saída de terminal.

## Depois das mudanças

Medido em 29/12/2026, com a máquina em uso, sem o app instalado.

| O quê | Antes | Depois | Como |
| :-- | --: | --: | :-- |
| 2 bolas, passados os 3 piscares | 0,15 núcleo | 0,02 | página no Edge sem janela, que desenha menos que a de verdade |
| Última frase de uma conversa de 9 MB | 47 ms | 6 ms | arquivo sintético, mediana de 25 |
| O mesmo, com 600 KB de ferramenta no fim | 40 ms | 13 ms | idem |
| Saber se há conversa, ao acordar | 55 ms | 4 ms | idem |
| Achar a conversa em 38 projetos | 17 ms | 0,4 ms | pastas vazias |
| Encerrar 6 terminais | 3,9 s (2,4 a 8,8) | 2,2 s (2,1 a 9,0) | node-pty com processos do teste, 7 rodadas de cada |
| Saída intensa, principal | 0,08 núcleo | 0,05 | Electron com a janela oculta, média de 3; envios de 512 para 43 por segundo |
| Saída intensa, janela | 0,07 núcleo | 0,03 | idem |
| Spinner com `contain: strict` | 34 ms/s | 32 ms/s | média de 4 alternâncias: sem ganho que se distinga do ruído |

- **O ganho do `contain` na fase 1 era ruído.** Aquela era uma amostra só. O tamanho do terminal e o foco ficaram iguais em três tamanhos de janela. Por isso a fatia 7 saiu.
- **Na saída comum, juntar não muda a CPU.** O ganho só aparece com muita saída.
- **Risco sem causa provada: o teste de encerrar caiu uma vez**, com falha de segmentação do Node, em 14 rodadas; não se repetiu. No node-pty 1.1 cada terminal que sai
  apaga o próprio registro de uma lista comum, em outra thread e sem trava (`conpty.cc:65-106`). É a causa provável, não provada, e já existia.
  Encerrar todos juntos aproxima as saídas e pode torná-la mais comum. O node-pty 1.2, ainda em pré-lançamento, cita a correção de um
  acesso sem trava a essa lista.

## O gasto do processo principal na 0.6.0

Medido em 29/12/2026, com a máquina em uso (12 núcleos; carga entre parênteses). Percentuais de um núcleo; mediana (mínimo a máximo).
App de teste com o código da `main` (ba85814), 41 cards, 24 terminais com um Claude de mentira. Cada medida tem de 3,5 a 4 s, repetida 3 vezes
em ordem alternada.

**Causa provada no app de teste: a animação do Claude, em todos os terminais, mesmo fora da tela.** O Claude 2.1.358 real manda 8,7 pedaços por
segundo enquanto trabalha, quase todos um quadro da animação com cerca de 35 bytes. O custo é por pedaço, e não por byte.

| Situação | 8,7 pedaços/s (hoje) | 1,9 pedaço/s (animação reduzida) |
| :-- | --: | --: |
| 8 trabalhando, janela aberta com 1 na tela | 9,3 (9,0 a 9,7) | 2,3 (2,1 a 2,8) |
| 24 trabalhando, janela aberta com 1 na tela | 23,4 (17,5 a 49,0) | 11,4 (4,9 a 16,0) |
| 8 trabalhando, na bandeja | 8,5 (7,8 a 9,5) | 2,2 (2,1 a 3,3) |
| 24 trabalhando, na bandeja | 23,5 (23,1 a 25,5) | 7,8 (6,6 a 7,9) |

Parado, com os 24 abertos: 0,2 a 1,5. Carga da máquina: 5% a 22%.

Por thread, em ciclos, com 24 escrevendo 10 vezes por segundo: 60% nas 24 threads do node-pty, uma por terminal, e 31% na principal. No perfil da
principal, a maior parte é código nativo; o JavaScript da leitura fica em 0,4 e o histórico não aparece entre as funções que gastam.

| Suspeito | Resultado |
| :-- | :-- |
| `confereSessoes`, a cada 2 s | descartado: 24 terminais, 16,1 com e 15,5 sem |
| `passada`, a cada 5 s | descartado: 16,1 com e 15,8 sem |
| `estado()` e consultas a cada aviso | gasta 10 com 5 avisos/s e 17 com 21/s (carga 77%), mas o uso real teve média de 0,2/s em 90 min, com picos normais de 0,7/s |
| Guardar o histórico dos terminais fora da tela | não aparece no perfil; não foi isolado |

No app instalado, só lendo de fora: mediana de 2,1 (1,5 a 3,2) em 50 amostras de 10 s com 15 chats, e média de 2,7 nos 261 minutos de vida. O
relógio do Windows e a contagem de ciclos concordam (3,7 e 3,5). Os 18 a 55 vistos antes foram momentos de pico, que não peguei: não há prova de
que a animação explique tudo neles.

### O Claude real em três modos

Haiku, terminal do mesmo tamanho, na tela, mesmos pedidos, ordem alternada; 4 repetições no modo de hoje e 3 nos outros. A coluna "repinta" é a
tela cheia com `CLAUDE_CODE_ALT_SCREEN_FULL_REPAINT=1`.

| Com uma ferramenta rodando | Hoje | `prefersReducedMotion` | Tela cheia | Repinta |
| :-- | --: | --: | --: | --: |
| KB/s | 0,30 (0,29 a 0,30) | 0,12 (0,12 a 0,12) | 0,25 (0,25 a 0,26) | 9,32 (8,80 a 9,39) |
| Pedaços/s | 8,7 (8,5 a 8,7) | 1,9 (1,8 a 1,9) | 9,1 (9,0 a 9,2) | 7,9 (7,1 a 8,0) |
| Principal | 2,9 (2,0 a 2,9) | 1,1 (0,9 a 1,4) | 2,4 (1,9 a 2,5) | 2,5 (2,2 a 2,5) |
| Janela | 11,5 (9,0 a 12,2) | 2,5 (2,4 a 2,7) | 10,2 (9,9 a 10,5) | 13,9 (12,9 a 15,1) |
| GPU | 4,6 (3,6 a 4,7) | 1,0 (0,7 a 1,1) | 5,2 (4,2 a 5,6) | 7,9 (6,2 a 8,2) |
| `claude.exe` | 12,5 (9,7 a 16,8) | 5,7 (5,1 a 8,4) | 9,9 (8,6 a 13,2) | 8,5 (8,2 a 10,7) |
| Memória do `claude.exe`, MB | 215 (214 a 220) | 214 (213 a 219) | 216 (216 a 216) | 216 (214 a 220) |
| Carga da máquina, % | 48 (30 a 58) | 35 (20 a 76) | 30 (23 a 85) | 30 (23 a 65) |

| Escrevendo 60 linhas | Hoje | `prefersReducedMotion` | Tela cheia | Repinta |
| :-- | --: | --: | --: | --: |
| Pedaços/s | 9,8 (8,3 a 9,9) | 1,6 (1,3 a 1,6) | 9,5 (8,2 a 10,0) | 4,8 (4,8 a 5,4) |
| Principal | 3,6 (2,9 a 3,7) | 1,7 (1,6 a 1,8) | 3,1 (2,5 a 3,1) | 2,4 (2,3 a 2,5) |
| Janela | 14,8 (11,0 a 15,1) | 5,7 (3,1 a 5,8) | 14,5 (11,3 a 14,6) | 11,3 (10,9 a 12,9) |
| GPU | 8,0 (6,2 a 8,3) | 4,2 (3,1 a 5,5) | 9,4 (7,8 a 11,3) | 8,7 (8,2 a 10,5) |
| `claude.exe` | 11,8 (8,4 a 12,4) | 9,1 (7,1 a 12,4) | 11,5 (10,5 a 14,8) | 11,2 (7,9 a 11,5) |

Parado, os três primeiros modos são iguais. A memória foi medida em conversas curtas: não diz nada sobre as longas, que é onde a tela cheia promete ajudar.

- **Animação reduzida:** os contadores de segundos continuam andando, de um em um.
- **Tela cheia, uma sessão:** sem restos de texto ao redesenhar; funcionaram a rolagem, a busca (Ctrl+O e `/`), o clique em link, a seleção com Shift,
  reabrir o terminal, a mensagem entre chats e o reconhecimento de pergunta. A cópia ao soltar o mouse não foi testada.
- **Recomendação:** `prefersReducedMotion` no arquivo que o app já passa em `--settings`. Não adotar a tela cheia por desempenho.

## As 10 propostas, em ordem

A ordem é ganho dividido por esforço. Cada fatia é um PR pequeno.

| # | Fatia | Onde | Ganho | Como medir antes e depois |
| --: | :-- | :-- | :-- | :-- |
| 1 | A bola pisca 3 vezes quando o chat começa e depois fica acesa | `src/janela/estilo.css:130`, `infinite` vira `3` | medido no teste: 0,30 núcleo vira 0,007 | CPU da janela e da GPU por 20 s, com 2 projetos trabalhando |
| 2 | Dormir com 10 minutos, e não 30 | Configurações; sem código | estimado: 210 a 320 MB por chat que dorme antes | soma da memória privada dos `claude.exe` filhos do app |
| 3 | Abrir os chats sem esperar as últimas frases | `src/principal/central.ts:103` | medido: 2,9 s na subida | do início do app ao primeiro `claude.exe` |
| 4 | Ler só o fim da conversa: 256 KB, crescendo se não achar | `src/claude/transcricao.ts:33` | medido hoje: 123 a 184 ms por chat acordado; depois, estimado em menos de 20 ms | o mesmo cronômetro, nas 3 maiores conversas |
| 5 | Usar o caminho gravado no card antes de varrer os projetos | `src/principal/central.ts:351` | medido hoje: 67 a 140 ms por chat acordado; depois, estimado em 1 ms | cronômetro em `acharTranscricao` |
| 6 | Encerrar mais rápido. Passo A: um `taskkill` só ao fechar o app. Passo B: cada Claude num job object | A: `src/principal/central.ts`, `fecharTudo`. B: `encerrar()` em `src/claude/terminal.ts` | medido: A, 6 árvores de até 8,5 s para até 2,8 s; B, uma árvore de 1,8 s para 0,03 s | do pedido até o último processo da árvore sumir, com a CPU cheia |
| 7 | `contain: strict` na tela do terminal | `.tela` em `src/janela/estilo.css` | descartada: nenhum ganho que se distinga do ruído | CPU da janela com um chat trabalhando aberto |
| 8 | Juntar a saída do terminal por até 16 ms, com o primeiro pedaço na hora | `src/principal/central.ts:380` | estimado; no teste, blocos 4 vezes maiores baixaram 27% | CPU da janela com saída intensa, e o eco de uma tecla |
| 9 | Pedir ao Claude menos animação (`prefersReducedMotion`) | arquivo gravado em `src/claude/canal.ts:348` | desconhecido | bytes por segundo do terminal e CPU do principal, da janela e do `claude.exe` |
| 10 | Estado mais barato: ligações numa consulta só, consultas preparadas uma vez, e nada enviado se nada mudou | `src/dados/banco.ts:111,124,183`, `src/principal/central.ts:143,712` | medido hoje: 8 ms no principal e 9 na janela por evento; pouco no total | cronômetro de `estado()` e número de envios por minuto |

Notas:

- **Fatia 1.** A bola piscando foi um pedido da pessoa, então a troca depende dela. Se precisar piscar sempre, `steps(1)` corta mais da
  metade. A causa foi provada na página, não dentro do app em uso: a prova final é a CPU do app instalado, antes e depois.
- **Fatia 5.** Conferir se o arquivo existe e, se não existir, varrer como hoje.
- **Fatia 6, passo A.** Pequeno e sem peça nova. Não acelera encerrar um chat só, nem o teste "encerrar mata a árvore inteira".
- **Fatia 6, passo B.** O Windows encerra tudo o que está no job quando o dono dele sai, com ou sem console. Node e node-pty não oferecem
  isso: pede um executável nosso, pequeno, que abre o Claude dentro do job. Dá para compilar com o `csc.exe` que vem no Windows. Antes de
  decidir, provar com ConPTY e Claude real e tratar quatro pontos:
  - o pid do terminal passa a ser o do executável, e o app usa esse pid para ler `sessions/<pid>.json`;
  - o que o Claude deixar rodando morre também quando ele sai normalmente, e hoje pode continuar;
  - processo criado por WMI, ou que peça para sair do job quando isso é permitido, escapa;
  - é um processo a mais por terminal e um executável sem assinatura, que o antivírus pode barrar.
- **Fatia 7.** Conferir ajuste de tamanho, foco e leitor de tela.
- **Fatia 8.** O histórico e a ordem dos pedaços precisam continuar certos ao abrir e fechar o terminal.
- **Fora das 10.** O limite de memória das threads do node-pty (item 64) saiu para dar lugar à fatia 6: mexe em parte interna da biblioteca.
## Dúvidas para a pessoa

1. A bola verde pode piscar 3 vezes e ficar acesa? Recomendo que sim.
2. Dormir em 10 minutos serve? Cada chat dormido leva cerca de 4 s para voltar.
3. Na subida, os chats podem voltar dormindo, abrindo no clique ou ao receber mensagem? Com 12 chats, evita perto de 2,7 GB. Contraria o
   critério 2 do plano original ("voltam sozinhos"), e por isso não está nas 10.
4. O Claude pode mostrar menos animação dentro do terminal?
5. O app pode ganhar um executável próprio, só para encerrar os chats em milésimos de segundo (fatia 6, passo B)?

## Lista completa

**Ganho:** M é medido, E é estimado, D é desconhecido. **Decisão:** *fatia n* entra nas 10; *depois* espera medida ou necessidade;
*já existe*; *não vale*. As fontes estão no fim. "Própria" é medida deste documento; "código" é leitura do repositório; "plano" é
`docs/planos/app-de-chats.md`.

### Tela

| Nº | Forma | Onde | Ganho | Custo e risco | Fonte | Decisão |
| --: | :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | Parar a animação sem fim das bolas | `estilo.css:130` | M: 0,30 núcleo | uma palavra; muda o visual | própria | fatia 1 |
| 2 | Piscar em degraus, com `steps(1)` | `estilo.css:130` | M: mais da metade do custo | uma linha; pisca seco | própria, F9 | reserva da 1 |
| 3 | Animar só `opacity` e `transform` | `estilo.css:137` | nenhum a mais | sem GPU, continua caro | F7 | já existe |
| 4 | Respeitar `prefers-reduced-motion` | `estilo.css:620` | M: igual ao 1 para quem usa | nenhum | própria | já existe |
| 5 | `will-change` na bola | `estilo.css:128` | D | a fonte desaconselha usar cedo | F7 | não vale |
| 6 | Ligar a GPU | `principal/index.ts:15` | M: piora, 0,57 na GPU; memória de 180 para 336 MB | mais memória | própria, plano | não vale |
| 7 | `content-visibility: auto` nos cards | `.card` em `estilo.css` | M: 0,14 para 0,07 a 5 envios/s | arrastar, foco e altura estimada | própria, F8 | depois |
| 8 | `contain: strict` na tela do terminal | `.tela` em `estilo.css` | M: nenhum, em 4 alternâncias | conferir tamanho e foco | própria, F10 | descartada |
| 9 | `contain: content` em cada card | `.card` em `estilo.css` | D | corta o que sai da caixa, como contornos | F10 | depois |
| 10 | `memo` no `Cartao`, com funções estáveis | `App.tsx:246,390` | M: teto de 5 ms de script por envio | médio; `porId` e as funções mudam sempre | própria, F11 | depois |
| 11 | React Compiler | `electron.vite.config.ts` | E: parecido com o 10 | dependência nova | F12 | depois |
| 12 | Tirar `cardEmFoco` do `App` | `App.tsx:31,254` | E: um desenho a menos por foco | pequeno | F11 | depois |
| 13 | Guardar `agrupar` e `porId` com `useMemo` | `App.tsx:54` | E: menos de 1 ms | pequeno | F13 | não vale |
| 14 | `startTransition` ao receber o estado | `App.tsx:47` | E: a digitação passa na frente | baixo; o estado chega um pouco depois | F14 | depois |
| 15 | `useDeferredValue` na lista | `App.tsx:53` | nenhum sem o 10 | a fonte exige `memo` junto | F15 | não vale |
| 16 | Montar o menu "Mais" só ao abrir | `App.tsx:487` | E: menos nós, dos 1.043 de hoje | pequeno; testes procuram os botões | própria | depois |
| 17 | Não montar os cards de projeto recolhido | `App.tsx:244` | E: conforme os recolhidos | perde o estado do card | código | depois |
| 18 | Lista virtual | `App.tsx:245` | E: pouco com 39 cards | complexidade e acessibilidade | própria | não vale |
| 19 | `Activity` para manter abas montadas | `App.tsx:223` | E: troca de aba mais rápida | gasta memória e desmonta efeitos | F16 | não vale |
| 20 | Uma assinatura por card, com `useSyncExternalStore` | `App.tsx:46` | E: desenha só o que mudou | alto para 9 ms por envio | F17 | não vale |

### Terminal na janela

| Nº | Forma | Onde | Ganho | Custo e risco | Fonte | Decisão |
| --: | :-- | :-- | :-- | :-- | :-- | :-- |
| 21 | Juntar a saída em blocos | `central.ts:380` | E; M no teste: 27% | médio; ordem e atraso da tecla | própria, F18 | fatia 8 |
| 22 | Controle de fluxo, com confirmação da janela | `central.ts:380`, `Terminal.tsx:82` | D: só em rajadas | alto; um erro para o terminal de vez | F18 | depois |
| 23 | Cursor sem piscar | `Terminal.tsx:40` | M: 0,12 para 0,07, uma amostra; parado, quase nada | muda o visual | própria, F19 | depois |
| 24 | Menos linhas de rolagem | `Terminal.tsx:39` | D: só memória | perde histórico | F19 | não vale |
| 25 | Desenho por WebGL | `Terminal.tsx:38` | D | dependência nova; sem GPU cai no SwiftShader, na CPU | F20, F21 | não vale |
| 26 | Desenho por canvas | `Terminal.tsx:38` | nenhum | removido no xterm 6 | F22 | não vale |
| 27 | Contraste mínimo desligado | `Terminal.tsx:38` | já é o padrão | nenhum | F19 | já existe |
| 28 | Fundo sem transparência | `Terminal.tsx:38` | não ligamos a opção | nenhum | F19 | já existe |
| 29 | Rolagem sem suavização | `Terminal.tsx:38` | não ligamos a opção | nenhum | F19 | já existe |
| 30 | Saída sincronizada (modo 2026) | xterm 6 | D: evita quadros pela metade | depende de o Claude e o ConPTY repassarem | F22 | já existe no xterm |
| 31 | Só o terminal aberto existe na janela | `App.tsx:284` | grande, sem medida | nenhum | plano | já existe |
| 32 | Teto de 4 terminais | `textos.ts:3` | limita o pior caso | nenhum | código | já existe |
| 33 | Ajustar o tamanho uma vez por quadro | `Terminal.tsx:96` | D: só ao arrastar a borda | pequeno | código | depois |
| 34 | Esperar o fim do arraste para avisar o ConPTY | `Terminal.tsx:84` | D: menos telas refeitas pelo Claude | pequeno; atraso visível | F24 | depois |
| 35 | Histórico menor que 512 KB | `terminal.ts:8` | M: até 115 ms ao abrir | perde histórico | própria | não vale |
| 36 | Manter terminais ocultos montados | `App.tsx:284` | E: abre 300 ms antes | memória e CPU sempre | própria | não vale |
| 37 | Registro do xterm desligado | `Terminal.tsx:38` | E: nada | nenhum | F19 | não vale |

### Entre a janela e o principal

| Nº | Forma | Onde | Ganho | Custo e risco | Fonte | Decisão |
| --: | :-- | :-- | :-- | :-- | :-- | :-- |
| 38 | Não enviar estado igual ao anterior | `central.ts:712` | M: 9 ms de janela por envio evitado | pequeno | própria | fatia 10 |
| 39 | Enviar só o card que mudou | `central.ts:712`, `App.tsx:47` | E: serializar tudo custa só 0,16 ms | alto; os dois lados podem divergir | própria | não vale |
| 40 | Juntar mudanças em 50 ms | `central.ts:712` | evita rajadas | nenhum | código | já existe |
| 41 | Tecla por `send`, sem resposta | `preload/index.ts:24` | D: uma volta a menos por tecla | refazer a conferência de origem | F3 | depois |
| 42 | `MessagePort` para a saída | `principal/index.ts:95` | D: a saída já nasce no principal | alto | F4 | não vale |
| 43 | Nada de IPC síncrono | `preload/index.ts:10` | evita travar a janela | nenhum | F1, F3 | já existe |
| 44 | Não montar o estado sem janela aberta | `central.ts:717`, `principal/index.ts:90` | M: 8 ms por evento | o aviso da bandeja precisa da contagem | própria | depois |
| 45 | Um ouvinte de saída por terminal | `preload/index.ts:26` | E: nada com 4 | pequeno | código | não vale |

### Principal, disco e subida

| Nº | Forma | Onde | Ganho | Custo e risco | Fonte | Decisão |
| --: | :-- | :-- | :-- | :-- | :-- | :-- |
| 46 | Frases em segundo plano na subida | `central.ts:103` | M: 2,9 s | pequeno; as frases aparecem depois | própria | fatia 3 |
| 47 | Ler só o fim da conversa | `transcricao.ts:33` | M: até 184 ms por leitura | pequeno; crescer se não achar | própria, F25 | fatia 4 |
| 48 | Gravar a última frase no banco | `banco.ts`, `central.ts:105` | E: igual ao 46 e ao 47 | migração, e texto de conversa no banco | própria | não vale |
| 49 | Caminho gravado antes da varredura | `central.ts:351` | M: 67 a 140 ms | pequeno | própria | fatia 5 |
| 50 | Conferir as pastas em paralelo | `transcricao.ts:134` | E: parte dos 140 ms | desnecessário com o 49 | própria | não vale |
| 51 | Buscar a mensagem só no trecho novo da conversa | `central.ts:411` | E: até 184 ms por conferência | raro, só depois de 20 s sem aviso | própria | depois |
| 52 | Só chamar `tasklist` com a sessão achada e viva | `importacao.ts:97` | evita 0,8 a 8,7 s | nenhum | própria | já existe |
| 53 | Trocar o `tasklist` por outra prova do processo | `importacao.ts:98` | M: 0,8 a 8,7 s, em caso raro | exige código nativo, ou confere menos | própria | depois |
| 54 | Vigiar as sessões com `fs.watch`, e não a cada 2 s | `central.ts:108` | E: 6 ms por chat trabalhando | não achei fonte sobre o Windows | nenhuma | não vale |
| 55 | Ler as sessões só de quem trabalha ou pergunta | `central.ts`, `confereSessoes` | evita leituras | nenhum | código | já existe |
| 56 | Uma leitura por sessão, não duas | `central.ts`, `confereSessoes` | E: 6 ms a cada 2 s | pequeno | própria | depois |
| 57 | Na passada, entregar só a quem tem mensagem | `central.ts:678` | E: 10 ms a cada 5 s | pequeno | própria | depois |
| 58 | Abrir dois chats por vez | `central.ts`, `INICIOS_JUNTOS` | protege a CPU | nenhum | plano | já existe |
| 59 | Guardar a compilação do código no disco | `principal/index.ts` | D | pequeno; não medido no Electron | F26 | depois |
| 60 | Desligar o menu padrão antes de o app ficar pronto | `principal/index.ts` | D | perde atalhos do menu | F1 | depois |
| 61 | Mostrar a janela já com a cor de fundo | `principal/index.ts:38` | E: só aparência | uma linha | F5 | depois |
| 62 | Instantâneo do V8 próprio | empacotamento | D | alto; a fonte avisa que parte do ganho se perde | F6 | não vale |
| 63 | Corretor ortográfico desligado | `principal/index.ts:46` | D | uma linha; perde o corretor nos campos | F2 | depois |
| 64 | Limitar a memória das threads do node-pty | dependência | E: cerca de 100 MB | mexe na biblioteca | própria, F27 | depois |
| 65 | Uma thread só para todos os terminais | dependência | E: cerca de 160 MB | alto; a Microsoft recomenda uma por canal | F23, F27 | não vale |
| 66 | Versão nova do node-pty | `package.json` | D: abre sem travar o laço e corrige acesso sem trava à lista de terminais | só vi pré-lançamento na lista | F28 | depois |
| 67 | Histórico em pedaços, sem cortar um texto de 1 MB | `terminal.ts:104` | M: trava de até 56 ms, rara | pequeno | própria | depois |
| 68 | Terminais num processo à parte | novo | D | contraria a arquitetura | F29 | não vale |
| 69 | Esvaziar o corpo dos hooks que não usamos | `canal.ts:174` | D: só com arquivos grandes | o corpo já chegou inteiro quando o app o lê | F25 | não vale |

### Banco

| Nº | Forma | Onde | Ganho | Custo e risco | Fonte | Decisão |
| --: | :-- | :-- | :-- | :-- | :-- | :-- |
| 70 | Preparar cada consulta uma vez | `banco.ts:111` em diante | M: 0,17 para 0,03 ms, em consulta parecida | pequeno | própria | fatia 10 |
| 71 | Todas as ligações numa consulta | `banco.ts:183`, `central.ts:151` | M: 39 consultas de 0,07 ms viram uma | pequeno | própria | fatia 10 |
| 72 | Conferir a sessão com uma consulta, não com a lista toda | `central.ts:439` | M: 1,7 ms por evento | pequeno | própria | fatia 10 |
| 73 | `synchronous = NORMAL` | `banco.ts:86` | M: 2 ms por escrita | perde gravação em queda de energia; contraria a regra do projeto | própria, F30 | não vale |
| 74 | Modo WAL | `banco.ts:86` | leitura e escrita baratas | nenhum | F30 | já existe |
| 75 | Índice parcial nas mensagens em espera | `banco.ts` | E: nada com 32 mensagens | migração | F31 | não vale |

### Claude Code

| Nº | Forma | Onde | Ganho | Custo e risco | Fonte | Decisão |
| --: | :-- | :-- | :-- | :-- | :-- | :-- |
| 76 | Dormir mais cedo | Configurações | E: 210 a 320 MB por chat | 4 s para voltar | própria | fatia 2 |
| 77 | Voltar dormindo na subida | `central.ts:110` | E: 2,7 GB com 12 chats | muda um critério do plano | própria | pergunta 3 |
| 78 | Menos animação no Claude | `canal.ts:348` | D | muda o visual do terminal | F32 | fatia 9 |
| 79 | Tela cheia do Claude (`CLAUDE_CODE_NO_FLICKER`) | `comando.ts`, `ambienteDoClaude` | D; a fonte fala em memória estável em conversa longa | muda rolagem e histórico; pode sobrar texto velho em telas ConPTY | F33 | depois |
| 80 | Desligar a atualização em segundo plano do Claude | `comando.ts`, `ambienteDoClaude` | D | o Claude deixa de se atualizar sozinho | F34 | depois |
| 81 | Ler o uso pela linha de status, sem abrir um `claude` a cada 5 min | `uso.ts:36` | D | ocuparia a linha de status da pessoa | F35 | depois |

### Encerrar terminais

| Nº | Forma | Onde | Ganho | Custo e risco | Fonte | Decisão |
| --: | :-- | :-- | :-- | :-- | :-- | :-- |
| 82 | Um `taskkill` só para todos os chats, ao fechar o app | `central.ts`, `fecharTudo` | M: 6 árvores de até 8,5 s para até 2,8 s | pequeno; um erro vale para todos | própria, F36 | fatia 6, A |
| 83 | Claude dentro de um job object | `terminal.ts`, `encerrar` | M: 1,8 s para 0,03 s | executável próprio; muda o pid e o que sobrevive ao Claude | própria, F37, F38 | fatia 6, B |
| 84 | Auxiliar que percorre a árvore e encerra um a um | `terminal.ts`, `encerrar` | M: 1,8 s para 0,34 s | executável próprio; pode perder filho que nasce na hora | própria, F39 | reserva da 83 |
| 85 | Encerrar só a raiz, ou só fechar o ConPTY | `terminal.ts`, `encerrar` | M: rápido, mas deixou o neto vivo | processo órfão; a fonte só promete aviso a quem está no console | própria, F40 | não vale |

## Fontes

Consultadas em 29/12/2026 por subagentes, que devolveram trechos citados.

- F1 https://www.electronjs.org/docs/latest/tutorial/performance
- F2 https://www.electronjs.org/docs/latest/api/structures/web-preferences
- F3 https://www.electronjs.org/docs/latest/api/ipc-renderer
- F4 https://www.electronjs.org/docs/latest/tutorial/message-ports
- F5 https://www.electronjs.org/docs/latest/api/browser-window
- F6 https://www.electronjs.org/docs/latest/tutorial/fuses
- F7 https://web.dev/articles/animations-guide
- F8 https://web.dev/articles/content-visibility
- F9 https://developer.mozilla.org/en-US/docs/Web/CSS/easing-function/steps
- F10 https://developer.mozilla.org/en-US/docs/Web/CSS/contain
- F11 https://react.dev/reference/react/memo
- F12 https://react.dev/learn/react-compiler/introduction
- F13 https://react.dev/reference/react/useMemo
- F14 https://react.dev/reference/react/startTransition
- F15 https://react.dev/reference/react/useDeferredValue
- F16 https://react.dev/reference/react/Activity
- F17 https://react.dev/reference/react/useSyncExternalStore
- F18 https://xtermjs.org/docs/guides/flowcontrol/
- F19 https://xtermjs.org/docs/api/terminal/interfaces/iterminaloptions/
- F20 https://github.com/xtermjs/xterm.js/blob/master/addons/addon-webgl/README.md
- F21 https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md
- F22 https://github.com/xtermjs/xterm.js/releases
- F23 https://learn.microsoft.com/en-us/windows/console/creating-a-pseudoconsole-session
- F24 https://learn.microsoft.com/en-us/windows/console/resizepseudoconsole (não fala em custo; o ganho é hipótese nossa)
- F25 https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop
- F26 https://nodejs.org/api/module.html#module-compile-cache
- F27 https://raw.githubusercontent.com/microsoft/node-pty/main/src/windowsConoutConnection.ts e https://nodejs.org/api/worker_threads.html (de `resourceLimits`, só um resumo)
- F28 https://github.com/microsoft/node-pty/releases (só a primeira página)
- F29 https://www.electronjs.org/docs/latest/api/utility-process
- F30 https://www.sqlite.org/wal.html
- F31 https://www.sqlite.org/partialindex.html
- F32 https://code.claude.com/docs/en/settings-reference.md
- F33 https://code.claude.com/docs/en/fullscreen.md
- F34 https://code.claude.com/docs/en/env-vars.md
- F35 https://code.claude.com/docs/en/statusline.md
- F36 https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/taskkill
- F37 https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects
- F38 https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_limit_information
- F39 https://learn.microsoft.com/en-us/windows/win32/api/tlhelp32/nf-tlhelp32-createtoolhelp32snapshot
- F40 https://learn.microsoft.com/en-us/windows/console/closepseudoconsole
