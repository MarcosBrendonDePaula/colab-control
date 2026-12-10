<p align="center"><img src="desktop/src-tauri/icons/128x128@2x.png" width="96" alt=""></p>
<h1 align="center">Colab Control</h1>
<p align="center"><b>Máquinas do Google Colab para agentes de IA — com um painel para você ver e controlar tudo ao vivo.</b><br>
Uma <i>skill</i> do Claude Code + um app stateless (API + interface) para Windows, Linux e macOS.</p>

---

Agentes como o Claude Code são ótimos em escrever código, mas suítes pesadas, treino de modelos e LLMs locais pedem hardware que o seu PC não tem. O **Colab Control** deixa o agente ligar máquinas do Google Colab (CPU high-mem, T4, L4, A100…), mandar o projeto, rodar comandos e trazer o resultado — e te dá um **painel ao vivo** para acompanhar e intervir.

## O que tem

- **Skill `colab` para o Claude Code**: o agente sabe ligar máquinas, enviar a pasta do projeto, rodar comandos com saída em tempo real e exit code real, baixar resultados, montar **grupos de máquinas** e dividir uma suíte entre elas em paralelo.
- **Colab Control (app)**: um executável **stateless** que entrega a API e a interface em `http://127.0.0.1:8098`:
  - máquinas (agrupadas), saldo, gasto agora (CU/h), gasto do dia, gráfico das últimas 24 h;
  - **terminal em tempo real** por máquina, e modo **acompanhar** a saída do que outros agentes estão rodando;
  - histórico de comandos com a saída completa, atividade (ligou, desligou, rodou, falhou…);
  - ligar/desligar máquinas e grupos, interromper comandos.
- **Economia automática**: desliga máquinas ociosas (padrão 20 min), alerta quando o gasto passa do limite, regras na skill para usar GPU só quando precisa.
- **Stateless**: todo o estado fica em `~/.colab-monitor/` e no próprio Colab. Feche e abra o app quando quiser — nada se perde, e vários agentes podem usar ao mesmo tempo.

## Instalar

**Windows** (PowerShell):
```powershell
irm https://raw.githubusercontent.com/MarcosBrendonDePaula/colab-control/main/install.ps1 | iex
```

**Linux / macOS**:
```bash
curl -fsSL https://raw.githubusercontent.com/MarcosBrendonDePaula/colab-control/main/install.sh | bash
```

O instalador confere/instala o [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli), o [Bun](https://bun.sh) e (no Windows) o Git for Windows; copia a skill para `~/.claude/skills/colab` e baixa o app da última release para `~/.colab-control/bin`.

Depois, **uma vez**: rode `colab new`, abra a URL, aprove com sua conta Google, cole o código e rode `colab stop`.
Conta nova? Abra https://colab.research.google.com uma vez e aceite os termos (sem isso as GPUs pagas respondem 503).

## Usar

No Claude Code, é só pedir:

> "roda a suíte de testes deste projeto numa máquina do Colab"
> "cria um grupo com 1 L4 e 2 high-mem e divide os testes entre eles"
> "sobe um Qwen3-Coder 30B numa L4"

O painel abre sozinho quando o agente liga uma máquina. Para abrir manualmente: menu Iniciar → **Colab Control**, ou `bash ~/.claude/skills/colab/scripts/colab-ensure-monitor.sh`.

## Iniciar com o sistema

O instalador faz o Colab Control iniciar junto com o sistema, em segundo plano e sem janela (Windows: pasta Inicializar · Linux: `systemd --user` · macOS: LaunchAgent). Assim o painel e o desligamento de máquinas ociosas ficam sempre ativos.

```bash
bash ~/.claude/skills/colab/scripts/colab-autostart.sh off      # desativar   (on / status)
```
Para instalar sem isso: `COLAB_AUTOSTART=0` antes do instalador.

## Atualizar

O Colab Control confere as releases do GitHub a cada 6 h. Quando há versão nova, o painel mostra um aviso com o botão **Atualizar**: ele baixa o servidor, o app e a skill, troca os arquivos e reinicia sozinho — sem perder nada, porque todo o estado fica em disco. Também dá para rodar o instalador de novo a qualquer momento.

## Como funciona

```
Claude Code ──(skill colab: scripts bash)──▶ google-colab-cli ──▶ VMs do Colab
      │                    │
      │                    └─ registra cada comando em ~/.colab-monitor/runs/<id>/ (saída ao vivo, exit code)
      ▼
Colab Control (colab-control-server: API + UI, stateless) ◀── lê ~/.colab-monitor + colab sessions/status/usage
      ▲
      └─ app de desktop (Tauri) ou navegador em http://127.0.0.1:8098
```

- [`skill/`](skill/) — o que vai para `~/.claude/skills/colab`: `SKILL.md`, scripts (`colab-new`, `colab-sh`, `colab-push`, `colab-group`, `colab-parallel`…) e o servidor.
- [`web/`](web/) — interface React (Vite). O build vai para `skill/web/`.
- [`desktop/`](desktop/) — app Tauri: abre a interface e sobe o servidor se ele não estiver no ar.
- [`docs/API.md`](docs/API.md) — contrato da API.

## Desenvolvimento

```bash
cd web && bun install && bun run dev          # interface com proxy para a API
bun skill/server/server.ts 8098               # servidor a partir do código
cd desktop && bun install && bun run dev      # app de desktop
```
Releases: crie uma tag `vX.Y.Z` — o GitHub Actions compila o servidor e o app para Windows, Linux e macOS.

## Segurança e custos

- O servidor escuta só em `127.0.0.1` e exige um header próprio em toda ação (bloqueia pedidos vindos de outros sites).
- **Máquinas do Colab custam compute units.** O Colab Control ajuda a não desperdiçar (desligamento por ociosidade, alertas), mas confira o painel — e o saldo em `colab usage`.
- Projeto independente, sem vínculo com o Google ou a Anthropic.

## Licença

MIT
