# Colab Control — interface web

Painel React + Vite + TypeScript do Colab Control. Contrato da API: [`../docs/API.md`](../docs/API.md).

```bash
bun install
bun run dev      # http://localhost:5173, com /api redirecionado para http://127.0.0.1:8098
bun run build    # checa tipos e gera ../skill/web (pasta servida por skill/server/server.ts)
```

- `src/api.ts` — tipos e cliente (`x-colab-control: 1` em toda chamada; o `EventSource` de `/api/stream` é a exceção).
- `src/hooks.ts` — consulta de `/api/state` a cada 2,5 s e detecção de servidor fora do ar.
- `src/terminal.ts` — terminal xterm.js: prompt, histórico, Ctrl+C e o modo "acompanhar" (nunca mata run de outro agente).
- `src/components/` — topo (KPIs, gráfico, configuração), frota agrupada, histórico, atividade, operações e diálogos.
- `src/styles.css` — todo o visual (sem UI kit).

Abrir com `#nome-da-maquina` seleciona essa máquina; `#-` abre sem nenhuma selecionada.
