# Colab Control — interface web

Painel React + Vite + TypeScript do Colab Control. Contrato da API: [`../docs/API.md`](../docs/API.md).

```bash
bun install
bun run dev      # http://localhost:5173, com /api redirecionado para http://127.0.0.1:8098
bun run build    # checa tipos e gera ../skill/web (pasta servida por skill/server/server.ts)
```

- `src/api.ts` — tipos e cliente (`x-colab-control: 1` em toda chamada; o `EventSource` de `/api/stream` é a exceção).
- `src/hooks.ts` — consulta de `/api/state` a cada 2,5 s e detecção de servidor fora do ar.
- `src/router.ts` — rotas por hash (funciona em arquivo estático e no app Tauri).
- `src/alerts.ts` — o que entra em "Atenção" (gasto acima do limite, comando preso, conexão perdida, atualização…).
- `src/terminal.ts` — terminal xterm.js: prompt, histórico, Ctrl+C e o modo "acompanhar" (nunca mata run de outro agente).
- `src/pages/` — uma página por arquivo; `src/components/` — trilho de navegação, barra, cartões, gráficos, diálogos.
- `src/styles.css` — todo o visual (sem UI kit).

## Páginas

| tecla | rota | página |
|---|---|---|
| 1 | `#/` | Visão geral |
| 2 | `#/maquinas` | Máquinas |
| 3 | `#/grupos` | Grupos |
| 4 | `#/terminal` · `#/terminal/<máquina>` · `#/terminal/-` (nenhuma) | Terminal |
| 5 | `#/runs` · `#/runs/<id>` | Execuções e detalhe com saída ao vivo |
| 6 | `#/custos` | Custos |
| 7 | `#/atividade` | Atividade |
| 8 | `#/ajustes` | Ajustes e primeiros passos |

O formato antigo `#nome-da-maquina` continua abrindo o Terminal nessa máquina.

Para ver o build sem trocar o servidor: `bunx vite preview --port 5199` (usa o mesmo proxy de `/api`).
