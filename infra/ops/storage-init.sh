#!/bin/sh
set -eu

if [ "$MINIO_ROOT_USER" = "$S3_ACCESS_KEY" ]; then
  echo "Use a separate application identity for S3" >&2
  exit 1
fi

mcli alias set local http://storage:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
mcli mb --ignore-existing "local/$S3_PRIVATE_BUCKET" "local/$S3_PUBLIC_BUCKET"
mcli anonymous set none "local/$S3_PRIVATE_BUCKET"
mcli anonymous set download "local/$S3_PUBLIC_BUCKET"

cat > /tmp/ehson-storage-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket", "s3:GetBucketLocation"],
      "Resource": ["arn:aws:s3:::$S3_PRIVATE_BUCKET", "arn:aws:s3:::$S3_PUBLIC_BUCKET"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::$S3_PRIVATE_BUCKET/*", "arn:aws:s3:::$S3_PUBLIC_BUCKET/*"]
    }
  ]
}
EOF

mcli admin user add local "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
mcli admin policy create local ehson-api-storage /tmp/ehson-storage-policy.json >/dev/null
policies=$(mcli admin policy entities local --user "$S3_ACCESS_KEY")
case "$policies" in
  *ehson-api-storage*) ;;
  *) mcli admin policy attach local ehson-api-storage --user "$S3_ACCESS_KEY" >/dev/null ;;
esac
