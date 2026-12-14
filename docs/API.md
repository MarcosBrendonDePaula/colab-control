# API do servidor (Colab Control)

Servidor Bun em `skill/server/server.ts`, porta padrão **8098**, só em `127.0.0.1`.
**Stateless**: tudo vem de `~/.colab-monitor/` e do `colab` CLI; reiniciar não perde nada.

**Segurança:** toda rota `/api/*` (exceto `/api/stream`) exige o header `x-colab-control: 1`
(bloqueia pedidos cruzados de outros sites). O servidor só responde a pedidos com `Host` local
(`127.0.0.1`, `localhost` ou `[::1]`): um proxy na frente dele precisa repassar um desses. Corpo de POST é JSON.

A UI é servida de `skill/web/` (build do React). Sem build, o servidor usa uma página embutida.

## GET /api/state  → snapshot completo (consultar a cada ~2,5 s)

```ts
{
  machines: { name: string; hardware: string; shape: string; variant: string }[]   // ex.: {name:"vm1", hardware:"L4", shape:"Standard", variant:"GPU"}
  balance: string        // saldo de compute units, ex. "597.97"
  rate: string           // gasto atual em CU/h, ex. "3.15"
  ops: { id; kind: 'new'|'stop'|'group-create'|'group-down'; target: string; detail: string; status: 'running'|'ok'|'fail'; out: string; at: number /*ms*/;
         stage?: string      // etapa atual ("Pedindo máquina ao Colab", "Alocando L4 (≈25s)", "Máquina 2 de 3: highmem (ci-2)", "Pronta")
         progress?: number   // 0..1 (estimado pelo tempo típico de cada tipo; 1 ao terminar)
         updated?: number }[] // ms da última atualização; vale também para máquinas ligadas por agentes (colab-new.sh / colab-group.sh)
  runs: {                // comandos rodados nas máquinas (pela skill, por outros agentes ou pelo terminal), mais novo primeiro
    id: string; session: string; label: string; cmd: string;
    status: 'running'|'ok'|'fail'|'lost'; rc: string|null /* '255' = conexão perdida/preso */; secs: number|null;
    start: number|null; end: number|null   // ms
    last: string;        // última linha da saída
    summary: string|null // linha de resumo de testes, se houver ("101/108 suites passed", "3 passed")
    killable: boolean
  }[]
  cwd: Record<string, string>     // pasta atual do terminal por máquina
  idle: Record<string, { state: 'IDLE'|'BUSY'|string; last: number|null; idleSecs: number; keep: boolean; stopIn: number|null /*s até desligar sozinha*/ }>
  config: { idleMin: number; rateAlert: number; autoStop: boolean }
  usage: { today: number /*CU gastos hoje*/; points: [t_ms, rate, balance][] /*últimas 24h*/ }
  events: { t: number /*ms*/; msg: string }[]   // msg começa com o tipo: new|stop|exec|kill|keep|config|group-create|group-add|group-down|group-run
  groups: { name: string; owner: string; purpose: string; created: number /*ms*/; members: { name: string; spec: string; alive: boolean }[] }[]
}
```

## GET /api/stream?id=<runId>[&from=<byte>]  → Server-Sent Events (sem header)
- `event: out`  `data: {"text": "...", "cut": bool}`  — pedaços novos da saída (UTF-8, pode ter ANSI)
- `event: done` `data: {"rc": "0", "cwd": "/content"}` — fim; a conexão fecha
Funciona para qualquer run, inclusive de outros agentes (modo "acompanhar").

## POST
| rota | corpo | efeito |
|---|---|---|
| `/api/new` | `{name, gpu: 'CPU'|'T4'|'L4'|'A100'|'H100'|'G4', highmem?: bool}` | liga uma máquina (op assíncrona, ver `ops`) |
| `/api/stop` | `{name}` | desliga uma máquina |
| `/api/exec` | `{session, cmd, term?: bool, label?}` → `{id}` | roda comando bash; `term:true` mantém a pasta (cwd) entre comandos. Acompanhe com `/api/stream?id=` |
| `/api/kill` | `{id}` | interrompe um run (mata o processo local e reinicia o kernel da VM) |
| `/api/keep` | `{name, on: bool}` | impede/permite o desligamento automático por ociosidade |
| `/api/config` | `{idleMin?, rateAlert?, autoStop?}` | configuração global |
| `/api/group/create` | `{name, specs: string[] (ex. ["L4","highmem*2"]), purpose?, owner?}` | cria um grupo de máquinas |
| `/api/group/down` | `{name}` | desliga todas as máquinas do grupo |

Erros: HTTP 4xx com `{error: "mensagem em pt-BR"}`.

## Regras de domínio úteis para a UI
- Máquinas de um grupo se chamam `<grupo>-<n>`; use `groups[].members` para agrupar.
- Limite da conta: ~4 sessões simultâneas; só 1 L4 por vez; A100/G4 costumam dar 503 (sem capacidade); H100 sem direito no Pay As You Go.
- Custos aproximados (CU/h): CPU ~0,1 · high-mem ~0,2 · T4 ~2 · L4 ~5 · A100 ~12.
- Uma máquina `BUSY` sem run `running` está rodando algo que não passou pela skill: não há saída para mostrar.
- Ctrl+C num run de **outro** agente deve só parar de acompanhar, nunca matar.
