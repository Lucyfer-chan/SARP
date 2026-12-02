#!/usr/bin/env bash
# Atualiza o SARP pelo GitHub (branch main) e liga o servidor da mesa.
#
# Uso (de qualquer pasta):
#   ferramentas/atualizar-servidor.sh            atualiza e liga neste terminal (Ctrl+C desliga)
#   ferramentas/atualizar-servidor.sh --fundo    atualiza e liga em segundo plano (log em servidor/servidor.log)
#   ferramentas/atualizar-servidor.sh --parar    só desliga o servidor que estiver rodando
#   ferramentas/atualizar-servidor.sh --ligar    liga sem atualizar
#
# Com dois cliques no gerenciador de arquivos (o arquivo precisa estar marcado como
# executável), ele abre um terminal e atualiza e liga ali; fechar a janela desliga o servidor.
#
# O que ele faz:
#   1. desliga o servidor desta pasta, se estiver ligado;
#   2. faz backup do banco (servidor/backups, guarda os 10 mais novos);
#   3. baixa o main do GitHub (na primeira vez, transforma a pasta numa cópia do git,
#      depois de guardar tudo num .tar.gz ao lado da pasta);
#   4. recompila o app se ele mudou;
#   5. liga o servidor.
# Nunca mexe em servidor/config.json nem no banco (sarp.db), que ficam fora do git.

# Tudo fica dentro de funções: o git pode trocar este arquivo enquanto ele roda,
# e o bash já leu o script inteiro antes de executar main.

set -euo pipefail

REPO_URL="${SARP_REPO:-https://github.com/Lucyfer-chan/SARP.git}"
BRANCH="${SARP_BRANCH:-main}"

info() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
aviso() { printf '\033[1;33mAviso:\033[0m %s\n' "$*"; }
falha() {
  printf '\033[1;31mErro:\033[0m %s\n' "$*" >&2
  notificar "Erro: $* (detalhes em servidor/atualizar.log)"
  pausar
  exit 1
}

# Aberto com dois cliques, a janela do terminal fecharia antes de dar para ler.
pausar() {
  if [ -n "${SARP_NA_JANELA:-}" ]; then read -rp "Pressione Enter para fechar." _ || true; fi
}

# Com dois cliques no gerenciador de arquivos não há terminal: abre um e roda lá dentro.
# Se não achar nenhum, roda em segundo plano, guarda tudo em servidor/atualizar.log e
# avisa por notificação.
SEM_JANELA=""
abrir_terminal() {
  if [ -t 0 ] || [ -t 1 ] || [ -n "${SARP_NA_JANELA:-}" ]; then return 0; fi
  local eu t kde=""
  eu="$(readlink -f "$0")"
  export SARP_NA_JANELA=1
  # o terminal escolhido no KDE, se houver
  for t in kreadconfig6 kreadconfig5; do
    command -v "$t" >/dev/null && kde="$("$t" --file kdeglobals --group General --key TerminalApplication 2>/dev/null || true)" && break
  done
  kde="${kde%% *}"
  for t in ${TERMINAL:-} $kde konsole gnome-terminal kgx ptyxis xfce4-terminal mate-terminal tilix terminator \
           kitty alacritty wezterm foot qterminal lxterminal x-terminal-emulator xterm; do
    command -v "$t" >/dev/null || continue
    case "$(basename "$t")" in
      gnome-terminal|mate-terminal|kgx|ptyxis|tilix) exec "$t" -- bash "$eu" "$@" ;;
      xfce4-terminal|terminator) exec "$t" -x bash "$eu" "$@" ;;
      kitty|foot) exec "$t" bash "$eu" "$@" ;;
      wezterm) exec "$t" start -- bash "$eu" "$@" ;;
      *) exec "$t" -e bash "$eu" "$@" ;;
    esac
  done
  unset SARP_NA_JANELA
  SEM_JANELA=1
}

# Aviso na área de trabalho (usado quando não há terminal)
notificar() {
  [ -n "$SEM_JANELA" ] || return 0
  if command -v notify-send >/dev/null; then notify-send "SARP" "$1" || true
  elif command -v kdialog >/dev/null; then kdialog --title SARP --passivepopup "$1" 15 || true
  elif command -v zenity >/dev/null; then zenity --notification --text="SARP: $1" || true
  fi
}

conferir_programas() {
  command -v git >/dev/null || falha "falta o git. Instale com: sudo apt install git"
  command -v node >/dev/null || falha "falta o Node.js 22.13 ou mais novo (https://nodejs.org ou o nvm)."
  command -v npm >/dev/null || falha "falta o npm (vem com o Node.js)."
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' \
    || falha "o Node.js é $(node -v); o servidor precisa do 22.13 ou mais novo."
}

# PIDs do servidor desta pasta (o node rodando servidor.js com a pasta servidor/ como diretório)
pids_servidor() {
  local pid
  for pid in $(pgrep -f 'servidor\.js' || true); do
    [ "$(readlink -f "/proc/$pid/cwd" 2>/dev/null)" = "$PASTA_SERV" ] && echo "$pid"
  done
  return 0
}

parar() {
  local pids
  pids="$(pids_servidor)"
  if [ -z "$pids" ]; then info "O servidor não estava ligado."; return 0; fi
  info "Desligando o servidor (PID $(echo $pids))…"
  kill $pids 2>/dev/null || true
  for _ in $(seq 1 20); do
    [ -z "$(pids_servidor)" ] && { info "Servidor desligado."; return 0; }
    sleep 0.5
  done
  aviso "o servidor não desligou em 10 s; forçando."
  kill -9 $(pids_servidor) 2>/dev/null || true
}

# Onde está o banco: SARP_DADOS, depois "dados" no config.json, senão servidor/sarp.db
arquivo_banco() {
  (cd "$PASTA_SERV" && node -e '
    const fs = require("fs"), path = require("path")
    let c = {}
    try { c = JSON.parse(fs.readFileSync("config.json", "utf8")) } catch {}
    console.log(path.resolve(process.env.SARP_DADOS ?? c.dados ?? "sarp.db"))')
}

backup_banco() {
  local banco destino carimbo f
  banco="$(arquivo_banco)"
  if [ ! -f "$banco" ]; then info "Ainda não há banco para guardar ($banco)."; return 0; fi
  destino="$PASTA_SERV/backups"
  carimbo="$(date +%Y-%m-%d_%H%M%S)"
  mkdir -p "$destino"
  # o servidor já está desligado: o banco e os arquivos -wal/-shm estão consistentes
  for f in "$banco" "$banco-wal" "$banco-shm"; do
    [ -f "$f" ] && cp -p "$f" "$destino/sarp-$carimbo${f#"$banco"}.db-bak"
  done
  info "Backup do banco em servidor/backups/sarp-$carimbo.db-bak"
  # guarda só os 10 backups mais novos
  ls -1t "$destino"/sarp-*.db-bak 2>/dev/null | grep -v -- '-wal\|-shm' | tail -n +11 | while read -r velho; do
    rm -f "$velho" "${velho%.db-bak}-wal.db-bak" "${velho%.db-bak}-shm.db-bak"
  done || true
}

conferir_acesso() {
  GIT_TERMINAL_PROMPT=0 git ls-remote --heads "$REPO_URL" "$BRANCH" >/dev/null 2>&1 && return 0
  echo
  aviso "não consegui acessar $REPO_URL (o repositório é privado)."
  if command -v gh >/dev/null; then
    echo "  Entre no GitHub uma vez com:  gh auth login   e depois:  gh auth setup-git"
  else
    echo "  Jeito mais fácil: instale o GitHub CLI (sudo apt install gh), depois rode"
    echo "    gh auth login      e      gh auth setup-git"
    echo "  e rode este script de novo."
  fi
  exit 1
}

# Primeira vez: a pasta ainda não é uma cópia do git.
virar_copia_git() {
  local pai nome pacote
  pai="$(dirname "$RAIZ")"; nome="$(basename "$RAIZ")"
  pacote="$pai/$nome-antes-do-git-$(date +%Y-%m-%d_%H%M%S).tar.gz"
  info "Primeira atualização pelo git. Guardando a pasta como está em:"
  echo "    $pacote"
  tar -czf "$pacote" -C "$pai" --exclude='node_modules' --exclude='target' "$nome"
  git -C "$RAIZ" init -q -b "$BRANCH"
  git -C "$RAIZ" remote add origin "$REPO_URL"
  git -C "$RAIZ" fetch -q origin "$BRANCH"
  # os arquivos do repositório passam a ser os do main; config.json, banco, node_modules
  # e o que não está no repositório (ex.: instaladores/) ficam como estão
  git -C "$RAIZ" reset -q --hard "origin/$BRANCH"
  git -C "$RAIZ" branch -q --set-upstream-to="origin/$BRANCH"
  info "Pronto: a pasta agora é uma cópia do repositório."
}

atualizar() {
  conferir_acesso
  if [ ! -d "$RAIZ/.git" ]; then
    virar_copia_git
    ANTES=""
    return 0
  fi
  local ramo
  ramo="$(git -C "$RAIZ" rev-parse --abbrev-ref HEAD)"
  [ "$ramo" = "$BRANCH" ] || falha "a pasta está no branch '$ramo'. Volte para o $BRANCH com: git -C \"$RAIZ\" switch $BRANCH"
  if [ -n "$(git -C "$RAIZ" status --porcelain --untracked-files=no)" ]; then
    git -C "$RAIZ" status --short --untracked-files=no
    falha "há arquivos do repositório mudados nesta pasta (acima). Guarde-os (git stash) ou desfaça (git restore .) e rode de novo."
  fi
  ANTES="$(git -C "$RAIZ" rev-parse HEAD)"
  info "Baixando o $BRANCH do GitHub…"
  git -C "$RAIZ" pull -q --ff-only origin "$BRANCH" \
    || falha "não deu para atualizar só avançando (o main foi reescrito?). Nada foi mudado."
  if [ "$ANTES" = "$(git -C "$RAIZ" rev-parse HEAD)" ]; then
    info "Já estava na versão mais nova ($(git -C "$RAIZ" log -1 --format='%h %s'))."
  else
    info "Novidades:"
    git -C "$RAIZ" log --format='    %h %s' "$ANTES..HEAD" | head -20
  fi
}

compilar_app() {
  local app="$RAIZ/app" precisa=""
  if [ ! -d "$app/node_modules" ]; then precisa="dependencias"
  elif [ -n "$ANTES" ] && ! git -C "$RAIZ" diff --quiet "$ANTES" HEAD -- app/package-lock.json; then precisa="dependencias"
  fi
  if [ -n "$precisa" ]; then
    info "Instalando as dependências do app (npm ci)…"
    (cd "$app" && npm ci --no-audit --no-fund --loglevel=error)
  fi
  if [ -z "$ANTES" ] || [ ! -f "$app/dist/index.html" ] || [ -n "$precisa" ] \
     || ! git -C "$RAIZ" diff --quiet "$ANTES" HEAD -- app/ pacotes/; then
    info "Compilando o app…"
    if ! (cd "$app" && npm run build >"$RAIZ/app/compilacao.log" 2>&1); then
      tail -n 30 "$RAIZ/app/compilacao.log"
      falha "a compilação do app falhou (o fim do log está acima; inteiro em app/compilacao.log)."
    fi
    rm -f "$RAIZ/app/compilacao.log"
    info "App compilado."
  else
    info "O app não mudou; não precisa compilar."
  fi
}

ligar() {
  local fundo="$1"
  [ -z "$(pids_servidor)" ] || falha "o servidor já está ligado (PID $(pids_servidor | tr '\n' ' ')). Use --parar antes."
  cd "$PASTA_SERV"
  if [ "$fundo" = 1 ]; then
    nohup node --no-warnings=ExperimentalWarning servidor.js >>servidor.log 2>&1 &
    sleep 1.5
    if [ -z "$(pids_servidor)" ]; then
      tail -n 20 servidor.log
      falha "o servidor não ficou ligado (o fim do log está acima)."
    fi
    info "Servidor ligado em segundo plano (PID $(pids_servidor | tr '\n' ' '))."
    grep -A2 'SARP rodando' servidor.log | tail -n 3 || true
    notificar "Servidor atualizado e ligado: $(grep -o 'http://localhost:[0-9]*' servidor.log | tail -n 1)"
    echo "    Log:      tail -f \"$PASTA_SERV/servidor.log\""
    echo "    Desligar: \"$0\" --parar"
    pausar
  else
    info "Ligando o servidor (Ctrl+C desliga)…"
    if [ -n "${SARP_NA_JANELA:-}" ]; then
      node --no-warnings=ExperimentalWarning servidor.js || true
      aviso "o servidor parou."
      pausar
    else
      exec node --no-warnings=ExperimentalWarning servidor.js
    fi
  fi
}

main() {
  abrir_terminal "$@"
  local modo="atualizar" fundo=0 arg
  for arg in "$@"; do
    case "$arg" in
      --fundo) fundo=1 ;;
      --parar) modo="parar" ;;
      --ligar) modo="ligar" ;;
      -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
      *) falha "opção desconhecida: $arg (veja --help)" ;;
    esac
  done

  RAIZ="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd -P)"
  PASTA_SERV="$RAIZ/servidor"
  [ -f "$PASTA_SERV/servidor.js" ] || falha "não achei servidor/servidor.js em $RAIZ."
  if [ -n "$SEM_JANELA" ]; then
    # sem terminal: o servidor vai para o segundo plano e a saída para um arquivo
    fundo=1
    exec >>"$PASTA_SERV/atualizar.log" 2>&1
    echo; echo "=== $(date '+%d/%m/%Y %H:%M:%S') (aberto sem terminal) ==="
  fi

  case "$modo" in
    parar) parar; pausar; exit 0 ;;
    ligar) conferir_programas; ligar "$fundo" ;;
    atualizar)
      conferir_programas
      parar
      backup_banco
      atualizar
      compilar_app
      ligar "$fundo"
      ;;
  esac
}

main "$@"
exit
