import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { api, streamUrl, type Run, type State } from './api';
import { dur, runTitle } from './format';
import { toast } from './toast';

export type TermMode = 'idle' | 'own' | 'watch';
export interface TermStatus { mode: TermMode; runId: string | null; title: string }

const HIST_KEY = 'colab-control.hist';
const C = { dim: '\x1b[2m', off: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', lime: '\x1b[38;5;191m', ice: '\x1b[38;5;110m', amber: '\x1b[38;5;214m', bold: '\x1b[1m' };
const clean = (t: string) => t.replace(/[\x00-\x1f\x7f]/g, ' ');

/**
 * Terminal das máquinas. Cada comando roda num bash novo na VM (/api/exec {term:true}) e a saída chega por SSE.
 * Regra de ouro: só comandos iniciados AQUI (`mine`) podem ser interrompidos por Ctrl+C; um run de outro agente
 * é apenas acompanhado — Ctrl+C fecha a transmissão e nunca chama /api/kill.
 */
export class TermController {
  term: Terminal;
  private fit = new FitAddon();
  private ro: ResizeObserver;
  private line = '';
  private hist: string[] = [];
  private hi = 0;
  private cur: { id: string; mode: 'own' | 'watch'; session: string; title: string } | null = null;
  private es: EventSource | null = null;
  private mine = new Set<string>();   // runs iniciados por este terminal
  private skip = new Set<string>();   // runs que não devem ser (re)acompanhados sozinhos
  private noticed = new Set<string>();
  private sel: string | null = null;
  private state: State | null = null;
  private cwd: Record<string, string> = {};
  private bol = true;                 // cursor no início da linha?
  private dead = false;
  private active = true;              // a página Terminal está visível?
  private shown = new Set<string>();  // runs cuja saída já foi transmitida ao menos uma vez
  private pending = false;            // aguardando a resposta de /api/exec

  constructor(private el: HTMLElement, private onStatus: (s: TermStatus) => void, private refresh: () => void) {
    this.term = new Terminal({
      fontFamily: "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace", fontSize: 13, lineHeight: 1.25,
      cursorBlink: true, convertEol: true, scrollback: 20000, allowProposedApi: false,
      theme: {
        background: '#06080a', foreground: '#cfd8df', cursor: '#c8f53a', cursorAccent: '#06080a', selectionBackground: '#c8f53a40',
        black: '#141a1f', red: '#ff5d52', green: '#8fdc5a', yellow: '#ffb224', blue: '#6aa9ff', magenta: '#b79cff', cyan: '#7cc4d8', white: '#d7dee4',
        brightBlack: '#56636e', brightRed: '#ff8a80', brightGreen: '#c8f53a', brightYellow: '#ffd06b', brightBlue: '#9cc6ff', brightMagenta: '#d2c2ff', brightCyan: '#a9e0ee', brightWhite: '#ffffff',
      },
    });
    this.term.loadAddon(this.fit);
    this.term.open(el);
    try { this.hist = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); } catch { this.hist = []; }
    if (!Array.isArray(this.hist)) this.hist = [];
    this.hi = this.hist.length;
    this.ro = new ResizeObserver(() => this.refit());
    this.ro.observe(el);
    // a fonte web chega depois do primeiro desenho: força o xterm a medir os caracteres de novo
    const fam = this.term.options.fontFamily!;
    Promise.all([document.fonts?.load("13px 'JetBrains Mono'"), document.fonts?.load("bold 13px 'JetBrains Mono'")]).then(() => {
      if (this.dead) return;
      this.term.options.fontFamily = 'monospace'; this.term.options.fontFamily = fam;
      this.refit();
    }).catch(() => {});
    this.term.onData((d) => { void this.onData(d); });
    this.w(`${C.bold}Colab Control${C.off} — terminal das máquinas do Colab.\n`);
    this.w(`${C.dim}Cada comando roda num bash novo na VM; a pasta atual é mantida entre comandos.${C.off}`);
    this.prompt();
  }

  dispose() { this.dead = true; this.closeStream(); this.ro.disconnect(); this.term.dispose(); }
  refit() { if (this.dead || !this.el.offsetParent || this.el.clientWidth < 40) return; try { this.fit.fit(); } catch { /* ainda sem layout */ } }
  focus() { this.term.focus(); }

  private w(s: string) { if (!s) return; this.term.write(s); this.bol = s.endsWith('\n'); }
  private cwdOf(s: string | null) { return (s && this.cwd[s]) || '/content'; }
  private prompt() {
    if (!this.bol) this.w('\n');
    this.w(`${C.lime}${this.sel ?? 'sem-máquina'}${C.off}:${C.ice}${this.cwdOf(this.sel)}${C.off}$ `);
    this.line = '';
  }
  private emit() { this.onStatus({ mode: this.cur?.mode ?? 'idle', runId: this.cur?.id ?? null, title: this.cur?.title ?? '' }); }
  private closeStream() { this.es?.close(); this.es = null; }
  private detach() { this.closeStream(); this.cur = null; this.emit(); }

  /** Chamado a cada snapshot novo e a cada troca de máquina. */
  sync(state: State | null, sel: string | null, quiet = false, active = true) {
    this.state = state;
    this.active = active;
    // fora da página Terminal não fica transmissão de outro agente aberta à toa (um comando próprio segue transmitindo)
    if (!active && this.cur?.mode === 'watch') { this.detach(); this.w(`\n${C.dim}(transmissão pausada enquanto o Terminal está fora da tela)${C.off}`); this.prompt(); }
    if (state) this.cwd = { ...state.cwd };
    if (sel !== this.sel) {
      const typed = this.line;
      if (this.cur) { // nunca deixa transmissão aberta de uma máquina que não está mais em foco
        const was = this.cur;
        this.detach();
        this.w(`\n${C.dim}(parou de transmitir a saída de ${was.session}; o comando continua rodando)${C.off}`);
      }
      this.sel = sel;
      if (sel && !quiet) { this.w(`\n${C.dim}— máquina ${sel} —${C.off}`); this.prompt(); }
      else { this.w('\x1b[2K\r'); this.bol = true; this.prompt(); if (!sel && typed) { this.line = typed; this.w(typed); } }
    }
    this.auto();
  }

  /** Acompanha sozinho o run em andamento da máquina selecionada (modo ACOMPANHAR para runs de outros agentes). */
  private auto() {
    const s = this.state, sel = this.sel;
    if (!s || !sel || this.cur || this.pending || !this.active) return;
    const r = s.runs.find((x) => x.session === sel && x.status === 'running');
    if (r) { if (!this.skip.has(r.id)) this.attach(r); return; }
    const i = s.idle[sel];
    if (i?.state === 'BUSY' && !this.noticed.has(sel)) {
      this.noticed.add(sel);
      const typed = this.line;
      this.w(`\x1b[2K\r${C.yellow}● ${sel} está ocupada, mas o comando não passou pela skill (ex.: colab exec direto de outra sessão) — não há saída para mostrar.${C.off}`);
      this.prompt();
      if (typed) { this.line = typed; this.w(typed); }
    }
    if (i && i.state !== 'BUSY') this.noticed.delete(sel);
  }

  /** Botão "acompanhar" da barra: volta a transmitir um run que o usuário deixou de acompanhar. */
  follow() {
    const s = this.state, sel = this.sel;
    if (!s || !sel || this.cur) return;
    const r = s.runs.find((x) => x.session === sel && x.status === 'running');
    if (r) { this.skip.delete(r.id); this.attach(r); this.focus(); }
  }
  /** Há um run em andamento na máquina selecionada que não está sendo transmitido? */
  canFollow(): boolean {
    return !this.cur && !!this.sel && !!this.state?.runs.some((x) => x.session === this.sel && x.status === 'running');
  }

  private attach(r: Run) {
    const own = this.mine.has(r.id), title = clean(runTitle(r));
    this.w('\x1b[2K\r'); this.bol = true; this.line = '';
    if (own) this.w(`${C.amber}▸ retomando seu comando: ${title}${C.off}${C.dim}  (${dur(r.secs)} rodando · Ctrl+C interrompe)${C.off}\n`);
    else this.w(`${C.ice}▸ acompanhando: ${title}${C.off}${C.dim}  (${dur(r.secs)} rodando · saída ao vivo de outro agente · Ctrl+C só para de acompanhar)${C.off}\n`);
    if (this.shown.has(r.id)) this.w(`${C.dim}(retransmitindo a saída desde o início)${C.off}\n`);
    this.stream(r.id, own ? 'own' : 'watch', r.session, title);
  }

  private stream(id: string, mode: 'own' | 'watch', session: string, title: string) {
    this.closeStream();
    this.shown.add(id);
    this.cur = { id, mode, session, title };
    this.emit();
    const es = this.es = new EventSource(streamUrl(id));
    es.addEventListener('out', (e) => {
      if (this.es !== es) return;
      const d = JSON.parse((e as MessageEvent).data) as { text: string; cut?: boolean };
      if (d.cut) this.w(`${C.dim}[… saída anterior cortada …]${C.off}\n`);
      this.w(d.text);
    });
    es.addEventListener('done', (e) => {
      if (this.es !== es) return;
      const d = JSON.parse((e as MessageEvent).data) as { rc: string; cwd?: string };
      this.closeStream();
      this.skip.add(id); // o snapshot pode ainda listar o run como "running" por um instante
      if (d.cwd) this.cwd[session] = d.cwd;
      if (!this.bol) this.w('\n');
      if (d.rc !== '0') this.w(`${C.red}[saiu com código ${d.rc}]${C.off}`);
      else if (mode === 'watch') this.w(`${C.green}[terminou ok]${C.off}`);
      this.cur = null; this.emit();
      this.prompt();
      this.refresh();
    });
    es.onerror = () => { // sem reconexão automática: um EventSource "zumbi" repetiria a saída desde o início
      if (this.es !== es) return;
      this.closeStream();
      this.skip.add(id);
      this.cur = null; this.emit();
      this.w(`\n${C.red}[conexão com o servidor perdida — a saída deixou de ser transmitida; o comando segue na máquina]${C.off}`);
      this.prompt();
    };
  }

  private async onData(d: string) {
    if (d === '\x0c') { this.term.clear(); return; } // Ctrl+L
    if (this.pending) return;
    const cur = this.cur;
    if (cur) {
      if (d !== '\x03') return;
      if (cur.mode === 'watch') { // run de outro agente: NUNCA mata, só para de acompanhar
        this.skip.add(cur.id);
        this.detach();
        this.w(`^C ${C.dim}(parou de acompanhar; o comando continua — para interromper, use "parar" no Histórico)${C.off}`);
        this.prompt();
        return;
      }
      this.w('^C');
      try { await api('kill', { id: cur.id }); } catch (e) { toast.err(e); }
      return;
    }
    if (d === '\r') {
      const c = this.line.trim();
      this.w('\n');
      if (!c) { this.prompt(); return; }
      if (c === 'clear') { this.term.clear(); this.prompt(); return; }
      if (this.hist[this.hist.length - 1] !== c) this.hist.push(c);
      this.hist = this.hist.slice(-200); this.hi = this.hist.length;
      try { localStorage.setItem(HIST_KEY, JSON.stringify(this.hist)); } catch { /* armazenamento cheio/bloqueado */ }
      const sel = this.sel;
      if (!sel) { this.w(`${C.yellow}escolha uma máquina à esquerda (ou ligue uma).${C.off}`); this.prompt(); return; }
      this.line = ''; this.pending = true;
      try {
        const r = await api<{ id: string }>('exec', { session: sel, cmd: c, term: true });
        this.mine.add(r.id); this.pending = false;
        if (this.sel === sel && !this.cur) this.stream(r.id, 'own', sel, c); // se trocou de máquina no meio, o run aparece no Histórico
        this.refresh();
      } catch (e) {
        this.pending = false;
        this.w(`${C.red}${e instanceof Error ? e.message : String(e)}${C.off}`);
        this.prompt();
      }
      return;
    }
    if (d === '\x7f') { if (this.line) { const ch = [...this.line]; ch.pop(); this.line = ch.join(''); this.w('\b \b'); } return; }
    if (d === '\x1b[A' || d === '\x1b[B') {
      this.hi = Math.max(0, Math.min(this.hist.length, this.hi + (d === '\x1b[A' ? -1 : 1)));
      this.w('\b \b'.repeat([...this.line].length));
      this.line = this.hist[this.hi] ?? '';
      this.w(this.line);
      return;
    }
    if (d === '\x03') { this.w('^C'); this.prompt(); return; }
    if (d.startsWith('\x1b')) return; // setas laterais, F-keys etc.: a linha é só de anexar
    if (d >= ' ' || d.length > 1) { const t = d.replace(/[\x00-\x1f\x7f]/g, d.length > 1 ? ' ' : ''); this.line += t; this.w(t); }
  }
}
