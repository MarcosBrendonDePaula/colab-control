---
name: colab
description: Use when the user wants to run something on a Google Colab machine (GPU/TPU/high-RAM VM) from this computer — heavy test suites, ML training, LLMs (Ollama), scripts, groups of machines in parallel — or mentions Colab, colab-cli, Colab Control, "máquina do Colab", "subir uma GPU", A100/L4/T4/H100, compute units, or a `colab` command failing (503, auth code, "command not found").
---

# Colab — máquinas do Google Colab pelo terminal (com Colab Control)

Usa o CLI oficial `google-colab-cli` e o **Colab Control**: um executável stateless que entrega a API e a interface (http://127.0.0.1:8098) para o usuário ver e controlar tudo ao vivo. Estado só em `~/.colab-monitor/`.

**Regra de ouro: toda VM ligada gasta compute units (CU). Pare as sessões que você criou e diga ao usuário o que ficou ligado.**

Comece todo bloco de shell com:
```bash
SK=~/.claude/skills/colab/scripts      # no Windows rode os .sh pelo Git Bash: bash $SK/...
```
Os scripts acham o `colab` sozinhos (`_env.sh`; ou defina `COLAB_EXE`).

## Economia (siga sempre)

1. **GPU só quando o trabalho usa GPU** (CUDA, ML, LLM). Testes/CPU → `highmem` (8 vCPU/50 GB, barato) ou `cpu`.
2. **Tarefa pontual com um script Python → `colab run script.py`** (liga, roda e desliga sozinho).
3. **Várias máquinas → use um grupo** e `STOP_WHEN_DONE=1` (cada máquina desliga ao terminar sua parte).
4. O Colab Control **desliga sozinho máquinas ociosas** (Status IDLE) após 20 min e alerta acima de 10 CU/h (configurável). Só vale com ele no ar — ainda assim pare o que criou.
5. Máquina parada de propósito: botão "manter" no painel (ou `~/.colab-monitor/keep/<nome>`).

## Colab Control (sempre visível para o usuário)

- **Ligar máquina: `bash $SK/colab-new.sh <nome> [--gpu L4|--high-mem]`** (não `colab new` direto): garante o Colab Control no ar e abre a janela. Diga ao usuário: http://127.0.0.1:8098.
- `colab-sh.sh`, `colab-group.sh` também garantem o painel. `COLAB_MONITOR=0` desliga isso; `COLAB_MONITOR_OPEN=0` não abre janela.
- O usuário vê: máquinas (agrupadas), saldo, CU/h, gasto do dia, cada comando com **saída ao vivo** (inclusive de outros agentes), atividade, e controla: ligar/desligar máquinas e grupos, terminal em tempo real, interromper.
- Normalmente o Colab Control já está no ar: o instalador o faz iniciar com o sistema (`bash $SK/colab-autostart.sh on|off|status`).
- `COLAB_LABEL="testes parte 3"` antes de `colab-sh.sh` dá nome legível ao comando no painel.
- Só aparece no painel o que passa pelos scripts da skill. `colab exec` direto fica invisível (a máquina só aparece "ocupada").

## Login (só a primeira vez / se expirar)

É interativo (URL → código colado no stdin; **o código só vale para o processo que gerou a URL**). Você não consegue colar no stdin do `colab`. Abra um console visível para o usuário:
```powershell
Start-Process powershell -ArgumentList '-NoExit','-Command','colab new'     # Windows
```
(Linux/macOS: peça para o usuário rodar `colab new` no terminal dele.) Ele abre a URL, aprova e cola o código **na janela**; depois `colab stop`. Código colado no chat não serve.

## Sessões: reusar antes de criar, parar só a sua

1. `colab sessions < /dev/null` — sessão adequada já existe? **Reuse** (`-s <nome>`).
2. Criou? Você é dono → pare no fim. Grupo criado por você → `colab-group.sh down <grupo>`.
3. Sessão/grupo de outro agente ou do usuário: **não pare**. Na dúvida, pergunte.
4. Antes de encerrar, diga ao usuário o que ficou ligado.

## Rodar um projeto numa máquina

```bash
bash $SK/colab-new.sh tests --high-mem --push /caminho/do/projeto   # empacota ENQUANTO a máquina liga e envia ao ficar pronta → /content/proj
# reusando uma máquina já ligada: bash $SK/colab-push.sh tests /caminho/do/projeto   (APAGA o destino antes; --no-clean como 1º argumento extrai por cima e preserva o cache de build)
bash $SK/colab-sh.sh tests "cd /content/proj && pip -q install -r requirements.txt && python -m pytest -q --junitxml=reports/junit.xml"
echo $?                                                # exit code REAL do comando remoto
cd /pasta/local && MSYS_NO_PATHCONV=1 colab download -s tests /content/proj/reports/junit.xml ./junit.xml < /dev/null
colab stop -s tests < /dev/null                        # só se você criou
```
- **Comando longo (> ~10 min: instalações grandes, suítes, treino) → `bash $SK/colab-bg.sh <sessao> "<bash>"`**: roda destacado na VM (`nohup`) e acompanha por consultas curtas. Se a conexão cair, o comando segue na VM e o acompanhamento retoma sozinho; se desistir (exit 255), retome com `COLAB_BG_ID=<id> bash $SK/colab-bg.sh <sessao> ""` (o id aparece no início).
- **Queda de conexão ("Connection was lost") já é tratada pelo `colab-sh.sh`**: o comando roda destacado na VM e, se a conexão cair, o script reconecta, recupera o resto da saída e devolve o exit code real. **255** só quando não deu para reconectar por vários minutos (o comando pode seguir na VM): veja `colab status -s <sessao>` antes de repetir.
- `colab-sh.sh <sessao> "<bash>" [timeout_s=0]`: saída em tempo real (o `colab exec` puro só roda Python e corta após 30 s sem saída).
- **Nunca empacote depois de ligar**: use `--push` no `colab-new.sh`/`colab-group.sh create`, ou `colab-push.sh --pack <pasta>` antes e passe o `.tgz` (o mesmo pacote serve para várias máquinas).
- O painel mostra a preparação com etapas e barra de progresso (pedindo → alocando → enviando projeto → pronta).
- `colab-push.sh`: exclui `.git node_modules .venv venv __pycache__ .next .gradle` e o `target/` ao lado de `Cargo.toml`/`pom.xml` (`COLAB_PUSH_KEEP_BUILD=1` envia esses artefatos de build); mais exclusões: `COLAB_PUSH_EXCLUDES="--exclude=dist"`.
- **Editar e recompilar na mesma máquina → `colab-push.sh --no-clean <sessao> <pasta>`**: mantém na VM o que já foi compilado. Arquivos apagados localmente continuam na VM; para espelhar, envie sem a opção.
- `upload`/`download` movem **um arquivo**; vários → `tar czf` remoto e baixe o `.tgz`.
- VM: Ubuntu, root, `apt-get` livre, Python pronto. **Sem Docker.** Tudo some ao parar a sessão.

## Grupos de máquinas (trabalho em paralelo)

```bash
COLAB_OWNER="<quem é você>" bash $SK/colab-group.sh create ci L4 highmem*2 --purpose "suíte de integração" --push /caminho/projeto
bash $SK/colab-group.sh status ci
PUSH=0 STOP_WHEN_DONE=1 bash $SK/colab-group.sh run ci /caminho/projeto '<setup>' 'cd /content/proj && <cmd> --shard {PART}/{N}'
bash $SK/colab-group.sh exec ci 'nvidia-smi || nproc'      # mesmo comando em todos
bash $SK/colab-group.sh down ci                             # desliga só o grupo
bash $SK/colab-group.sh list
```
- Specs: `L4 T4 A100 highmem cpu`, com `*N`. `highmem` recusado cai para `cpu`. Respeita o limite da conta (`COLAB_MAX_SESSIONS`, padrão 4): cria o que couber e avisa. `create` de novo completa o que faltou.
- `create --push` já envia o projeto a cada máquina assim que ela fica pronta; aí rode `run` com `PUSH=0` (sem reenviar). Sem `--push`, o `run` empacota uma vez e envia o mesmo pacote a todas em paralelo.
- `run` divide as partes por núcleos (L4 12 · highmem 8 · cpu/T4 2) e chama `colab-parallel.sh`. Rode em background; logs em `$OUTDIR/<sessao>-<parte>.log`, saída 0 só se todas passaram.
- **Não use `| tail` no comando da parte**: o pipe engole o exit code.

## GPUs e limites típicos

| Tipo | VRAM | vCPU / RAM | ~CU/h | Observação |
|---|---|---|---|---|
| cpu | — | 2 / 12 GB | ~0,1 | sempre disponível |
| highmem | — | 8 / 50 GB | ~0,2 | ótimo para testes |
| T4 | 16 GB | 2 | ~2 | disponível até no gratuito |
| L4 | 24 GB | 12 / 52 GB | ~5 | geralmente sobe na hora; 1 por conta |
| A100 | 40 GB | 12 | ~12 | costuma dar 503 (sem capacidade) |
| H100 | 80 GB | — | ~15+ | exige Pro/Pro+; Pay As You Go recusa |

Disponibilidade varia por conta e horário. Saldo: `colab usage`. Comprar: `colab pay`.

## Erros conhecidos

| Erro | Causa | O que fazer |
|---|---|---|
| `HTTP 503 while allocating X` | Termos do Colab não aceitos (conta nova) **ou** sem capacidade | Peça ao usuário para abrir colab.research.google.com uma vez e aceitar os termos; senão, outra GPU ou mais tarde. `COLAB_CLI_ASSIGN_RETRIES=0` falha rápido |
| `Backend rejected accelerator` | Sem direito à GPU | Escolha outra |
| `Allocation refused` | Limite de sessões simultâneas | Pare algo seu ou use menos máquinas |
| `colab: command not found` | PATH não carregado | Os scripts resolvem sozinhos; ou `COLAB_EXE=/caminho/colab` |
| Upload 500 com `C%3A/Program Files/Git/...` | Git Bash converteu o caminho remoto | `MSYS_NO_PATHCONV=1` |

## LLM local (Ollama)

```bash
bash $SK/colab-new.sh llm --gpu L4
bash $SK/colab-sh.sh llm "curl -fsSL https://ollama.com/install.sh | sh >/dev/null; (OLLAMA_HOST=0.0.0.0 OLLAMA_KEEP_ALIVE=-1 nohup ollama serve >/content/ollama.log 2>&1 &); sleep 5; ollama pull qwen3-coder:30b"
```
`qwen3-coder:30b` na L4: ~18 GB VRAM, ~24 tok/s. Modelos de ~670B não cabem em nenhuma GPU do Colab.

## Armadilhas

- Esquecer de parar o que criou → CU queimando.
- Parar sessão/grupo de outro → derruba o trabalho dele.
- Pedir o código de login no chat → não funciona.
- Comandos interativos (`top`, `vim`) → não há TTY; use versões não interativas (`top -bn1`).
