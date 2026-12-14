<p align="center"><img src="desktop/src-tauri/icons/128x128@2x.png" width="112" alt="Ícone do Colab Control"></p>
<h1 align="center">Colab Control</h1>
<p align="center">
  <b>Dê ao Claude Code o poder das máquinas do Google Colab — e acompanhe tudo num painel ao vivo.</b><br>
  Uma <i>skill</i> para o Claude Code + um app com painel de controle, para Windows, Linux e macOS.
</p>
<p align="center">
  <a href="#instalação">Instalação</a> ·
  <a href="#primeiro-login-uma-vez-só">Primeiro login</a> ·
  <a href="#como-usar">Como usar</a> ·
  <a href="#um-passeio-pelo-painel">O painel</a> ·
  <a href="#custos-e-economia">Custos</a> ·
  <a href="#solução-de-problemas">Problemas?</a>
</p>

<p align="center"><img src="docs/images/painel-visao-geral.png" alt="Visão geral do painel: gasto agora, saldo, máquinas ligadas e alertas"></p>

---

## O que é

O Claude Code escreve código muito bem, mas algumas tarefas pedem mais máquina do que o seu computador tem: suítes de teste pesadas, treino de modelos, rodar uma IA local numa GPU.

O **Colab Control** resolve isso. Com ele, você pede em português e o Claude:

1. **liga** uma máquina do Google Colab (com muita memória ou com GPU);
2. **envia** a pasta do seu projeto para ela;
3. **roda** os comandos e traz o resultado de volta;
4. **desliga** a máquina no fim, para não gastar à toa.

Enquanto isso, você acompanha tudo num **painel** no seu computador: o que está ligado, quanto está gastando, a saída de cada comando em tempo real — e pode intervir a qualquer momento.

**Para quem é:** quem já usa o Claude Code e quer rodar trabalho pesado na nuvem sem aprender a operar o Colab pelo terminal. Você não precisa conhecer os detalhes técnicos: o instalador prepara tudo e o Claude cuida do resto.

## Destaques

| | |
|---|---|
| **Peça em português** | "Roda os testes numa máquina do Colab." A skill `colab` ensina o Claude a fazer o resto. |
| **Várias máquinas de uma vez** | Monte um grupo (por exemplo, 1 GPU L4 + 2 máquinas de muita memória) e divida o trabalho entre elas em paralelo. |
| **Painel ao vivo** | Máquinas, saldo, gasto por hora, histórico de comandos e um terminal em tempo real, em `http://127.0.0.1:8098`. |
| **Economia automática** | Máquina parada há 20 minutos é desligada sozinha. Se o gasto passar do limite, o painel avisa. |
| **Atualiza sozinho** | Quando sai uma versão nova, aparece um botão **Atualizar** no painel. Um clique e pronto. |
| **Sempre disponível** | Inicia junto com o sistema, em segundo plano e sem janela. Nada se perde se você fechar o app. |

<p align="center"><img src="docs/images/painel-custos.png" alt="Página Custos: gasto por hora, saldo e compute units gastos em cada hora"></p>

## Requisitos

| Você precisa de | Observação |
|---|---|
| **[Claude Code](https://claude.com/claude-code)** | É ele que usa a skill. |
| **Uma conta Google** | Para usar o Colab. Máquinas melhores gastam *compute units* (veja [Custos e economia](#custos-e-economia)). |
| **Python 3.10 ou mais novo** (ou o [`uv`](https://docs.astral.sh/uv/)) | Se faltar, o instalador avisa e mostra como instalar. |
| **Git for Windows** (só no Windows) | O instalador instala para você, se o `winget` estiver disponível. |

O resto — o [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli) oficial do Google e o [Bun](https://bun.sh) — o instalador coloca sozinho.

## Instalação

### Windows

1. Abra o **PowerShell** (menu Iniciar → digite "PowerShell").
2. Cole o comando abaixo e aperte Enter:

```powershell
irm https://raw.githubusercontent.com/MarcosBrendonDePaula/colab-control/main/install.ps1 | iex
```

3. Espere terminar e **abra um terminal novo** (para o sistema reconhecer o comando `colab`).

### Linux e macOS

1. Abra o **Terminal**.
2. Cole o comando abaixo e aperte Enter:

```bash
curl -fsSL https://raw.githubusercontent.com/MarcosBrendonDePaula/colab-control/main/install.sh | bash
```

### O que o instalador faz

- confere se você tem o que precisa e instala o que faltar (`google-colab-cli`, Bun e, no Windows, o Git for Windows);
- copia a skill para `~/.claude/skills/colab` (se já existia uma versão, guarda uma cópia em `~/.colab-control/backups`);
- baixa o app da última versão para `~/.colab-control/bin`;
- no Windows, cria o atalho **Colab Control** no menu Iniciar;
- faz o Colab Control [iniciar com o sistema](#iniciar-com-o-sistema).

Pode rodar o instalador de novo quando quiser: ele atualiza o que já existe.

## Primeiro login (uma vez só)

Antes de usar, você precisa autorizar o acesso à sua conta Google. É rápido:

1. **Conta nova no Colab?** Abra <https://colab.research.google.com> no navegador e aceite os termos de uso. Sem isso, o Colab recusa ligar máquinas (erro 503).
2. Num terminal seu, rode:
   ```bash
   colab new
   ```
3. Vai aparecer um **endereço (URL)**. Abra no navegador e aprove com a sua conta Google.
4. O Google mostra um **código**. Copie e cole **na mesma janela do terminal** onde você rodou o comando.
5. Deu certo? Desligue a máquina de teste que acabou de ser criada:
   ```bash
   colab stop
   ```

> [!IMPORTANT]
> O código só vale na janela do terminal que gerou o endereço. Colar o código no chat do Claude **não funciona** — ele precisa ser colado no terminal.

Só é preciso repetir isso se o login expirar.

## Como usar

Abra o Claude Code na pasta do seu projeto e peça, com as suas palavras. Alguns exemplos:

> "Roda a suíte de testes deste projeto numa máquina do Colab."

> "Cria um grupo com 1 L4 e 2 high-mem e divide os testes entre eles."

> "Sobe um Qwen3-Coder 30B numa L4."

> "Treina esse modelo numa T4 e me traz o arquivo de resultados."

> "O que está ligado no Colab agora? Desliga tudo o que você criou."

O painel abre sozinho quando o Claude liga uma máquina. Para abrir quando quiser:

- **Windows:** menu Iniciar → **Colab Control**;
- **qualquer sistema:** abra <http://127.0.0.1:8098> no navegador;
- se o painel não estiver no ar: `bash ~/.claude/skills/colab/scripts/colab-ensure-monitor.sh`.

> [!TIP]
> Não sabe qual máquina pedir? Diga só o que quer fazer. A skill orienta o Claude a usar GPU apenas quando o trabalho realmente precisa, e máquinas baratas no resto.

### Enviar o projeto para a máquina

O Claude cuida disso sozinho. Se quiser fazer à mão (no Windows, pelo Git Bash):

```bash
PUSH=~/.claude/skills/colab/scripts/colab-push.sh
bash $PUSH minha-maquina ./meu-projeto              # espelha: APAGA /content/proj na máquina e envia tudo
bash $PUSH --no-clean minha-maquina ./meu-projeto   # envia por cima: mantém o que já foi compilado lá
```

- **Vai mexer no código e compilar várias vezes?** Use `--no-clean`: a máquina recompila só o que mudou. Arquivos que você apagou no seu computador continuam lá.
- **O que não é enviado:** `.git`, `node_modules`, `.venv`, `venv`, `__pycache__`, `.next`, `.gradle` e o `target/` que fica ao lado de um `Cargo.toml` ou `pom.xml`.
- **Para deixar mais coisas de fora:** `COLAB_PUSH_EXCLUDES="--exclude=dist --exclude=build"` antes do comando.
- **Para enviar também `.next`, `.gradle` e `target/`:** `COLAB_PUSH_KEEP_BUILD=1` antes do comando.

## Um passeio pelo painel

O painel tem oito páginas, no menu da esquerda (as teclas `1` a `8` também trocam de página).

| Página | Para que serve |
|---|---|
| **Geral** | O essencial num relance: gasto agora, saldo, máquinas ligadas, falhas recentes e o que merece atenção. |
| **Máquinas** | Ver, ligar e desligar máquinas. Em cada uma, o botão "manter" impede o desligamento automático. |
| **Grupos** | Ligar várias máquinas de uma vez para um mesmo trabalho — e desligar todas juntas. |
| **Terminal** | Digitar comandos direto numa máquina, com a saída aparecendo em tempo real. |
| **Execuções** | Histórico de tudo o que rodou, com a saída completa. Dá para acompanhar ao vivo o que os agentes estão fazendo e interromper. |
| **Custos** | Gasto por hora, saldo, quanto foi gasto hoje e por quanto tempo o saldo dura. |
| **Atividade** | Linha do tempo: o que ligou, desligou, rodou ou falhou. |
| **Ajustes** | Economia (desligamento automático e alerta de gasto), versão/atualização e um guia de primeiros passos. |

**Máquinas** — ligue uma máquina avulsa ou veja o que está no ar:

<p align="center"><img src="docs/images/painel-maquinas.png" alt="Página Máquinas, com os botões Ligar máquina e Criar grupo"></p>

**Grupos** — várias máquinas para o mesmo trabalho:

<p align="center"><img src="docs/images/painel-grupos.png" alt="Página Grupos, explicando como criar um grupo de máquinas"></p>

**Terminal** — comandos direto na máquina, em tempo real:

<p align="center"><img src="docs/images/painel-terminal.png" alt="Página Terminal do painel"></p>

**Atividade** — tudo o que aconteceu, com filtros por tipo:

<p align="center"><img src="docs/images/painel-atividade.png" alt="Página Atividade, com a linha do tempo de eventos"></p>

**Ajustes** — economia, versão, atalhos e primeiros passos:

<p align="center"><img src="docs/images/painel-ajustes.png" alt="Página Ajustes: desligamento de máquinas ociosas, limite de alerta, versão e primeiros passos"></p>

## Custos e economia

No Colab, o uso das máquinas é medido em **compute units (CU)**: um saldo que você compra do Google e que vai sendo descontado **enquanto a máquina está ligada** — mesmo parada, sem fazer nada. Quanto mais forte a máquina, mais CU por hora.

Valores aproximados (variam conforme a conta e o horário):

| Máquina | Para que serve | Recursos | Gasto aproximado |
|---|---|---|---|
| **CPU** | tarefas leves | 2 vCPU / 12 GB de RAM | ~0,1 CU/h |
| **High-mem** | testes e tarefas pesadas sem GPU | 8 vCPU / 50 GB de RAM | ~0,2 CU/h |
| **T4** | GPU de entrada | 16 GB de VRAM | ~2 CU/h |
| **L4** | GPU para IA local e treino | 24 GB de VRAM, 12 vCPU / 52 GB | ~5 CU/h |
| **A100** | GPU grande | 40 GB de VRAM | ~12 CU/h |
| **H100** | GPU topo de linha (exige Colab Pro/Pro+) | 80 GB de VRAM | ~15 CU/h ou mais |

Bom saber: a conta costuma aceitar cerca de **4 máquinas ao mesmo tempo** e só **1 L4** por vez; a A100 muitas vezes está sem capacidade.

### Como o Colab Control ajuda a economizar

- **Desligamento automático:** máquina sem atividade por **20 minutos** é encerrada sozinha. Precisa deixar uma parada de propósito? Use o botão **manter** nela.
- **Alerta de gasto:** acima de **10 CU/h** o gasto fica vermelho e entra em "Atenção" no painel.
- **GPU só quando precisa:** a skill orienta o Claude a usar máquinas baratas para testes e reservar GPU para o que usa GPU de verdade.
- **Limpeza no fim:** o Claude é instruído a desligar o que criou e a avisar o que ficou ligado.

Os dois limites se ajustam em **Ajustes → Economia**.

> [!WARNING]
> O desligamento automático só funciona com o Colab Control no ar (por isso ele inicia com o sistema). E é uma rede de segurança, não uma garantia: **confira o painel** de vez em quando. Para ver o saldo pelo terminal: `colab usage`.

## Atualizar

O Colab Control procura versões novas a cada 6 horas. Quando encontra, mostra um aviso no painel com o botão **Atualizar**: ele baixa a versão nova do app e da skill, troca os arquivos e reinicia sozinho. Nada se perde no processo.

Para conferir na hora: **Ajustes → Versão → Verificar agora**.

Também dá para simplesmente rodar o [instalador](#instalação) de novo.

## Iniciar com o sistema

O instalador já deixa o Colab Control iniciando junto com o computador, em segundo plano. Assim o painel e o desligamento de máquinas ociosas ficam sempre ativos.

No **Windows** e no **macOS** ele fica na **bandeja do sistema** (perto do relógio):

- passe o mouse no ícone para ver quantas máquinas estão ligadas, o gasto por hora e o saldo;
- clique para abrir o painel; o botão direito tem **Abrir no navegador** e **Sair**;
- fechar a janela só esconde o app na bandeja; **Sair** fecha o app, mas o servidor continua (a skill segue funcionando).

No **Linux** ele inicia só o servidor, sem ícone (`systemd --user`).

Para ligar, desligar ou conferir isso:

```bash
bash ~/.claude/skills/colab/scripts/colab-autostart.sh off      # desativar
bash ~/.claude/skills/colab/scripts/colab-autostart.sh on       # ativar
bash ~/.claude/skills/colab/scripts/colab-autostart.sh status   # ver como está
```

No Windows, rode esses comandos no **Git Bash** — ou apenas apague o arquivo `Colab Control.vbs` da pasta Inicializar (`Win + R` → `shell:startup`).

Para instalar já sem isso, defina `COLAB_AUTOSTART=0` antes de rodar o instalador.

## Desinstalar

Antes, confira se não ficou nenhuma máquina ligada (`colab sessions`) e desligue o que houver (`colab stop -s <nome>`).

**Windows** (PowerShell):

```powershell
Remove-Item "$([Environment]::GetFolderPath('Startup'))\Colab Control.vbs" -ErrorAction SilentlyContinue
Remove-Item "$([Environment]::GetFolderPath('Programs'))\Colab Control.lnk" -ErrorAction SilentlyContinue
Get-Process colab-control-server, colab-control -ErrorAction SilentlyContinue | Stop-Process
Remove-Item -Recurse "$HOME\.claude\skills\colab", "$HOME\.colab-monitor", "$HOME\.colab-control"
```

**Linux / macOS:**

```bash
bash ~/.claude/skills/colab/scripts/colab-autostart.sh off
rm -rf ~/.claude/skills/colab ~/.colab-monitor ~/.colab-control
```

Se quiser remover também o CLI do Google: `pip uninstall google-colab-cli` (ou `uv tool uninstall google-colab-cli`, se foi instalado com o uv).

## Solução de problemas

| O que aparece | O que significa | O que fazer |
|---|---|---|
| `HTTP 503` ao ligar uma máquina | Os termos do Colab ainda não foram aceitos (conta nova) **ou** o Google está sem aquela máquina disponível no momento. | Abra <https://colab.research.google.com> e aceite os termos. Se já aceitou, tente outro tipo de máquina (a L4 costuma subir na hora) ou tente mais tarde. |
| `colab: command not found` | O terminal ainda não enxerga o comando `colab`. | Feche e abra um terminal novo. Os scripts da skill encontram o `colab` sozinhos, então o Claude normalmente não é afetado. |
| Pede login de novo, ou o código não é aceito | O login expirou, ou o código foi colado no lugar errado. | Repita o [primeiro login](#primeiro-login-uma-vez-só). O código tem de ser colado na mesma janela que mostrou o endereço. |
| Comando terminou com **código 255** / "conexão perdida" | A ligação com a máquina caiu. O comando **pode ter continuado** rodando lá. | Não repita às cegas: veja em **Execuções** e em **Máquinas** como está. Para tarefas longas (mais de ~10 minutos), peça ao Claude para rodar "em segundo plano com o `colab-bg`": o comando sobrevive a quedas de conexão e o acompanhamento retoma sozinho. |
| `$'\r': command not found` ou `invalid option name` ao rodar um `.sh` na máquina | O script foi salvo com fim de linha do Windows (CRLF). | O `colab-push` avisa quando isso acontece e mostra o comando que corrige os arquivos na máquina. |
| Erro em `Colab Control.vbs` ao ligar o Windows | Um instalador antigo gravou o arquivo de início automático com defeito. | Rode o [instalador](#instalação) de novo: ele regrava o arquivo. |
| `Backend rejected accelerator` | Sua conta não tem direito àquela GPU. | Escolha outra (a H100, por exemplo, exige Colab Pro/Pro+). |
| `Allocation refused` | Você atingiu o limite de máquinas ligadas ao mesmo tempo. | Desligue alguma máquina ou use menos. |
| O painel não abre | O Colab Control não está no ar. | Rode `bash ~/.claude/skills/colab/scripts/colab-ensure-monitor.sh` (no Windows, pelo Git Bash) ou abra o app pelo menu Iniciar. |
| Uma máquina aparece "ocupada", mas sem comando no painel | Algo está rodando nela por fora da skill. | O painel só mostra a saída do que passa pelos scripts da skill ou pelo terminal do próprio painel. |

Não resolveu? Abra uma [issue](https://github.com/MarcosBrendonDePaula/colab-control/issues) contando o que apareceu na tela.

## Como funciona

```mermaid
flowchart LR
    voce(["Você"])
    claude["Claude Code<br/>+ skill colab"]
    cli["google-colab-cli<br/>(oficial do Google)"]
    vms[("Máquinas do Colab<br/>CPU · high-mem · T4 · L4 · A100")]
    estado[/"~/.colab-monitor<br/>comandos, saídas, eventos"/]
    painel["Colab Control<br/>painel em 127.0.0.1:8098"]

    voce -- "pede em português" --> claude
    voce -- "acompanha e controla" --> painel
    claude -- "liga, envia, roda" --> cli
    painel -- "liga, desliga, terminal" --> cli
    cli <--> vms
    claude -. "registra cada comando" .-> estado
    estado -. "lê ao vivo" .-> painel
```

Em poucas palavras:

- A **skill** é um conjunto de instruções e scripts que o Claude Code carrega. Ela usa o `google-colab-cli`, a ferramenta oficial do Google, para falar com o Colab.
- Cada comando que passa pela skill é **registrado em disco** (`~/.colab-monitor`): o que rodou, a saída ao vivo e o resultado.
- O **Colab Control** lê esses registros e o estado do Colab e mostra tudo no painel. Ele é *stateless*: não guarda nada na memória. Por isso você pode fechar, abrir e atualizar o app sem perder nada, e vários agentes podem usar ao mesmo tempo.
- O **app de desktop** é só uma janela para o mesmo painel que abre no navegador.

### Estrutura do repositório

| Pasta | O que tem |
|---|---|
| [`skill/`](skill/) | O que vai para `~/.claude/skills/colab`: o `SKILL.md`, os scripts (`colab-new`, `colab-sh`, `colab-bg`, `colab-push`, `colab-group`, `colab-parallel`…) e o servidor. |
| [`web/`](web/) | A interface do painel (React + Vite). O build vai para `skill/web/`. |
| [`desktop/`](desktop/) | O app de desktop (Tauri): abre a interface e sobe o servidor se ele não estiver no ar. |
| [`tests/`](tests/) | Testes automatizados dos scripts, do servidor e do instalador do Windows. |
| [`docs/API.md`](docs/API.md) | O contrato da API do servidor. |

## Desenvolvimento

```bash
cd web && bun install && bun run dev          # interface, com proxy para a API
bun skill/server/server.ts 8098               # servidor a partir do código
cd desktop && bun install && bun run dev      # app de desktop
bun test tests                                # testes (na raiz do repositório)
```

Os testes usam um `colab` falso e uma pasta temporária: não ligam máquinas nem gastam *compute units*. Os marcados com `test.failing` são bugs conhecidos, ainda não corrigidos; ao corrigir um deles, troque por `test`.

Para publicar uma versão, crie uma tag `vX.Y.Z`: o GitHub Actions compila o servidor e o app para Windows, Linux e macOS.

## Segurança

- O painel escuta **apenas em `127.0.0.1`**: só o seu próprio computador consegue acessar. Nada fica exposto na rede.
- Toda ação exige um cabeçalho próprio (`x-colab-control`), o que impede que outros sites abertos no seu navegador mandem comandos para o painel.
- O login é feito direto com o Google, pelo CLI oficial. O Colab Control não vê nem guarda a sua senha.
- Todo o estado fica no seu computador (`~/.colab-monitor`) e no próprio Colab.

## Licença

[MIT](LICENSE).

## Aviso

Projeto independente e de código aberto, **sem vínculo com o Google nem com a Anthropic**. "Google Colab" e "Claude" são marcas de seus respectivos donos. As máquinas do Colab consomem *compute units* da sua conta: o Colab Control ajuda a não desperdiçar, mas a responsabilidade pelo gasto é sua — fique de olho no painel.
