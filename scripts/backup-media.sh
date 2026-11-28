set -o pipefail
cd /var/lib/taotale/media
media_hashes() {
  LC_ALL=C find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum
}
case $1 in
  backup)
    test -z "$(find . ! -type d ! -type f -printf x -quit)"
    tar --hard-dereference -czf /backup/media.tar.gz .
    media_hashes > /backup/media.sha256
    ;;
  restore)
    test -z "$(find . -mindepth 1 -printf x -quit)"
    LC_ALL=C tar -tvzf /backup/media.tar.gz | awk 'substr($0,1,1) !~ /^[-d]$/ { bad=1 } END { exit bad }'
    tar --extract --gzip --file=/backup/media.tar.gz --numeric-owner
    media_hashes | cmp - /backup/media.sha256
    ;;
  *) exit 2 ;;
esac
