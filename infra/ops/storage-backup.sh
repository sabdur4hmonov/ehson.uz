#!/bin/sh
set -eu
umask 077

action="$1"
snapshot="$2"
case "$snapshot" in
  ''|*[!A-Za-z0-9_-]*) exit 2 ;;
esac

mcli alias set local http://storage:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
directory="/backup/$snapshot/objects"

case "$action" in
  backup)
    mkdir -- "$directory"
    mkdir -- "$directory/private" "$directory/public"
    mcli mirror --preserve "local/$S3_PRIVATE_BUCKET" "$directory/private" >/dev/null
    mcli mirror --preserve "local/$S3_PUBLIC_BUCKET" "$directory/public" >/dev/null
    ;;
  restore-test)
    prefix="$3"
    case "$prefix" in
      ehson-restore-*) ;;
      *) exit 2 ;;
    esac
    case "$prefix" in *[!a-z0-9-]*) exit 2 ;; esac
    test "$prefix-private" != "$S3_PRIVATE_BUCKET"
    test "$prefix-public" != "$S3_PUBLIC_BUCKET"
    mcli mb "local/$prefix-private" "local/$prefix-public"
    mcli mirror --preserve "$directory/private" "local/$prefix-private" >/dev/null
    mcli mirror --preserve "$directory/public" "local/$prefix-public" >/dev/null
    mcli anonymous set none "local/$prefix-private"
    mcli anonymous set none "local/$prefix-public"
    ;;
  *) exit 2 ;;
esac
