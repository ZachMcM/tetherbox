#!/bin/sh
set -eu

install -d -o tetherbox -g tetherbox -m 0700 /var/lib/tetherbox
install -d -o tetherbox -g tetherbox -m 2775 /srv/tetherbox/bots /srv/tetherbox/sessions
install -d -o tetherbox-agent -g tetherbox -m 2775 /srv/tetherbox/integrations
(
  LC_ALL=C
  export LC_ALL
  if [ -d /srv/tetherbox/integrations/.git ] && [ ! -L /srv/tetherbox/integrations/.git ]; then
    chown -R -h tetherbox-agent:tetherbox /srv/tetherbox/integrations/.git
  fi
  for bot_dir in /srv/tetherbox/bots/*; do
    bot_name=${bot_dir##*/}
    case "$bot_name" in
      ''|[!a-z0-9]*|*[!a-z0-9-]*) continue ;;
    esac
    [ "${#bot_name}" -le 63 ] || continue
    if [ -d "$bot_dir" ] && [ ! -L "$bot_dir" ]; then
      chown -h tetherbox-agent:tetherbox "$bot_dir"
      if [ -d "$bot_dir/.git" ] && [ ! -L "$bot_dir/.git" ]; then
        chown -R -h tetherbox-agent:tetherbox "$bot_dir/.git"
      fi
    fi
  done
)
install -d -o tetherbox -g tetherbox -m 0750 /run/tetherbox
chown tetherbox-agent:tetherbox /home/tetherbox-agent

umask 0002
exec setpriv --reuid=tetherbox --regid=tetherbox --init-groups \
  env HOME=/var/lib/tetherbox node --watch apps/daemon/src/main.ts serve
