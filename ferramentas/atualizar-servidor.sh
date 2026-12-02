#!/usr/bin/env bash
# Atualiza o SARP pelo GitHub (branch main) e liga o servidor da mesa.
#
# Uso (de qualquer pasta):
#   ferramentas/atualizar-servidor.sh            atualiza e liga neste terminal (Ctrl+C desliga)
#   ferramentas/atualizar-servidor.sh --fundo    atualiza e liga em segundo plano (log em servidor/servidor.log)
#   ferramentas/atualizar-servidor.sh --parar    só desliga o servidor que estiver rodando
#   ferramentas/atualizar-servidor.sh --ligar    liga sem atualizar
#   … --sem-tunel                                 não abre o túnel da Cloudflare (só a rede de casa)
#   … --tunel                                     só (re)abre o túnel, com o servidor já ligado
#
# Junto com o servidor, abre um túnel rápido da Cloudflare (trycloudflare.com): um
# endereço https para quem está fora de casa, sem abrir porta no roteador. O endereço
# muda a cada vez que o túnel liga; o script mostra o novo e guarda em
# servidor/endereco-externo.txt. Se o cloudflared não estiver instalado, ele baixa.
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
#   5. liga o servidor e o túnel.
# Nunca mexe em servidor/config.json nem no banco (sarp.db), que ficam fora do git.

# Tudo fica dentro de funções: o git pode trocar este arquivo enquanto ele roda,
# e o bash já leu o script inteiro antes de executar main.

set -euo pipefail

REPO_URL="${SARP_REPO:-https://github.com/Lucyfer-chan/SARP.git}"
BRANCH="${SARP_BRANCH:-main}"
TUNEL="${SARP_TUNEL:-1}"
ENDERECO_EXTERNO=""
NODE_PID=""
CLOUDFLARED=""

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
  parar_tunel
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

# ---------------------------------------------------------------------------
# Túnel rápido da Cloudflare
# ---------------------------------------------------------------------------
porta_servidor() {
  (cd "$PASTA_SERV" && node -e '
    let c = {}
    try { c = JSON.parse(require("fs").readFileSync("config.json", "utf8")) } catch {}
    console.log(Number(process.env.PORTA ?? c.porta ?? 2277))')
}

# PIDs do cloudflared que este script abriu (rodando com a pasta servidor/ como diretório)
pids_tunel() {
  local pid
  for pid in $(pgrep -f 'cloudflared.*tunnel.*--url' || true); do
    [ "$(readlink -f "/proc/$pid/cwd" 2>/dev/null)" = "$PASTA_SERV" ] && echo "$pid"
  done
  return 0
}

parar_tunel() {
  local pids
  pids="$(pids_tunel)"
  [ -n "$pids" ] || return 0
  kill $pids 2>/dev/null || true
  rm -f "$PASTA_SERV/endereco-externo.txt"
  info "Túnel desligado."
}

# Acha o cloudflared; se não houver, baixa a versão oficial do GitHub para ~/.local/bin
achar_cloudflared() {
  if command -v cloudflared >/dev/null; then CLOUDFLARED="$(command -v cloudflared)"; return 0; fi
  CLOUDFLARED="$HOME/.local/bin/cloudflared"
  [ -x "$CLOUDFLARED" ] && return 0
  local arq
  case "$(uname -m)" in
    x86_64|amd64) arq=amd64 ;;
    aarch64|arm64) arq=arm64 ;;
    armv7l|armv6l) arq=arm ;;
    i386|i686) arq=386 ;;
    *) aviso "não sei qual cloudflared baixar para $(uname -m); instale-o à mão."; return 1 ;;
  esac
  local url="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$arq"
  info "Baixando o cloudflared (o programa do túnel da Cloudflare)…"
  mkdir -p "$(dirname "$CLOUDFLARED")"
  if command -v curl >/dev/null; then curl -fsSL -o "$CLOUDFLARED.tmp" "$url" || { rm -f "$CLOUDFLARED.tmp"; return 1; }
  elif command -v wget >/dev/null; then wget -q -O "$CLOUDFLARED.tmp" "$url" || { rm -f "$CLOUDFLARED.tmp"; return 1; }
  else aviso "falta o curl ou o wget para baixar o cloudflared."; return 1
  fi
  chmod +x "$CLOUDFLARED.tmp" && mv "$CLOUDFLARED.tmp" "$CLOUDFLARED"
  info "cloudflared instalado em $CLOUDFLARED"
}

ligar_tunel() {
  [ "$TUNEL" = 1 ] || return 0
  if ! achar_cloudflared; then
    aviso "sem o cloudflared, o servidor fica só na rede de casa."
    return 0
  fi
  if [ -f "$HOME/.cloudflared/config.yaml" ] || [ -f "$HOME/.cloudflared/config.yml" ]; then
    aviso "existe ~/.cloudflared/config.yaml; o túnel rápido não funciona com ele. Renomeie o arquivo para usar o túnel."
    return 0
  fi
  local porta log url="" tentativa espera
  porta="$(porta_servidor)"
  log="$PASTA_SERV/tunel.log"
  # A Cloudflare às vezes recusa criar um túnel rápido (erro 429): tenta de novo, esperando mais a cada vez.
  for tentativa in 1 2 3 4; do
    if [ "$tentativa" = 1 ]; then info "Abrindo o túnel da Cloudflare…"
    else info "Tentando abrir o túnel de novo ($tentativa de 4)…"
    fi
    (cd "$PASTA_SERV" && exec nohup "$CLOUDFLARED" tunnel --no-autoupdate --url "http://localhost:$porta" >"$log" 2>&1) &
    sleep 0.5
    for _ in $(seq 1 40); do
      url="$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$log" 2>/dev/null | grep -v '^https://api\.' | head -n 1 || true)"
      [ -n "$url" ] && break
      [ -n "$(pids_tunel)" ] || break
      sleep 0.5
    done
    [ -n "$url" ] && break
    parar_tunel >/dev/null
    if grep -q 'status 429' "$log" 2>/dev/null; then
      aviso "a Cloudflare recusou criar o túnel agora (erro 429, limite de pedidos)."
    else
      tail -n 3 "$log" 2>/dev/null || true
    fi
    [ "$tentativa" = 4 ] && break
    espera=$(( tentativa * 20 ))
    info "Esperando ${espera} s…"
    sleep "$espera"
  done
  if [ -z "$url" ]; then
    aviso "o túnel não abriu (log em servidor/tunel.log). O servidor continua na rede de casa."
    echo "    Para tentar só o túnel mais tarde, sem desligar o servidor: \"$0\" --tunel"
    return 0
  fi
  echo "$url" >"$PASTA_SERV/endereco-externo.txt"
  echo
  printf '\033[1;32m    Endereço para quem está fora de casa:  %s\033[0m\n' "$url"
  echo "    (muda a cada vez que o servidor liga; também fica em servidor/endereco-externo.txt)"
  echo
  ENDERECO_EXTERNO="$url"
}

ligar() {
  local fundo="$1" node_pid
  [ -z "$(pids_servidor)" ] || falha "o servidor já está ligado (PID $(pids_servidor | tr '\n' ' ')). Use --parar antes."
  cd "$PASTA_SERV"
  if [ "$fundo" = 1 ]; then
    nohup node --no-warnings=ExperimentalWarning servidor.js >>servidor.log 2>&1 &
  else
    node --no-warnings=ExperimentalWarning servidor.js &
  fi
  node_pid=$!
  sleep 1.5
  if ! kill -0 "$node_pid" 2>/dev/null; then
    [ "$fundo" = 1 ] && tail -n 20 servidor.log
    falha "o servidor não ficou ligado (veja a mensagem acima)."
  fi
  ligar_tunel
  if [ "$fundo" = 1 ]; then
    info "Servidor ligado em segundo plano (PID $node_pid)."
    grep -A2 'SARP rodando' servidor.log | tail -n 3 || true
    notificar "Servidor ligado. ${ENDERECO_EXTERNO:+Fora de casa: $ENDERECO_EXTERNO}"
    echo "    Log:      tail -f \"$PASTA_SERV/servidor.log\""
    echo "    Desligar: \"$0\" --parar"
    pausar
    return 0
  fi
  # No terminal: Ctrl+C ou fechar a janela desliga o servidor e o túnel.
  NODE_PID="$node_pid"
  trap 'desligar_tudo' EXIT
  trap 'exit 0' INT TERM HUP
  info "Servidor ligado. Ctrl+C${SARP_NA_JANELA:+ ou fechar esta janela} desliga."
  wait "$node_pid" || true
  trap - INT TERM HUP
  aviso "o servidor parou."
  pausar
}

desligar_tudo() {
  if [ -n "${NODE_PID:-}" ] && kill -0 "$NODE_PID" 2>/dev/null; then
    kill "$NODE_PID" 2>/dev/null || true
    echo; info "Servidor desligado."
  fi
  parar_tunel
}

main() {
  abrir_terminal "$@"
  local modo="atualizar" fundo=0 arg
  for arg in "$@"; do
    case "$arg" in
      --fundo) fundo=1 ;;
      --parar) modo="parar" ;;
      --ligar) modo="ligar" ;;
      --sem-tunel) TUNEL=0 ;;
      --tunel) modo="tunel" ;;
      -h|--help) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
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
    tunel)
      # só o túnel, para um servidor que já está ligado
      [ -n "$(pids_servidor)" ] || falha "o servidor não está ligado. Ligue-o primeiro."
      parar_tunel
      TUNEL=1
      ligar_tunel
      notificar "${ENDERECO_EXTERNO:+Fora de casa: $ENDERECO_EXTERNO}"
      pausar; exit 0 ;;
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
